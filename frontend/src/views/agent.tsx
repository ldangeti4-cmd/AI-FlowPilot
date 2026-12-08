import {
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  Flame,
  Loader2,
  Play,
  X,
} from "lucide-react"
import { useEffect, useState } from "react"

import {
  MODEL_CHANGE_EVENT,
  broadcastModelChange,
} from "../components/floating-chat"
import { api, getSelectedModel, setSelectedModel } from "../lib/api"
import { timeAgo, usePoll } from "../lib/time"
import {
  ALLOWED_MODEL_CATALOG,
  type AgentSkillsResponse,
  type AgentStatus,
  type Finding,
  type FindingStatus,
  type Flow,
  type ModelMetadata,
  type ProposedAction,
} from "../lib/types"
import { MarkdownMessage, renderInlineMarkdown } from "./overview"

const TABS: { id: FindingStatus; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "acknowledged", label: "Acknowledged" },
  { id: "resolved", label: "Resolved" },
]

const MOMUAT_QUICK_TRIGGERS = [
  {
    jobName: "711_MOMUAT_MOM-I-007_CASH_CMD",
    matchKey: "MOM-I-007",
    fallbackIds: [
      "job_mom_cash",
      "job_mom_i_007_cash",
      "711_MOMUAT_MOM-I-007_CASH_CMD",
      "job_fin_gl",
    ],
    exitCode: 1,
    summary: "MOM Oracle DB connectivity / TNS timeout during Cash interface extraction",
    mitigation: "Check network/DB connectivity, reset pool & rerun (SIM01: 2m 14s)",
  },
  {
    jobName: "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
    matchKey: "SUPERFLEET",
    fallbackIds: [
      "job_superfleet_gl",
      "job_superfleet",
      "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD",
      "job_fin_recon",
    ],
    exitCode: 2,
    summary: "Trailing ^M (0x0D) carriage return at EOF in SuperFleet GL settlement feed",
    mitigation: "Strip ^M control character (sed -i 's/\\r$//') & rerun (SIM01: 5m 42s)",
  },
  {
    jobName: "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000",
    matchKey: "WORLDPAY_EMAF",
    fallbackIds: [
      "job_worldpay_emaf",
      "job_worldpay",
      "711_MOMUAT_WORLDPAY_EMAF_CMD_12102026093000",
      "job_crm_cdc",
    ],
    exitCode: 3,
    summary: "Invalid non-numeric settlement record in numeric column of WorldPay EMAF file",
    mitigation: "Quarantine malformed record & rerun (SIM01: 1m 37s)",
  },
]

