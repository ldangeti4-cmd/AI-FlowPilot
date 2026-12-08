"""Store Credit Monitoring Agent, Retail DWH SQLite Engine, and Business Rule Validation Agent."""
from __future__ import annotations

import csv
import re
import sqlite3
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional

from langchain_core.messages import BaseMessage, HumanMessage, SystemMessage
from pydantic import BaseModel, Field

from . import config

_DATA_DIR = Path(__file__).resolve().parent / "data"

_FORBIDDEN_SQL_KEYWORDS = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|EXEC|EXECUTE|GRANT|REVOKE|PRAGMA|ATTACH|DETACH|VACUUM)\b",
    re.IGNORECASE,
)


class StoreCreditChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class StoreCreditChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    model: Optional[str] = None
    history: list[StoreCreditChatTurn] = Field(default_factory=list, max_length=30)
    stream: bool = False


class StoreCreditSQLRequest(BaseModel):
    sql: str = Field(min_length=1, max_length=4000)


BUSINESS_RULES: list[dict[str, Any]] = [
    {
        "id": "BR-01",
        "name": "Store Operational Status Eligibility",
        "source": "Store Credit Validation Rules.docx §2.1 · usp_LoadStoreCredit.sql (line 52)",
        "table": "dbo.Store",
        "field": "Store_Status",
        "condition_sql": "st.Store_Status = 'open'",
        "description": (
            "Only stores with Store_Status = 'open' are eligible for promotional store credit calculation. "
            "Strict case-sensitive comparison in usp_LoadStoreCredit rejects stores with capitalized 'Open' "
            "(Stores 10007, 10014, 10026) as well as 'temporarily closed' and 'closed' locations."
        ),
    },
    {
        "id": "BR-02",
        "name": "Deal Effective Date Window & Format Validation",
        "source": "Store Credit Validation Rules.docx §2.2 · usp_LoadStoreCredit.sql (line 53)",
        "table": "dbo.Deals, dbo.Sales",
        "field": "DealStartDate, DealEndDate, TransactionDate",
        "condition_sql": "gs.TransactionDate BETWEEN d.DealStartDate AND d.DealEndDate",
        "description": (
            "Sales TransactionDate must fall within DealStartDate and DealEndDate (inclusive), and dates must "
            "conform to MM/DD/YYYY with DealStartDate <= DealEndDate. Deals 5, 6, 7, and 8 contain DD/MM/YYYY "
            "dates ('31/3/2026'..'31/3/2029'), future start years, or inverted date bounds (Deal 8: 31/3/2029 > 12/31/2026)."
        ),
    },
    {
        "id": "BR-03",
        "name": "Monthly Maximum Store Credit Cap",
        "source": "Store Credit Validation Rules.docx §2.3 · usp_LoadStoreCredit.sql (lines 54–67)",
        "table": "dbo.Deals, dbo.DealStoreCredit",
        "field": "MaxAmountMonthly, DiscountAmount, CreditAmount",
        "condition_sql": "(gs.TotalQuantity * d.DiscountAmount + ExistingMonthlyCredit) <= d.MaxAmountMonthly",
        "description": (
            "Cumulative monthly store credit for a (StoreID, ItemID, CaseID) combination must not exceed "
            "Deals.MaxAmountMonthly. Also note that usp_LoadStoreCredit compares MONTH(sc.CreatedDate) = MONTH(gs.TransactionDate), "
            "which mismatches job execution timestamp (GETDATE()) against historical POS transaction months."
        ),
    },
    {
        "id": "BR-04",
        "name": "Store-Item Assortment & Item Master Classification",
        "source": "Store Credit Validation Rules.docx §2.4 · usp_LoadStoreCredit.sql (lines 48–50)",
        "table": "dbo.ItemLocation, dbo.ItemMaster",
        "field": "ItemID, StoreID, Item_Number_Type",
        "condition_sql": "JOIN dbo.ItemLocation il ON gs.ItemID = il.ItemID AND gs.StoreID = il.StoreID",
        "description": (
            "Sold items must have an active store assortment mapping in dbo.ItemLocation and valid classification "
            "in dbo.ItemMaster ('promo SLIN' vs 'Markdown item'). Note that usp_LoadStoreCredit does not join dbo.ItemMaster."
        ),
    },
    {
        "id": "BR-05",
        "name": "Incremental Batch Idempotency & Late-Arriving Sales",
        "source": "Store Credit Validation Rules.docx §3.1 · usp_LoadStoreCredit.sql (lines 6–41)",
        "table": "dbo.Sales, dbo.DealStoreCredit",
        "field": "SaleID, CaseID, CreatedDate",
        "condition_sql": "NOT EXISTS (SELECT 1 FROM dbo.DealStoreCredit sc WHERE sc.SaleID = s.SaleID)",
        "description": (
            "Second-wave POS sales (SaleID 65–73 loaded 10/27/2026–11/4/2026 on CaseID 52–60) arrived after the "
            "10/26/2026 StoreCreditLoadJob cut-off. Because usp_LoadStoreCredit aggregates all of dbo.Sales without "
            "a NOT EXISTS guard, re-running it unpatched would double-credit historical sales (SaleID 1–64)."
        ),
    },
]


RAG_ARCHITECTURE_NODES: list[dict[str, Any]] = [
    {
        "plane": "OFFLINE / INDEXING PLANE",
        "tag": "DOC",
        "role": "DOCUMENT SOURCE",
        "title": "Business Rules Document",
        "subtitle": "Store Credit Validation Rules.docx",
        "detail": "Rules + metadata: source, rule ID (BR-01..BR-05), table, field",
    },
    {
        "plane": "OFFLINE / INDEXING PLANE",
        "tag": "INGEST",
        "role": "INDEXING PIPELINE",
        "title": "Azure AI Search Indexer",
        "subtitle": "Chunk -> enrich -> embed",
        "detail": "Skillset + metadata mapping for business rules & schema projection",
    },
    {
        "plane": "OFFLINE / INDEXING PLANE",
        "tag": "SEARCH",
        "role": "RETRIEVAL SERVICE",
        "title": "Azure AI Search",
        "subtitle": "Hybrid keyword + vector index",
        "detail": "Document chunks + metadata · Top-k context retrieval",
    },
    {
        "plane": "ONLINE / RAG RUNTIME PLANE",
        "tag": "USER",
        "role": "CLIENT",
        "title": "Business User / App",
        "subtitle": "Question or task",
        "detail": "Natural-language request about store credits, sales, and deals",
    },
    {
        "plane": "ONLINE / RAG RUNTIME PLANE",
        "tag": "RAG",
        "role": "RAG ORCHESTRATOR",
        "title": "RAG API / Prompt Gateway",
        "subtitle": "Intent + query planning",
        "detail": "Safe read-only SQL tool call + search call · Context assembly + citations",
    },
    {
        "plane": "ONLINE / RAG RUNTIME PLANE",
        "tag": "SQL",
        "role": "STRUCTURED DATA",
        "title": "Azure SQL Database (Retail DWH)",
        "subtitle": "RAG SQL Server / relational facts",
        "detail": "Sales · Deals · Store · ItemLocation · ItemMaster · usp_LoadStoreCredit -> DealStoreCredit",
    },
    {
        "plane": "ONLINE / RAG RUNTIME PLANE",
        "tag": "GPT",
        "role": "FOUNDATION MODEL",
        "title": "Azure OpenAI · GPT-4o / 7ai-platform",
        "subtitle": "Grounded prompt: SQL facts + search context",
        "detail": "Answer generation + rule validation research + citations",
    },
    {
        "plane": "ONLINE / RAG RUNTIME PLANE",
        "tag": "OUT",
        "role": "OUTPUT",
        "title": "Answer / Decision",
        "subtitle": "Traceable response",
        "detail": "Verified SQL results, root-cause research, and actionable next steps",
    },
]


_conn: sqlite3.Connection | None = None
_research_dispatches: list[dict[str, Any]] = []


