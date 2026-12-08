import { Flame, Loader2, Play, X } from "lucide-react"
import { useMemo, useState } from "react"

import { MarkdownMessage, renderInlineMarkdown } from "../components/markdown"
import { api } from "../lib/api"
import { fmtDuration, timeAgo, usePoll } from "../lib/time"
import type { Finding, Run } from "../lib/types"
import { StoreCreditView } from "./store-credit"

export { MarkdownMessage, renderInlineMarkdown }

function isStoreCreditRecord(r: Run): boolean {
  return r.flow_id === "job_store_credit" || r.flow_name.toLowerCase().includes("store_credit")
}

function shortHost(machine: string): string {
  return (machine || "").split(".")[0] || machine
}

function fmtSeconds(ms: number | null): string {
  if (ms == null) return "40.0s"
  return `${(ms / 1000).toFixed(1)}s`
}

export function OverviewView({
  appScope = "all",
  onOpenAgent,
  onOpenStoreCredit,
}: {
  appScope?: "all" | "store-credit" | "autosys"
  onOpenRun?: () => void
  onOpenAgent: () => void
  onOpenFlows?: () => void
  onOpenStoreCredit?: () => void
}) {
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [triggeringId, setTriggeringId] = useState<string | null>(null)
  const [busyActionId, setBusyActionId] = useState<string | null>(null)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [showApprovalPreview, setShowApprovalPreview] = useState(false)

  const [search, setSearch] = useState("")
  const [stateFilter, setStateFilter] = useState<"all" | "running" | "failed" | "succeeded">("all")

  const refreshOverview = () => {
    api.runs({ limit: 9 }).then(setRuns).catch(() => {})
    api.findings("open").then(setFindings).catch(() => {})
  }

  usePoll(refreshOverview, 3500)

  const failRunningJob = async (runId: string, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setTriggeringId(runId)
    setSelectedRunId(runId)
    try {
      const updated = await api.failRun(runId)
      setRuns((cur) => cur?.map((r) => (r.id === runId ? updated : r)) ?? null)
      if (updated.finding) {
        setFindings((cur) => [
          updated.finding!,
          ...(cur ?? []).filter((f) => f.id !== updated.finding!.id),
        ])
      }
      refreshOverview()
    } catch {
      // ignore
    } finally {
      setTriggeringId(null)
    }
  }

  const failFlowFromInspector = async (flowId: string, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setTriggeringId(flowId)
    try {
      const updated = await api.failFlow(flowId)
      setSelectedRunId(updated.id)
      setRuns((cur) => {
        const list = cur ?? []
        const exists = list.some((r) => r.id === updated.id)
        return exists ? list.map((r) => (r.id === updated.id ? updated : r)) : [updated, ...list]
      })
      if (updated.finding) {
        setFindings((cur) => [
          updated.finding!,
          ...(cur ?? []).filter((f) => f.id !== updated.finding!.id),
        ])
      }
      refreshOverview()
    } catch {
      // ignore
    } finally {
      setTriggeringId(null)
    }
  }

  const handleFindingAction = async (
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
      setFindings((cur) => cur?.map((f) => (f.id === findingId ? updated : f)) ?? null)
      refreshOverview()
    } catch {
      // ignore
    } finally {
      setBusyActionId(null)
    }
  }

  const findingByRunId = useMemo(() => {
    const map = new Map<string, Finding>()
    for (const f of findings ?? []) {
      map.set(f.run_id, f)
    }
    return map
  }, [findings])

  // Prioritize Failed (incidents) + Running (RU) at the top of the unified queue
  const sortedRuns = useMemo(() => {
    const list = [...(runs ?? [])]
    const rank = (r: Run) => (r.status === "failed" ? 0 : r.status === "running" ? 1 : 2)
    return list.sort((a, b) => rank(a) - rank(b))
  }, [runs])

  const appScopedRuns = useMemo(() => {
    return sortedRuns.filter((r) => {
      if (appScope === "store-credit") return isStoreCreditRecord(r)
      if (appScope === "autosys") return !isStoreCreditRecord(r)
      return true
    })
  }, [sortedRuns, appScope])

  const filteredRuns = useMemo(() => {
    const q = search.trim().toLowerCase()
    return appScopedRuns.filter((r) => {
      const app = r.box_name || "ROOT_BATCH"
      if (stateFilter !== "all" && r.status !== stateFilter) return false
      if (q) {
        const hay = `${r.id} ${r.flow_name} ${app} ${r.machine} ${r.error ?? ""}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [appScopedRuns, search, stateFilter])

  const activeRun = useMemo(() => {
    if (!selectedRunId) return null
    return filteredRuns.find((r) => r.id === selectedRunId) ?? null
  }, [filteredRuns, selectedRunId])

  const activeFinding = activeRun
    ? findingByRunId.get(activeRun.id) ?? activeRun.finding ?? null
    : null
  const primaryAction =
    activeFinding?.proposed_actions?.find((a) => a.status === "pending") ??
    activeFinding?.proposed_actions?.[0] ??
    null

  const eyebrowLabel =
    appScope === "store-credit"
      ? "STORE CREDIT"
      : appScope === "autosys"
        ? "BATCH JOB"
        : "ALL APPLICATIONS"

  if (appScope === "store-credit") {
    return <StoreCreditView onOpenAgent={onOpenAgent} />
  }

  return (
    <div>
      {/* Header matching Ops Console Queue screenshot */}
      <header className="ops-topbar !mb-3">
        <div className="ops-title-wrap">
          <div className="ops-eyebrow mb-1">{eyebrowLabel}</div>
          <h1 className="!mb-0">Enterprise Jobs</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search job or box..."
            className="ops-control !h-8 w-[205px] !text-xs"
            aria-label="Search job or box"
          />
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Filter by state">
            {(
              [
                { id: "all", label: "All" },
                { id: "running", label: "Running" },
                { id: "failed", label: "Failed" },
                { id: "succeeded", label: "Healthy" },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStateFilter(pill.id)}
                className={`queue-pill-btn ${stateFilter === pill.id ? "active" : ""}`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="mb-3 text-xs text-muted-foreground">
        {filteredRuns.length} of {appScopedRuns.length} records
      </div>

      {/* Main Queue Table (+ Optional Right Detail Inspector when a row is clicked or failed) */}
      <div className={activeRun ? "ops-content-grid" : ""}>
        <section className="ops-panel">
          <div className="ops-table-scroll">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>JOB</th>
                  <th>APPLICATION</th>
                  <th>TYPE</th>
                  <th>STATUS</th>
                  <th>UPDATED</th>
                  <th className="text-right" />
                </tr>
              </thead>
              <tbody>
                {filteredRuns.map((r) => {
                  const fd = findingByRunId.get(r.id) ?? r.finding
                  const isSelected = activeRun?.id === r.id
                  const isRunning = r.status === "running"
                  const isFailed = r.status === "failed"
                  const isSC = isStoreCreditRecord(r)

                  return (
                    <tr
                      key={r.id}
                      onClick={() => {
                        setSelectedRunId((cur) => (cur === r.id ? null : r.id))
                        setShowApprovalPreview(false)
                      }}
                      className={isSelected ? "selected" : ""}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault()
                          setSelectedRunId((cur) => (cur === r.id ? null : r.id))
                        }
                      }}
                    >
                      <td>
                        <div className="font-mono text-[10.5px] text-muted-foreground">
                          {r.box_name || "ROOT_BATCH"}
                        </div>
                        <div className="mt-0.5 font-mono text-[13px] font-bold text-foreground">
                          {r.flow_name}
                        </div>
                        <div className="ops-incident-title truncate max-w-[380px]">
                          {isFailed
                            ? fd?.title || r.error || `Exited with code ${r.exit_code ?? 1}`
                            : isRunning
                              ? `Executing run #${r.run_num} on ${shortHost(r.machine)}`
                              : `Completed in ${fmtSeconds(r.duration_ms)}`}
                        </div>
                      </td>
                      <td>
                        <span className="ops-app-name">{isSC ? "Store Credit" : "Batch Job"}</span>
                      </td>
                      <td>
                        <span className="ops-tech">Batch Job · {r.job_type}</span>
                      </td>
                      <td>
                        {isRunning ? (
                          <span className="queue-status-pill is-running">
                            <span className="queue-status-dot" />
                            Running · RU
                          </span>
                        ) : isFailed ? (
                          <span className="queue-status-pill is-failed">
                            <span className="queue-status-dot" />
                            Failed · FA
                          </span>
                        ) : (
                          <span className="queue-status-pill is-healthy">
                            <span className="queue-status-dot" />
                            Healthy · SU
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="text-xs text-muted-foreground">
                          {timeAgo(r.started_at)}
                        </span>
                      </td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        {isRunning ? (
                          <button
                            type="button"
                            disabled={triggeringId === r.id}
                            onClick={(e) => failRunningJob(r.id, e)}
                            className="queue-fail-btn"
                            title="Fail this running job and automatically invoke the AI Agent"
                          >
                            {triggeringId === r.id && (
                              <Loader2 size={11} className="animate-spin" />
                            )}
                            Simulate Failure
                          </button>
                        ) : isSC && onOpenStoreCredit ? (
                          <button
                            type="button"
                            onClick={onOpenStoreCredit}
                            className="ops-secondary-btn !py-1 !px-2.5 text-[11px]"
                          >
                            SQL Agent →
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {filteredRuns.length === 0 && (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No workloads or incidents match these filters.
              </div>
            )}
          </div>
        </section>

        {/* Right: Detail Inspector when a row is clicked or failed */}
        {activeRun && (
          <aside className="ops-panel ops-detail" aria-label="Selected record detail">
            <div>
              <div className="ops-detail-top">
                <div>
                  <div className="ops-eyebrow">
                    RUN #{activeRun.run_num} · BATCH JOB {activeRun.job_type}
                    {activeFinding?.skill_id ? ` · ${activeFinding.skill_id}` : ""}
                  </div>
                  <h3>
                    {activeRun.status === "failed"
                      ? activeFinding?.title || activeRun.error || `${activeRun.flow_name} failed`
                      : activeRun.status === "running"
                        ? `${activeRun.flow_name} (Running)`
                        : `${activeRun.flow_name} (Healthy)`}
                  </h3>
                  <div className="ops-detail-meta">
                    {activeRun.box_name || "ROOT_BATCH"} / {activeRun.flow_name} · UAT ·{" "}
                    {timeAgo(activeRun.started_at)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`ops-pill ${
                      activeRun.status === "failed"
                        ? "ops-sev-critical"
                        : activeRun.status === "running"
                          ? "ops-sev-medium"
                          : "ops-state-monitoring"
                    }`}
                  >
                    {activeRun.status === "failed"
                      ? `FA · exit ${activeRun.exit_code ?? 1}`
                      : activeRun.status === "running"
                        ? "RU · Running"
                        : `Healthy · SU (${fmtDuration(activeRun.duration_ms)})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedRunId(null)}
                    className="ops-secondary-btn !p-1"
                    title="Close inspector"
                    aria-label="Close inspector"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>

              <hr className="ops-rule" />

              {/* Section 1: AI-assisted summary */}
              <section className="ops-detail-section">
                <h4>
                  AI-assisted summary
                  <button
                    type="button"
                    className="ops-info"
                    aria-label="AI summary provenance"
                    data-tip="Synthesized automatically by the 7ai-platform Incident Response Agent when a job transitions to FA."
                  >
                    i
                  </button>
                </h4>
                {activeRun.status === "failed" ? (
                  <div className="text-[12px] leading-[1.55]">
                    <MarkdownMessage
                      content={
                        activeFinding?.root_cause ||
                        activeRun.error ||
                        "AI Agent is analyzing stderr and dependency chain…"
                      }
                    />
                    {activeFinding?.provider && (
                      <div className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                        Model: {activeFinding.provider}
                      </div>
                    )}
                  </div>
                ) : activeRun.status === "running" ? (
                  <div>
                    <p>
                      Workload is actively executing in UAT with zero errors. Click{" "}
                      <b>Simulate Failure</b> below to inject a fault and automatically invoke the
                      AI Agent.
                    </p>
                    <button
                      type="button"
                      disabled={triggeringId === activeRun.id}
                      onClick={(e) => failRunningJob(activeRun.id, e)}
                      className="ops-danger-btn mt-2.5"
                    >
                      {triggeringId === activeRun.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Flame size={12} />
                      )}
                      Simulate Failure
                    </button>
                  </div>
                ) : (
                  <div>
                    <p>
                      Last execution completed with status <b>Healthy · SU (exit 0)</b> in{" "}
                      <b>{fmtDuration(activeRun.duration_ms)}</b>. No anomalies detected.
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {isStoreCreditRecord(activeRun) && onOpenStoreCredit && (
                        <button
                          type="button"
                          onClick={onOpenStoreCredit}
                          className="ops-primary-btn"
                        >
                          Open Store Credit Monitoring Agent →
                        </button>
                      )}
                      {activeRun.job_type !== "BOX" && (
                        <button
                          type="button"
                          disabled={triggeringId === activeRun.flow_id}
                          onClick={(e) => failFlowFromInspector(activeRun.flow_id, e)}
                          className="ops-danger-btn"
                        >
                          {triggeringId === activeRun.flow_id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Flame size={12} />
                          )}
                          Simulate Failure
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* Section 2: Source evidence */}
              <section className="ops-detail-section">
                <h4>Source evidence · Batch Job</h4>
                <div className="ops-evidence">
                  <div className="ops-evidence-row">
                    <span>Environment</span>
                    <span>UAT</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Job name</span>
                    <span>{activeRun.flow_name}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Run ID</span>
                    <span>
                      {activeRun.id} (#{activeRun.run_num})
                    </span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Host</span>
                    <span>{activeRun.machine}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Last result</span>
                    <span>
                      {activeRun.autosys_status}
                      {activeRun.exit_code != null ? ` · exit ${activeRun.exit_code}` : ""}
                    </span>
                  </div>
                  {activeFinding?.skill_name && (
                    <div className="ops-evidence-row">
                      <span>Matched skill</span>
                      <span>{activeFinding.skill_name}</span>
                    </div>
                  )}
                </div>
              </section>

              {/* Section 3: Suggested next step */}
              <section className="ops-detail-section">
                <h4>Suggested next step</h4>
                {activeFinding && primaryAction ? (
                  <div className="ops-action-box">
                    <div className="ops-action-title">{primaryAction.label}</div>
                    <div className="ops-action-desc">{primaryAction.rationale}</div>
                    <code className="mt-1.5 block rounded border bg-background px-2 py-1 font-mono text-[10px]">
                      $ {primaryAction.command}
                    </code>
                    <div className="ops-approval-note">
                      <span>⛨</span>
                      <span>
                        <b>Human approval required.</b> Risk: {primaryAction.risk}. Verify target
                        job and downstream conditions before executing.
                      </span>
                    </div>

                    {primaryAction.status === "pending" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyActionId === primaryAction.id}
                          onClick={() =>
                            handleFindingAction(activeFinding.id, primaryAction.id, "approve")
                          }
                          className="ops-primary-btn"
                        >
                          {busyActionId === primaryAction.id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Play size={11} />
                          )}
                          Approve &amp; execute
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowApprovalPreview((v) => !v)}
                          className="ops-secondary-btn"
                        >
                          {showApprovalPreview ? "Hide approval card" : "Preview approval request"}
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === primaryAction.id}
                          onClick={() =>
                            handleFindingAction(activeFinding.id, primaryAction.id, "reject")
                          }
                          className="ops-secondary-btn"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="ops-pill ops-state-monitoring">
                          Action {primaryAction.status}
                        </span>
                        <button type="button" onClick={onOpenAgent} className="ops-secondary-btn">
                          Open full incident log →
                        </button>
                      </div>
                    )}

                    {showApprovalPreview && (
                      <div className="ops-action-preview">
                        <div className="ops-preview-head">
                          Approval gate · operator verification
                        </div>
                        <div>
                          <b>Action:</b> {primaryAction.label}
                        </div>
                        <div>
                          <b>Command:</b> <code>{primaryAction.command}</code>
                        </div>
                        <div>
                          <b>Target:</b> {activeRun.flow_name} · UAT ({activeRun.machine})
                        </div>
                        <div>
                          <b>Evidence:</b> Run #{activeRun.run_num} · exit {activeRun.exit_code}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="ops-action-box">
                    <div className="ops-action-title">Observe and monitor</div>
                    <div className="ops-action-desc">
                      No remediation required while workload is healthy or running within its SLA
                      window.
                    </div>
                  </div>
                )}
              </section>
            </div>
          </aside>
        )}
      </div>

    </div>
  )
}
