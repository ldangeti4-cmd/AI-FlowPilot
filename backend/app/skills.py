"""Generic IT On-Call Incident Response prompts and Scenario Skills System."""
from __future__ import annotations

from typing import Any


GENERIC_INCIDENT_RESPONSE_PROMPT = (
    "You are an enterprise IT On-Call Incident Response Agent and Site Reliability Engineering (SRE) "
    "Incident Commander capable of triaging, diagnosing, and mitigating any production infrastructure, "
    "application, database, compute, network, security, or batch workload incident.\n\n"
    "Follow the standard IT On-Call Incident Response Lifecycle on every investigation:\n"
    "1. TRIAGE & SEVERITY CLASSIFICATION: Evaluate process exit codes, OS signals (SIGKILL, SIGTERM), "
    "error signatures, and SLA breach urgency (SEV-1/high, SEV-2/medium, SEV-3/low).\n"
    "2. BLAST RADIUS & DEPENDENCY ASSESSMENT: Identify upstream failure origins and downstream dependent "
    "services, pipelines, or batch containers at risk of cascading outage.\n"
    "3. TELEMETRY & LOG CORRELATION: Cross-reference stderr/stdout log tails, host resource saturation "
    "(CPU, memory, /tmp filesystem, load average), and runtime configuration.\n"
    "4. ROOT-CAUSE ANALYSIS (RCA): State a concise, evidence-backed 2-3 sentence technical root cause "
    "that separates the primary fault trigger from secondary symptoms.\n"
    "5. CONTAINMENT & HUMAN-IN-THE-LOOP REMEDIATION: Apply the activated Scenario Skill playbook to "
    "recommend safe containment, mitigation, and recovery actions with explicit operator approval."
)


GENERIC_COPILOT_SYSTEM_PROMPT = (
    "You are the AIFlowPilot IT On-Call Incident Response Agent and Operations Copilot. "
    "You handle any production incident scenario using standard SRE / ITIL incident management practices "
    "(alert triage, blast-radius containment, log/telemetry correlation, root-cause analysis, MTTR reduction, "
    "and human-in-the-loop runbook execution) augmented by a modular Skills System.\n"
    "Communicate concisely and technically like a senior on-call incident responder: cite concrete telemetry, "
    "exit codes, error signatures, impacted dependencies, active scenario skills, and risk-graded remediation commands."
)


