export type AutoSysStatus = "RU" | "SU" | "FA" | "TE" | "OH" | "OI" | "IN"
export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "terminated"
export type FlowStatus = "active" | "paused" | "on_hold" | "on_ice"
export type JobType = "BOX" | "CMD" | "FW"
export type FindingStatus = "open" | "acknowledged" | "resolved"
export type Severity = "high" | "medium" | "low"
export type SendEventType =
  | "FORCE_STARTJOB"
  | "JOB_ON_HOLD"
  | "JOB_OFF_HOLD"
  | "JOB_ON_ICE"
  | "JOB_OFF_ICE"
  | "KILLJOB"
  | "CHANGE_STATUS_SU"
  | "CHANGE_STATUS_IN"

export interface Flow {
  id: string
  name: string
  box_name: string | null
  job_type: JobType
  command: string
  machine: string
  owner: string
  condition: string | null
  description: string
  trigger: "schedule" | "webhook" | "manual" | "condition" | "file_watcher"
  schedule: string | null
  days_of_week: string
  max_run_alarm: number
  alarm_if_fail: boolean
  profile: string
  std_out_file: string
  std_err_file: string
  jil: string
  status: FlowStatus
  autosys_status: AutoSysStatus
  last_exit_code: number | null
  runs_total: number
  success_rate: number | null
  last_run_at: string | null
  last_run_id: string | null
  uninvestigated_failures: number
  open_findings: number
}

export interface RunStep {
  name: string
  status: RunStatus | "pending" | "skipped"
  autosys_status?: AutoSysStatus
  exit_code?: number | null
}

export interface Run {
  id: string
  run_num: number
  ntry: number
  flow_id: string
  flow_name: string
  box_name: string | null
  job_type: JobType
  machine: string
  owner: string
  command: string
  condition: string | null
  status: RunStatus
  autosys_status: AutoSysStatus
  exit_code: number | null
  trigger: string
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  error: string | null
  std_out: string
  std_err: string
  agent_triggered: boolean
  finding_id: string | null
  finding?: Finding | null
  steps: RunStep[]
}

export interface IncidentSkill {
  id: string
  name: string
  category: string
  flow_ids: string[]
  exit_codes: number[]
  job_types: JobType[]
  trigger_patterns: string[]
  description: string
  system_prompt: string
  diagnostic_playbook: string[]
}

export interface AgentSkillsResponse {
  agent_profile: string
  system_prompt: string
  skills: IncidentSkill[]
}

export interface AgentEvidence {
  exit_code: number
  signal: string | null
  machine: string
  owner: string
  command: string
  condition: string | null
  std_out_file: string
  std_err_file: string
  std_out_tail: string
  std_err_tail: string
  jil_definition: string
  upstream_dependencies: { job_name: string; status: AutoSysStatus; last_run: string }[]
  downstream_impacts: { job_name: string; status: AutoSysStatus; reason: string }[]
  machine_telemetry: {
    cpu_pct: number
    mem_pct: number
    disk_tmp_pct: number
    load_avg: string
  }
  investigation_steps: string[]
  skill_id?: string
  skill_name?: string
  skill_category?: string
  matched_triggers?: string[]
  skill_playbook?: string[]
}

export interface ProposedAction {
  id: string
  label: string
  command: string
  event_type: SendEventType | "REMEDIATION_SCRIPT"
  risk: "low" | "medium" | "high"
  rationale: string
  status: "pending" | "executed" | "rejected"
  executed_at: string | null
  execution_output: string | null
}

export interface Finding {
  id: string
  run_id: string
  run_num: number
  flow_id: string
  flow_name: string
  box_name: string | null
  machine: string
  exit_code: number
  severity: Severity
  title: string
  detail: string
  root_cause: string
  suggested_action: string
  status: FindingStatus
  created_at: string
  model?: string
  provider: string
  skill_id?: string
  skill_name?: string
  skill_category?: string
  matched_triggers?: string[]
  evidence: AgentEvidence
  proposed_actions: ProposedAction[]
}

export interface Stats {
  active_flows: number
  paused_flows: number
  total_boxes: number
  on_hold_or_ice: number
  runs_24h: number
  failures_24h: number
  uninvestigated_failures: number
  running_now: number
  success_rate_24h: number | null
  open_findings: number
  pending_approvals: number
}

export interface AgentStatus {
  mode: string
  agent_profile?: string
  skills_loaded?: number
  auto_trigger: boolean
  watching_flows: number
  uninvestigated_failures: number
  open_findings: number
  pending_approvals: number
  last_sweep_at: string
  sweep_interval_s: number
}