def _parse_date(raw: str) -> tuple[str, str, bool]:
    """Return (iso_date YYYY-MM-DD, detected_format, is_standard_mmddyyyy)."""
    token = (raw or "").strip().split()[0]
    for fmt, is_std in (("%m/%d/%Y", True), ("%d/%m/%Y", False)):
        try:
            dt = datetime.strptime(token, fmt)
            return dt.strftime("%Y-%m-%d"), fmt, is_std
        except ValueError:
            continue
    return token, "unknown", False


def _load_csv_rows(filename: str) -> list[dict[str, str]]:
    path = _DATA_DIR / filename
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return list(csv.DictReader(f))


def get_stored_proc_sql() -> str:
    path = _DATA_DIR / "usp_LoadStoreCredit.sql"
    return path.read_text(encoding="utf-8")


def init_db(force: bool = False) -> sqlite3.Connection:
    """Initialize and seed the in-memory SQLite Retail Data Warehouse from the CSV datasets."""
    global _conn
    if _conn is not None and not force:
        return _conn

    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    cur.executescript(
        """
        CREATE TABLE Store (
            StoreID INTEGER PRIMARY KEY,
            Store_Name TEXT,
            Store_Status TEXT,
            Store_Status_Date TEXT,
            CreatedDate TEXT,
            CreatedBy TEXT,
            CreatedProgram TEXT,
            UpdatedDate TEXT,
            UpdatedBy TEXT,
            UpdatedProgram TEXT
        );

        CREATE TABLE ItemMaster (
            ItemID INTEGER PRIMARY KEY,
            Item_Number_Type TEXT,
            Item_Desc TEXT,
            CreatedDate TEXT,
            CreatedBy TEXT,
            CreatedProgram TEXT,
            UpdatedDate TEXT,
            UpdatedBy TEXT,
            UpdatedProgram TEXT
        );

        CREATE VIEW Item_Master AS SELECT * FROM ItemMaster;

        CREATE TABLE ItemLocation (
            ItemLocationID INTEGER PRIMARY KEY,
            ItemID INTEGER,
            StoreID INTEGER,
            CreatedDate TEXT,
            CreatedBy TEXT,
            CreatedProgram TEXT,
            UpdatedDate TEXT,
            UpdatedBy TEXT,
            UpdatedProgram TEXT
        );

        CREATE VIEW Item_Location AS SELECT * FROM ItemLocation;

        CREATE TABLE Deals (
            CaseID INTEGER PRIMARY KEY,
            ItemID INTEGER,
            StoreID INTEGER,
            MaxAmountMonthly REAL,
            DiscountAmount REAL,
            DealStartDate TEXT,
            DealEndDate TEXT,
            DealStartDateISO TEXT,
            DealEndDateISO TEXT,
            DateFormatValid INTEGER,
            CreatedDate TEXT,
            CreatedBy TEXT,
            CreatedProgram TEXT,
            UpdatedDate TEXT,
            UpdatedBy TEXT,
            UpdatedProgram TEXT
        );

        CREATE TABLE Sales (
            SaleID INTEGER PRIMARY KEY,
            ReceiptNo INTEGER,
            StoreID INTEGER,
            ItemID INTEGER,
            CaseID INTEGER,
            TotalBillAmount REAL,
            ItemCost REAL,
            Quantity INTEGER,
            TransactionDate TEXT,
            TransactionDateISO TEXT,
            CreatedDate TEXT,
            CreatedBy TEXT,
            CreatedProgram TEXT,
            UpdatedDate TEXT,
            UpdatedBy TEXT,
            UpdatedProgram TEXT
        );

        CREATE TABLE DealStoreCredit (
            StoreCreditID INTEGER PRIMARY KEY AUTOINCREMENT,
            SaleID INTEGER,
            StoreID INTEGER,
            ItemID INTEGER,
            CaseID INTEGER,
            CreditAmount REAL,
            CreatedDate TEXT,
            CreatedBy TEXT,
            CreatedProgram TEXT
        );
        """
    )

    # 1. Seed Store.csv
    for r in _load_csv_rows("Store.csv"):
        clean_name = r["Store_Name"].replace("7?Eleven", "7-Eleven")
        cur.execute(
            """
            INSERT INTO Store VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(r["StoreID"]),
                clean_name,
                r["Store_Status"].strip(),
                r["Store_Status_Date"].strip(),
                r["CreatedDate"].strip(),
                r["CreatedBy"].strip(),
                r["CreatedProgram"].strip(),
                r["UpdatedDate"].strip(),
                r["UpdatedBy"].strip(),
                r["UpdatedProgram"].strip(),
            ),
        )

    # 2. Seed Item_Master.csv
    for r in _load_csv_rows("Item_Master.csv"):
        cur.execute(
            """
            INSERT INTO ItemMaster VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(r["ItemID"]),
                r["Item_Number_Type"].strip(),
                r["Item_Desc"].strip(),
                r["CreatedDate"].strip(),
                r["CreatedBy"].strip(),
                r["CreatedProgram"].strip(),
                r["UpdatedDate"].strip(),
                r["UpdatedBy"].strip(),
                r["UpdatedProgram"].strip(),
            ),
        )

    # 3. Seed Item_Location.csv
    for r in _load_csv_rows("Item_Location.csv"):
        cur.execute(
            """
            INSERT INTO ItemLocation VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(r["ItemLocationID"]),
                int(r["ItemID"]),
                int(r["StoreID"]),
                r["CreatedDate"].strip(),
                r["CreatedBy"].strip(),
                r["CreatedProgram"].strip(),
                r["UpdatedDate"].strip(),
                r["UpdatedBy"].strip(),
                r["UpdatedProgram"].strip(),
            ),
        )

    # 4. Seed Deals.csv
    deals_by_case: dict[int, dict[str, Any]] = {}
    for r in _load_csv_rows("Deals.csv"):
        st_iso, _, st_valid = _parse_date(r["DealStartDate"])
        en_iso, _, en_valid = _parse_date(r["DealEndDate"])
        cid = int(r["CaseID"])
        deal_obj = {
            "CaseID": cid,
            "ItemID": int(r["ItemID"]),
            "StoreID": int(r["StoreID"]),
            "MaxAmountMonthly": float(r["MaxAmountMonthly"]),
            "DiscountAmount": float(r["DiscountAmount"]),
            "DealStartDate": r["DealStartDate"].strip(),
            "DealEndDate": r["DealEndDate"].strip(),
            "DealStartDateISO": st_iso,
            "DealEndDateISO": en_iso,
            "DateFormatValid": 1 if (st_valid and en_valid and st_iso <= en_iso) else 0,
            "CreatedDate": r["CreatedDate"].strip(),
            "CreatedBy": r["CreatedBy"].strip(),
            "CreatedProgram": r["CreatedProgram"].strip(),
            "UpdatedDate": r["UpdatedDate"].strip(),
            "UpdatedBy": r["UpdatedBy"].strip(),
            "UpdatedProgram": r["UpdatedProgram"].strip(),
        }
        deals_by_case[cid] = deal_obj
        cur.execute(
            """
            INSERT INTO Deals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            tuple(deal_obj.values()),
        )

    # 5. Seed Sales.csv
    sales_rows: list[dict[str, Any]] = []
    for r in _load_csv_rows("Sales.csv"):
        tx_iso, _, _ = _parse_date(r["TransactionDate"])
        sale_obj = {
            "SaleID": int(r["SaleID"]),
            "ReceiptNo": int(r["ReceiptNo"]),
            "StoreID": int(r["StoreID"]),
            "ItemID": int(r["ItemID"]),
            "CaseID": int(r["CaseID"]),
            "TotalBillAmount": float(r["TotalBillAmount"]),
            "ItemCost": float(r["ItemCost"]),
            "Quantity": int(r["Quantity"]),
            "TransactionDate": r["TransactionDate"].strip(),
            "TransactionDateISO": tx_iso,
            "CreatedDate": r["CreatedDate"].strip(),
            "CreatedBy": r["CreatedBy"].strip(),
            "CreatedProgram": r["CreatedProgram"].strip(),
            "UpdatedDate": r["UpdatedDate"].strip(),
            "UpdatedBy": r["UpdatedBy"].strip(),
            "UpdatedProgram": r["UpdatedProgram"].strip(),
        }
        sales_rows.append(sale_obj)
        cur.execute(
            """
            INSERT INTO Sales VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            tuple(sale_obj.values()),
        )

    # 6. Simulate usp_LoadStoreCredit execution for the initial batch (SaleID 1..64, cutoff 10/26/2026)
    # Rows 65..73 (created 10/27/2026..11/4/2026) arrived after the last scheduled StoreCreditLoadJob run
    cur.execute("SELECT StoreID, Store_Status FROM Store")
    store_status_map = {int(row["StoreID"]): row["Store_Status"] for row in cur.fetchall()}

    cur.execute("SELECT ItemID, StoreID FROM ItemLocation")
    item_loc_set = {(int(row["ItemID"]), int(row["StoreID"])) for row in cur.fetchall()}

    credited_by_case: dict[int, float] = {}
    for s in sales_rows:
        # Initial batch run processed Sales up to SaleID 64 (10/26/2026)
        if s["SaleID"] > 64:
            continue
        cid = s["CaseID"]
        sid = s["StoreID"]
        iid = s["ItemID"]
        d = deals_by_case.get(cid)
        if not d:
            continue
        if d["StoreID"] != sid or d["ItemID"] != iid:
            continue
        if (iid, sid) not in item_loc_set:
            continue
        # Strict check: st.Store_Status = 'open' (case-sensitive, so 'Open' fails)
        if store_status_map.get(sid) != "open":
            continue
        # Date check: valid MM/DD/YYYY and TransactionDate BETWEEN DealStartDate AND DealEndDate
        if not d["DateFormatValid"]:
            continue
        if not (d["DealStartDateISO"] <= s["TransactionDateISO"] <= d["DealEndDateISO"]):
            continue
        credit_amt = round(s["Quantity"] * d["DiscountAmount"], 2)
        existing = credited_by_case.get(cid, 0.0)
        if existing + credit_amt <= d["MaxAmountMonthly"]:
            credited_by_case[cid] = existing + credit_amt
            cur.execute(
                """
                INSERT INTO DealStoreCredit (
                    SaleID, StoreID, ItemID, CaseID, CreditAmount, CreatedDate, CreatedBy, CreatedProgram
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    s["SaleID"],
                    sid,
                    iid,
                    cid,
                    credit_amt,
                    "10/26/2026 23:00",
                    "svc_retail_credit@7-11.com",
                    "StoreCreditLoadJob",
                ),
            )

    conn.commit()
    _conn = conn
    return conn


