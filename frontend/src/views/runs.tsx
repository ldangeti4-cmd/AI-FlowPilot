import { Flame, Loader2 } from "lucide-react"
import { useState } from "react"

import { api } from "../lib/api"
import { fmtDuration, timeAgo, usePoll } from "../lib/time"
import type { Run } from "../lib/types"

const FILTERS: { id: string; label: string }[] = [
  { id: "", label: "All runs" },
  { id: "running", label: "Running (RU)" },
  { id: "failed", label: "Failed (FA)" },
  { id: "succeeded", label: "Succeeded (SU)" },
]

export function RunsView({
  refreshKey,
  onOpenAgent,
}: {
  refreshKey: number
  onOpenAgent?: () => void
}) {
  const [status, setStatus] = useState("")
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [triggeringId, setTriggeringId] = useState<string | null>(null)

  usePoll(() => {
    api.runs({ status: status || undefined, limit: 60 }).then(setRuns).catch(() => {})
  }, 3000, [status, refreshKey])

  const failRunningJob = async (e: React.MouseEvent, run: Run) => {
    e.stopPropagation()
    setTriggeringId(run.id)
    setSelectedId(run.id)
    try {
      const updated = await api.failRun(run.id)
      setRuns((cur) => cur?.map((x) => (x.id === run.id ? updated : x)) ?? null)
    } catch {
      // ignore error
    } finally {
      setTriggeringId(null)
    }
  }

  const list = runs ?? []
  const selected = list.find((r) => r.id === selectedId) ?? list[0] ?? null

  return (
    <div>
      <header className="ops-topbar">
        <div className="ops-title-wrap">
          <h1>Job Run History</h1>
          <div className="ops-subtitle">
            Execution history across all monitored Batch Job workloads. Fail any Running (RU) job to trigger the AI Agent.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatus(f.id)}
              className={status === f.id ? "ops-primary-btn" : "ops-secondary-btn"}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      <div className="ops-content-grid">
        <section className="ops-panel">
          <div className="ops-panel-head">
            <h2>Execution log</h2>
            <small>{list.length} runs</small>
          </div>
          <div className="ops-table-scroll">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Job Name</th>
                  <th>Status</th>
                  <th>Exit Code</th>
                  <th>Runtime</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const isSelected = selected?.id === r.id
                  const isRunning = r.status === "running"
                  const isFailed = r.status === "failed"
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedId(r.id)}
                      className={isSelected ? "selected" : ""}
                    >
                      <td>
                        <div className="ops-app-name">
                          {r.box_name || "ROOT_BATCH"} · #{r.run_num}
                        </div>
                        <div className="ops-service">{r.flow_name}</div>
                        {r.error && (
                          <div className="ops-incident-title truncate max-w-[240px]">
                            {r.error}
                          </div>
                        )}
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
                          {isFailed
                            ? `FA · exit ${r.exit_code ?? 1}`
                            : isRunning
                              ? "RU · Running"
                              : `SUCCESS · exit ${r.exit_code ?? 0} · ${fmtDuration(r.duration_ms)}`}
                        </span>
                      </td>
                      <td>
                        <span className="ops-tech font-mono">
                          {r.exit_code != null ? r.exit_code : isRunning ? "RU" : 0}
                        </span>
                      </td>
                      <td>
                        <div className="ops-app-name font-mono">{fmtDuration(r.duration_ms)}</div>
                        <div className="ops-subtext">
                          {r.machine} · {timeAgo(r.started_at)}
                        </div>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {isRunning && (
                          <button
                            type="button"
                            disabled={triggeringId === r.id}
                            onClick={(e) => failRunningJob(e, r)}
                            className="ops-danger-btn !px-2 !py-1"
                          >
                            {triggeringId === r.id ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Flame size={11} />
                            )}
                            Simulate Failure
                          </button>
                        )}
                        {isFailed && r.agent_triggered && onOpenAgent && (
                          <button
                            type="button"
                            onClick={onOpenAgent}
                            className="ops-secondary-btn !px-2 !py-1"
                          >
                            Diagnosis →
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {list.length === 0 && (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No runs match the selected filter.
              </div>
            )}
          </div>
        </section>

        <aside className="ops-panel ops-detail">
          {!selected ? (
            <div>
              <h3>Select a run</h3>
              <p className="ops-detail-meta">Choose a run row to inspect logs and metadata.</p>
            </div>
          ) : (
            <div>
              <div className="ops-detail-top">
                <div>
                  <div className="ops-eyebrow">
                    RUN #{selected.run_num} · NTRY {selected.ntry} · {selected.job_type}
                  </div>
                  <h3>{selected.flow_name}</h3>
                  <div className="ops-detail-meta">
                    {selected.box_name || "ROOT_BATCH"} · UAT · {selected.machine} ·{" "}
                    {timeAgo(selected.started_at)}
                  </div>
                </div>
                <span
                  className={`ops-pill ${
                    selected.status === "failed"
                      ? "ops-sev-critical"
                      : selected.status === "running"
                        ? "ops-state-investigating"
                        : "ops-state-monitoring"
                  }`}
                >
                  {selected.autosys_status}
                </span>
              </div>

              <hr className="ops-rule" />

              <section className="ops-detail-section">
                <h4>Source evidence</h4>
                <div className="ops-evidence">
                  <div className="ops-evidence-row">
                    <span>Environment</span>
                    <span>UAT</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Run ID</span>
                    <span>
                      {selected.id} (#{selected.run_num})
                    </span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Command</span>
                    <span>{selected.command}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Owner</span>
                    <span>{selected.owner}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Duration</span>
                    <span>{fmtDuration(selected.duration_ms)}</span>
                  </div>
                  <div className="ops-evidence-row">
                    <span>Exit code</span>
                    <span>{selected.exit_code ?? "running"}</span>
                  </div>
                </div>
              </section>

              {selected.std_out && (
                <section className="ops-detail-section">
                  <h4>Standard output (std_out)</h4>
                  <pre className="hrfna-scrollbar max-h-36 overflow-auto rounded-[5px] border bg-secondary/50 p-2 font-mono text-[10px] leading-relaxed">
                    {selected.std_out}
                  </pre>
                </section>
              )}

              {selected.std_err && (
                <section className="ops-detail-section">
                  <h4>Standard error (std_err)</h4>
                  <pre className="hrfna-scrollbar max-h-36 overflow-auto rounded-[5px] border bg-secondary/50 p-2 font-mono text-[10px] leading-relaxed text-destructive">
                    {selected.std_err}
                  </pre>
                </section>
              )}

              {selected.status === "running" && (
                <section className="ops-detail-section">
                  <h4>Fault injection</h4>
                  <div className="ops-action-box">
                    <div className="ops-action-desc mb-2">
                      This run is currently executing (`RU`). Failing it will immediately invoke the AI
                      Incident Response Agent.
                    </div>
                    <button
                      type="button"
                      disabled={triggeringId === selected.id}
                      onClick={(e) => failRunningJob(e, selected)}
                      className="ops-danger-btn"
                    >
                      {triggeringId === selected.id ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <Flame size={11} />
                      )}
                      Simulate Failure
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