export interface ModelMetadata {
  id: string
  display_name: string
  vendor?: string
  capabilities: string[]
  object: "model"
  owned_by: string
}

export const ALLOWED_MODEL_CATALOG: ModelMetadata[] = [
  {
    id: "7ai-azure-foundry-decision-1",
    display_name: "Microsoft-Decision-1",
    vendor: "Azure Foundry",
    capabilities: ["decision"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "7ai-azure-foundry-gpt-6-luna",
    display_name: "GPT-6-Luna",
    vendor: "Azure Foundry",
    capabilities: ["chat"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "7ai-azure-foundry-gpt-6.1-sol",
    display_name: "GPT-6.1-Sol",
    vendor: "Azure Foundry",
    capabilities: ["chat"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "7ai-azure-foundry-gpt-realtime-2.1",
    display_name: "GPT-Realtime-2.1",
    vendor: "Azure Foundry",
    capabilities: ["speech"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "7ai-azure-foundry-gpt-realtime-2.1-mini",
    display_name: "GPT-Realtime-2.1-Mini",
    vendor: "Azure Foundry",
    capabilities: ["speech"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "7ai-bedrock-nova-2-lite",
    display_name: "Nova 2 Lite",
    vendor: "AWS Bedrock",
    capabilities: ["chat"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "7ai-bedrock-titan-embed-text-v2",
    display_name: "Titan Embed Text v2",
    vendor: "AWS Bedrock",
    capabilities: ["embedding"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "gpt-image-1-mini",
    display_name: "GPT-Image-1-Mini",
    vendor: "OpenAI",
    capabilities: ["Image generation"],
    object: "model",
    owned_by: "7ai-platform",
  },
  {
    id: "gpt-image-2.5-flare",
    display_name: "GPT-Image-2.5-Flare",
    vendor: "OpenAI",
    capabilities: ["Image generation"],
    object: "model",
    owned_by: "7ai-platform",
  },
]

export const CHAT_MODEL_CATALOG: ModelMetadata[] = ALLOWED_MODEL_CATALOG.filter((m) =>
  m.capabilities.some((c) => c.toLowerCase() === "chat")
)

export function formatChatModelInfo(modelOrId: ModelMetadata | string): {
  name: string
  vendor: string
} {
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId.id
  const rawDisplay =
    typeof modelOrId === "string"
      ? ALLOWED_MODEL_CATALOG.find((m) => m.id === id)?.display_name ?? id
      : modelOrId.display_name || id
  const rawVendor =
    typeof modelOrId === "string"
      ? ALLOWED_MODEL_CATALOG.find((m) => m.id === id)?.vendor
      : modelOrId.vendor

  if (id === "7ai-azure-foundry-gpt-6-luna" || /gpt-6-luna/i.test(rawDisplay)) {
    return { name: "GPT-6-Luna", vendor: rawVendor || "Azure Foundry" }
  }
  if (id === "7ai-azure-foundry-gpt-6.1-sol" || /gpt-6\.1-sol/i.test(rawDisplay)) {
    return { name: "GPT-6.1-Sol", vendor: rawVendor || "Azure Foundry" }
  }
  if (id === "7ai-bedrock-nova-2-lite" || /nova\s*2\s*lite/i.test(rawDisplay)) {
    return { name: "Nova 2 Lite", vendor: rawVendor || "AWS Bedrock" }
  }

  let vendor = rawVendor || "7ai-platform"
  let cleaned = rawDisplay
  if (/^azure foundry\s+/i.test(cleaned)) {
    vendor = "Azure Foundry"
    cleaned = cleaned.replace(/^azure foundry\s+/i, "")
  } else if (/^aws bedrock\s+/i.test(cleaned)) {
    vendor = "AWS Bedrock"
    cleaned = cleaned.replace(/^aws bedrock\s+/i, "")
  }
  return { name: cleaned, vendor }
}

export const DEFAULT_MODEL_ID = "7ai-azure-foundry-gpt-6-luna"

export type DelegatedAgentId = "autosys" | "store-credit"

export interface FlowPilotSqlContext {
  intent: string
  sql: string
  executed_sql: string
  read_only_verified: boolean
  columns: string[]
  rows: Record<string, unknown>[]
  row_count: number
  matched_rules: StoreCreditRule[]
  validation_summary: StoreCreditSummary
}

export interface ChatTurn {
  role: "user" | "assistant"
  content: string
  model?: string
  display_name?: string
  capabilities?: string[]
  provider?: string
  streaming?: boolean
  delegated_to?: DelegatedAgentId[]
  delegation_reason?: string
  sql_context?: FlowPilotSqlContext | null
  showSqlDetails?: boolean
  active_skill?: {
    id: string
    name: string
    category: string
  }
}

export interface FlowPilotStreamMeta {
  type: "meta"
  agent: "flowpilot"
  delegated_to: DelegatedAgentId[]
  delegation_reason: string
  model: string
  display_name?: string
  capabilities?: string[]
  provider: string
  active_skill?: {
    id: string
    name: string
    category: string
  } | null
  sql_context?: FlowPilotSqlContext | null
}

export interface FlowPilotDoneResponse extends Omit<FlowPilotStreamMeta, "type"> {
  type: "done"
  reply: string
}

export interface ChatStreamMeta {
  type: "meta"
  model: string
  display_name?: string
  capabilities?: string[]
  provider: string
  active_skill?: {
    id: string
    name: string
    category: string
  }
}

export interface StoreCreditChatStreamMeta {
  type: "meta"
  model: string
  display_name: string
  provider: string
  intent: string
  sql: string
  executed_sql: string
  read_only_verified: boolean
  columns: string[]
  rows: Record<string, unknown>[]
  row_count: number
  matched_rules: StoreCreditRule[]
  validation_summary: StoreCreditSummary
}

export interface ChatModelsInfo {
  object?: "list"
  data?: ModelMetadata[]
  models: string[]
  default: string
  configured: boolean
}

export interface ChatResponse {
  model: string
  display_name?: string
  capabilities?: string[]
  provider: string
  active_skill?: {
    id: string
    name: string
    category: string
  }
  reply: string
}

export interface StoreCreditRule {
  id: string
  name: string
  source: string
  table: string
  field: string
  condition_sql: string
  description: string
}

export interface StoreCreditArchNode {
  plane: string
  tag: string
  role: string
  title: string
  subtitle: string
  detail: string
}

export interface StoreCreditSaleValidation {
  SaleID: number
  ReceiptNo: number
  StoreID: number
  Store_Name: string
  Store_Status: string
  ItemID: number
  Item_Desc: string
  Item_Number_Type: string
  CaseID: number
  Quantity: number
  TotalBillAmount: number
  ItemCost: number
  TransactionDate: string
  TransactionDateISO: string
  SaleCreatedDate: string
  DiscountAmount: number
  MaxAmountMonthly: number
  DealStartDate: string
  DealEndDate: string
  DealStartDateISO: string
  DealEndDateISO: string
  DateFormatValid: number
  ItemLocationID: number | null
  StoreCreditID: number | null
  CalculatedCreditAmount: number | null
  CreditCreatedDate: string | null
  CaseCreditedTotal: number
  ExpectedCreditAmount: number
  ValidationStatus: "CREDITED" | "MISSING_CREDIT"
  Category: string
  Severity: Severity
  IsActiveSaleAndDeal: boolean
  ViolatedRules: string[]
  ResearchSummary: string
  NextSteps: string[]
  RemediationSQL?: string
}

export interface StoreCreditDispatch {
  id: string
  sale_id: number
  case_id: number
  store_id: number
  store_name: string
  item_id: number
  item_desc: string
  expected_credit: number
  category: string
  violated_rules: string[]
  research_summary: string
  next_steps: string[]
  remediation_sql: string
  remediated: boolean
  sent_at: string
  recipient: string
}

export interface StoreCreditSummary {
  total_sales: number
  total_deals: number
  total_stores: number
  total_items: number
  total_item_locations: number
  credited_sales_count: number
  credited_amount_total: number
  uncredited_sales_count: number
  uncredited_amount_total: number
  active_sale_active_deal_missing_count: number
  active_sale_active_deal_missing_amount: number
  category_breakdown: Record<string, number>
}

export interface StoreCreditOverview {
  summary: StoreCreditSummary
  business_rules: StoreCreditRule[]
  architecture: StoreCreditArchNode[]
  stored_procedure: string
  active_anomalies: StoreCreditSaleValidation[]
  uncredited_sales: StoreCreditSaleValidation[]
  credited_sales: StoreCreditSaleValidation[]
  dispatches: StoreCreditDispatch[]
}

export interface StoreCreditTablePreview {
  table: string
  columns: string[]
  rows: Record<string, unknown>[]
  row_count: number
}

export interface StoreCreditSQLResult {
  sql: string
  executed_sql: string
  read_only_verified: boolean
  columns: string[]
  rows: Record<string, unknown>[]
  row_count: number
}

export interface StoreCreditChatResponse {
  model: string
  display_name: string
  provider: string
  intent: string
  sql: string
  executed_sql: string
  read_only_verified: boolean
  columns: string[]
  rows: Record<string, unknown>[]
  row_count: number
  matched_rules: StoreCreditRule[]
  validation_summary: StoreCreditSummary
  reply: string
}