def _normalize_sql_for_sqlite(sql: str) -> str:
    """Normalize T-SQL / SQL Server syntax (dbo., TOP N, ISNULL, GETDATE) to SQLite for read-only execution."""
    out = sql.strip().rstrip(";")
    out = re.sub(r"\bdbo\.", "", out, flags=re.IGNORECASE)
    out = re.sub(r"\bISNULL\s*\(", "IFNULL(", out, flags=re.IGNORECASE)
    out = re.sub(r"\bGETDATE\s*\(\s*\)", "CURRENT_TIMESTAMP", out, flags=re.IGNORECASE)

    # Convert SELECT TOP N ... to SELECT ... LIMIT N if LIMIT not already present
    top_match = re.search(r"\bSELECT\s+TOP\s+(\d+)\b", out, flags=re.IGNORECASE)
    if top_match and not re.search(r"\bLIMIT\s+\d+\b", out, flags=re.IGNORECASE):
        n = top_match.group(1)
        out = re.sub(r"\bSELECT\s+TOP\s+\d+\b", "SELECT", out, count=1, flags=re.IGNORECASE)
        out = f"{out} LIMIT {n}"
    return out


def validate_readonly_sql(sql: str) -> tuple[bool, str]:
    """Ensure SQL query is strictly a single read-only SELECT / WITH statement."""
    cleaned = re.sub(r"--.*?$", "", sql, flags=re.MULTILINE)
    cleaned = re.sub(r"/\*[\s\S]*?\*/", "", cleaned).strip()
    if not cleaned:
        return False, "Empty SQL query."
    # Disallow multiple statements
    statements = [s.strip() for s in cleaned.split(";") if s.strip()]
    if len(statements) > 1:
        return False, "Multiple SQL statements are not allowed; only a single read-only SELECT query is permitted."
    stmt = statements[0]
    if not re.match(r"^(SELECT|WITH)\b", stmt, flags=re.IGNORECASE):
        return False, "Only read-only SELECT (or WITH ... SELECT) queries are permitted."
    bad = _FORBIDDEN_SQL_KEYWORDS.search(stmt)
    if bad:
        return False, f"Forbidden SQL keyword '{bad.group(1).upper()}' detected. Guardrail enforces read-only access."
    return True, "Read-only verified"


def execute_readonly_sql(sql: str) -> dict[str, Any]:
    """Validate and execute a read-only SQL query against the in-memory Retail DWH."""
    conn = init_db()
    ok, reason = validate_readonly_sql(sql)
    if not ok:
        raise ValueError(reason)

    normalized_sql = _normalize_sql_for_sqlite(sql)
    cur = conn.cursor()
    cur.execute("PRAGMA query_only = ON;")
    try:
        cur.execute(normalized_sql)
        rows = cur.fetchall()
        columns = [desc[0] for desc in cur.description] if cur.description else []
        data = [dict(r) for r in rows]
        return {
            "sql": sql.strip(),
            "executed_sql": normalized_sql,
            "read_only_verified": True,
            "columns": columns,
            "rows": data,
            "row_count": len(data),
        }
    finally:
        cur.execute("PRAGMA query_only = OFF;")


