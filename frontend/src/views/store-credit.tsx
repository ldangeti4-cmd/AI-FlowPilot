import {
  Check,
  Loader2,
  MessageSquare,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { STORE_CREDIT_SAMPLE_QUESTIONS, openFloatingChat } from "../components/floating-chat"
import { api } from "../lib/api"
import {
  type StoreCreditOverview,
  type StoreCreditSQLResult,
  type StoreCreditSaleValidation,
  type StoreCreditTablePreview,
} from "../lib/types"

type SubTab = "chat-validate" | "warehouse" | "architecture"
type ValidationFilter =
  | "active_missing"
  | "all_missing"
  | "open_case"
  | "date_window"
  | "cap_batch"
  | "credited"

const DWH_TABLES = [
  { id: "Sales", label: "dbo.Sales (73)" },
  { id: "Deals", label: "dbo.Deals (64)" },
  { id: "DealStoreCredit", label: "dbo.DealStoreCredit" },
  { id: "Store", label: "dbo.Store (32)" },
  { id: "ItemMaster", label: "dbo.ItemMaster (32)" },
  { id: "ItemLocation", label: "dbo.ItemLocation (64)" },
]

export function StoreCreditView({ onOpenAgent }: { onOpenAgent?: () => void }) {
  const [subTab, setSubTab] = useState<SubTab>("chat-validate")
  const [overview, setOverview] = useState<StoreCreditOverview | null>(null)
  const [valFilter, setValFilter] = useState<ValidationFilter>("active_missing")
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(66)
  const [search, setSearch] = useState("")

  // Research dispatch / remediation state
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [bannerMsg, setBannerMsg] = useState<{
    title: string
    detail: string
    remediated?: boolean
  } | null>(null)

  // Data warehouse tab state
  const [activeTable, setActiveTable] = useState("Sales")
  const [tablePreview, setTablePreview] = useState<StoreCreditTablePreview | null>(null)
  const [customSql, setCustomSql] = useState(
    "SELECT s.SaleID, s.StoreID, st.Store_Name, st.Store_Status, im.Item_Desc, s.CaseID, s.Quantity, d.DiscountAmount, ROUND(s.Quantity * d.DiscountAmount, 2) AS ExpectedCredit, IFNULL(sc.CreditAmount, 0) AS CalculatedCredit\nFROM dbo.Sales s\nJOIN dbo.Store st ON s.StoreID = st.StoreID\nJOIN dbo.Deals d ON s.CaseID = d.CaseID\nJOIN dbo.ItemMaster im ON s.ItemID = im.ItemID\nLEFT JOIN dbo.DealStoreCredit sc ON sc.SaleID = s.SaleID\nWHERE sc.StoreCreditID IS NULL AND LOWER(st.Store_Status) = 'open'\nORDER BY s.SaleID ASC"
  )
  const [customSqlResult, setCustomSqlResult] = useState<StoreCreditSQLResult | null>(null)
  const [customSqlError, setCustomSqlError] = useState<string | null>(null)
  const [sqlBusy, setSqlBusy] = useState(false)

  const loadOverview = () => {
    api
      .storeCreditOverview()
      .then(setOverview)
      .catch(() => {})
  }

  useEffect(() => {
    loadOverview()
  }, [])

  useEffect(() => {
    if (subTab === "warehouse") {
      api
        .storeCreditTable(activeTable, 100)
        .then(setTablePreview)
        .catch(() => {})
    }
  }, [subTab, activeTable])

  const askQuestion = (qText?: string) => {
    openFloatingChat({
      mode: "store-credit",
      prompt: qText,
    })
  }

  const handleDispatchResearch = async (
    sale: StoreCreditSaleValidation,
    remediate: boolean
  ) => {
    setActionBusy(`${sale.SaleID}:${remediate ? "remediate" : "send"}`)
    try {
      const res = await api.storeCreditDispatch(sale.SaleID, remediate)
      setOverview(res.validation)
      setBannerMsg({
        title: remediate
          ? `Remediated & Calculated $${sale.ExpectedCreditAmount.toFixed(2)} Store Credit for Sale #${sale.SaleID}`
          : `Research & Next Steps Dispatched for Sale #${sale.SaleID} (Case #${sale.CaseID})`,
        detail: remediate
          ? `Inserted $${sale.ExpectedCreditAmount.toFixed(2)} into dbo.DealStoreCredit for Store ${sale.StoreID} (${sale.Store_Name}) · ${sale.Item_Desc} and sent audit trail to ${res.dispatch.recipient}.`
          : `Sent root-cause research (${sale.ViolatedRules.join(", ")}) and ${sale.NextSteps.length} next step(s) to ${res.dispatch.recipient} and logged incident finding.`,
        remediated: remediate,
      })
    } catch (e) {
      setBannerMsg({
        title: "Action failed",
        detail: e instanceof Error ? e.message : "Request failed",
      })
    } finally {
      setActionBusy(null)
    }
  }

  const handleResetDemo = async () => {
    setActionBusy("reset")
    try {
      const fresh = await api.storeCreditReset()
      setOverview(fresh)
      setBannerMsg({
        title: "Retail Data Warehouse Reset",
        detail: "Restored initial CSV dataset (73 Sales, 64 Deals, 37 Credited, 36 Uncalculated).",
      })
    } finally {
      setActionBusy(null)
    }
  }

  const runCustomReadonlySql = async () => {
    if (!customSql.trim() || sqlBusy) return
    setSqlBusy(true)
    setCustomSqlError(null)
    try {
      const res = await api.storeCreditSQL(customSql)
      setCustomSqlResult(res)
    } catch (e) {
      setCustomSqlError(e instanceof Error ? e.message : "SQL validation failed")
      setCustomSqlResult(null)
    } finally {
      setSqlBusy(false)
    }
  }

  const filteredRecords = useMemo(() => {
    if (!overview) return []
    let base: StoreCreditSaleValidation[] = []
    if (valFilter === "active_missing") {
      base = overview.active_anomalies
    } else if (valFilter === "all_missing") {
      base = overview.uncredited_sales
    } else if (valFilter === "open_case") {
      base = overview.uncredited_sales.filter((r) => r.Store_Status === "Open")
    } else if (valFilter === "date_window") {
      base = overview.uncredited_sales.filter((r) => r.ViolatedRules.includes("BR-02"))
    } else if (valFilter === "cap_batch") {
      base = overview.uncredited_sales.filter(
        (r) => r.ViolatedRules.includes("BR-03") || r.ViolatedRules.includes("BR-05")
      )
    } else {
      base = overview.credited_sales
    }

    const q = search.trim().toLowerCase()
    if (!q) return base
    return base.filter((r) => {
      const hay = `${r.SaleID} ${r.CaseID} ${r.StoreID} ${r.Store_Name} ${r.Store_Status} ${r.ItemID} ${r.Item_Desc} ${r.Category} ${r.ViolatedRules.join(" ")}`.toLowerCase()
      return hay.includes(q)
    })
  }, [overview, valFilter, search])

  const selectedRecord = useMemo(() => {
    if (!filteredRecords.length) return null
    return (
      filteredRecords.find((r) => r.SaleID === selectedSaleId) ?? filteredRecords[0]
    )
  }, [filteredRecords, selectedSaleId])

  const summary = overview?.summary

  return (
    <div>
      <header className="ops-topbar">
        <div className="ops-title-wrap">
          <h1>Store Credit Monitoring Agent</h1>
          <div className="ops-subtitle">
            Ask plain-English questions about store credits, sales, and deals · Safe read-only SQL +
            automated rule validation &amp; missing-credit research.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab("chat-validate")}
            className={subTab === "chat-validate" ? "ops-primary-btn" : "ops-secondary-btn"}
          >
            <Sparkles size={12} />
            Monitoring Agent &amp; Rule Validator
          </button>
          <button
            type="button"
            onClick={() => setSubTab("architecture")}
            className={subTab === "architecture" ? "ops-primary-btn" : "ops-secondary-btn"}
          >
            <ShieldCheck size={12} />
            RAG Architecture &amp; Rules
          </button>
        </div>
      </header>

      {bannerMsg && (
        <div className="ops-panel mb-4 flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
          <div className="min-w-0">
            <b>{bannerMsg.title}</b> —{" "}
            <span className="text-muted-foreground">{bannerMsg.detail}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenAgent && (
              <button type="button" onClick={onOpenAgent} className="ops-primary-btn">
                View Incident Queue →
              </button>
            )}
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="ops-secondary-btn"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 3 KPIs */}
      <section className="ops-kpis" aria-label="Store credit metrics">
        <div className="ops-kpi">
          <div className="ops-kpi-top">
            Active Sale + Active Deal Missing Credit
            <button
              type="button"
              className="ops-info"
              aria-label="About active sale & deal missing credits"
              data-tip="Sales at open stores with active deal windows where store credit was not calculated due to Store_Status='Open' casing, MaxAmountMonthly cap, malformed DD/MM/YYYY deal dates, or post-cutoff batch arrival."
            >
              i
            </button>
          </div>
          <div className="ops-kpi-value">
            {summary?.active_sale_active_deal_missing_count ?? 13}
            <span className="ops-kpi-note">
              ${(summary?.active_sale_active_deal_missing_amount ?? 71.5).toFixed(2)} requires research
              &amp; action
            </span>
          </div>
        </div>

        <div className="ops-kpi">
          <div className="ops-kpi-top">
            Total Uncalculated Sales
            <button
              type="button"
              className="ops-info"
              aria-label="About uncalculated sales"
              data-tip="Out of 73 total sales in dbo.Sales, these rows have no corresponding credit in dbo.DealStoreCredit after running usp_LoadStoreCredit."
            >
              i
            </button>
          </div>
          <div className="ops-kpi-value">
            {summary?.uncredited_sales_count ?? 36}
            <span style={{ fontSize: 16, color: "var(--artifact-text-secondary)" }}>
              {" "}
              / {summary?.total_sales ?? 73}
            </span>
            <span className="ops-kpi-note">
              ${(summary?.uncredited_amount_total ?? 222.0).toFixed(2)} uncredited
            </span>
          </div>
        </div>

        <div className="ops-kpi">
          <div className="ops-kpi-top">
            Calculated Store Credits (dbo.DealStoreCredit)
            <button
              type="button"
              className="ops-info"
              aria-label="About calculated store credits"
              data-tip="Sales that satisfied all usp_LoadStoreCredit join and WHERE conditions and have store credit rows recorded in dbo.DealStoreCredit."
            >
              i
            </button>
          </div>
          <div className="ops-kpi-value">
            {summary?.credited_sales_count ?? 37}
            <span className="ops-kpi-note">
              ${(summary?.credited_amount_total ?? 274.5).toFixed(2)} credited · 64 deals · 32 stores
            </span>
          </div>
        </div>
      </section>

      {subTab === "chat-validate" && (
        <>
          {/* Quick-Ask & DWH Controls Bar (launches Floating Bottom-Right SSE Chat) */}
          <section className="ops-panel mb-4">
            <div className="ops-panel-head flex-wrap">
              <div className="flex flex-wrap items-center gap-2">
                <h2>Store Credit Monitoring Agent (Text-to-SQL · SSE Streamed)</h2>
                <span className="ops-pill ops-state-monitoring">
                  <ShieldCheck size={11} />
                  Read-Only SQL Guardrail Active
                </span>
                <span className="ops-tech">
                  Tables: Sales · Deals · Store · ItemMaster · ItemLocation · DealStoreCredit
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetDemo}
                  disabled={actionBusy === "reset"}
                  className="ops-secondary-btn !py-1 !px-2.5"
                  title="Reset Retail DWH to initial seeded CSV state"
                >
                  <RotateCcw size={12} />
                  Reset DWH Data
                </button>
                <button
                  type="button"
                  onClick={() => openFloatingChat({ mode: "store-credit" })}
                  className="ops-primary-btn !py-1 !px-2.5"
                >
                  <MessageSquare size={12} />
                  Open Floating SQL Chat
                </button>
              </div>
            </div>

            <div className="px-4 py-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground mr-1">
                Quick-stream in floating AI chat:
              </span>
              {STORE_CREDIT_SAMPLE_QUESTIONS.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => askQuestion(sq)}
                  className="ops-secondary-btn !py-1 !px-2 text-[11px]"
                >
                  <Sparkles size={10} className="text-primary" />
                  {sq}
                </button>
              ))}
            </div>
          </section>

          {/* Filter & Search Bar for Rule Validation Queue */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setValFilter("active_missing")}
                className={
                  valFilter === "active_missing" ? "ops-primary-btn" : "ops-secondary-btn"
                }
              >
                Active Sale &amp; Deal Missing ({overview?.active_anomalies.length ?? 13})
              </button>
              <button
                type="button"
                onClick={() => setValFilter("all_missing")}
                className={valFilter === "all_missing" ? "ops-primary-btn" : "ops-secondary-btn"}
              >
                All Missing Credits ({overview?.uncredited_sales.length ?? 36})
              </button>
              <button
                type="button"
                onClick={() => setValFilter("cap_batch")}
                className={valFilter === "cap_batch" ? "ops-primary-btn" : "ops-secondary-btn"}
              >
                Monthly Cap &amp; Post-Cutoff Batch (6)
              </button>
              <button
                type="button"
                onClick={() => setValFilter("open_case")}
                className={valFilter === "open_case" ? "ops-primary-btn" : "ops-secondary-btn"}
              >
                Store &apos;Open&apos; Casing (7)
              </button>
              <button
                type="button"
                onClick={() => setValFilter("date_window")}
                className={valFilter === "date_window" ? "ops-primary-btn" : "ops-secondary-btn"}
              >
                Deal Date / Window Rules (9)
              </button>
              <button
                type="button"
                onClick={() => setValFilter("credited")}
                className={valFilter === "credited" ? "ops-primary-btn" : "ops-secondary-btn"}
              >
                Calculated Credits ({overview?.credited_sales.length ?? 37})
              </button>
            </div>

            <div className="ops-search-wrap min-w-[230px]">
              <span className="ops-search-icon">⌕</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by SaleID, Store, Item, Rule…"
                className="ops-control !h-8 !text-xs"
              />
            </div>
          </div>

          {/* Master-Detail Validation & Research Grid */}
          <div className="ops-content-grid">
            <section className="ops-panel">
              <div className="ops-panel-head">
                <h2>
                  Store Credit Rule Validation &amp; Missing Credit Queue
                </h2>
                <small>{filteredRecords.length} sales</small>
              </div>
              <div className="ops-table-scroll max-h-[560px]">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Sale / Deal Case</th>
                      <th>Store &amp; Status</th>
                      <th>Item &amp; Qty</th>
                      <th>Expected Credit</th>
                      <th>Validation / Rule</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.map((rec) => {
                      const isSelected = selectedRecord?.SaleID === rec.SaleID
                      const isMissing = rec.ValidationStatus === "MISSING_CREDIT"
                      return (
                        <tr
                          key={rec.SaleID}
                          onClick={() => setSelectedSaleId(rec.SaleID)}
                          className={isSelected ? "selected" : ""}
                        >
                          <td>
                            <div className="ops-service">
                              Sale #{rec.SaleID} · Case #{rec.CaseID}
                            </div>
                            <div className="ops-subtext">
                              Receipt #{rec.ReceiptNo} · Tx {rec.TransactionDate}
                            </div>
                          </td>
                          <td>
                            <div className="ops-app-name">
                              {rec.StoreID} · {rec.Store_Name}
                            </div>
                            <div className="ops-subtext">
                              Store_Status: <code className="font-mono">{rec.Store_Status}</code>
                            </div>
                          </td>
                          <td>
                            <div className="ops-app-name">{rec.Item_Desc}</div>
                            <div className="ops-subtext">
                              Item {rec.ItemID} ({rec.Item_Number_Type}) · Qty {rec.Quantity}
                            </div>
                          </td>
                          <td>
                            <div className="ops-service font-mono">
                              ${rec.ExpectedCreditAmount.toFixed(2)}
                            </div>
                            <div className="ops-subtext">
                              {isMissing
                                ? "Actual: $0.00 (Not calculated)"
                                : `Credited: $${(rec.CalculatedCreditAmount ?? 0).toFixed(2)}`}
                            </div>
                          </td>
                          <td>
                            {isMissing ? (
                              <div className="flex flex-col items-start gap-1">
                                <span
                                  className={`ops-pill ${
                                    rec.Severity === "high"
                                      ? "ops-sev-critical"
                                      : "ops-sev-high"
                                  }`}
                                >
                                  {rec.ViolatedRules.join(", ")} · Missing Credit
                                </span>
                                <span className="text-[10px] text-muted-foreground truncate max-w-[190px]">
                                  {rec.Category}
                                </span>
                              </div>
                            ) : (
                              <span className="ops-pill ops-state-monitoring">
                                Calculated · #{rec.StoreCreditID}
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Right: Agent Deep-Dive Research & Next Steps Inspector */}
            <aside className="ops-panel ops-detail">
              {!selectedRecord ? (
                <div>
                  <h3>Select a sale record</h3>
                  <p className="ops-detail-meta">
                    Select any row to inspect the Agent&apos;s rule validation, root-cause research,
                    and actionable next steps.
                  </p>
                </div>
              ) : (
                <div>
                  <div className="ops-detail-top">
                    <div>
                      <div className="ops-eyebrow">
                        SALE #{selectedRecord.SaleID} · DEAL CASE #{selectedRecord.CaseID} ·{" "}
                        {selectedRecord.ViolatedRules.length
                          ? selectedRecord.ViolatedRules.join(", ")
                          : "RECONCILED"}
                      </div>
                      <h3>
                        {selectedRecord.Store_Name} ({selectedRecord.StoreID}) —{" "}
                        {selectedRecord.Item_Desc}
                      </h3>
                      <div className="ops-detail-meta">
                        Receipt #{selectedRecord.ReceiptNo} · Tx {selectedRecord.TransactionDate} ·
                        Loaded {selectedRecord.SaleCreatedDate}
                      </div>
                    </div>
                    <span
                      className={`ops-pill ${
                        selectedRecord.ValidationStatus === "MISSING_CREDIT"
                          ? "ops-sev-critical"
                          : "ops-state-monitoring"
                      }`}
                    >
                      {selectedRecord.ValidationStatus === "MISSING_CREDIT"
                        ? `$${selectedRecord.ExpectedCreditAmount.toFixed(2)} Uncalculated`
                        : `$${(selectedRecord.CalculatedCreditAmount ?? 0).toFixed(2)} Credited`}
                    </span>
                  </div>

                  <hr className="ops-rule" />

                  <section className="ops-detail-section">
                    <h4>Agent root-cause research</h4>
                    <div className="ops-action-box">
                      <div className="ops-action-title">{selectedRecord.Category}</div>
                      <p className="ops-action-desc mt-1">{selectedRecord.ResearchSummary}</p>
                    </div>
                  </section>

                  <section className="ops-detail-section">
                    <h4>Relational facts · Retail DWH</h4>
                    <div className="ops-evidence">
                      <div className="ops-evidence-row">
                        <span>Store ID / Status</span>
                        <span>
                          {selectedRecord.StoreID} · &apos;{selectedRecord.Store_Status}&apos;
                        </span>
                      </div>
                      <div className="ops-evidence-row">
                        <span>Item / Type</span>
                        <span>
                          {selectedRecord.ItemID} ({selectedRecord.Item_Number_Type})
                        </span>
                      </div>
                      <div className="ops-evidence-row">
                        <span>Sale Qty × Deal Discount</span>
                        <span>
                          {selectedRecord.Quantity} × ${selectedRecord.DiscountAmount.toFixed(2)} = $
                          {selectedRecord.ExpectedCreditAmount.toFixed(2)}
                        </span>
                      </div>
                      <div className="ops-evidence-row">
                        <span>Deal Effective Window</span>
                        <span>
                          {selectedRecord.DealStartDate} → {selectedRecord.DealEndDate}
                        </span>
                      </div>
                      <div className="ops-evidence-row">
                        <span>MaxAmountMonthly Cap</span>
                        <span>
                          ${selectedRecord.CaseCreditedTotal.toFixed(2)} credited / $
                          {selectedRecord.MaxAmountMonthly.toFixed(2)} max
                        </span>
                      </div>
                      <div className="ops-evidence-row">
                        <span>ItemLocation Mapping</span>
                        <span>
                          {selectedRecord.ItemLocationID
                            ? `ItemLocationID #${selectedRecord.ItemLocationID}`
                            : "MISSING"}
                        </span>
                      </div>
                    </div>
                  </section>

                  <section className="ops-detail-section">
                    <h4>Recommended next steps</h4>
                    <ol className="flex flex-col gap-1.5 pl-4 text-xs list-decimal">
                      {selectedRecord.NextSteps.map((step, i) => (
                        <li key={i} className="leading-relaxed">
                          {step}
                        </li>
                      ))}
                    </ol>

                    {selectedRecord.RemediationSQL && (
                      <div className="mt-2.5">
                        <div className="ops-eyebrow mb-1">Suggested Remediation SQL</div>
                        <pre className="hrfna-scrollbar overflow-x-auto rounded-[5px] border bg-secondary/60 p-2 font-mono text-[10px]">
                          <code>{selectedRecord.RemediationSQL}</code>
                        </pre>
                      </div>
                    )}
                  </section>

                  {selectedRecord.ValidationStatus === "MISSING_CREDIT" && (
                    <section className="ops-detail-section">
                      <h4>Agent dispatch &amp; remediation actions</h4>
                      <div className="ops-action-box">
                        <div className="ops-approval-note !mt-0">
                          <span>⛨</span>
                          <span>
                            <b>Human confirmation gate.</b> Send research details &amp; next steps to
                            Retail Promotions &amp; Accounting Ops or approve immediate credit
                            calculation.
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => handleDispatchResearch(selectedRecord, false)}
                            className="ops-primary-btn"
                          >
                            {actionBusy === `${selectedRecord.SaleID}:send` ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Send size={11} />
                            )}
                            Send Details &amp; Next Steps
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => handleDispatchResearch(selectedRecord, true)}
                            className="ops-secondary-btn"
                          >
                            {actionBusy === `${selectedRecord.SaleID}:remediate` ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Check size={11} />
                            )}
                            Approve &amp; Calculate Credit ($
                            {selectedRecord.ExpectedCreditAmount.toFixed(2)})
                          </button>
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </aside>
          </div>
        </>
      )}

      {subTab === "warehouse" && (
        <div className="ops-content-grid">
          <section className="ops-panel">
            <div className="ops-panel-head flex-wrap">
              <h2>Retail Data Warehouse Tables (Seeded from CSVs)</h2>
              <div className="flex flex-wrap items-center gap-1.5">
                {DWH_TABLES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTable(t.id)}
                    className={
                      activeTable === t.id
                        ? "ops-primary-btn !py-1 !px-2.5"
                        : "ops-secondary-btn !py-1 !px-2.5"
                    }
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="ops-table-scroll max-h-[500px]">
              {tablePreview ? (
                <table className="ops-table !text-[11px]">
                  <thead>
                    <tr>
                      {tablePreview.columns.map((c) => (
                        <th key={c} className="!py-2 !px-2.5">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tablePreview.rows.map((row, idx) => (
                      <tr key={idx}>
                        {tablePreview.columns.map((c) => (
                          <td key={c} className="!py-1.5 !px-2.5 font-mono text-[10px]">
                            {String(row[c] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-6 text-xs text-muted-foreground">Loading table…</div>
              )}
            </div>
          </section>

          <aside className="ops-panel ops-detail">
            <section className="ops-detail-section">
              <h4>Interactive Read-Only SQL Runner</h4>
              <p className="ops-action-desc mb-2">
                Execute any read-only <code>SELECT</code> query against <code>dbo.Sales</code>,{" "}
                <code>dbo.Deals</code>, <code>dbo.Store</code>, <code>dbo.ItemMaster</code>,{" "}
                <code>dbo.ItemLocation</code>, and <code>dbo.DealStoreCredit</code>. Mutating queries
                (INSERT/UPDATE/DELETE/DROP) are blocked by the guardrail.
              </p>
              <textarea
                value={customSql}
                onChange={(e) => setCustomSql(e.target.value)}
                rows={7}
                className="ops-control w-full !h-auto py-2 font-mono text-[11px]"
              />
              <div className="mt-2 flex items-center justify-between">
                <span className="ops-pill ops-state-monitoring">PRAGMA query_only = ON</span>
                <button
                  type="button"
                  onClick={runCustomReadonlySql}
                  disabled={sqlBusy}
                  className="ops-primary-btn"
                >
                  {sqlBusy ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
                  Run Read-Only SQL
                </button>
              </div>
              {customSqlError && (
                <div className="mt-2 rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
                  {customSqlError}
                </div>
              )}
              {customSqlResult && (
                <div className="mt-3">
                  <div className="ops-eyebrow mb-1">
                    Result ({customSqlResult.row_count} rows)
                  </div>
                  <div className="hrfna-scrollbar max-h-48 overflow-auto rounded border">
                    <table className="ops-table !text-[10px]">
                      <thead>
                        <tr>
                          {customSqlResult.columns.map((c) => (
                            <th key={c} className="!py-1 !px-2">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {customSqlResult.rows.slice(0, 30).map((r, i) => (
                          <tr key={i}>
                            {customSqlResult.columns.map((c) => (
                              <td key={c} className="!py-1 !px-2 font-mono">
                                {String(r[c] ?? "")}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            <hr className="ops-rule" />

            <section className="ops-detail-section">
              <h4>Stored Procedure · usp_LoadStoreCredit.sql</h4>
              <pre className="hrfna-scrollbar max-h-72 overflow-auto rounded-[5px] border bg-secondary/50 p-2.5 font-mono text-[10px] leading-relaxed">
                {overview?.stored_procedure}
              </pre>
            </section>
          </aside>
        </div>
      )}

      {subTab === "architecture" && (
        <div className="flex flex-col gap-4">
          <section className="ops-panel">
            <div className="ops-panel-head">
              <h2>StoreCredit RAG Architecture (Offline Indexing &amp; Online Runtime Planes)</h2>
              <small>Grounded Text-to-SQL + Business Rule Retrieval</small>
            </div>
            <div className="p-4 flex flex-col gap-4">
              <div>
                <div className="ops-eyebrow mb-2">
                  OFFLINE / INDEXING PLANE — Load structured data and business-rule documents into
                  searchable representations
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {(overview?.architecture ?? [])
                    .filter((n) => n.plane.startsWith("OFFLINE"))
                    .map((n) => (
                      <div key={n.tag} className="ops-action-box">
                        <div className="flex items-center justify-between">
                          <span className="ops-eyebrow">{n.role}</span>
                          <span className="ops-pill ops-state-monitoring">{n.tag}</span>
                        </div>
                        <div className="ops-action-title mt-1">{n.title}</div>
                        <div className="text-xs font-medium text-foreground">{n.subtitle}</div>
                        <div className="ops-action-desc mt-1">{n.detail}</div>
                      </div>
                    ))}
                </div>
              </div>

              <div>
                <div className="ops-eyebrow mb-2">
                  ONLINE / RAG RUNTIME PLANE — Retrieve SQL facts and document context, then ground
                  model before generating the answer
                </div>
                <div className="grid gap-3 sm:grid-cols-5">
                  {(overview?.architecture ?? [])
                    .filter((n) => n.plane.startsWith("ONLINE"))
                    .map((n) => (
                      <div key={n.tag} className="ops-action-box">
                        <div className="flex items-center justify-between">
                          <span className="ops-eyebrow">{n.role}</span>
                          <span className="ops-pill ops-sev-medium">{n.tag}</span>
                        </div>
                        <div className="ops-action-title mt-1">{n.title}</div>
                        <div className="text-xs font-medium text-foreground">{n.subtitle}</div>
                        <div className="ops-action-desc mt-1">{n.detail}</div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </section>

          <section className="ops-panel">
            <div className="ops-panel-head">
              <h2>Indexed Business Validation Rules (Store Credit Validation Rules.docx)</h2>
              <small>{overview?.business_rules.length ?? 5} active validation rules</small>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {(overview?.business_rules ?? []).map((rule) => (
                <div key={rule.id} className="ops-action-box flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="ops-pill ops-sev-medium">{rule.id}</span>
                      <span className="ops-tech">{rule.table}</span>
                    </div>
                    <div className="ops-action-title mt-1.5">{rule.name}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{rule.source}</div>
                    <p className="ops-action-desc mt-1.5">{rule.description}</p>
                  </div>
                  <code className="block overflow-x-auto rounded border bg-background px-2 py-1 font-mono text-[10px]">
                    {rule.condition_sql}
                  </code>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