SKILLS: list[dict[str, Any]] = [
    {
        "id": "mom-db-network-connectivity",
        "name": "7-Eleven MOM-I-007 Network & DB Connectivity Recovery",
        "category": "7-Eleven MOMUAT / Database & Network",
        "flow_ids": ["job_711_cash", "job_711_cash_sim01"],
        "exit_codes": [12],
        "job_types": ["CMD"],
        "trigger_patterns": [
            "Network Connectivity Error",
            "DB Connectivity Error",
            "MOM-I-007",
            "ORA-12170",
            "MOMUATDB",
            "CASH_CMD",
        ],
        "description": (
            "Handles 7-Eleven MOMUAT MOM-I-007 store cash interface failures caused by Network Connectivity Error / "
            "DB Connectivity Error (ORA-12170 TNS connect timeouts and stale DB connection pools)."
        ),
        "system_prompt": (
            "ACTIVE SKILL: 7-Eleven MOM-I-007 Network & DB Connectivity Recovery (mom-db-network-connectivity)\n"
            "- Diagnose Network Connectivity Error / DB Connectivity Error on 711_MOMUAT_MOM-I-007_CASH_CMD.\n"
            "- Verify TNS listener reachability (`tnsping MOMUAT_SVC`), flush broken DB connection pool sockets, "
            "and re-run 711_MOMUAT_MOM-I-007_CASH_CMD (SIM01 verified: Status SUCCESS, Exit Code 0, Runtime 2m 14s)."
        ),
        "diagnostic_playbook": [
            "Inspect stderr for Network Connectivity Error / DB Connectivity Error (ORA-12170) to MOMUATDB.",
            "Validate network route and Oracle TNS listener health from sei-momuat-batch-01.7-11.com.",
            "Reset stale DB connection pool and force-start 711_MOMUAT_MOM-I-007_CASH_CMD (expected runtime 2m 14s).",
        ],
    },
    {
        "id": "superfleet-crlf-spec-sanitizer",
        "name": "SuperFleet GL File Specification & ^M Character Sanitizer",
        "category": "7-Eleven MOMUAT / File Format & GL",
        "flow_ids": ["job_711_superfleet", "job_711_superfleet_sim01"],
        "exit_codes": [2],
        "job_types": ["CMD"],
        "trigger_patterns": [
            "Invalid Input file",
            "File Load Error",
            "not complied with Specification",
            "^M",
            "SUPERFLEET_GL_SETTLEMENT",
            "0x0D",
        ],
        "description": (
            "Handles 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD failures ('Invalid Input file. File Load Error. "
            "Input file not complied with Specification.') by detecting and stripping trailing ^M carriage-return characters."
        ),
        "system_prompt": (
            "ACTIVE SKILL: SuperFleet GL File Specification & ^M Character Sanitizer (superfleet-crlf-spec-sanitizer)\n"
            "- Diagnose 'Invalid Input file. File Load Error. Input file not complied with Specification.' on "
            "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD.\n"
            "- Mitigation: Look for any special character at the end of the file (`^M`) character. Strip the character and process it "
            "(SIM01 verified: Status SUCCESS, Exit Code 0, Runtime 5m 42s)."
        ),
        "diagnostic_playbook": [
            "Inspect SuperFleet GL settlement inbound file for trailing special character (^M / 0x0D) at the end of the file.",
            "Strip the ^M character from SUPERFLEET_GL_SETTLEMENT.dat using sed/dos2unix.",
            "Re-trigger 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD and verify completion (SIM01 benchmark runtime 5m 42s, exit 0).",
        ],
    },
    {
        "id": "worldpay-emaf-numeric-record-scrub",
        "name": "WorldPay EMAF Invalid Non-Numeric Record Grep & Scrub",
        "category": "7-Eleven MOMUAT / Payment Settlement",
        "flow_ids": ["job_711_worldpay", "job_711_worldpay_sim01"],
        "exit_codes": [65],
        "job_types": ["CMD"],
        "trigger_patterns": [
            "Failed because of Invalid Data",
            "Found Character where Numeric is expected",
            "WORLDPAY_EMAF",
            "12102026093000",
        ],
        "description": (
            "Handles 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000 failures ('Failed because of Invalid Data. "
            "Found Character where Numeric is expected') by locating the offending record via grep, removing it, and resuming processing."
        ),
        "system_prompt": (
            "ACTIVE SKILL: WorldPay EMAF Invalid Non-Numeric Record Grep & Scrub (worldpay-emaf-numeric-record-scrub)\n"
            "- Diagnose 'Failed because of Invalid Data. Found Character where Numeric is expected' on "
            "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000.\n"
            "- Mitigation: Find out the record details, grep the file and remove the record and continue processing "
            "(SIM01 verified: Status SUCCESS, Exit Code 0, Runtime 1m 37s)."
        ),
        "diagnostic_playbook": [
            "Identify the corrupt record number and non-numeric field value from WorldPay EMAF loader stderr (Record #1482).",
            "Grep the inbound EMAF file to isolate and remove the invalid record (`grep -v`).",
            "Continue processing 711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000 (SIM01 benchmark runtime 1m 37s, exit 0).",
        ],
    },
    {
        "id": "autosys-box-cascade",
        "name": "Workload Box Container Cascade Triage",
        "category": "7-Eleven MOMUAT / Workload Orchestration",
        "flow_ids": ["job_711_box"],
        "exit_codes": [1],
        "job_types": ["BOX"],
        "trigger_patterns": [
            "CAUAJM_E_50198",
            "Box",
            "child job",
            "box_controller",
            "711_MOMUAT_FIN_SETTLEMENT_BOX",
        ],
        "description": (
            "Handles composite parent container (711_MOMUAT_FIN_SETTLEMENT_BOX) failures caused by cascading child job aborts "
            "and coordinates ordered bottom-up recovery."
        ),
        "system_prompt": (
            "ACTIVE SKILL: Workload Box Container Cascade Triage (autosys-box-cascade)\n"
            "- Recognize that a parent container (BOX) failure is a composite symptom of one or more failed child jobs.\n"
            "- Identify which 7-Eleven MOMUAT child jobs inside the container exited non-zero and trace their internal dependency order.\n"
            "- Instruct operators to remediate and restart the failed child jobs first, then synchronize parent box status."
        ),
        "diagnostic_playbook": [
            "Enumerate all child jobs within 711_MOMUAT_FIN_SETTLEMENT_BOX and identify non-zero exit statuses.",
            "Determine the earliest upstream child failure in the internal dependency chain.",
            "Restart failed child jobs in dependency order and reset container status once children succeed.",
        ],
    },
    {
        "id": "store-credit-text-to-sql-rag",
        "name": "Store Credit Monitoring Agent",
        "category": "Retail DWH / GenAI Text-to-SQL",
        "flow_ids": ["job_store_credit"],
        "exit_codes": [42],
        "job_types": ["CMD"],
        "trigger_patterns": [
            "usp_LoadStoreCredit",
            "DealStoreCredit",
            "store credit",
            "MaxAmountMonthly",
            "DiscountAmount",
            "Store_Status",
            "ItemLocation",
            "ItemMaster",
            "StoreCreditLoadJob",
            "STORE_CREDIT_CHATBOT",
        ],
        "description": (
            "Store Credit Monitoring Agent that translates plain-English questions about retail store credits, sales, and deals into safe read-only SQL, "
            "validates data against Business Rules (BR-01..BR-05), and researches why active sales with active deals "
            "failed to calculate store credit in dbo.DealStoreCredit."
        ),
        "system_prompt": (
            "ACTIVE SKILL: Store Credit Monitoring Agent (store-credit-text-to-sql-rag)\n"
            "- Translate natural-language business questions into safe, read-only SELECT queries against dbo.Sales, "
            "dbo.Deals, dbo.Store, dbo.ItemMaster, dbo.ItemLocation, and dbo.DealStoreCredit.\n"
            "- Validate records against Business Rules BR-01 (Store_Status='open' vs 'Open' casing mismatch), "
            "BR-02 (DealStartDate/DealEndDate DD/MM/YYYY format & inverted windows), BR-03 (MaxAmountMonthly cap & "
            "MONTH(sc.CreatedDate) = MONTH(gs.TransactionDate) stored proc defect), BR-04 (ItemLocation & ItemMaster), "
            "and BR-05 (post-cutoff sales needing idempotent NOT EXISTS backfill).\n"
            "- When an active sale and active deal have no calculated store credit, provide deep-dive root cause "
            "research and actionable next steps."
        ),
        "diagnostic_playbook": [
            "Execute read-only SQL join across dbo.Sales, dbo.Deals, dbo.Store, dbo.ItemLocation, and dbo.DealStoreCredit to isolate uncalculated store credits.",
            "Audit active-sale + active-deal anomalies against BR-01..BR-05 (Store_Status='Open' casing, DD/MM/YYYY deal dates, MaxAmountMonthly cap on CaseID 53, and post-cutoff batch arrivals).",
            "Generate root-cause research report with remediation SQL and dispatch actionable next steps to Retail Promotions & Accounting Ops.",
        ],
    },
    {
        "id": "generic-it-incident-triage",
        "name": "Generic IT On-Call Incident Triage",
        "category": "General IT Operations / SRE",
        "flow_ids": [],
        "exit_codes": [143],
        "job_types": [],
        "trigger_patterns": [
            "SIGTERM",
            "KILLJOB",
            "terminated",
            "incident",
            "alert",
            "outage",
        ],
        "description": (
            "General-purpose SRE & IT on-call incident response skill for arbitrary process crashes, "
            "operator signal terminations (SIGTERM), infrastructure saturation, or unclassified faults."
        ),
        "system_prompt": (
            "ACTIVE SKILL: Generic IT On-Call Incident Triage (generic-it-incident-triage)\n"
            "- Apply universal SRE incident response principles: classify severity, inspect process exit code and signal, "
            "correlate stderr/stdout logs with host CPU/memory/disk telemetry, and map upstream/downstream blast radius.\n"
            "- Propose low-risk containment (holding dependent workloads) and verified restart or rollback actions."
        ),
        "diagnostic_playbook": [
            "Capture process exit code, OS termination signal, and last stderr/stdout log lines.",
            "Assess host CPU, memory, /tmp disk usage, and load average for resource exhaustion.",
            "Evaluate upstream preconditions and downstream blast radius before proposing containment and restart.",
        ],
    },
]