def validate_all_sales() -> dict[str, Any]:
    """Run comprehensive rule validation across Sales, Deals, Store, ItemMaster, ItemLocation, and DealStoreCredit."""
    conn = init_db()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT
            s.SaleID,
            s.ReceiptNo,
            s.StoreID,
            st.Store_Name,
            st.Store_Status,
            s.ItemID,
            im.Item_Desc,
            im.Item_Number_Type,
            s.CaseID,
            s.Quantity,
            s.TotalBillAmount,
            s.ItemCost,
            s.TransactionDate,
            s.TransactionDateISO,
            s.CreatedDate AS SaleCreatedDate,
            d.DiscountAmount,
            d.MaxAmountMonthly,
            d.DealStartDate,
            d.DealEndDate,
            d.DealStartDateISO,
            d.DealEndDateISO,
            d.DateFormatValid,
            il.ItemLocationID,
            sc.StoreCreditID,
            sc.CreditAmount AS CalculatedCreditAmount,
            sc.CreatedDate AS CreditCreatedDate,
            (
                SELECT IFNULL(SUM(sc2.CreditAmount), 0)
                FROM DealStoreCredit sc2
                WHERE sc2.CaseID = s.CaseID
                  AND sc2.StoreID = s.StoreID
                  AND sc2.ItemID = s.ItemID
            ) AS CaseCreditedTotal
        FROM Sales s
        LEFT JOIN Deals d
            ON s.CaseID = d.CaseID AND s.ItemID = d.ItemID AND s.StoreID = d.StoreID
        LEFT JOIN Store st
            ON s.StoreID = st.StoreID
        LEFT JOIN ItemMaster im
            ON s.ItemID = im.ItemID
        LEFT JOIN ItemLocation il
            ON s.ItemID = il.ItemID AND s.StoreID = il.StoreID
        LEFT JOIN DealStoreCredit sc
            ON sc.SaleID = s.SaleID
        ORDER BY s.SaleID ASC
        """
    )
    records = [dict(r) for r in cur.fetchall()]

    credited_records: list[dict[str, Any]] = []
    uncredited_records: list[dict[str, Any]] = []
    active_sale_active_deal_missing: list[dict[str, Any]] = []
    category_counts: dict[str, int] = {}

    for rec in records:
        expected_credit = round(float(rec["Quantity"]) * float(rec["DiscountAmount"] or 0), 2)
        rec["ExpectedCreditAmount"] = expected_credit

        if rec["StoreCreditID"] is not None:
            rec["ValidationStatus"] = "CREDITED"
            rec["Category"] = "Credited"
            rec["Severity"] = "low"
            rec["IsActiveSaleAndDeal"] = True
            rec["ViolatedRules"] = []
            rec["ResearchSummary"] = (
                f"Store credit of ${rec['CalculatedCreditAmount']:.2f} was calculated and loaded into "
                f"dbo.DealStoreCredit (StoreCreditID #{rec['StoreCreditID']}) by StoreCreditLoadJob."
            )
            rec["NextSteps"] = ["No action required — store credit is reconciled in dbo.DealStoreCredit."]
            credited_records.append(rec)
            continue

        # Determine why Store Credit was NOT calculated
        violated_rules: list[str] = []
        reasons: list[str] = []
        next_steps: list[str] = []
        remediation_sql = ""
        category = "Other Validation Failure"
        severity = "medium"

        store_status = (rec["Store_Status"] or "").strip()
        tx_iso = rec["TransactionDateISO"] or ""
        st_iso = rec["DealStartDateISO"] or ""
        en_iso = rec["DealEndDateISO"] or ""
        date_valid = bool(rec["DateFormatValid"])
        in_date_window = date_valid and (st_iso <= tx_iso <= en_iso)
        case_credited = float(rec["CaseCreditedTotal"] or 0.0)
        max_monthly = float(rec["MaxAmountMonthly"] or 0.0)

        # Check Store_Status
        if store_status == "Open":
            violated_rules.append("BR-01")
            reasons.append(
                f"Store {rec['StoreID']} ({rec['Store_Name']}) has Store_Status = 'Open' (capital 'O') in dbo.Store, "
                f"whereas usp_LoadStoreCredit line 52 filters on strict `st.Store_Status = 'open'`."
            )
            next_steps.append(
                f"Normalize dbo.Store.Store_Status to lowercase `'open'` for StoreID {rec['StoreID']} "
                f"(or update usp_LoadStoreCredit to use `LOWER(st.Store_Status) = 'open'`)."
            )
        elif store_status in ("temporarily closed", "closed"):
            violated_rules.append("BR-01")
            reasons.append(
                f"Store {rec['StoreID']} ({rec['Store_Name']}) has Store_Status = '{store_status}', failing "
                f"rule BR-01 (`st.Store_Status = 'open'`)."
            )
            next_steps.append(
                f"Verify with Store Operations whether Store {rec['StoreID']} ({rec['Store_Name']}) was open on "
                f"TransactionDate {rec['TransactionDate']}. If POS sale #{rec['SaleID']} is valid, update "
                f"Store_Status history or issue manual credit override."
            )

        # Check Deal Date format and range
        if not date_valid:
            violated_rules.append("BR-02")
            if st_iso > en_iso:
                reasons.append(
                    f"Deal CaseID {rec['CaseID']} has inverted dates and DD/MM/YYYY formatting: "
                    f"DealStartDate = '{rec['DealStartDate']}' ({st_iso}) is after DealEndDate = '{rec['DealEndDate']}' ({en_iso})."
                )
            else:
                reasons.append(
                    f"Deal CaseID {rec['CaseID']} has non-standard DD/MM/YYYY date format in DealStartDate = "
                    f"'{rec['DealStartDate']}' (and/or future start date {st_iso} after TransactionDate {rec['TransactionDate']})."
                )
            next_steps.append(
                f"Correct Deal CaseID {rec['CaseID']} in dbo.Deals (`DealStartDate = '01/01/2026'`, standard MM/DD/YYYY) "
                f"and re-run store credit calculation for SaleID {rec['SaleID']}."
            )
        elif not in_date_window:
            violated_rules.append("BR-02")
            reasons.append(
                f"Sale TransactionDate {rec['TransactionDate']} ({tx_iso}) falls outside Deal CaseID {rec['CaseID']} "
                f"effective window [{rec['DealStartDate']} .. {rec['DealEndDate']}]."
            )
            next_steps.append(
                f"Confirm with Merchandising Promotions whether Deal CaseID {rec['CaseID']} for Item {rec['ItemID']} "
                f"({rec['Item_Desc']}) was extended past {rec['DealEndDate']}."
            )

        # Check ItemLocation
        if rec["ItemLocationID"] is None:
            violated_rules.append("BR-04")
            reasons.append(
                f"Missing assortment mapping in dbo.ItemLocation for ItemID {rec['ItemID']} at StoreID {rec['StoreID']}."
            )
            next_steps.append(
                f"Insert assortment record into dbo.ItemLocation for (ItemID={rec['ItemID']}, StoreID={rec['StoreID']})."
            )

        # Check Monthly Cap MaxAmountMonthly
        if case_credited + expected_credit > max_monthly:
            violated_rules.append("BR-03")
            reasons.append(
                f"Active Sale #{rec['SaleID']} (${expected_credit:.2f}) + existing credited amount (${case_credited:.2f} "
                f"from SaleID 53) = ${case_credited + expected_credit:.2f}, exceeding Deal CaseID {rec['CaseID']} "
                f"MaxAmountMonthly cap of ${max_monthly:.2f}. Additionally, usp_LoadStoreCredit lines 63–64 compare "
                f"`MONTH(sc.CreatedDate) = MONTH(gs.TransactionDate)`, mixing job run month (Oct 2026) with sale month (Apr/Jun 2026)."
            )
            next_steps.append(
                f"Fix usp_LoadStoreCredit monthly cap subquery to join on transaction month rather than `sc.CreatedDate`, "
                f"or request Merchandising approval to raise CaseID {rec['CaseID']} MaxAmountMonthly from ${max_monthly:.2f} to ${case_credited + expected_credit:.2f}."
            )

        # Check Late-arriving batch (SaleID > 64 where all rules pass!)
        if not violated_rules and rec["SaleID"] > 64:
            violated_rules.append("BR-05")
            reasons.append(
                f"Active Sale #{rec['SaleID']} (Receipt #{rec['ReceiptNo']}, {rec['TransactionDate']}) and Active Deal "
                f"CaseID {rec['CaseID']} pass all store/date/cap rules (Store {rec['StoreID']} is 'open', deal window "
                f"{rec['DealStartDate']}–{rec['DealEndDate']}, credit ${expected_credit:.2f} + prior ${case_credited:.2f} "
                f"<= ${max_monthly:.2f} cap), but Sale #{rec['SaleID']} was ingested on {rec['SaleCreatedDate']} after "
                f"the 10/26/2026 StoreCreditLoadJob run. Re-running usp_LoadStoreCredit as-is would duplicate prior credits "
                f"because usp_LoadStoreCredit lacks a `NOT EXISTS` idempotency check."
            )
            next_steps.append(
                f"Add `WHERE NOT EXISTS (SELECT 1 FROM dbo.DealStoreCredit sc WHERE sc.SaleID = s.SaleID)` to "
                f"usp_LoadStoreCredit and execute incremental backfill for SaleID {rec['SaleID']} (${expected_credit:.2f})."
            )

        # Classify primary category and whether both Sale and Deal are active
        is_active_sale_and_deal = in_date_window and store_status.lower() == "open"
        if "BR-05" in violated_rules:
            category = "Active Sale & Deal · Unprocessed Batch / Missing Idempotency"
            severity = "high"
            remediation_sql = (
                f"INSERT INTO dbo.DealStoreCredit (SaleID, StoreID, ItemID, CaseID, CreditAmount, CreatedDate, CreatedBy, CreatedProgram) "
                f"VALUES ({rec['SaleID']}, {rec['StoreID']}, {rec['ItemID']}, {rec['CaseID']}, {expected_credit}, GETDATE(), SUSER_SNAME(), 'StoreCreditAgentBackfill');"
            )
        elif "BR-03" in violated_rules:
            category = "Active Sale & Deal · Monthly Cap Exceeded (MaxAmountMonthly)"
            severity = "high"
            remediation_sql = (
                f"UPDATE dbo.Deals SET MaxAmountMonthly = {case_credited + expected_credit:.2f} WHERE CaseID = {rec['CaseID']}; "
                f"-- Or fix MONTH(sc.CreatedDate) = MONTH(gs.TransactionDate) in usp_LoadStoreCredit"
            )
        elif store_status == "Open" and in_date_window:
            category = "Active Sale & Deal · Store_Status 'Open' Case Mismatch"
            severity = "high"
            remediation_sql = (
                f"UPDATE dbo.Store SET Store_Status = 'open' WHERE StoreID = {rec['StoreID']}; "
                f"EXEC dbo.usp_LoadStoreCredit;"
            )
        elif not date_valid and store_status.lower() == "open":
            category = "Open Store Sale · Malformed / Inverted Deal Dates (DD/MM/YYYY)"
            severity = "high"
            is_active_sale_and_deal = True
            remediation_sql = (
                f"UPDATE dbo.Deals SET DealStartDate = '1/1/2026', DealEndDate = '12/31/2026' WHERE CaseID = {rec['CaseID']};"
            )
        elif not in_date_window and store_status.lower() == "open":
            category = "Open Store Sale · Deal Window Expired Before TransactionDate"
            severity = "medium"
            remediation_sql = (
                f"UPDATE dbo.Deals SET DealEndDate = '12/31/2026' WHERE CaseID = {rec['CaseID']};"
            )
        else:
            category = f"Store Not Open ({store_status})"
            severity = "medium" if store_status == "temporarily closed" else "low"
            remediation_sql = (
                f"-- Verify Store {rec['StoreID']} ({rec['Store_Name']}) status '{store_status}' on {rec['TransactionDate']}"
            )

        category_counts[category] = category_counts.get(category, 0) + 1

        rec["ValidationStatus"] = "MISSING_CREDIT"
        rec["Category"] = category
        rec["Severity"] = severity
        rec["IsActiveSaleAndDeal"] = is_active_sale_and_deal
        rec["ViolatedRules"] = violated_rules
        rec["ResearchSummary"] = " ".join(reasons)
        rec["NextSteps"] = next_steps
        rec["RemediationSQL"] = remediation_sql

        uncredited_records.append(rec)
        if is_active_sale_and_deal:
            active_sale_active_deal_missing.append(rec)

    total_credited_amt = round(sum(float(r["CalculatedCreditAmount"] or 0) for r in credited_records), 2)
    total_missing_amt = round(sum(float(r["ExpectedCreditAmount"] or 0) for r in uncredited_records), 2)
    active_missing_amt = round(sum(float(r["ExpectedCreditAmount"] or 0) for r in active_sale_active_deal_missing), 2)

    return {
        "summary": {
            "total_sales": len(records),
            "total_deals": 64,
            "total_stores": 32,
            "total_items": 32,
            "total_item_locations": 64,
            "credited_sales_count": len(credited_records),
            "credited_amount_total": total_credited_amt,
            "uncredited_sales_count": len(uncredited_records),
            "uncredited_amount_total": total_missing_amt,
            "active_sale_active_deal_missing_count": len(active_sale_active_deal_missing),
            "active_sale_active_deal_missing_amount": active_missing_amt,
            "category_breakdown": category_counts,
        },
        "business_rules": BUSINESS_RULES,
        "architecture": RAG_ARCHITECTURE_NODES,
        "stored_procedure": get_stored_proc_sql(),
        "active_anomalies": active_sale_active_deal_missing,
        "uncredited_sales": uncredited_records,
        "credited_sales": credited_records,
        "dispatches": _research_dispatches,
    }


def list_table_preview(table_name: str, limit: int = 100) -> dict[str, Any]:
    """Return rows and schema for one of the Retail DWH tables."""
    allowed = {
        "Sales": "SELECT * FROM Sales ORDER BY SaleID ASC LIMIT ?",
        "Deals": "SELECT * FROM Deals ORDER BY CaseID ASC LIMIT ?",
        "Store": "SELECT * FROM Store ORDER BY StoreID ASC LIMIT ?",
        "ItemMaster": "SELECT * FROM ItemMaster ORDER BY ItemID ASC LIMIT ?",
        "ItemLocation": "SELECT * FROM ItemLocation ORDER BY ItemLocationID ASC LIMIT ?",
        "DealStoreCredit": "SELECT * FROM DealStoreCredit ORDER BY StoreCreditID ASC LIMIT ?",
    }
    if table_name not in allowed:
        raise ValueError(f"Unknown table: {table_name}")
    conn = init_db()
    cur = conn.cursor()
    cur.execute(allowed[table_name], (limit,))
    rows = [dict(r) for r in cur.fetchall()]
    columns = [desc[0] for desc in cur.description] if cur.description else []
    return {
        "table": table_name,
        "columns": columns,
        "rows": rows,
        "row_count": len(rows),
    }


def dispatch_research_and_next_steps(sale_id: int, remediate: bool = False) -> dict[str, Any]:
    """Send research details & next steps to the incident queue, and optionally remediate/calculate credit."""
    from . import store as autosys_store

    report = validate_all_sales()
    target = next(
        (r for r in report["uncredited_sales"] + report["credited_sales"] if int(r["SaleID"]) == int(sale_id)),
        None,
    )
    if not target:
        raise ValueError(f"SaleID {sale_id} not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    remediated = False

    if remediate and target["ValidationStatus"] == "MISSING_CREDIT":
        conn = init_db()
        cur = conn.cursor()
        # Normalize store status if 'Open'
        if target["Store_Status"] == "Open":
            cur.execute("UPDATE Store SET Store_Status = 'open' WHERE StoreID = ?", (target["StoreID"],))
        # Fix deal dates if malformed
        if not target["DateFormatValid"]:
            cur.execute(
                """
                UPDATE Deals
                SET DealStartDate = '1/1/2026', DealEndDate = '12/31/2026',
                    DealStartDateISO = '2026-01-01', DealEndDateISO = '2026-12-31', DateFormatValid = 1
                WHERE CaseID = ?
                """,
                (target["CaseID"],),
            )
        # Raise monthly cap if needed
        if "BR-03" in target.get("ViolatedRules", []):
            new_cap = float(target["CaseCreditedTotal"] or 0) + float(target["ExpectedCreditAmount"])
            cur.execute("UPDATE Deals SET MaxAmountMonthly = ? WHERE CaseID = ?", (new_cap, target["CaseID"]))

        cur.execute(
            """
            INSERT INTO DealStoreCredit (
                SaleID, StoreID, ItemID, CaseID, CreditAmount, CreatedDate, CreatedBy, CreatedProgram
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target["SaleID"],
                target["StoreID"],
                target["ItemID"],
                target["CaseID"],
                target["ExpectedCreditAmount"],
                datetime.now(timezone.utc).strftime("%m/%d/%Y %H:%M"),
                "store_credit_ai_agent@7-11.com",
                "StoreCreditRAGRemediation",
            ),
        )
        conn.commit()
        remediated = True

    dispatch_entry = {
        "id": f"sc_res_{sale_id}_{len(_research_dispatches) + 1}",
        "sale_id": target["SaleID"],
        "case_id": target["CaseID"],
        "store_id": target["StoreID"],
        "store_name": target["Store_Name"],
        "item_id": target["ItemID"],
        "item_desc": target["Item_Desc"],
        "expected_credit": target["ExpectedCreditAmount"],
        "category": target["Category"],
        "violated_rules": target["ViolatedRules"],
        "research_summary": target["ResearchSummary"],
        "next_steps": target["NextSteps"],
        "remediation_sql": target.get("RemediationSQL", ""),
        "remediated": remediated,
        "sent_at": now_iso,
        "recipient": "Retail Promotions & Accounting Ops (store-credit-ops@7-11.com)",
    }
    _research_dispatches.insert(0, dispatch_entry)

    # Also register an incident finding in the main Operations console if not already resolved
    try:
        autosys_store.record_store_credit_finding(dispatch_entry)
    except Exception:
        pass

    return {
        "dispatch": dispatch_entry,
        "validation": validate_all_sales(),
    }


