import { Flame, Pause, Play, Snowflake } from "lucide-react"
import { useState } from "react"

import { api } from "../lib/api"
import { timeAgo, usePoll } from "../lib/time"
import type { Flow, SendEventType } from "../lib/types"

type FilterId = "all" | "ru" | "fa" | "held" | "box"

const FILTERS: { id: FilterId; label: string }[] = [
  { id: "all", label: "All jobs" },
  { id: "ru", label: "Running (RU)" },
  { id: "fa", label: "Failed (FA)" },
  { id: "held", label: "Held / Iced" },
  { id: "box", label: "Boxes" },
]

export function FlowsView({
  onRunsChanged,
  onOpenAgent,
  onOpenStoreCredit,
}: {
  onRunsChanged: () => void
  onOpenAgent?: () => void
  onOpenStoreCredit?: () => void
}) {
  const [flows, setFlows] = useState<Flow[] | null>(null)
  const [filter, setFilter] = useState<FilterId>("all")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [lastEventMsg, setLastEventMsg] = useState<{
    flowName: string
    message: string
    findingCreated?: boolean
  } | null>(null)

  const refreshFlows = () => {
    api
      .flows()
      .then(setFlows)
      .catch(() => {})
  }

  usePoll(refreshFlows, 3500)

  const handleForceStart = async (flow: Flow, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setBusyAction(`${flow.id}:start`)
    try {
      await api.triggerRun(flow.id)
      setLastEventMsg({
        flowName: flow.name,
        message: `sendevent -E FORCE_STARTJOB -J ${flow.name} — job is now Running (RU)`,
      })
      refreshFlows()
      onRunsChanged()
    } finally {
      setBusyAction(null)
    }
  }

  const handleFailRunning = async (flow: Flow, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setBusyAction(`${flow.id}:fail`)
    try {
      const run = await api.failFlow(flow.id)
      setLastEventMsg({
        flowName: flow.name,
        message: `Failed running job (exit ${run.exit_code ?? 1}) — AI Agent automatically invoked${
          run.finding ? `: ${run.finding.title}` : ""
        }`,
        findingCreated: true,
      })
      refreshFlows()
      onRunsChanged()
    } finally {
      setBusyAction(null)
    }
  }

  const handleSendEvent = async (flow: Flow, event: SendEventType, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setBusyAction(`${flow.id}:${event}`)
    try {
      const res = await api.sendEvent(flow.id, event)
      setLastEventMsg({
        flowName: flow.name,
        message: res.message || `sendevent -E ${event} -J ${flow.name}`,
      })
      refreshFlows()
      onRunsChanged()
    } finally {
      setBusyAction(null)
    }
  }

  const filteredFlows = (flows ?? []).filter((f) => {
    if (filter === "fa") return f.autosys_status === "FA" || f.autosys_status === "TE"
    if (filter === "ru") return f.autosys_status === "RU"
    if (filter === "held") return f.autosys_status === "OH" || f.autosys_status === "OI"
    if (filter === "box") return f.job_type === "BOX"
    return true
  })

  const selectedFlow =
    filteredFlows.find((f) => f.id === selectedId) ?? filteredFlows[0] ?? null

  return (
    <div>
      <header className="ops-topbar">
        <div className="ops-title-wrap">
          <h1>Applications &amp; Batch Jobs</h1>
          <div className="ops-subtitle">
            Start workloads, inspect JIL definitions, or fail a running (RU) job to trigger the AI Agent.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={filter === f.id ? "ops-primary-btn" : "ops-secondary-btn"}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      {lastEventMsg && (
        <div className="ops-panel mb-4 flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
          <div className="min-w-0">
            <b className="font-mono">{lastEventMsg.flowName}</b> —{" "}
            <span className="text-muted-foreground">{lastEventMsg.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {lastEventMsg.findingCreated && onOpenAgent && (
              <button type="button" onClick={onOpenAgent} className="ops-primary-btn">
                View AI Diagnosis →
              </button>
            )}
            <button
              type="button"
              onClick={() => setLastEventMsg(null)}
              className="ops-secondary-btn"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="ops-content-grid">
        <section className="ops-panel">
          <div className="ops-panel-head">
            <h2>Monitored Batch Job workloads</h2>
            <small>{filteredFlows.length} jobs</small>
          </div>
          <div className="ops-table-scroll">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Application / job</th>
                  <th>Type</th>
                  <th>Host / Schedule</th>
                  <th>Status</th>
                  <th>Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredFlows.map((f) => {
                  const isSelected = selectedFlow?.id === f.id
                  const isRunning = f.autosys_status === "RU"
                  const isFailed = f.autosys_status === "FA"
                  return (
                    <tr
                      key={f.id}
                      onClick={() => setSelectedId(f.id)}
                      className={isSelected ? "selected" : ""}
                    >
                      <td>
                        <div className="ops-app-name">{f.box_name || "ROOT_BATCH"}</div>
                        <div className="ops-service">{f.name}</div>
                        <div className="ops-incident-title truncate max-w-[230px]">
                          {f.description}
                        </div>
                      </td>
                      <td>
                        <span className="ops-tech">{f.job_type}</span>
                      </td>
                      <td>
                        <div className="ops-app-name">{f.machine}</div>
                        <div className="ops-subtext">{f.condition || f.schedule || f.trigger}</div>
                      </td>
                      <td>
                        <span
                          className={`ops-pill ${
                            isFailed
                              ? "ops-sev-critical"
                              : isRunning
                                ? "ops-state-investigating"
                                : "ops-state-monitoring"
                          }`}
                        >
                          {f.autosys_status === "SU"
                            ? "SUCCESS (0)"
                            : `${f.autosys_status}${f.last_exit_code != null ? ` · rc=${f.last_exit_code}` : ""}`}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={(e) => handleForceStart(f, e)}
                            className="ops-secondary-btn !px-2 !py-1"
                            title={`Start ${f.name}`}
                          >
                            <Play size={11} />
                            Start
                          </button>
                          {f.job_type !== "BOX" && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={(e) => handleFailRunning(f, e)}
                              className="ops-danger-btn !px-2 !py-1"
                              title="Simulate real MOMUAT failure & invoke AI Agent"
                            >
                              <Flame size={11} />
                              Fail
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="ops-panel ops-detail">
          {!selectedFlow ? (
            <div>
              <h3>Select a job</h3>
              <p className="ops-detail-meta">Choose a workload to inspect its JIL and controls.</p>
            </div>
          ) : (
            <div>
              <div className="ops-detail-top">
                <div>
                  <div className="ops-eyebrow">
                    BATCH JOB {selectedFlow.job_type} · {selectedFlow.box_name || "ROOT_BATCH"}
                  </div>
                  <h3>{selectedFlow.name}</h3>
                  <div className="ops-detail-meta">
                    UAT · {selectedFlow.machine} · owner {selectedFlow.owner} ·{" "}
                    {selectedFlow.last_run_at ? timeAgo(selectedFlow.last_run_at) : "ready"}
                  </div>
                </div>
                <span
                  className={`ops-pill ${
                    selectedFlow.autosys_status === "FA"
                      ? "ops-sev-critical"
                      : selectedFlow.autosys_status === "RU"
                        ? "ops-state-investigating"
                        : "ops-state-monitoring"
                  }`}
                >
                  {selectedFlow.autosys_status === "SU"
                    ? "SUCCESS (0)"
                    : selectedFlow.autosys_status}
                </span>
              </div>

              <hr className="ops-rule" />

              <section className="ops-detail-section">
                <h4>Workload summary</h4>
                <p>{selectedFlow.description}</p>
                {selectedFlow.id === "job_store_credit" && onOpenStoreCredit && (
                  <button
                    type="button"
                    onClick={onOpenStoreCredit}
                    className="ops-primary-btn mt-2.5"
                  >
                    Open Store Credit Monitoring Agent →
                  </button>
                )}
              </section>

              <section className="ops-detail-section">
                <h4>Normalized fields</h4>
                <div className="ops-evidence">
                  <div className="ops-evidence-row">
                    <span>Environment</span>
                    <span>UAT</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Command</span>
                    <span>{selectedFlow.command}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Start condition</span>
                    <span>{selectedFlow.condition || "None (schedule/manual)"}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Success rate</span>
                    <span>
                      {selectedFlow.success_rate != null ? `${selectedFlow.success_rate}%` : "100%"} (
                      {selectedFlow.runs_total} runs)
                    </span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Error log</span>
                    <span>{selectedFlow.std_err_file}</span>
                  </div>
                </div>
              </section>

              <section className="ops-detail-section">
                <h4>Operator actions</h4>
                <div className="ops-action-box">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={(e) => handleForceStart(selectedFlow, e)}
                      className="ops-primary-btn"
                    >
                      <Play size={11} />
                      Force Start (RU)
                    </button>
                    {selectedFlow.job_type !== "BOX" && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={(e) => handleFailRunning(selectedFlow, e)}
                        className="ops-danger-btn"
                        title="Simulate real MOMUAT failure & invoke AI Agent"
                      >
                        <Flame size={11} />
                        Fail
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={(e) =>
                        handleSendEvent(
                          selectedFlow,
                          selectedFlow.autosys_status === "OH" ? "JOB_OFF_HOLD" : "JOB_ON_HOLD",
                          e
                        )
                      }
                      className="ops-secondary-btn"
                    >
                      <Pause size={11} />
                      {selectedFlow.autosys_status === "OH" ? "Off Hold" : "Hold"}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={(e) =>
                        handleSendEvent(
                          selectedFlow,
                          selectedFlow.autosys_status === "OI" ? "JOB_OFF_ICE" : "JOB_ON_ICE",
                          e
                        )
                      }
                      className="ops-secondary-btn"
                    >
                      <Snowflake size={11} />
                      {selectedFlow.autosys_status === "OI" ? "Off Ice" : "Ice"}
                    </button>
                  </div>
                </div>
              </section>

              <section className="ops-detail-section">
                <h4>JIL definition</h4>
                <pre className="hrfna-scrollbar max-h-44 overflow-auto rounded-[5px] border bg-secondary/50 p-2.5 font-mono text-[10px] leading-relaxed">
                  {selectedFlow.jil}
                </pre>
              </section>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
