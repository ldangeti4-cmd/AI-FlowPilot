import type { AutoSysStatus, JobType, RunStatus, Severity } from "../lib/types"
import { Badge } from "./ui/badge"

export function AutoSysBadge({
  status,
  compact,
}: {
  status: AutoSysStatus
  compact?: boolean
}) {
  switch (status) {
    case "SU":
      return <Badge variant="success">SU{!compact && " · Success"}</Badge>
    case "FA":
      return <Badge variant="destructive">FA{!compact && " · Failure"}</Badge>
    case "TE":
      return <Badge variant="destructive">TE{!compact && " · Terminated"}</Badge>
    case "RU":
      return (
        <Badge variant="signal">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-signal" />
          RU{!compact && " · Running"}
        </Badge>
      )
    case "OH":
      return <Badge variant="secondary">OH{!compact && " · On Hold"}</Badge>
    case "OI":
      return <Badge variant="muted">OI{!compact && " · On Ice"}</Badge>
    case "IN":
    default:
      return <Badge variant="outline">IN{!compact && " · Inactive"}</Badge>
  }
}

export function StatusBadge({
  status,
  autosysStatus,
}: {
  status: RunStatus
  autosysStatus?: AutoSysStatus
}) {
  if (autosysStatus) {
    return <AutoSysBadge status={autosysStatus} />
  }
  const map: Record<RunStatus, AutoSysStatus> = {
    succeeded: "SU",
    failed: "FA",
    terminated: "TE",
    running: "RU",
    queued: "IN",
  }
  return <AutoSysBadge status={map[status] ?? "IN"} />
}

export function JobTypeBadge({ type }: { type: JobType }) {
  switch (type) {
    case "BOX":
      return (
        <Badge
          variant="secondary"
          className="rounded px-1.5 py-0 font-mono text-[10px] tracking-wider"
        >
          BOX
        </Badge>
      )
    case "FW":
      return (
        <Badge
          variant="outline"
          className="rounded px-1.5 py-0 font-mono text-[10px] tracking-wider"
        >
          FW
        </Badge>
      )
    case "CMD":
    default:
      return (
        <Badge
          variant="muted"
          className="rounded px-1.5 py-0 font-mono text-[10px] tracking-wider"
        >
          CMD
        </Badge>
      )
  }
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  switch (severity) {
    case "high":
      return <Badge variant="destructive">high</Badge>
    case "medium":
      return <Badge variant="signal">medium</Badge>
    default:
      return <Badge variant="muted">low</Badge>
  }
}