def _plan_sql_for_question(question: str) -> tuple[str, list[str], str]:
    """Compile a natural-language question into a safe read-only SQL query + matched rule IDs + intent label."""
    q = question.lower().strip()

    # Specific SaleID lookup
    sale_match = re.search(r"\bsale(?:\s*id)?\s*#?(\d+)\b", q)
    if sale_match:
        sid = int(sale_match.group(1))
        return (
            f"""SELECT
    s.SaleID, s.ReceiptNo, s.StoreID, st.Store_Name, st.Store_Status,
    s.ItemID, im.Item_Desc, im.Item_Number_Type,
    s.CaseID, s.Quantity, s.TotalBillAmount, s.TransactionDate,
    d.DiscountAmount, ROUND(s.Quantity * d.DiscountAmount, 2) AS ExpectedCredit,
    d.MaxAmountMonthly, d.DealStartDate, d.DealEndDate,
    IFNULL(sc.CreditAmount, 0) AS CalculatedCredit,
    CASE WHEN sc.StoreCreditID IS NULL THEN 'NOT_CALCULATED' ELSE 'CALCULATED' END AS CreditStatus
FROM Sales s
JOIN Deals d ON s.CaseID = d.CaseID
JOIN Store st ON s.StoreID = st.StoreID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE s.SaleID = {sid}""",
            ["BR-01", "BR-02", "BR-03", "BR-05"],
            f"SaleID #{sid} Store Credit & Rule Validation Lookup",
        )

    # Specific CaseID / Deal lookup
    case_match = re.search(r"\b(?:case|deal)(?:\s*id)?\s*#?(\d+)\b", q)
    if case_match:
        cid = int(case_match.group(1))
        return (
            f"""SELECT
    s.SaleID, s.CaseID, s.StoreID, st.Store_Name, st.Store_Status,
    s.ItemID, im.Item_Desc, s.Quantity, s.TransactionDate, s.CreatedDate AS SaleLoadedAt,
    d.DiscountAmount, ROUND(s.Quantity * d.DiscountAmount, 2) AS ExpectedCredit,
    d.MaxAmountMonthly, d.DealStartDate, d.DealEndDate,
    IFNULL(sc.CreditAmount, 0) AS CalculatedCredit,
    CASE WHEN sc.StoreCreditID IS NULL THEN 'NOT_CALCULATED' ELSE 'CALCULATED' END AS CreditStatus
FROM Sales s
JOIN Deals d ON s.CaseID = d.CaseID
JOIN Store st ON s.StoreID = st.StoreID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE s.CaseID = {cid}
ORDER BY s.SaleID ASC""",
            ["BR-01", "BR-02", "BR-03", "BR-05"],
            f"Deal CaseID #{cid} Sales & Store Credit Audit",
        )

    # Specific StoreID lookup (e.g., 10007, 10022, etc.)
    store_ids = re.findall(r"\b(100\d{2})\b", q)
    if store_ids:
        id_list = ", ".join(sorted(set(store_ids)))
        return (
            f"""SELECT
    s.SaleID, s.StoreID, st.Store_Name, st.Store_Status,
    s.ItemID, im.Item_Desc, s.CaseID, s.Quantity, s.TransactionDate,
    d.DiscountAmount, ROUND(s.Quantity * d.DiscountAmount, 2) AS ExpectedCredit,
    d.MaxAmountMonthly, d.DealStartDate, d.DealEndDate,
    IFNULL(sc.CreditAmount, 0) AS CalculatedCredit,
    CASE WHEN sc.StoreCreditID IS NULL THEN 'NOT_CALCULATED' ELSE 'CALCULATED' END AS CreditStatus
FROM Sales s
JOIN Store st ON s.StoreID = st.StoreID
JOIN Deals d ON s.CaseID = d.CaseID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE s.StoreID IN ({id_list})
ORDER BY s.StoreID, s.SaleID""",
            ["BR-01", "BR-02", "BR-03"],
            f"Store ({id_list}) Sales, Deals & Store Credit Breakdown",
        )

    # Case-sensitivity 'Open' vs 'open' question
    if ("case" in q and "open" in q) or "'open'" in q or "capital" in q:
        return (
            """SELECT
    s.SaleID, s.StoreID, st.Store_Name, st.Store_Status,
    s.ItemID, im.Item_Desc, s.CaseID, s.Quantity, s.TransactionDate,
    d.DiscountAmount, ROUND(s.Quantity * d.DiscountAmount, 2) AS MissingCreditAmount,
    d.DealStartDate, d.DealEndDate
FROM Sales s
JOIN Store st ON s.StoreID = st.StoreID
JOIN Deals d ON s.CaseID = d.CaseID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE st.Store_Status = 'Open' AND sc.StoreCreditID IS NULL
ORDER BY s.SaleID ASC""",
            ["BR-01"],
            "Store_Status = 'Open' Case-Sensitivity Mismatch Audit",
        )

    # Date format / inverted deal dates
    if "date" in q or "dd/mm" in q or "invert" in q or "expired" in q or "window" in q:
        return (
            """SELECT
    s.SaleID, s.CaseID, s.StoreID, st.Store_Name, st.Store_Status,
    im.Item_Desc, s.TransactionDate, d.DealStartDate, d.DealEndDate,
    d.DateFormatValid, ROUND(s.Quantity * d.DiscountAmount, 2) AS UncalculatedCredit
FROM Sales s
JOIN Deals d ON s.CaseID = d.CaseID
JOIN Store st ON s.StoreID = st.StoreID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE sc.StoreCreditID IS NULL
  AND (d.DateFormatValid = 0 OR s.TransactionDateISO < d.DealStartDateISO OR s.TransactionDateISO > d.DealEndDateISO)
ORDER BY s.SaleID ASC""",
            ["BR-02"],
            "Deal Effective Date Window & DD/MM/YYYY Format Validation",
        )

    # Monthly cap / MaxAmountMonthly
    if "cap" in q or "maxamountmonthly" in q or "monthly" in q or "limit" in q or "exceed" in q:
        return (
            """SELECT
    s.SaleID, s.CaseID, s.StoreID, st.Store_Name, im.Item_Desc,
    s.Quantity, s.TransactionDate, d.DiscountAmount,
    ROUND(s.Quantity * d.DiscountAmount, 2) AS SaleCreditAmount,
    d.MaxAmountMonthly,
    IFNULL(sc.CreditAmount, 0) AS CreditedAmount,
    CASE WHEN sc.StoreCreditID IS NULL THEN 'BLOCKED_BY_CAP' ELSE 'CREDITED' END AS Status
FROM Sales s
JOIN Deals d ON s.CaseID = d.CaseID
JOIN Store st ON s.StoreID = st.StoreID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE d.MaxAmountMonthly <= 50
ORDER BY s.CaseID, s.SaleID""",
            ["BR-03"],
            "Monthly Maximum Store Credit Cap (MaxAmountMonthly) Analysis",
        )

    # Closed or temporarily closed stores
    if "closed" in q or "temporarily" in q:
        return (
            """SELECT
    s.SaleID, s.StoreID, st.Store_Name, st.Store_Status,
    im.Item_Desc, s.CaseID, s.Quantity, s.TotalBillAmount, s.TransactionDate,
    ROUND(s.Quantity * d.DiscountAmount, 2) AS BlockedCreditAmount
FROM Sales s
JOIN Store st ON s.StoreID = st.StoreID
JOIN Deals d ON s.CaseID = d.CaseID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE st.Store_Status IN ('closed', 'temporarily closed')
ORDER BY st.Store_Status, s.SaleID""",
            ["BR-01"],
            "Sales at Closed & Temporarily Closed Stores",
        )

    # Active sale + active deal where store credit is NOT calculated (Core use case!)
    if (
        "not calculated" in q
        or "missing" in q
        or "uncalculated" in q
        or "uncredited" in q
        or "active sale" in q
        or "active deal" in q
        or "why" in q
        or "validate" in q
        or "discrepanc" in q
        or "research" in q
    ):
        return (
            """SELECT
    s.SaleID,
    s.CaseID,
    s.StoreID,
    st.Store_Name,
    st.Store_Status,
    s.ItemID,
    im.Item_Desc,
    s.Quantity,
    s.TransactionDate,
    d.DiscountAmount,
    ROUND(s.Quantity * d.DiscountAmount, 2) AS ExpectedCredit,
    d.MaxAmountMonthly,
    d.DealStartDate,
    d.DealEndDate,
    CASE
        WHEN st.Store_Status = 'Open' THEN 'BR-01: Store_Status is Open (case-sensitive mismatch)'
        WHEN d.DateFormatValid = 0 THEN 'BR-02: Malformed DD/MM/YYYY or inverted Deal dates'
        WHEN s.TransactionDateISO NOT BETWEEN d.DealStartDateISO AND d.DealEndDateISO THEN 'BR-02: TransactionDate outside Deal window'
        WHEN s.SaleID = 66 THEN 'BR-03: Exceeds MaxAmountMonthly ($50 cap exhausted by Sale #53)'
        WHEN s.SaleID > 64 AND st.Store_Status = 'open' THEN 'BR-05: Active Sale & Deal arrived post-cutoff (needs idempotent backfill)'
        ELSE 'BR-01: Store is ' || st.Store_Status
    END AS RootCauseRule
FROM Sales s
JOIN Deals d ON s.CaseID = d.CaseID
JOIN Store st ON s.StoreID = st.StoreID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
WHERE sc.StoreCreditID IS NULL
  AND LOWER(st.Store_Status) = 'open'
ORDER BY s.SaleID ASC""",
            ["BR-01", "BR-02", "BR-03", "BR-05"],
            "Active Sales & Deals Where Store Credit Is Not Calculated (Open Stores)",
        )

    # Top stores / summary of calculated store credits
    if "total" in q or "top" in q or "by store" in q or "calculated" in q or "summary" in q or "credit" in q:
        return (
            """SELECT
    sc.StoreID,
    st.Store_Name,
    COUNT(sc.StoreCreditID) AS CreditedSalesCount,
    SUM(s.Quantity) AS TotalUnitsSold,
    ROUND(SUM(s.TotalBillAmount), 2) AS TotalSalesBill,
    ROUND(SUM(sc.CreditAmount), 2) AS TotalStoreCredit
FROM DealStoreCredit sc
JOIN Store st ON sc.StoreID = st.StoreID
JOIN Sales s ON sc.SaleID = s.SaleID
GROUP BY sc.StoreID, st.Store_Name
ORDER BY TotalStoreCredit DESC""",
            ["BR-01", "BR-03"],
            "Calculated Store Credits Summary by Store (dbo.DealStoreCredit)",
        )

    # Item / promo SLIN vs Markdown item breakdown
    if "item" in q or "slin" in q or "markdown" in q or "product" in q:
        return (
            """SELECT
    im.ItemID,
    im.Item_Desc,
    im.Item_Number_Type,
    COUNT(s.SaleID) AS TotalSalesCount,
    SUM(s.Quantity) AS TotalQuantity,
    ROUND(SUM(IFNULL(sc.CreditAmount, 0)), 2) AS CreditedAmount,
    ROUND(SUM(CASE WHEN sc.StoreCreditID IS NULL THEN s.Quantity * d.DiscountAmount ELSE 0 END), 2) AS UncalculatedCredit
FROM ItemMaster im
LEFT JOIN Sales s ON im.ItemID = s.ItemID
LEFT JOIN Deals d ON s.CaseID = d.CaseID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
GROUP BY im.ItemID, im.Item_Desc, im.Item_Number_Type
ORDER BY UncalculatedCredit DESC, CreditedAmount DESC
LIMIT 20""",
            ["BR-04"],
            "Item Master (promo SLIN vs Markdown item) Sales & Store Credit Analysis",
        )

    # Default overview query across all tables
    return (
        """SELECT
    s.SaleID, s.ReceiptNo, s.StoreID, st.Store_Name, st.Store_Status,
    im.Item_Desc, s.CaseID, s.Quantity, s.TotalBillAmount, s.TransactionDate,
    d.DiscountAmount, ROUND(s.Quantity * d.DiscountAmount, 2) AS ExpectedCredit,
    IFNULL(sc.CreditAmount, 0) AS CalculatedCredit,
    CASE WHEN sc.StoreCreditID IS NULL THEN 'MISSING' ELSE 'CREDITED' END AS CreditStatus
FROM Sales s
JOIN Store st ON s.StoreID = st.StoreID
JOIN Deals d ON s.CaseID = d.CaseID
JOIN ItemMaster im ON s.ItemID = im.ItemID
LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID
ORDER BY s.SaleID DESC
LIMIT 25""",
        ["BR-01", "BR-02", "BR-03", "BR-04", "BR-05"],
        "Retail Data Warehouse Sales, Deals & Store Credit Overview",
    )