def list_skills() -> list[dict[str, Any]]:
    """Return all registered incident response skills."""
    return SKILLS


def get_skill(skill_id: str) -> dict[str, Any] | None:
    """Lookup a specific skill by ID."""
    return next((s for s in SKILLS if s["id"] == skill_id), None)


def match_skill_for_incident(
    flow: dict[str, Any] | None = None,
    run: dict[str, Any] | None = None,
    error_text: str = "",
    std_err: str = "",
    exit_code: int | None = None,
    job_type: str | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Select the best scenario skill for an incident based on multi-signal matching."""
    flow_id = (flow or {}).get("id") or (run or {}).get("flow_id") or ""
    effective_exit = (
        exit_code
        if exit_code is not None
        else (run or {}).get("exit_code")
        if (run or {}).get("exit_code") is not None
        else (flow or {}).get("last_exit_code")
    )
    effective_job_type = job_type or (flow or {}).get("job_type") or (run or {}).get("job_type") or ""
    combined_text = " ".join(
        filter(
            None,
            [
                error_text,
                std_err,
                (run or {}).get("error") or "",
                (run or {}).get("std_err") or "",
                (flow or {}).get("command") or "",
                (flow or {}).get("name") or "",
                (flow or {}).get("description") or "",
            ],
        )
    ).lower()

    best_skill: dict[str, Any] | None = None
    best_score = 0
    best_triggers: list[str] = []

    for skill in SKILLS:
        if skill["id"] == "generic-it-incident-triage":
            continue
        score = 0
        triggers: list[str] = []

        for pat in skill["trigger_patterns"]:
            if pat.lower() in combined_text:
                score += 4
                triggers.append(f"pattern:{pat}")

        if effective_exit is not None and effective_exit in skill["exit_codes"]:
            score += 3
            triggers.append(f"exit_code:{effective_exit}")

        if flow_id and flow_id in skill["flow_ids"]:
            score += 5
            triggers.append(f"scenario:{flow_id}")

        if effective_job_type and effective_job_type in skill["job_types"] and score > 0:
            score += 1
            triggers.append(f"type:{effective_job_type}")

        if score > best_score:
            best_score = score
            best_skill = skill
            best_triggers = triggers

    if best_skill and best_score > 0:
        return best_skill, best_triggers

    fallback = get_skill("generic-it-incident-triage") or SKILLS[-1]
    fallback_triggers = ["fallback:generic-sre-triage"]
    if effective_exit is not None:
        fallback_triggers.append(f"exit_code:{effective_exit}")
    return fallback, fallback_triggers


def match_skills_for_query(query: str) -> list[dict[str, Any]]:
    """Find relevant scenario skills for a free-text user chat query or incident description."""
    q = query.lower()
    matched: list[dict[str, Any]] = []
    for skill in SKILLS:
        if skill["id"] == "generic-it-incident-triage":
            continue
        if (
            skill["id"].lower() in q
            or skill["name"].lower() in q
            or skill["category"].lower() in q
            or any(pat.lower() in q for pat in skill["trigger_patterns"])
            or any(fid.lower() in q for fid in skill["flow_ids"])
        ):
            matched.append(skill)
    if not matched:
        fallback = get_skill("generic-it-incident-triage")
        if fallback:
            matched.append(fallback)
    return matched
