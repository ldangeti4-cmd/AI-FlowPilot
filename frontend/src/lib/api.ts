import {
  CHAT_MODEL_CATALOG,
  DEFAULT_MODEL_ID,
  type AgentSkillsResponse,
  type AgentStatus,
  type ChatModelsInfo,
  type ChatResponse,
  type ChatStreamMeta,
  type ChatTurn,
  type Finding,
  type FindingStatus,
  type Flow,
  type FlowPilotDoneResponse,
  type FlowPilotStreamMeta,
  type Run,
  type SendEventType,
  type Stats,
  type StoreCreditChatResponse,
  type StoreCreditChatStreamMeta,
  type StoreCreditDispatch,
  type StoreCreditOverview,
  type StoreCreditSQLResult,
  type StoreCreditTablePreview,
} from "./types"

const MODEL_STORAGE_KEY = "aiflowpilot_selected_model"

export function getSelectedModel(): string {
  try {
    const saved = localStorage.getItem(MODEL_STORAGE_KEY)
    if (saved && CHAT_MODEL_CATALOG.some((m) => m.id === saved)) {
      return saved
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MODEL_ID
}

export function setSelectedModel(modelId: string): void {
  try {
    localStorage.setItem(MODEL_STORAGE_KEY, modelId)
  } catch {
    // ignore storage errors
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const errBody = (await res.json()) as { detail?: string }
      if (errBody?.detail) detail = String(errBody.detail)
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

async function consumeSseStream<TMeta, TDone>(
  path: string,
  body: unknown,
  handlers: {
    onMeta?: (meta: TMeta) => void
    onDelta?: (delta: string) => void
    onDone?: (done: TDone) => void
  },
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const errBody = (await res.json()) as { detail?: string }
      if (errBody?.detail) detail = String(errBody.detail)
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail)
  }
  if (!res.body) {
    throw new Error("SSE response body is unavailable")
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder("utf-8")
  let buffer = ""

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const frames = buffer.split(/\r?\n\r?\n/)
    buffer = frames.pop() ?? ""

    for (const frame of frames) {
      const lines = frame.split(/\r?\n/)
      for (const line of lines) {
        if (!line.startsWith("data:")) continue
        const raw = line.slice(5).trim()
        if (!raw || raw === "[DONE]") continue
        let parsed: ({ type?: string; delta?: string; error?: string } & TMeta & TDone) | null = null
        try {
          parsed = JSON.parse(raw) as { type?: string; delta?: string; error?: string } & TMeta & TDone
        } catch {
          continue
        }
        if (parsed.type === "error") {
          throw new Error(parsed.error || "AI request failed")
        } else if (parsed.type === "meta") {
          handlers.onMeta?.(parsed)
        } else if (parsed.type === "delta" && typeof parsed.delta === "string") {
          handlers.onDelta?.(parsed.delta)
        } else if (parsed.type === "done") {
          handlers.onDone?.(parsed)
        }
      }
    }
  }
}

export const api = {
  stats: () => req<Stats>("/stats"),
  agentStatus: () => req<AgentStatus>("/agent/status"),
  skills: () => req<AgentSkillsResponse>("/skills"),
  flows: () => req<Flow[]>("/flows"),
  runs: (params?: { status?: string; flow_id?: string; limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.status) q.set("status", params.status)
    if (params?.flow_id) q.set("flow_id", params.flow_id)
    if (params?.limit) q.set("limit", String(params.limit))
    const s = q.toString()
    return req<Run[]>(`/runs${s ? `?${s}` : ""}`)
  },
  run: (id: string) => req<Run>(`/runs/${id}`),
  triggerRun: (flowId: string) =>
    req<Run>(`/flows/${flowId}/runs`, { method: "POST" }),
  failFlow: (flowId: string, model?: string, skillId?: string) =>
    req<Run>(`/flows/${flowId}/fail`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: model ?? getSelectedModel(), skill_id: skillId }),
    }),
  failRun: (runId: string, model?: string, skillId?: string) =>
    req<Run>(`/runs/${runId}/fail`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: model ?? getSelectedModel(), skill_id: skillId }),
    }),
  sendEvent: (flowId: string, event: SendEventType) =>
    req<{ flow: Flow; run: Run | null; message: string }>(
      `/flows/${flowId}/sendevent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event }),
      }
    ),
  triggerAgentForRun: (runId: string, model?: string, skillId?: string) =>
    req<Finding>(`/runs/${runId}/trigger-agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: model ?? getSelectedModel(), skill_id: skillId }),
    }),
  triggerAgentForFlow: (flowId: string, model?: string, skillId?: string) =>
    req<Finding>(`/flows/${flowId}/trigger-agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: model ?? getSelectedModel(), skill_id: skillId }),
    }),
  findings: (status?: FindingStatus) =>
    req<Finding[]>(`/findings${status ? `?status=${status}` : ""}`),
  findingAction: (id: string, action: "acknowledge" | "resolve") =>
    req<Finding>(`/findings/${id}/${action}`, { method: "POST" }),
  approveFindingAction: (findingId: string, actionId: string) =>
    req<Finding>(`/findings/${findingId}/actions/${actionId}/approve`, {
      method: "POST",
    }),
  rejectFindingAction: (findingId: string, actionId: string) =>
    req<Finding>(`/findings/${findingId}/actions/${actionId}/reject`, {
      method: "POST",
    }),
  chatModels: () => req<ChatModelsInfo>("/chat/models"),
  chat: (model: string, messages: ChatTurn[], skillId?: string) =>
    req<ChatResponse>("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        skill_id: skillId,
        messages: messages.map(({ role, content }) => ({ role, content })),
      }),
    }),
  chatStream: (
    params: {
      model: string
      messages: ChatTurn[]
      skillId?: string
      signal?: AbortSignal
    },
    handlers: {
      onMeta?: (meta: ChatStreamMeta) => void
      onDelta?: (delta: string) => void
      onDone?: (done: ChatResponse) => void
    }
  ) =>
    consumeSseStream<ChatStreamMeta, ChatResponse>(
      "/chat/stream",
      {
        model: params.model,
        skill_id: params.skillId,
        stream: true,
        messages: params.messages.map(({ role, content }) => ({ role, content })),
      },
      handlers,
      params.signal
    ),
  flowpilotChatStream: (
    params: {
      model: string
      messages: ChatTurn[]
      skillId?: string
      signal?: AbortSignal
    },
    handlers: {
      onMeta?: (meta: FlowPilotStreamMeta) => void
      onDelta?: (delta: string) => void
      onDone?: (done: FlowPilotDoneResponse) => void
    }
  ) =>
    consumeSseStream<FlowPilotStreamMeta, FlowPilotDoneResponse>(
      "/flowpilot/chat/stream",
      {
        model: params.model,
        skill_id: params.skillId,
        stream: true,
        messages: params.messages.map(({ role, content }) => ({ role, content })),
      },
      handlers,
      params.signal
    ),
  storeCreditOverview: () => req<StoreCreditOverview>("/store-credit/overview"),
  storeCreditTable: (table: string, limit = 100) =>
    req<StoreCreditTablePreview>(`/store-credit/tables/${table}?limit=${limit}`),
  storeCreditSQL: (sql: string) =>
    req<StoreCreditSQLResult>("/store-credit/sql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql }),
    }),
  storeCreditChat: (question: string, model?: string) =>
    req<StoreCreditChatResponse>("/store-credit/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, model: model ?? getSelectedModel() }),
    }),
  storeCreditChatStream: (
    params: {
      question: string
      model?: string
      signal?: AbortSignal
    },
    handlers: {
      onMeta?: (meta: StoreCreditChatStreamMeta) => void
      onDelta?: (delta: string) => void
      onDone?: (done: StoreCreditChatResponse) => void
    }
  ) =>
    consumeSseStream<StoreCreditChatStreamMeta, StoreCreditChatResponse>(
      "/store-credit/chat/stream",
      {
        question: params.question,
        model: params.model ?? getSelectedModel(),
        stream: true,
      },
      handlers,
      params.signal
    ),
  storeCreditDispatch: (saleId: number, remediate = false) =>
    req<{ dispatch: StoreCreditDispatch; validation: StoreCreditOverview }>(
      `/store-credit/sales/${saleId}/dispatch`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remediate }),
      }
    ),
  storeCreditReset: () =>
    req<StoreCreditOverview>("/store-credit/reset", { method: "POST" }),
}