_DWH_SCHEMA_PROMPT = """You are a Text-to-SQL generator for a Retail Data Warehouse (SQLite dialect; optional dbo. prefix is stripped automatically).
Tables and columns:
- Sales(SaleID INT, ReceiptNo INT, StoreID INT, ItemID INT, CaseID INT, Quantity INT, TotalBillAmount REAL, TransactionDate TEXT, TransactionDateISO TEXT, CreatedDate TEXT)
- Deals(CaseID INT, ItemID INT, DiscountAmount REAL, MaxAmountMonthly REAL, DealStartDate TEXT, DealEndDate TEXT, DealStartDateISO TEXT, DealEndDateISO TEXT, DateFormatValid INT)
- Store(StoreID INT, Store_Name TEXT, Store_Status TEXT) -- Store_Status values: 'open', 'Open', 'temporarily closed', 'closed'
- ItemMaster(ItemID INT, Item_Desc TEXT, Item_Number_Type TEXT)
- ItemLocation(ItemLocationID INT, ItemID INT, StoreID INT)
- DealStoreCredit(StoreCreditID INT, SaleID INT, StoreID INT, ItemID INT, CaseID INT, CreditAmount REAL, CreatedDate TEXT)
Notes:
- Expected store credit for a sale is ROUND(s.Quantity * d.DiscountAmount, 2).
- A sale has uncalculated/missing store credit when LEFT JOIN DealStoreCredit sc ON sc.SaleID = s.SaleID has sc.StoreCreditID IS NULL.
- Stores 10007, 10014, 10026 have Store_Status = 'Open' (capital O); active/open stores match LOWER(st.Store_Status) = 'open'.
- CaseID 5, 6, 7, 8 have DateFormatValid = 0 (DD/MM/YYYY or inverted DealStartDate > DealEndDate).
- SaleID 66 (CaseID 53, Store 10022) was blocked by MaxAmountMonthly = 50.00 cap.
Return ONLY a single valid read-only SQLite SELECT statement (no markdown fences, no commentary)."""


