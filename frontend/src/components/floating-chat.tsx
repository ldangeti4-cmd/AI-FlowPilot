import {
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  Cpu,
  Database,
  GitBranch,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  RotateCcw,
  Sparkles,
  Square,
  Terminal,
  X,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { api, getSelectedModel, setSelectedModel } from "../lib/api"
import {
  ALLOWED_MODEL_CATALOG,
  CHAT_MODEL_CATALOG,
  formatChatModelInfo,
  type ChatTurn,
  type ModelMetadata,
  type StoreCreditRule,
} from "../lib/types"
import { MarkdownMessage } from "./markdown"

export type ChatBotMode = "flowpilot" | "autosys" | "store-credit" | "ops"
type ActiveAgentTab = "flowpilot" | "autosys" | "store-credit"

export interface OpenFloatingChatDetail {
  mode?: ChatBotMode
  prompt?: string
}

export const OPEN_CHAT_EVENT = "aiflowpilot:open-chat"
export const MODEL_CHANGE_EVENT = "aiflowpilot:model-change"

export function openFloatingChat(detail?: OpenFloatingChatDetail) {
  window.dispatchEvent(new CustomEvent<OpenFloatingChatDetail>(OPEN_CHAT_EVENT, { detail }))
}

export function broadcastModelChange(modelId: string) {
  setSelectedModel(modelId)
  window.dispatchEvent(new CustomEvent<string>(MODEL_CHANGE_EVENT, { detail: modelId }))
}

export const FLOWPILOT_PROMPTS = [
  "Give me a full status across Batch Job incidents and missing store credits",
  "Investigate 711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD ^M error",
  "Which active sales and active deals do not have store credit calculated, and why?",
  "Check 711_MOMUAT_WORLDPAY_EMAF failure and Store 10022 CaseID 53 cap issue",
]

export const OPS_PROMPTS = [
  "711_MOMUAT_SUPERFLEET_GL_SETTLEMENT_CMD ^M error",
  "711_MOMUAT_WORLDPAY_EMAF invalid numeric record",
  "711_MOMUAT_MOM-I-007_CASH_CMD DB connectivity",
  "Pending sendevent approvals",
]

export const STORE_CREDIT_SAMPLE_QUESTIONS = [
  "Which active sales and active deals do not have store credit calculated, and why?",
  "Investigate CaseID 53 (Store 10022, SaleID 66) where MaxAmountMonthly cap blocked credit",
  "Why did Store 10007, 10014, and 10026 fail to calculate store credit?",
  "Which deals have DD/MM/YYYY date format or inverted DealStartDate and DealEndDate?",
  "Show total calculated store credit by store from DealStoreCredit",
  "Show sales at temporarily closed or closed stores",
]

interface StoreCreditExchange {
  id: string
  question: string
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
  reply: string
  streaming: boolean
  showSqlDetails: boolean
}

function normalizeTab(mode?: ChatBotMode): ActiveAgentTab {
  if (mode === "store-credit") return "store-credit"
  if (mode === "autosys" || mode === "ops") return "autosys"
  return "flowpilot"
}

export function FloatingChatBot({
  activeView,
}: {
  activeView: string
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [mode, setMode] = useState<ActiveAgentTab>("flowpilot")
  const [unreadCount, setUnreadCount] = useState(0)

  // Chat-only model catalog & selection
  const [catalog, setCatalog] = useState<ModelMetadata[]>(CHAT_MODEL_CATALOG)
  const [model, setModel] = useState<string>(() => getSelectedModel())

  // 1. AI FlowPilot (Supervisor / Orchestrator Agent) state
  const [fpMessages, setFpMessages] = useState<ChatTurn[]>([])
  const [fpInput, setFpInput] = useState("")
  const [fpBusy, setFpBusy] = useState(false)
  const [fpError, setFpError] = useState<string | null>(null)
  const fpAbortRef = useRef<AbortController | null>(null)

  // 2. Batch Job Agent state
  const [opsMessages, setOpsMessages] = useState<ChatTurn[]>([])
  const [opsInput, setOpsInput] = useState("")
  const [opsBusy, setOpsBusy] = useState(false)
  const [opsError, setOpsError] = useState<string | null>(null)
  const opsAbortRef = useRef<AbortController | null>(null)

  // 3. Store Credit Agent state
  const [scExchanges, setScExchanges] = useState<StoreCreditExchange[]>([])
  const [scInput, setScInput] = useState("")
  const [scBusy, setScBusy] = useState(false)
  const [scError, setScError] = useState<string | null>(null)
  const scAbortRef = useRef<AbortController | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const isOpenRef = useRef(isOpen)

  useEffect(() => {
    isOpenRef.current = isOpen
  }, [isOpen])

  // Load model catalog and filter strictly to chat models
  useEffect(() => {
    api
      .chatModels()
      .then((info) => {
        const rawList: ModelMetadata[] =
          info.data && info.data.length > 0
            ? info.data
            : info.models.length > 0
              ? info.models.map(
                  (id) =>
                    ALLOWED_MODEL_CATALOG.find((m) => m.id === id) ?? {
                      id,
                      display_name: id,
                      capabilities: ["chat"],
                      object: "model",
                      owned_by: "7ai-platform",
                    }
                )
              : CHAT_MODEL_CATALOG

        const chatOnly = rawList.filter((m) =>
          m.capabilities.some((c) => c.toLowerCase() === "chat")
        )
        const finalChatCatalog = chatOnly.length > 0 ? chatOnly : CHAT_MODEL_CATALOG
        setCatalog(finalChatCatalog)

        const saved = getSelectedModel()
        const validIds = finalChatCatalog.map((m) => m.id)
        if (validIds.includes(saved)) {
          setModel(saved)
        } else if (info.default && validIds.includes(info.default)) {
          setModel(info.default)
          setSelectedModel(info.default)
        } else if (validIds.length > 0) {
          setModel(validIds[0])
          setSelectedModel(validIds[0])
        }
      })
      .catch(() => {})
  }, [])

  // Sync model selection across views
  useEffect(() => {
    const onModelSync = (e: Event) => {
      const next = (e as CustomEvent<string>).detail
      if (next && catalog.some((m) => m.id === next)) {
        setModel(next)
      }
    }
    window.addEventListener(MODEL_CHANGE_EVENT, onModelSync)
    return () => window.removeEventListener(MODEL_CHANGE_EVENT, onModelSync)
  }, [catalog])

  const handleModelChange = (nextModel: string) => {
    setModel(nextModel)
    broadcastModelChange(nextModel)
  }

  // Auto-scroll transcript as tokens stream in
  useEffect(() => {
    const el = scrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [fpMessages, opsMessages, scExchanges, fpBusy, opsBusy, scBusy, mode, isOpen])

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => inputRef.current?.focus(), 60)
      return () => clearTimeout(t)
    }
  }, [isOpen, mode])

  // 1. Send message to AI FlowPilot (Orchestrator that delegates to Batch Job Agent & Store Credit Agent)
  const sendFlowPilotMessage = useCallback(
    async (text?: string, overrideModel?: string) => {
      const content = (text ?? fpInput).trim()
      if (!content || fpBusy) return
      const activeModel = overrideModel ?? model

      const userTurn: ChatTurn = { role: "user", content }
      const historyForApi: ChatTurn[] = [...fpMessages, userTurn]
      const assistantPlaceholder: ChatTurn = {
        role: "assistant",
        content: "",
        model: activeModel,
        streaming: true,
        showSqlDetails: true,
      }

      setFpMessages([...historyForApi, assistantPlaceholder])
      if (!text) setFpInput("")
      setFpError(null)
      setFpBusy(true)

      const ctrl = new AbortController()
      fpAbortRef.current = ctrl

      try {
        await api.flowpilotChatStream(
          {
            model: activeModel,
            messages: historyForApi,
            signal: ctrl.signal,
          },
          {
            onMeta: (meta) => {
              setFpMessages((prev) => {
                if (prev.length === 0) return prev
                const copy = [...prev]
                const last = copy[copy.length - 1]
                if (last.role === "assistant") {
                  copy[copy.length - 1] = {
                    ...last,
                    model: meta.model,
                    display_name: meta.display_name,
                    capabilities: meta.capabilities,
                    provider: meta.provider,
                    delegated_to: meta.delegated_to,
                    delegation_reason: meta.delegation_reason,
                    active_skill: meta.active_skill ?? undefined,
                    sql_context: meta.sql_context ?? null,
                    showSqlDetails: true,
                  }
                }
                return copy
              })
            },
            onDelta: (delta) => {
              setFpMessages((prev) => {
                if (prev.length === 0) return prev
                const copy = [...prev]
                const last = copy[copy.length - 1]
                if (last.role === "assistant") {
                  copy[copy.length - 1] = {
                    ...last,
                    content: last.content + delta,
                    streaming: true,
                  }
                }
                return copy
              })
            },
            onDone: (done) => {
              setFpMessages((prev) => {
                if (prev.length === 0) return prev
                const copy = [...prev]
                const last = copy[copy.length - 1]
                if (last.role === "assistant") {
                  copy[copy.length - 1] = {
                    ...last,
                    content: done.reply || last.content,
                    model: done.model,
                    display_name: done.display_name,
                    capabilities: done.capabilities,
                    provider: done.provider,
                    delegated_to: done.delegated_to,
                    delegation_reason: done.delegation_reason,
                    active_skill: done.active_skill ?? undefined,
                    sql_context: done.sql_context ?? last.sql_context ?? null,
                    streaming: false,
                  }
                }
                return copy
              })
              if (!isOpenRef.current) {
                setUnreadCount((c) => c + 1)
              }
            },
          }
        )
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") {
          setFpError(e instanceof Error ? e.message : "AI FlowPilot stream failed")
        }
        setFpMessages((prev) => {
          if (prev.length === 0) return prev
          const copy = [...prev]
          const last = copy[copy.length - 1]
          if (last.role === "assistant") {
            if (!last.content && !last.sql_context) {
              return copy.slice(0, -1)
            }
            copy[copy.length - 1] = { ...last, streaming: false }
          }
          return copy
        })
      } finally {
        setFpBusy(false)
        fpAbortRef.current = null
      }
    },
    [fpInput, fpBusy, model, fpMessages]
  )

  // 2. Send message directly to Batch Job Agent
  const sendOpsMessage = useCallback(
    async (text?: string, overrideModel?: string) => {
      const content = (text ?? opsInput).trim()
      if (!content || opsBusy) return
      const activeModel = overrideModel ?? model

      const userTurn: ChatTurn = { role: "user", content }
      const historyForApi: ChatTurn[] = [...opsMessages, userTurn]
      const assistantPlaceholder: ChatTurn = {
        role: "assistant",
        content: "",
        model: activeModel,
        streaming: true,
      }

      setOpsMessages([...historyForApi, assistantPlaceholder])
      if (!text) setOpsInput("")
      setOpsError(null)
      setOpsBusy(true)

      const ctrl = new AbortController()
      opsAbortRef.current = ctrl

      try {
        await api.chatStream(
          {
            model: activeModel,
            messages: historyForApi,
            signal: ctrl.signal,
          },
          {
            onMeta: (meta) => {
              setOpsMessages((prev) => {
                if (prev.length === 0) return prev
                const copy = [...prev]
                const last = copy[copy.length - 1]
                if (last.role === "assistant") {
                  copy[copy.length - 1] = {
                    ...last,
                    model: meta.model,
                    display_name: meta.display_name,
                    capabilities: meta.capabilities,
                    provider: meta.provider,
                    active_skill: meta.active_skill,
                  }
                }
                return copy
              })
            },
            onDelta: (delta) => {
              setOpsMessages((prev) => {
                if (prev.length === 0) return prev
                const copy = [...prev]
                const last = copy[copy.length - 1]
                if (last.role === "assistant") {
                  copy[copy.length - 1] = {
                    ...last,
                    content: last.content + delta,
                    streaming: true,
                  }
                }
                return copy
              })
            },
            onDone: (done) => {
              setOpsMessages((prev) => {
                if (prev.length === 0) return prev
                const copy = [...prev]
                const last = copy[copy.length - 1]
                if (last.role === "assistant") {
                  copy[copy.length - 1] = {
                    ...last,
                    content: done.reply || last.content,
                    model: done.model,
                    display_name: done.display_name,
                    capabilities: done.capabilities,
                    provider: done.provider,
                    active_skill: done.active_skill,
                    streaming: false,
                  }
                }
                return copy
              })
              if (!isOpenRef.current) {
                setUnreadCount((c) => c + 1)
              }
            },
          }
        )
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") {
          setOpsError(e instanceof Error ? e.message : "SSE stream request failed")
        }
        setOpsMessages((prev) => {
          if (prev.length === 0) return prev
          const copy = [...prev]
          const last = copy[copy.length - 1]
          if (last.role === "assistant") {
            if (!last.content) {
              return copy.slice(0, -1)
            }
            copy[copy.length - 1] = { ...last, streaming: false }
          }
          return copy
        })
      } finally {
        setOpsBusy(false)
        opsAbortRef.current = null
      }
    },
    [opsInput, opsBusy, model, opsMessages]
  )

  // 3. Send question directly to Store Credit Agent
  const askStoreCreditQuestion = useCallback(
    async (qText?: string, overrideModel?: string) => {
      const q = (qText ?? scInput).trim()
      if (!q || scBusy) return
      const activeModel = overrideModel ?? model

      if (!qText) setScInput("")
      setScError(null)
      setScBusy(true)

      const exchangeId = `sc_${Date.now()}`
      const initialExchange: StoreCreditExchange = {
        id: exchangeId,
        question: q,
        model: activeModel,
        display_name: formatChatModelInfo(activeModel).name,
        provider: "local-rag-sql-engine",
        intent: "Translating to Read-Only SQL…",
        sql: "",
        executed_sql: "",
        read_only_verified: true,
        columns: [],
        rows: [],
        row_count: 0,
        matched_rules: [],
        reply: "",
        streaming: true,
        showSqlDetails: true,
      }

      setScExchanges((prev) => [...prev, initialExchange])

      const ctrl = new AbortController()
      scAbortRef.current = ctrl

      try {
        await api.storeCreditChatStream(
          {
            question: q,
            model: activeModel,
            signal: ctrl.signal,
          },
          {
            onMeta: (meta) => {
              setScExchanges((prev) =>
                prev.map((ex) =>
                  ex.id === exchangeId
                    ? {
                        ...ex,
                        model: meta.model,
                        display_name: formatChatModelInfo({
                          id: meta.model,
                          display_name: meta.display_name,
                          capabilities: ["chat"],
                          object: "model",
                          owned_by: "7ai-platform",
                        }).name,
                        provider: meta.provider,
                        intent: meta.intent,
                        sql: meta.sql,
                        executed_sql: meta.executed_sql,
                        read_only_verified: meta.read_only_verified,
                        columns: meta.columns,
                        rows: meta.rows,
                        row_count: meta.row_count,
                        matched_rules: meta.matched_rules,
                      }
                    : ex
                )
              )
            },
            onDelta: (delta) => {
              setScExchanges((prev) =>
                prev.map((ex) =>
                  ex.id === exchangeId
                    ? { ...ex, reply: ex.reply + delta, streaming: true }
                    : ex
                )
              )
            },
            onDone: (done) => {
              setScExchanges((prev) =>
                prev.map((ex) =>
                  ex.id === exchangeId
                    ? {
                        ...ex,
                        model: done.model,
                        display_name: formatChatModelInfo({
                          id: done.model,
                          display_name: done.display_name,
                          capabilities: ["chat"],
                          object: "model",
                          owned_by: "7ai-platform",
                        }).name,
                        provider: done.provider,
                        intent: done.intent,
                        sql: done.sql,
                        executed_sql: done.executed_sql,
                        read_only_verified: done.read_only_verified,
                        columns: done.columns,
                        rows: done.rows,
                        row_count: done.row_count,
                        matched_rules: done.matched_rules,
                        reply: done.reply || ex.reply,
                        streaming: false,
                      }
                    : ex
                )
              )
              if (!isOpenRef.current) {
                setUnreadCount((c) => c + 1)
              }
            },
          }
        )
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") {
          setScError(
            e instanceof Error ? e.message : "Failed to stream Text-to-SQL response"
          )
        }
        setScExchanges((prev) =>
          prev
            .map((ex) => (ex.id === exchangeId ? { ...ex, streaming: false } : ex))
            .filter((ex) => ex.id !== exchangeId || ex.reply || ex.sql)
        )
      } finally {
        setScBusy(false)
        scAbortRef.current = null
      }
    },
    [scInput, scBusy, model]
  )

  // Listen for external open/prompt requests from any view
  useEffect(() => {
    const onOpenChat = (e: Event) => {
      const detail = (e as CustomEvent<OpenFloatingChatDetail | undefined>).detail
      setIsOpen(true)
      setUnreadCount(0)
      const targetTab: ActiveAgentTab = detail?.mode
        ? normalizeTab(detail.mode)
        : activeView === "store-credit"
          ? "store-credit"
          : "flowpilot"
      setMode(targetTab)

      if (detail?.prompt) {
        const promptText = detail.prompt
        setTimeout(() => {
          if (targetTab === "store-credit") {
            askStoreCreditQuestion(promptText)
          } else if (targetTab === "autosys") {
            sendOpsMessage(promptText)
          } else {
            sendFlowPilotMessage(promptText)
          }
        }, 20)
      }
    }
    window.addEventListener(OPEN_CHAT_EVENT, onOpenChat)
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpenChat)
  }, [activeView, askStoreCreditQuestion, sendOpsMessage, sendFlowPilotMessage])

  const handleStopStream = () => {
    if (mode === "flowpilot") fpAbortRef.current?.abort()
    else if (mode === "autosys") opsAbortRef.current?.abort()
    else scAbortRef.current?.abort()
  }

  const handleClear = () => {
    if (mode === "flowpilot") {
      fpAbortRef.current?.abort()
      setFpMessages([])
      setFpError(null)
    } else if (mode === "autosys") {
      opsAbortRef.current?.abort()
      setOpsMessages([])
      setOpsError(null)
    } else {
      scAbortRef.current?.abort()
      setScExchanges([])
      setScError(null)
    }
  }

  const toggleSqlDetails = (id: string) => {
    setScExchanges((prev) =>
      prev.map((ex) =>
        ex.id === id ? { ...ex, showSqlDetails: !ex.showSqlDetails } : ex
      )
    )
  }

  const toggleFpSqlDetails = (idx: number) => {
    setFpMessages((prev) =>
      prev.map((m, i) =>
        i === idx ? { ...m, showSqlDetails: !(m.showSqlDetails ?? true) } : m
      )
    )
  }

  const isBusy = fpBusy || opsBusy || scBusy
  const activeModeBusy =
    mode === "flowpilot" ? fpBusy : mode === "autosys" ? opsBusy : scBusy

  const activeInput =
    mode === "flowpilot" ? fpInput : mode === "autosys" ? opsInput : scInput

  const setActiveInput = (val: string) => {
    if (mode === "flowpilot") setFpInput(val)
    else if (mode === "autosys") setOpsInput(val)
    else setScInput(val)
  }

  const headerTitle =
    mode === "flowpilot"
      ? "AI FlowPilot Orchestrator"
      : mode === "autosys"
        ? "Batch Job Incident Agent"
        : "Store Credit SQL Agent"

  return (
    <div className="ops-floating-chat-root">
      {/* Floating Chat Panel (when open) */}
      {isOpen && (
        <section
          aria-label="Floating AI Chatbot"
          className={`ops-floating-chat-window ${
            isExpanded ? "ops-floating-chat-window--expanded" : ""
          }`}
        >
          {/* Top Header */}
          <div className="ops-floating-chat-header">
            <div className="flex min-w-0 items-center gap-2">
              <div className="ops-floating-chat-avatar">
                <Sparkles size={14} />
              </div>
              <div className="min-w-0">
                <span className="truncate text-[13px] font-semibold tracking-tight">
                  {headerTitle}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleClear}
                disabled={
                  mode === "flowpilot"
                    ? fpMessages.length === 0 && !fpError
                    : mode === "autosys"
                      ? opsMessages.length === 0 && !opsError
                      : scExchanges.length === 0 && !scError
                }
                className="ops-secondary-btn !p-1.5"
                title="Clear conversation"
                aria-label="Clear conversation"
              >
                <RotateCcw size={12} />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                className="ops-secondary-btn !p-1.5"
                title={isExpanded ? "Restore compact size" : "Expand chat window"}
                aria-label={isExpanded ? "Restore compact size" : "Expand chat window"}
              >
                {isExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="ops-secondary-btn !p-1.5"
                title="Minimize chat"
                aria-label="Minimize chat"
              >
                <Minus size={12} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="ops-secondary-btn !p-1.5"
                title="Close chat"
                aria-label="Close chat"
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {/* 3-Agent Switcher + Clean Chat-Only Model Selector Bar */}
          <div className="ops-floating-chat-toolbar">
            <div className="flex items-center gap-0.5 rounded-[6px] border bg-secondary/60 p-0.5">
              <button
                type="button"
                onClick={() => setMode("flowpilot")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[10.5px] font-medium transition-colors ${
                  mode === "flowpilot"
                    ? "ops-agent-tab--active"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Supervisor Agent — delegates to Batch Job Agent & Store Credit Agent"
              >
                <GitBranch size={11} />
                AI FlowPilot
              </button>

              <button
                type="button"
                onClick={() => setMode("autosys")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[10.5px] font-medium transition-colors ${
                  mode === "autosys"
                    ? "ops-agent-tab--active"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Batch Job Workload & Incident Specialist Agent"
              >
                <Terminal size={11} />
                Batch Job Agent
              </button>

              <button
                type="button"
                onClick={() => setMode("store-credit")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[10.5px] font-medium transition-colors ${
                  mode === "store-credit"
                    ? "ops-agent-tab--active"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Store Credit Text-to-SQL & Rule Validation Specialist Agent"
              >
                <Database size={11} />
                Store Credit Agent
              </button>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              <div className="ops-secondary-btn ops-model-picker-btn relative">
                <select
                  value={model}
                  onChange={(e) => handleModelChange(e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
                  aria-label="Select chat model"
                >
                  {catalog.map((m) => {
                    const info = formatChatModelInfo(m)
                    return (
                      <option key={m.id} value={m.id}>
                        {info.name}
                      </option>
                    )
                  })}
                </select>
                <span className="pointer-events-none flex items-center justify-center">
                  <Cpu size={13} />
                </span>
              </div>
            </div>
          </div>

          {/* Scrollable Message Transcript */}
          <div
            ref={scrollRef}
            className="hrfna-scrollbar flex-1 overflow-y-auto p-3 flex flex-col gap-3"
          >
            {mode === "flowpilot" ? (
              <>
                {fpMessages.length === 0 ? (
                  <div className="flex flex-col gap-2.5 rounded-[6px] border border-dashed bg-secondary/20 p-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <GitBranch size={14} className="text-primary" />
                      AI FlowPilot
                    </div>
                    <div className="flex flex-col gap-1.5 pt-1">
                      {FLOWPILOT_PROMPTS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => sendFlowPilotMessage(p)}
                          disabled={fpBusy}
                          className="ops-secondary-btn !py-1.5 !px-2.5 text-[11px] text-left justify-start"
                        >
                          <Sparkles size={11} className="shrink-0 text-primary" />
                          <span className="line-clamp-2">{p}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  fpMessages.map((m, idx) =>
                    m.role === "user" ? (
                      <div
                        key={idx}
                        className="hrfna-user-bubble ml-auto max-w-[85%] rounded-[8px] rounded-br-[2px] px-3 py-2 text-xs whitespace-pre-wrap"
                      >
                        {m.content}
                      </div>
                    ) : (
                      <div
                        key={idx}
                        className="max-w-[96%] rounded-[8px] rounded-bl-[2px] border bg-card p-3 text-xs shadow-2xs"
                      >
                        {/* Delegation Trace Header */}
                        {m.delegated_to && m.delegated_to.length > 0 && (
                          <div className="mb-2.5 rounded-[6px] border border-primary/25 bg-primary/5 px-2.5 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                                  AI FlowPilot
                                </span>
                                <ArrowRight size={11} className="text-muted-foreground" />
                                {m.delegated_to.map((ag) => (
                                  <button
                                    key={ag}
                                    type="button"
                                    onClick={() => setMode(ag)}
                                    className={`ops-pill !py-0.5 !text-[9.5px] ${
                                      ag === "store-credit"
                                        ? "ops-state-monitoring"
                                        : "ops-sev-medium"
                                    }`}
                                    title={`Switch to ${
                                      ag === "store-credit"
                                        ? "Store Credit Agent"
                                        : "Batch Job Agent"
                                    }`}
                                  >
                                    {ag === "store-credit"
                                      ? "Store Credit Agent"
                                      : "Batch Job Agent"}
                                  </button>
                                ))}
                                {m.active_skill && (
                                  <span className="ops-tech !text-[9.5px]">
                                    skill: {m.active_skill.id}
                                  </span>
                                )}
                              </div>
                            </div>
                            {m.delegation_reason && (
                              <div className="mt-1 text-[10.5px] text-muted-foreground">
                                {m.delegation_reason}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Delegated Store Credit Agent SQL & Result Table */}
                        {m.sql_context && m.sql_context.sql && (
                          <div className="mb-2.5 rounded-[5px] border bg-secondary/25">
                            <button
                              type="button"
                              onClick={() => toggleFpSqlDetails(idx)}
                              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[10.5px] font-medium text-foreground hover:bg-secondary/50"
                            >
                              <span className="inline-flex items-center gap-1.5 font-mono">
                                {m.showSqlDetails ?? true ? (
                                  <ChevronDown size={12} />
                                ) : (
                                  <ChevronRight size={12} />
                                )}
                                Store Credit Agent SQL · {m.sql_context.intent} (
                                {m.sql_context.row_count} rows)
                              </span>
                              <span className="font-mono text-[9.5px] text-muted-foreground">
                                {m.showSqlDetails ?? true ? "Hide SQL" : "Show SQL"}
                              </span>
                            </button>

                            {(m.showSqlDetails ?? true) && (
                              <div className="border-t p-2 flex flex-col gap-2">
                                <div>
                                  <div className="ops-eyebrow mb-1 !text-[9.5px]">
                                    Read-Only SQL Query (Retail DWH)
                                  </div>
                                  <pre className="hrfna-scrollbar max-h-36 overflow-auto rounded-[4px] border bg-background p-2 font-mono text-[10px] leading-relaxed">
                                    <code>{m.sql_context.sql}</code>
                                  </pre>
                                </div>

                                {m.sql_context.rows.length > 0 && (
                                  <div>
                                    <div className="ops-eyebrow mb-1 !text-[9.5px]">
                                      SQL Query Result ({m.sql_context.row_count} rows)
                                    </div>
                                    <div className="hrfna-scrollbar max-h-44 overflow-auto rounded-[4px] border bg-background">
                                      <table className="ops-table !text-[10.5px]">
                                        <thead>
                                          <tr>
                                            {m.sql_context.columns.map((col) => (
                                              <th key={col} className="!py-1 !px-2">
                                                {col}
                                              </th>
                                            ))}
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {m.sql_context.rows.slice(0, 25).map((row, rIdx) => (
                                            <tr key={rIdx}>
                                              {m.sql_context!.columns.map((col) => (
                                                <td
                                                  key={col}
                                                  className="!py-1 !px-2 font-mono text-[10px]"
                                                >
                                                  {String(row[col] ?? "NULL")}
                                                </td>
                                              ))}
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <MarkdownMessage content={m.content} streaming={m.streaming} />
                      </div>
                    )
                  )
                )}

                {fpMessages.length > 0 && !fpBusy && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    {FLOWPILOT_PROMPTS.slice(0, 3).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => sendFlowPilotMessage(p)}
                        className="ops-secondary-btn !py-0.5 !px-2 !text-[10px] max-w-full truncate"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}

                {fpError && (
                  <div className="rounded-[5px] border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    {fpError}
                  </div>
                )}
              </>
            ) : mode === "autosys" ? (
              <>
                {opsMessages.length === 0 ? (
                  <div className="flex flex-col gap-2.5 rounded-[6px] border border-dashed bg-secondary/20 p-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <Bot size={14} className="text-primary" />
                      Batch Job Agent
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {OPS_PROMPTS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => sendOpsMessage(p)}
                          disabled={opsBusy}
                          className="ops-secondary-btn !py-1 !px-2 text-[11px] text-left"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  opsMessages.map((m, idx) =>
                    m.role === "user" ? (
                      <div
                        key={idx}
                        className="hrfna-user-bubble ml-auto max-w-[85%] rounded-[8px] rounded-br-[2px] px-3 py-2 text-xs whitespace-pre-wrap"
                      >
                        {m.content}
                      </div>
                    ) : (
                      <div
                        key={idx}
                        className="max-w-[96%] rounded-[8px] rounded-bl-[2px] border bg-card p-3 text-xs shadow-2xs"
                      >
                        <MarkdownMessage content={m.content} streaming={m.streaming} />
                        {m.active_skill && (
                          <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5 border-t border-border/60 pt-1.5">
                            <span className="ops-pill ops-sev-medium !py-0.5 !text-[9.5px]">
                              skill: {m.active_skill.id}
                            </span>
                          </div>
                        )}
                      </div>
                    )
                  )
                )}

                {opsMessages.length > 0 && !opsBusy && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    {OPS_PROMPTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => sendOpsMessage(p)}
                        className="ops-secondary-btn !py-0.5 !px-2 !text-[10px]"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}

                {opsError && (
                  <div className="rounded-[5px] border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    {opsError}
                  </div>
                )}
              </>
            ) : (
              <>
                {scExchanges.length === 0 ? (
                  <div className="flex flex-col gap-2.5 rounded-[6px] border border-dashed bg-secondary/20 p-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <Database size={14} className="text-primary" />
                      Store Credit Agent
                    </div>
                    <div className="flex flex-col gap-1.5 pt-1">
                      {STORE_CREDIT_SAMPLE_QUESTIONS.map((sq) => (
                        <button
                          key={sq}
                          type="button"
                          onClick={() => askStoreCreditQuestion(sq)}
                          disabled={scBusy}
                          className="ops-secondary-btn !py-1.5 !px-2.5 text-[11px] text-left justify-start"
                        >
                          <Sparkles size={11} className="shrink-0 text-primary" />
                          <span className="line-clamp-2">{sq}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  scExchanges.map((ex) => (
                    <div key={ex.id} className="flex flex-col gap-2">
                      <div className="hrfna-user-bubble ml-auto max-w-[85%] rounded-[8px] rounded-br-[2px] px-3 py-2 text-xs">
                        {ex.question}
                      </div>

                      <div className="rounded-[8px] rounded-bl-[2px] border bg-card p-3 text-xs shadow-2xs">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b pb-2">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="ops-pill ops-state-monitoring !py-0.5 !text-[9.5px]">
                              READ-ONLY SQL VERIFIED
                            </span>
                            <span className="ops-tech !text-[9.5px]">{ex.intent}</span>
                            {ex.matched_rules.map((r) => (
                              <span
                                key={r.id}
                                className="ops-pill ops-sev-medium !py-0.5 !text-[9.5px]"
                                title={r.name}
                              >
                                {r.id}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Collapsible SQL & Result Table */}
                        {ex.sql && (
                          <div className="mb-2.5 rounded-[5px] border bg-secondary/25">
                            <button
                              type="button"
                              onClick={() => toggleSqlDetails(ex.id)}
                              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[10.5px] font-medium text-foreground hover:bg-secondary/50"
                            >
                              <span className="inline-flex items-center gap-1.5 font-mono">
                                {ex.showSqlDetails ? (
                                  <ChevronDown size={12} />
                                ) : (
                                  <ChevronRight size={12} />
                                )}
                                Generated Read-Only SQL &amp; Result ({ex.row_count} rows)
                              </span>
                              <span className="font-mono text-[9.5px] text-muted-foreground">
                                {ex.showSqlDetails ? "Hide SQL" : "Show SQL"}
                              </span>
                            </button>

                            {ex.showSqlDetails && (
                              <div className="border-t p-2 flex flex-col gap-2">
                                <div>
                                  <div className="ops-eyebrow mb-1 !text-[9.5px]">
                                    Read-Only SQL Query (Retail DWH)
                                  </div>
                                  <pre className="hrfna-scrollbar max-h-36 overflow-auto rounded-[4px] border bg-background p-2 font-mono text-[10px] leading-relaxed">
                                    <code>{ex.sql}</code>
                                  </pre>
                                </div>

                                {ex.rows.length > 0 && (
                                  <div>
                                    <div className="ops-eyebrow mb-1 !text-[9.5px]">
                                      SQL Query Result ({ex.row_count} rows)
                                    </div>
                                    <div className="hrfna-scrollbar max-h-44 overflow-auto rounded-[4px] border bg-background">
                                      <table className="ops-table !text-[10.5px]">
                                        <thead>
                                          <tr>
                                            {ex.columns.map((col) => (
                                              <th key={col} className="!py-1 !px-2">
                                                {col}
                                              </th>
                                            ))}
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {ex.rows.slice(0, 25).map((row, rIdx) => (
                                            <tr key={rIdx}>
                                              {ex.columns.map((col) => (
                                                <td
                                                  key={col}
                                                  className="!py-1 !px-2 font-mono text-[10px]"
                                                >
                                                  {String(row[col] ?? "NULL")}
                                                </td>
                                              ))}
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Streamed Grounded Markdown Answer */}
                        <MarkdownMessage content={ex.reply} streaming={ex.streaming} />
                      </div>
                    </div>
                  ))
                )}

                {scExchanges.length > 0 && !scBusy && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    {STORE_CREDIT_SAMPLE_QUESTIONS.slice(0, 3).map((sq) => (
                      <button
                        key={sq}
                        type="button"
                        onClick={() => askStoreCreditQuestion(sq)}
                        className="ops-secondary-btn !py-0.5 !px-2 !text-[10px] max-w-full truncate"
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                )}

                {scError && (
                  <div className="rounded-[5px] border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    {scError}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Composer Footer */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (mode === "flowpilot") {
                sendFlowPilotMessage()
              } else if (mode === "store-credit") {
                askStoreCreditQuestion()
              } else {
                sendOpsMessage()
              }
            }}
            className="ops-floating-chat-footer"
          >
            <input
              ref={inputRef}
              type="text"
              value={activeInput}
              onChange={(e) => setActiveInput(e.target.value)}
              placeholder={
                mode === "flowpilot"
                  ? "Ask AI FlowPilot (auto-delegates to Batch Job Agent & Store Credit Agent)…"
                  : mode === "store-credit"
                    ? "Ask Store Credit Agent about sales, deals, CaseID 53, Store 10007…"
                    : "Ask Batch Job Agent about failed MOMUAT jobs, JIL, or sendevent actions…"
              }
              className="ops-control flex-1 !h-9 !text-xs"
            />
            {activeModeBusy ? (
              <button
                type="button"
                onClick={handleStopStream}
                className="ops-danger-btn !h-9 !px-3"
                title="Stop streaming"
              >
                <Square size={11} />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!activeInput.trim()}
                className="ops-primary-btn !h-9 !px-3.5"
              >
                <CornerDownLeft size={12} />
                {mode === "store-credit" ? "Ask SQL" : "Send"}
              </button>
            )}
          </form>
        </section>
      )}

      {/* Floating Bottom-Right Launcher Button */}
      <button
        type="button"
        onClick={() => {
          setIsOpen((o) => {
            if (!o) setUnreadCount(0)
            return !o
          })
        }}
        className={`ops-floating-chat-fab ${isOpen ? "ops-floating-chat-fab--open" : ""}`}
        aria-label={isOpen ? "Minimize AI Chat" : "Open AI Chat"}
      >
        {isBusy ? (
          <Loader2 size={17} className="animate-spin" />
        ) : isOpen ? (
          <ChevronDown size={18} />
        ) : (
          <Sparkles size={17} className="ops-copilot-icon" />
        )}
        {!isOpen && unreadCount > 0 && (
          <span className="ops-floating-chat-badge">{unreadCount}</span>
        )}
      </button>
    </div>
  )
}
