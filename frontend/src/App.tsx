import { Coins, Gauge } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { FloatingChatBot } from "./components/floating-chat"
import { api } from "./lib/api"
import { usePoll } from "./lib/time"
import type { Run } from "./lib/types"
import { AgentView } from "./views/agent"
import { FlowsView } from "./views/flows"
import { OverviewView } from "./views/overview"
import { RunsView } from "./views/runs"
import { StoreCreditView } from "./views/store-credit"

type View = "overview" | "flows" | "runs" | "agent" | "store-credit"

export type AppScope = "all" | "store-credit" | "autosys"

export default function App() {
  const [view, setView] = useState<View>("overview")
  const [appScope, setAppScope] = useState<AppScope>("all")
  const [runs, setRuns] = useState<Run[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  usePoll(() => {
    api.runs({ limit: 9 }).then(setRuns).catch(() => {})
  }, 3500)

  const isStoreCreditRun = (r: Run) =>
    r.flow_id === "job_store_credit" || r.flow_name.toLowerCase().includes("store_credit")

  const scRuns = runs.filter(isStoreCreditRun)
  const asRuns = runs.filter((r) => !isStoreCreditRun(r))

  const scStats = {
    running: scRuns.filter((r) => r.status === "running").length,
    failed: scRuns.filter((r) => r.status === "failed").length,
    healthy: scRuns.filter((r) => r.status === "succeeded").length || 1,
  }

  const asStats = {
    running: asRuns.filter((r) => r.status === "running").length,
    failed: asRuns.filter((r) => r.status === "failed").length,
    healthy: asRuns.filter((r) => r.status === "succeeded").length,
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement).tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return
      const map: Record<string, View> = {
        "1": "overview",
        "2": "agent",
        "3": "flows",
        "4": "runs",
        "5": "store-credit",
      }
      if (map[e.key]) setView(map[e.key])
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const go = useCallback((v: View) => setView(v), [])
  const bumpRuns = useCallback(() => setRefreshKey((k) => k + 1), [])

  return (
    <>
      <div className="seven-eleven-ribbon" />
      <div className="ops-shell">
        <aside className="ops-sidebar" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => {
              setAppScope("all")
              go("overview")
            }}
            className="ops-brand border-0 bg-transparent text-left"
          >
            <span className="ops-brand-mark" aria-hidden="true" />
            <div className="ops-brand-name flex flex-col leading-tight">
              <span>7-Eleven Flowpilot</span>
            </div>
          </button>

          <div>
            <div className="ops-nav-label" style={{ padding: "0 4px 10px" }}>
              APPLICATIONS
            </div>
            <div className="ops-app-cards">
              <button
                type="button"
                onClick={() => {
                  setAppScope("store-credit")
                  go("overview")
                }}
                className={`ops-app-card ${
                  view === "overview" && appScope === "store-credit" ? "active" : ""
                }`}
              >
                <div className="ops-app-card-top">
                  <span className="ops-app-badge ops-app-badge--store-credit">
                    <Coins size={15} />
                  </span>
                  <div className="min-w-0">
                    <div className="ops-app-card-title">Store Credit</div>
                    <div className="ops-app-card-sub">Monitoring agent · SQL</div>
                  </div>
                </div>
                <div className="ops-app-card-stats">
                  <span>
                    <b className={scStats.running === 0 ? "ops-stat-ok" : "ops-stat-warn"}>
                      {scStats.running}
                    </b>{" "}
                    running
                  </span>
                  <span>
                    <b className={scStats.failed === 0 ? "ops-stat-ok" : "ops-stat-warn"}>
                      {scStats.failed}
                    </b>{" "}
                    failed
                  </span>
                  <span>
                    <b className="ops-stat-ok">{scStats.healthy}</b> healthy
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAppScope("autosys")
                  go("overview")
                }}
                className={`ops-app-card ${
                  view === "overview" && appScope === "autosys" ? "active" : ""
                }`}
              >
                <div className="ops-app-card-top">
                  <span className="ops-app-badge ops-app-badge--autosys">
                    <Gauge size={15} />
                  </span>
                  <div className="min-w-0">
                    <div className="ops-app-card-title">Batch Job</div>
                    <div className="ops-app-card-sub">Batch jobs · CMD / FW</div>
                  </div>
                </div>
                <div className="ops-app-card-stats">
                  <span>
                    <b className={asStats.running === 0 ? "ops-stat-ok" : "ops-stat-warn"}>
                      {asStats.running}
                    </b>{" "}
                    running
                  </span>
                  <span>
                    <b className={asStats.failed === 0 ? "ops-stat-ok" : "ops-stat-warn"}>
                      {asStats.failed}
                    </b>{" "}
                    failed
                  </span>
                  <span>
                    <b className="ops-stat-ok">{asStats.healthy}</b> healthy
                  </span>
                </div>
              </button>
            </div>
          </div>

        </aside>

        <main className="ops-main">
          {view === "overview" && (
            <OverviewView
              appScope={appScope}
              onOpenRun={() => go("runs")}
              onOpenAgent={() => go("agent")}
              onOpenFlows={() => go("flows")}
              onOpenStoreCredit={() => go("store-credit")}
            />
          )}
          {view === "flows" && (
            <FlowsView
              onRunsChanged={bumpRuns}
              onOpenAgent={() => go("agent")}
              onOpenStoreCredit={() => go("store-credit")}
            />
          )}
          {view === "runs" && (
            <RunsView refreshKey={refreshKey} onOpenAgent={() => go("agent")} />
          )}
          {view === "agent" && <AgentView />}
          {view === "store-credit" && (
            <StoreCreditView key={refreshKey} onOpenAgent={() => go("agent")} />
          )}
        </main>

        <FloatingChatBot activeView={view} />
      </div>
    </>
  )
}