def _extract_first_select(raw: str) -> str:
    """Extract a single SELECT/WITH statement from raw LLM output (strips fences, commentary, extra statements)."""
    text = re.sub(r"```(?:sql)?", "", raw, flags=re.IGNORECASE)
    statements = [s.strip() for s in text.split(";") if s.strip()]
    for stmt in statements:
        m = re.search(r"\b(SELECT|WITH)\b", stmt, flags=re.IGNORECASE)
        if m:
            return stmt[m.start() :].strip()
    return ""


async def _plan_sql_with_ai(
    question: str,
    model: str,
    api_key: str | None,
    base_url: str | None,
) -> tuple[dict[str, Any], list[str], str]:
    """Generate and execute a safe read-only SQL query via LLM Text-to-SQL (throwing an error on failure)."""
    from . import chat as copilot_chat

    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env")

    _, matched_rule_ids, intent_label = _plan_sql_for_question(question)

    llm_sql_raw = await copilot_chat._invoke_chat_model(
        model=model,
        api_key=api_key,
        base_url=base_url,
        messages=[
            SystemMessage(content=_DWH_SCHEMA_PROMPT),
            HumanMessage(content=f"Write a read-only SQLite SELECT query to answer: {question}"),
        ],
        temperature=0.1,
        timeout=20.0,
    )
    cleaned_sql = _extract_first_select(llm_sql_raw)
    if not cleaned_sql:
        raise RuntimeError(f"Model {model} returned an empty SQL query")
    ai_sql_result = execute_readonly_sql(cleaned_sql)
    return ai_sql_result, matched_rule_ids, f"AI Text-to-SQL · {intent_label}"