export function AgentView() {
  const [status, setStatus] = useState<AgentStatus | null>(null)
  const [tab, setTab] = useState<FindingStatus>("open")
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [flows, setFlows] = useState<Flow[]>([])
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null)
  const [busyActionId, setBusyActionId] = useState<string | null>(null)
  const [triggeringJob, setTriggeringJob] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<ModelMetadata[]>(ALLOWED_MODEL_CATALOG)
  const [model, setModel] = useState<string>(() => getSelectedModel())
  const [skillsInfo, setSkillsInfo] = useState<AgentSkillsResponse | null>(null)
  const [showSkillsCatalog, setShowSkillsCatalog] = useState(false)

  useEffect(() => {
    api.skills().then(setSkillsInfo).catch(() => {})
    api
      .chatModels()
      .then((info) => {
        if (info.data && info.data.length > 0) {
          setCatalog(info.data)
        }
        const saved = getSelectedModel()
        const validIds = info.models.length ? info.models : ALLOWED_MODEL_CATALOG.map((m) => m.id)
        if (validIds.includes(saved)) {
          setModel(saved)
        } else if (info.default) {
          setModel(info.default)
          setSelectedModel(info.default)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const onModelSync = (e: Event) => {
      const next = (e as CustomEvent<string>).detail
      if (next) setModel(next)
    }
    window.addEventListener(MODEL_CHANGE_EVENT, onModelSync)
    return () => window.removeEventListener(MODEL_CHANGE_EVENT, onModelSync)
  }, [])

  const handleModelChange = (nextModel: string) => {
    setModel(nextModel)
    broadcastModelChange(nextModel)
  }

  const refreshAll = () => {
    api.agentStatus().then(setStatus).catch(() => {})
    api.findings(tab).then(setFindings).catch(() => {})
    api.flows().then(setFlows).catch(() => {})
  }

  usePoll(refreshAll, 3500, [tab])

  const triggerQuickFailure = async (card: (typeof MOMUAT_QUICK_TRIGGERS)[number]) => {
    setTriggeringJob(card.jobName)
    try {
      const matchedFlow =
        flows.find((f) => f.name === card.jobName) ??
        flows.find((f) => f.name.includes(card.matchKey) && !f.name.includes("SIM01"))
      const candidates = [...(matchedFlow ? [matchedFlow.id] : []), ...card.fallbackIds]
      let run = null
      for (const candidateId of candidates) {
        try {
          run = await api.failFlow(candidateId, model)
          if (run) break
        } catch {
          // try next candidate ID
        }
      }
      if (run?.finding) {
        setTab("open")
        setFindings((cur) => [
          run.finding!,
          ...(cur ?? []).filter((x) => x.id !== run.finding!.id),
        ])
        setSelectedFindingId(run.finding.id)
      }
      refreshAll()
    } finally {
      setTriggeringJob(null)
    }
  }

  const actFinding = async (f: Finding, action: "acknowledge" | "resolve") => {
    await api.findingAction(f.id, action)
    setFindings((cur) => cur?.filter((x) => x.id !== f.id) ?? null)
    api.agentStatus().then(setStatus).catch(() => {})
  }

  const handleProposedAction = async (
    findingId: string,
    actionId: string,
    decision: "approve" | "reject"
  ) => {
    setBusyActionId(actionId)
    try {
      const updated =
        decision === "approve"
          ? await api.approveFindingAction(findingId, actionId)
          : await api.rejectFindingAction(findingId, actionId)
      setFindings((cur) => cur?.map((x) => (x.id === findingId ? updated : x)) ?? null)
      api.agentStatus().then(setStatus).catch(() => {})
    } catch {
      // ignore
    } finally {
      setBusyActionId(null)
    }
  }

  const list = findings ?? []
  const selected = list.find((f) => f.id === selectedFindingId) ?? list[0] ?? null

  return (
    <div>
      <header className="ops-topbar">
        <div className="ops-title-wrap">
          <h1>Incidents &amp; AI Agent</h1>
          <div className="ops-subtitle">
            Auto-invoked incident diagnoses, normalized source evidence, and human-gated remediation.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            id="agent-model"
            value={model}
            onChange={(e) => handleModelChange(e.target.value)}
            className="ops-control !h-8 !text-xs font-mono"
            aria-label="Select 7ai-platform model"
          >
            {catalog.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name} ({m.id}) [{m.capabilities.join(", ")}]
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowSkillsCatalog((v) => !v)}
            className="ops-secondary-btn"
          >
            {showSkillsCatalog ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {status?.skills_loaded ?? skillsInfo?.skills.length ?? 9} Scenario Skills
          </button>
        </div>
      </header>

      {/* Optional collapsible skills registry */}
      {showSkillsCatalog && skillsInfo && (
        <section className="ops-panel mb-4">
          <div className="ops-panel-head">
            <h2>Scenario Skills Registry ({skillsInfo.skills.length} loaded)</h2>
            <small>Auto-routed on incident failure signals</small>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {skillsInfo.skills.map((sk) => (
              <div key={sk.id} className="ops-action-box flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="ops-action-title !mb-0">{sk.name}</span>
                    <span className="ops-tech">{sk.category}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-primary">{sk.id}</div>
                  <p className="ops-action-desc mt-1">{sk.description}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sk.trigger_patterns.slice(0, 4).map((pat) => (
                    <span key={pat} className="ops-tech">
                      {pat}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Status filter tabs */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={tab === t.id ? "ops-primary-btn" : "ops-secondary-btn"}
            >
              {t.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {status?.open_findings ?? 0} open · {status?.pending_approvals ?? 0} awaiting approval
        </span>
      </div>

      {/* Master-Detail Content Grid matching unified_operations_dashboard.html */}
      <div className="ops-content-grid">
        <section className="ops-panel">
          <div className="ops-panel-head">
            <h2>{tab.charAt(0).toUpperCase() + tab.slice(1)} incidents</h2>
            <small>
              {list.length} incident{list.length === 1 ? "" : "s"}
            </small>
          </div>
          <div className="ops-table-scroll">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Application / service</th>
                  <th>Skill</th>
                  <th>Severity</th>
                  <th>Observed</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.map((f) => {
                  const pendingCount = (f.proposed_actions ?? []).filter(
                    (a) => a.status === "pending"
                  ).length
                  const isSelected = selected?.id === f.id
                  return (
                    <tr
                      key={f.id}
                      onClick={() => setSelectedFindingId(f.id)}
                      className={isSelected ? "selected" : ""}
                    >
                      <td>
                        <div className="ops-app-name">{f.box_name || "ROOT_BATCH"}</div>
                        <div className="ops-service">{f.flow_name}</div>
                        <div className="ops-incident-title truncate max-w-[240px]">{f.title}</div>
                      </td>
                      <td>
                        <span className="ops-tech">{f.skill_id || "autosys"}</span>
                      </td>
                      <td>
                        <span
                          className={`ops-pill ${
                            f.severity === "high" ? "ops-sev-critical" : "ops-sev-high"
                          }`}
                        >
                          {f.severity === "high" ? "Critical" : "High"}
                        </span>
                      </td>
                      <td>
                        <div className="ops-app-name">exit {f.exit_code}</div>
                        <div className="ops-subtext">{timeAgo(f.created_at)}</div>
                      </td>
                      <td>
                        <span
                          className={`ops-pill ${
                            pendingCount > 0 ? "ops-state-approval" : "ops-state-monitoring"
                          }`}
                        >
                          {pendingCount > 0 ? `Needs approval (${pendingCount})` : f.status}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {list.length === 0 && (
              <div className="p-5">
                <div className="mb-3 text-xs text-muted-foreground">
                  No {tab} incidents. Jobs run healthy with zero idle token usage — simulate one of
                  the 3 real 7-Eleven MOMUAT failures below with 1 click to auto-invoke the AI Agent:
                </div>
                <div className="grid gap-2.5">
                  {MOMUAT_QUICK_TRIGGERS.map((card) => {
                    const isBusy = triggeringJob === card.jobName
                    return (
                      <div
                        key={card.jobName}
                        className="ops-action-box flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-foreground">
                              {card.jobName}
                            </span>
                            <span className="ops-pill ops-sev-critical">
                              FA · exit {card.exitCode}
                            </span>
                          </div>
                          <div className="ops-action-desc mt-1">{card.summary}</div>
                          <div className="mt-1 font-mono text-[10px] text-primary">
                            Mitigation: {card.mitigation}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={triggeringJob !== null}
                          onClick={() => triggerQuickFailure(card)}
                          className="ops-danger-btn shrink-0"
                        >
                          {isBusy ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Flame size={11} />
                          )}
                          Simulate Fault &amp; Diagnose
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Incident Detail Inspector */}
        <aside className="ops-panel ops-detail">
          {!selected ? (
            <div>
              <h3>Select an incident</h3>
              <p className="ops-detail-meta">
                Choose an incident from the queue to inspect AI root-cause analysis, source evidence,
                and proposed runbook actions.
              </p>
            </div>
          ) : (
            <div>
              <div className="ops-detail-top">
                <div>
                  <div className="ops-eyebrow">
                    RUN #{selected.run_num} · {selected.skill_id || "BATCH JOB"}
                  </div>
                  <h3>{selected.title}</h3>
                  <div className="ops-detail-meta">
                    {selected.box_name || "ROOT_BATCH"} / {selected.flow_name} · UAT · {selected.machine} ·{" "}
                    {timeAgo(selected.created_at)}
                  </div>
                </div>
                <span
                  className={`ops-pill ${
                    selected.severity === "high" ? "ops-sev-critical" : "ops-sev-high"
                  }`}
                >
                  exit {selected.exit_code}
                </span>
              </div>

              <hr className="ops-rule" />

              <section className="ops-detail-section">
                <h4>AI-assisted root cause analysis</h4>
                <div className="text-[12px] leading-[1.55]">
                  <MarkdownMessage content={selected.root_cause || selected.detail} />
                </div>
                {selected.provider && (
                  <div className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                    Model: {selected.provider}
                  </div>
                )}
              </section>

              <section className="ops-detail-section">
                <h4>Source evidence · Batch Job</h4>
                <div className="ops-evidence">
                  <div className="ops-evidence-row">
                    <span>Environment</span>
                    <span>UAT</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Job name</span>
                    <span>{selected.flow_name}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Host</span>
                    <span>{selected.machine}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Exit / Signal</span>
                    <span>
                      exit {selected.exit_code}
                      {selected.evidence?.signal ? ` (${selected.evidence.signal})` : ""}
                    </span>
                  </div>
                  {selected.skill_name && (
                    <div className="ops-evidence-row">
                      <span>Scenario skill</span>
                      <span>{selected.skill_name}</span>
                    </div>
                  )}
                  {selected.evidence?.machine_telemetry && (
                    <div className="ops-evidence-row">
                      <span>Host telemetry</span>
                      <span>
                        CPU {selected.evidence.machine_telemetry.cpu_pct}% · MEM{" "}
                        {selected.evidence.machine_telemetry.mem_pct}% · /tmp{" "}
                        {selected.evidence.machine_telemetry.disk_tmp_pct}%
                      </span>
                    </div>
                  )}
                </div>

                {selected.evidence?.std_err_tail && (
                  <pre className="hrfna-scrollbar mt-2 max-h-32 overflow-auto rounded-[5px] border bg-secondary/60 p-2 font-mono text-[10px] leading-relaxed text-destructive">
                    {selected.evidence.std_err_tail}
                  </pre>
                )}

                {selected.evidence?.investigation_steps && (
                  <ol className="mt-2 flex flex-col gap-1 pl-4 text-[11px] text-muted-foreground list-decimal">
                    {selected.evidence.investigation_steps.map((step, i) => (
                      <li key={i}>{renderInlineMarkdown(step)}</li>
                    ))}
                  </ol>
                )}
              </section>

              <section className="ops-detail-section">
                <h4>Suggested runbook actions</h4>
                <div className="flex flex-col gap-2.5">
                  {(selected.proposed_actions ?? []).map((act) => (
                    <ProposedActionCard
                      key={act.id}
                      action={act}
                      busy={busyActionId === act.id}
                      onApprove={() => handleProposedAction(selected.id, act.id, "approve")}
                      onReject={() => handleProposedAction(selected.id, act.id, "reject")}
                    />
                  ))}
                </div>
              </section>

              {selected.status !== "resolved" && (
                <div className="mt-3 flex items-center gap-2 border-t pt-3">
                  {selected.status === "open" && (
                    <button
                      type="button"
                      onClick={() => actFinding(selected, "acknowledge")}
                      className="ops-secondary-btn"
                    >
                      <Eye size={12} /> Acknowledge
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => actFinding(selected, "resolve")}
                    className="ops-secondary-btn"
                  >
                    <Check size={12} /> Mark resolved
                  </button>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

function ProposedActionCard({
  action,
  busy,
  onApprove,
  onReject,
}: {
  action: ProposedAction
  busy: boolean
  onApprove: () => void
  onReject: () => void
}) {
  return (
    <div className="ops-action-box">
      <div className="flex items-center justify-between gap-2">
        <div className="ops-action-title !mb-0">{action.label}</div>
        <span className="ops-tech">risk: {action.risk}</span>
      </div>
      <div className="ops-action-desc mt-1">{action.rationale}</div>
      <code className="mt-1.5 block overflow-x-auto rounded border bg-background px-2 py-1 font-mono text-[10px]">
        $ {action.command}
      </code>
      <div className="ops-approval-note">
        <span>⛨</span>
        <span>
          <b>Human approval required.</b> Event: {action.event_type}
        </span>
      </div>
      {action.status === "pending" ? (
        <div className="flex items-center gap-2">
          <button type="button" onClick={onApprove} disabled={busy} className="ops-primary-btn">
            {busy ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
            Approve &amp; execute
          </button>
          <button type="button" onClick={onReject} disabled={busy} className="ops-secondary-btn">
            <X size={11} />
            Reject
          </button>
        </div>
      ) : (
        <span
          className={`ops-pill ${
            action.status === "executed" ? "ops-state-monitoring" : "ops-tech"
          }`}
        >
          {action.status === "executed" ? "Executed" : "Rejected"}
        </span>
      )}
      {action.status === "executed" && action.execution_output && (
        <pre className="hrfna-scrollbar mt-2 overflow-x-auto rounded border bg-background p-2 font-mono text-[10px]">
          {action.execution_output}
        </pre>
      )}
    </div>
  )
}