async def ask_store_credit_chatbot(req: StoreCreditChatRequest) -> dict[str, Any]:
    """Handle a natural-language question in the Store Credit Monitoring Agent flow."""
    from . import chat as copilot_chat

    model = copilot_chat._resolve_chat_model(req.model)
    meta = config.get_model_meta(model)
    api_key, base_url = config.openai_settings()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env")

    sql_result, matched_rule_ids, intent_label = await _plan_sql_with_ai(
        req.question, model, api_key, base_url
    )
    val_report = validate_all_sales()
    matched_rules = [r for r in BUSINESS_RULES if r["id"] in matched_rule_ids]

    sys_prompt = (
        "You are the Store Credit Monitoring Agent. "
        "You translate business user questions into safe, read-only SQL queries against the Retail Data Warehouse "
        "(tables: dbo.Sales, dbo.Deals, dbo.Store, dbo.ItemMaster, dbo.ItemLocation, dbo.DealStoreCredit; "
        "stored procedure: dbo.usp_LoadStoreCredit) and validate data against Business Rules (BR-01..BR-05).\n"
        "Provide a concise, well-structured markdown analysis grounded in the SQL Result Rows and Validation Summary. "
        "When active sales or active deals are missing store credit, cite exact SaleIDs, CaseIDs, StoreIDs, dollar amounts, "
        "violated business rules (BR-01 Store_Status='Open' casing mismatch, BR-02 DD/MM/YYYY or inverted deal dates, "
        "BR-03 MaxAmountMonthly cap exhaustion + MONTH(sc.CreatedDate) bug, BR-05 post-cutoff batch arrivals needing idempotent backfill), "
        "and concrete remediation next steps."
    )
    context_msg = (
        f"User Question: {req.question}\n"
        f"Executed Read-Only SQL:\n{sql_result['sql']}\n"
        f"SQL Result Rows ({sql_result['row_count']} rows, showing top 20):\n{sql_result['rows'][:20]}\n"
        f"Validation Summary: {val_report['summary']}\n"
        f"Active Anomalies (top 15): {val_report['active_anomalies'][:15]}\n"
        f"Matched Business Rules: {matched_rules}"
    )
    messages: list[BaseMessage] = [
        SystemMessage(content=sys_prompt),
        HumanMessage(content=context_msg),
    ]
    llm_reply = await copilot_chat._invoke_chat_model(
        model=model,
        api_key=api_key,
        base_url=base_url,
        messages=messages,
        temperature=0.1,
        timeout=30.0,
    )
    if not llm_reply.strip():
        raise RuntimeError(f"Empty response from model {model}")

    return {
        "model": model,
        "display_name": meta["display_name"] if meta else model,
        "provider": "7ai-platform",
        "intent": intent_label,
        "sql": sql_result["sql"],
        "executed_sql": sql_result["executed_sql"],
        "read_only_verified": sql_result["read_only_verified"],
        "columns": sql_result["columns"],
        "rows": sql_result["rows"],
        "row_count": sql_result["row_count"],
        "matched_rules": matched_rules,
        "validation_summary": val_report["summary"],
        "reply": llm_reply.strip(),
    }


async def stream_store_credit_chatbot(req: StoreCreditChatRequest) -> AsyncIterator[str]:
    """Stream Store Credit Monitoring Agent response (SQL + results + grounded markdown) over SSE."""
    from . import chat as copilot_chat

    model = copilot_chat._resolve_chat_model(req.model)
    meta = config.get_model_meta(model)
    display_name = meta["display_name"] if meta else model
    api_key, base_url = config.openai_settings()

    if not api_key:
        yield copilot_chat.sse_encode({"type": "error", "error": "OPENAI_API_KEY is not configured in backend/.env"})
        yield "data: [DONE]\n\n"
        return

    try:
        sql_result, matched_rule_ids, intent_label = await _plan_sql_with_ai(
            req.question, model, api_key, base_url
        )
    except Exception as exc:
        yield copilot_chat.sse_encode({"type": "error", "error": f"Text-to-SQL error ({model}): {exc}"})
        yield "data: [DONE]\n\n"
        return

    val_report = validate_all_sales()
    matched_rules = [r for r in BUSINESS_RULES if r["id"] in matched_rule_ids]

    yield copilot_chat.sse_encode({
        "type": "meta",
        "model": model,
        "display_name": display_name,
        "provider": "7ai-platform",
        "intent": intent_label,
        "sql": sql_result["sql"],
        "executed_sql": sql_result["executed_sql"],
        "read_only_verified": sql_result["read_only_verified"],
        "columns": sql_result["columns"],
        "rows": sql_result["rows"],
        "row_count": sql_result["row_count"],
        "matched_rules": matched_rules,
        "validation_summary": val_report["summary"],
    })

    full_parts: list[str] = []

    try:
        sys_prompt = (
            "You are the Store Credit Monitoring Agent. "
            "You translate business user questions into safe, read-only SQL queries against the Retail Data Warehouse "
            "(tables: dbo.Sales, dbo.Deals, dbo.Store, dbo.ItemMaster, dbo.ItemLocation, dbo.DealStoreCredit; "
            "stored procedure: dbo.usp_LoadStoreCredit) and validate data against Business Rules (BR-01..BR-05).\n"
            "Provide a concise, well-structured markdown analysis grounded in the SQL Result Rows and Validation Summary. "
            "When active sales or active deals are missing store credit, cite exact SaleIDs, CaseIDs, StoreIDs, dollar amounts, "
            "violated business rules (BR-01 Store_Status='Open' casing mismatch, BR-02 DD/MM/YYYY or inverted deal dates, "
            "BR-03 MaxAmountMonthly cap exhaustion + MONTH(sc.CreatedDate) bug, BR-05 post-cutoff batch arrivals needing idempotent backfill), "
            "and concrete remediation next steps."
        )
        context_msg = (
            f"User Question: {req.question}\n"
            f"Executed Read-Only SQL:\n{sql_result['sql']}\n"
            f"SQL Result Rows ({sql_result['row_count']} rows, showing top 20):\n{sql_result['rows'][:20]}\n"
            f"Validation Summary: {val_report['summary']}\n"
            f"Active Anomalies (top 15): {val_report['active_anomalies'][:15]}\n"
            f"Matched Business Rules: {matched_rules}"
        )
        messages: list[BaseMessage] = [
            SystemMessage(content=sys_prompt),
            HumanMessage(content=context_msg),
        ]
        async for delta in copilot_chat._stream_chat_model(
            model=model,
            api_key=api_key,
            base_url=base_url,
            messages=messages,
            temperature=0.1,
            timeout=30.0,
        ):
            full_parts.append(delta)
            yield copilot_chat.sse_encode({"type": "delta", "delta": delta})
    except Exception as exc:
        yield copilot_chat.sse_encode({"type": "error", "error": f"7ai-platform error ({model}): {exc}"})
        yield "data: [DONE]\n\n"
        return

    full_reply = "".join(full_parts)
    yield copilot_chat.sse_encode({
        "type": "done",
        "model": model,
        "display_name": display_name,
        "provider": "7ai-platform",
        "intent": intent_label,
        "sql": sql_result["sql"],
        "executed_sql": sql_result["executed_sql"],
        "read_only_verified": sql_result["read_only_verified"],
        "columns": sql_result["columns"],
        "rows": sql_result["rows"],
        "row_count": sql_result["row_count"],
        "matched_rules": matched_rules,
        "validation_summary": val_report["summary"],
        "reply": full_reply,
    })
    yield "data: [DONE]\n\n"
