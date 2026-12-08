"""Generic IT On-Call Incident Response Agent and Skill-Routed Copilot for AIFlowPilot."""
from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncIterator
from typing import Any, Literal, Optional

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field

from . import config, skills, store, store_credit


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class ChatRequest(BaseModel):
    model: Optional[str] = None
    skill_id: Optional[str] = None
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)
    stream: bool = False


def sse_encode(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


async def stream_markdown_chunks(text: str, words_per_chunk: int = 3, delay_s: float = 0.012) -> AsyncIterator[str]:
    """Yield lossless markdown chunks (preserving all whitespace, indentation, and newlines)."""
    tokens = [t for t in re.split(r"(\s+)", text) if t]
    step = max(2, words_per_chunk * 2)
    for i in range(0, len(tokens), step):
        chunk = "".join(tokens[i : i + step])
        if chunk:
            yield chunk
            await asyncio.sleep(delay_s)


def _fleet_system_prompt(user_query: str = "", explicit_skill_id: Optional[str] = None) -> tuple[str, dict[str, Any]]:
    st = store.stats()
    flows = store.list_flows()
    open_fd = store.list_findings(status="open")[:6]
    uninv_runs = [
        r for r in store.list_runs(status="failed", limit=10)
        if not r.get("agent_triggered", False)
    ]

    explicit_skill = skills.get_skill(explicit_skill_id) if explicit_skill_id else None
    matched_skills = [explicit_skill] if explicit_skill else skills.match_skills_for_query(user_query)
    active_skill = matched_skills[0] if matched_skills else skills.list_skills()[-1]

    skills_catalog_lines = ", ".join(
        f"{s['id']} ({s['category']}: {s['name']})" for s in skills.list_skills()
    )
    active_skill_block = "\n\n".join(
        f"{s['system_prompt']}\nDiagnostic Playbook: {' -> '.join(s['diagnostic_playbook'])}"
        for s in matched_skills[:2]
    )

    flow_lines = ", ".join(
        f"{f['name']} [box={f['box_name'] or 'ROOT'}, type={f['job_type']}, status={f['autosys_status']}, "
        f"exit={f['last_exit_code']}, uninv_fail={f['uninvestigated_failures']}]"
        for f in flows
    )
    uninv_lines = "; ".join(
        f"{r['flow_name']} (run #{r['run_num']}, exit={r['exit_code']}: {r['error']})"
        for r in uninv_runs
    ) or "none"
    finding_lines = "; ".join(
        f"[{f['severity']}] {f['title']} (skill={f.get('skill_id', 'generic-it-incident-triage')}) -> "
        f"root_cause: {f['root_cause']} | action: {f['suggested_action']}"
        for f in open_fd
    ) or "none"

    prompt_text = (
        f"{skills.GENERIC_COPILOT_SYSTEM_PROMPT}\n\n"
        f"{skills.GENERIC_INCIDENT_RESPONSE_PROMPT}\n\n"
        f"Registered Scenario Skills ({len(skills.list_skills())}): {skills_catalog_lines}.\n"
        f"{active_skill_block}\n\n"
        f"Live Telemetry & Incident Queue (24h): monitored_services={st['active_flows']}, "
        f"total_containers={st['total_boxes']}, held_or_isolated={st['on_hold_or_ice']}, "
        f"runs_24h={st['runs_24h']}, incidents_24h={st['failures_24h']}, "
        f"untriaged_incidents={st['uninvestigated_failures']}, open_findings={st['open_findings']}, "
        f"pending_runbook_approvals={st['pending_approvals']}.\n"
        f"Monitored Workloads: {flow_lines}.\n"
        f"Untriaged Incidents Awaiting On-Call Agent Trigger: {uninv_lines}.\n"
        f"Open Incident Findings: {finding_lines}."
    )
    return prompt_text, active_skill


def _to_lc_messages(items: list[ChatMessage]) -> list[BaseMessage]:
    out: list[BaseMessage] = []
    for m in items:
        if m.role == "user":
            out.append(HumanMessage(content=m.content))
        else:
            out.append(AIMessage(content=m.content))
    return out


def _resolve_chat_model(model: Optional[str]) -> str:
    """Return a valid chat-capable model ID, falling back to DEFAULT_MODEL if non-chat model selected."""
    if not model or model not in config.AVAILABLE_MODELS:
        return config.DEFAULT_MODEL
    meta = config.get_model_meta(model)
    if meta and "chat" not in meta.get("capabilities", []):
        return config.DEFAULT_MODEL
    return model


def _supports_custom_temperature(model: str) -> bool:
    """Azure Foundry GPT-6 / reasoning models only accept default temperature (1)."""
    m = model.lower()
    if "gpt-6" in m or "decision" in m or "realtime" in m:
        return False
    return True


async def _invoke_chat_model(
    model: str,
    api_key: str,
    base_url: str | None,
    messages: list[BaseMessage],
    temperature: float = 0.2,
    timeout: float = 30.0,
) -> str:
    """Invoke ChatOpenAI, omitting custom temperature for models that only support default (1)."""
    chat_model = _resolve_chat_model(model)
    kwargs: dict[str, Any] = {
        "model": chat_model,
        "api_key": api_key,
        "base_url": base_url,
        "timeout": timeout,
        "max_retries": 1,
    }
    if _supports_custom_temperature(chat_model):
        kwargs["temperature"] = temperature

    try:
        llm = ChatOpenAI(**kwargs)
        res = await llm.ainvoke(messages)
    except Exception as first_err:
        if "temperature" in str(first_err).lower() and "temperature" in kwargs:
            kwargs.pop("temperature", None)
            llm = ChatOpenAI(**kwargs)
            res = await llm.ainvoke(messages)
        else:
            raise first_err
    return res.content if isinstance(res.content, str) else str(res.content)


async def _stream_chat_model(
    model: str,
    api_key: str,
    base_url: str | None,
    messages: list[BaseMessage],
    temperature: float = 0.2,
    timeout: float = 30.0,
) -> AsyncIterator[str]:
    """Stream tokens from ChatOpenAI, omitting custom temperature for models that reject it."""
    chat_model = _resolve_chat_model(model)
    kwargs: dict[str, Any] = {
        "model": chat_model,
        "api_key": api_key,
        "base_url": base_url,
        "timeout": timeout,
        "max_retries": 1,
        "streaming": True,
    }
    if _supports_custom_temperature(chat_model):
        kwargs["temperature"] = temperature

    llm = ChatOpenAI(**kwargs)
    yielded_any = False
    try:
        async for chunk in llm.astream(messages):
            text = chunk.content if isinstance(chunk.content, str) else ""
            if text:
                yielded_any = True
                yield text
    except Exception as first_err:
        if not yielded_any and "temperature" in str(first_err).lower() and "temperature" in kwargs:
            kwargs.pop("temperature", None)
            llm_no_temp = ChatOpenAI(**kwargs)
            async for chunk in llm_no_temp.astream(messages):
                text = chunk.content if isinstance(chunk.content, str) else ""
                if text:
                    yield text
        else:
            raise first_err


async def investigate_failure(
    run: dict[str, Any],
    flow: dict[str, Any],
    evidence: dict[str, Any],
    model: Optional[str] = None,
    skill_id: Optional[str] = None,
) -> dict[str, Any]:
    """Triage and diagnose an incident using the Generic Incident Response Agent + matched Scenario Skill."""
    selected_model = model if model in config.AVAILABLE_MODELS else config.DEFAULT_MODEL
    meta = config.get_model_meta(selected_model)
    display_name = meta["display_name"] if meta else selected_model

    explicit_skill = skills.get_skill(skill_id) if skill_id else None
    if explicit_skill:
        matched_skill = explicit_skill
        matched_triggers = [f"manual_skill:{explicit_skill['id']}"]
    else:
        matched_skill, matched_triggers = skills.match_skill_for_incident(
            flow=flow,
            run=run,
            error_text=run.get("error") or "",
            std_err=evidence.get("std_err_tail") or "",
            exit_code=evidence.get("exit_code"),
            job_type=flow.get("job_type"),
        )

    scenario = store.get_failure_scenario(flow["id"])
    base_result = {
        "severity": scenario["severity"],
        "title": scenario["title"],
        "detail": scenario["error"],
        "root_cause": scenario["root_cause"],
        "suggested_action": scenario["suggested_action"],
        "model": selected_model,
        "provider": f"{display_name} ({selected_model})",
        "skill_id": matched_skill["id"],
        "skill_name": matched_skill["name"],
        "skill_category": matched_skill["category"],
        "matched_triggers": matched_triggers,
    }

    api_key, base_url = config.openai_settings()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env")

    playbook_steps = "\n".join(
        f"- {step}" for step in matched_skill.get("diagnostic_playbook", [])
    )
    sys_msg = SystemMessage(
        content=(
            f"{skills.GENERIC_INCIDENT_RESPONSE_PROMPT}\n\n"
            f"{matched_skill['system_prompt']}\n"
            f"Skill Diagnostic Playbook:\n{playbook_steps}\n\n"
            "Given the incident telemetry, service definition, exit code/signal, stderr log tail, "
            "and dependency blast radius, write a crisp 2-3 sentence technical root-cause analysis "
            "explaining the primary fault and downstream impact."
        )
    )
    human_msg = HumanMessage(
        content=(
            f"Activated Skill: {matched_skill['name']} ({matched_skill['id']} · {matched_skill['category']})\n"
            f"Matched Signals: {', '.join(matched_triggers)}\n"
            f"Workload / Service: {flow['name']} (Container: {flow.get('box_name') or 'None'}, Type: {flow['job_type']})\n"
            f"Host: {flow['machine']} | Owner: {flow['owner']}\n"
            f"Command: {flow['command']}\n"
            f"Precondition: {flow.get('condition')}\n"
            f"Exit Code: {evidence['exit_code']} | Signal: {evidence.get('signal')}\n"
            f"STDERR Tail:\n{evidence['std_err_tail']}\n"
            f"Host Telemetry: {evidence['machine_telemetry']}\n"
            f"Downstream Blast Radius: {evidence['downstream_impacts']}"
        )
    )
    content = await _invoke_chat_model(
        model=selected_model,
        api_key=api_key,
        base_url=base_url,
        messages=[sys_msg, human_msg],
        temperature=0.1,
    )
    if not content.strip():
        raise RuntimeError(f"Empty response from model {selected_model}")
    base_result["root_cause"] = content.strip()
    base_result["provider"] = f"{display_name} ({selected_model})"
    return base_result


async def run_chat(req: ChatRequest) -> dict[str, Any]:
    model = req.model if req.model in config.AVAILABLE_MODELS else config.DEFAULT_MODEL
    meta = config.get_model_meta(model)
    history = _to_lc_messages(req.messages)
    last_user = next((m.content for m in reversed(history) if isinstance(m, HumanMessage)), "")
    sys_prompt_text, active_skill = _fleet_system_prompt(str(last_user), explicit_skill_id=req.skill_id)

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=sys_prompt_text),
        MessagesPlaceholder(variable_name="history"),
    ])

    skill_meta = {
        "id": active_skill["id"],
        "name": active_skill["name"],
        "category": active_skill["category"],
    }

    api_key, base_url = config.openai_settings()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env")

    formatted_messages = prompt.format_messages(history=history)
    reply_text = await _invoke_chat_model(
        model=model,
        api_key=api_key,
        base_url=base_url,
        messages=formatted_messages,
        temperature=0.2,
    )
    return {
        "model": model,
        "display_name": meta["display_name"] if meta else model,
        "capabilities": meta["capabilities"] if meta else ["chat"],
        "provider": "7ai-platform",
        "active_skill": skill_meta,
        "reply": reply_text,
    }


async def stream_chat(req: ChatRequest) -> AsyncIterator[str]:
    """Stream chat response as Server-Sent Events (SSE)."""
    model = req.model if req.model in config.AVAILABLE_MODELS else config.DEFAULT_MODEL
    meta = config.get_model_meta(model)
    display_name = meta["display_name"] if meta else model
    capabilities = meta["capabilities"] if meta else ["chat"]

    history = _to_lc_messages(req.messages)
    last_user = next((m.content for m in reversed(history) if isinstance(m, HumanMessage)), "")
    sys_prompt_text, active_skill = _fleet_system_prompt(str(last_user), explicit_skill_id=req.skill_id)

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=sys_prompt_text),
        MessagesPlaceholder(variable_name="history"),
    ])

    skill_meta = {
        "id": active_skill["id"],
        "name": active_skill["name"],
        "category": active_skill["category"],
    }

    api_key, base_url = config.openai_settings()
    if not api_key:
        yield sse_encode({"type": "error", "error": "OPENAI_API_KEY is not configured in backend/.env"})
        yield "data: [DONE]\n\n"
        return

    yield sse_encode({
        "type": "meta",
        "model": model,
        "display_name": display_name,
        "capabilities": capabilities,
        "provider": "7ai-platform",
        "active_skill": skill_meta,
    })

    full_parts: list[str] = []

    try:
        formatted_messages = prompt.format_messages(history=history)
        async for delta in _stream_chat_model(
            model=model,
            api_key=api_key,
            base_url=base_url,
            messages=formatted_messages,
            temperature=0.2,
        ):
            full_parts.append(delta)
            yield sse_encode({"type": "delta", "delta": delta})
    except Exception as exc:
        yield sse_encode({"type": "error", "error": f"7ai-platform error for {model}: {exc}"})
        yield "data: [DONE]\n\n"
        return

    full_reply = "".join(full_parts)
    yield sse_encode({
        "type": "done",
        "model": model,
        "display_name": display_name,
        "capabilities": capabilities,
        "provider": "7ai-platform",
        "active_skill": skill_meta,
        "reply": full_reply,
    })
    yield "data: [DONE]\n\n"


_STORE_CREDIT_KEYWORDS = (
    "store credit",
    "dealstorecredit",
    "usp_loadstorecredit",
    "saleid",
    "sale #",
    "caseid",
    "case #",
    "deal",
    "discountamount",
    "maxamountmonthly",
    "10007",
    "10014",
    "10022",
    "10026",
    "dd/mm",
    "store_status",
    "itemmaster",
    "itemlocation",
    "promo slin",
    "markdown item",
    "uncredited",
    "uncalculated",
    "br-01",
    "br-02",
    "br-03",
    "br-04",
    "br-05",
    "retail dwh",
)

_AUTOSYS_KEYWORDS = (
    "autosys",
    "jil",
    "sendevent",
    "force_startjob",
    "job_on_hold",
    "job_on_ice",
    "711_momuat",
    "momuat",
    "superfleet",
    "worldpay",
    "emaf",
    "mom-i-007",
    "^m",
    "carriage return",
    "ora-",
    "exit code",
    "running job",
    "failed job",
    "runbook",
    "incident",
    "skill",
    "box",
    "file watcher",
)


def route_flowpilot_delegation(query: str) -> tuple[list[str], str]:
    """Determine which specialist agent(s) AI FlowPilot should delegate to."""
    q = (query or "").lower()
    has_sc = any(k in q for k in _STORE_CREDIT_KEYWORDS)
    has_as = any(k in q for k in _AUTOSYS_KEYWORDS)
    has_both_intent = any(
        phrase in q
        for phrase in (
            "both agents",
            "all agents",
            "full status",
            "overall status",
            "everything",
            "autosys and store credit",
            "jobs and store credit",
            "incidents and store credit",
        )
    )

    if (has_sc and has_as) or has_both_intent:
        return (
            ["autosys", "store-credit"],
            "Coordinating AutoSys Agent (workload incidents & JIL runbooks) + Store Credit Agent (Retail DWH Text-to-SQL & BR-01..BR-05 validation)",
        )
    if has_sc:
        return (
            ["store-credit"],
            "Delegated to Store Credit Agent — executing safe read-only SQL against Retail DWH and validating business rules BR-01..BR-05",
        )
    return (
        ["autosys"],
        "Delegated to AutoSys Agent — inspecting MOMUAT workload status, JIL definitions, and scenario runbooks",
    )


async def stream_flowpilot_chat(req: ChatRequest) -> AsyncIterator[str]:
    """Supervisor SSE stream for AI FlowPilot that delegates to AutoSys Agent, Store Credit Agent, or both."""
    model = req.model if req.model in config.AVAILABLE_MODELS else config.DEFAULT_MODEL
    meta = config.get_model_meta(model)
    display_name = meta["display_name"] if meta else model
    capabilities = meta["capabilities"] if meta else ["chat"]

    history = _to_lc_messages(req.messages)
    last_user = str(next((m.content for m in reversed(history) if isinstance(m, HumanMessage)), ""))

    delegated_to, delegation_reason = route_flowpilot_delegation(last_user)

    api_key, base_url = config.openai_settings()
    provider = "7ai-platform" if api_key else "local-fallback"

    # Gather context from delegated specialist agent(s)
    active_skill_meta: Optional[dict[str, str]] = None
    sql_context: Optional[dict[str, Any]] = None
    autosys_prompt_text = ""
    active_skill: Optional[dict[str, Any]] = None

    if "autosys" in delegated_to:
        autosys_prompt_text, active_skill = _fleet_system_prompt(last_user, explicit_skill_id=req.skill_id)
        active_skill_meta = {
            "id": active_skill["id"],
            "name": active_skill["name"],
            "category": active_skill["category"],
        }

    if "store-credit" in delegated_to:
        sql_query, matched_rule_ids, intent_label = store_credit._plan_sql_for_question(last_user)
        sql_result = store_credit.execute_readonly_sql(sql_query)
        val_report = store_credit.validate_all_sales()
        matched_rules = [r for r in store_credit.BUSINESS_RULES if r["id"] in matched_rule_ids]
        sc_fallback = store_credit._synthesize_grounded_reply(
            last_user,
            intent_label,
            sql_result,
            matched_rules,
            val_report["summary"],
        )
        sql_context = {
            "intent": intent_label,
            "sql": sql_result["sql"],
            "executed_sql": sql_result["executed_sql"],
            "read_only_verified": sql_result["read_only_verified"],
            "columns": sql_result["columns"],
            "rows": sql_result["rows"],
            "row_count": sql_result["row_count"],
            "matched_rules": matched_rules,
            "validation_summary": val_report["summary"],
            "fallback_reply": sc_fallback,
        }

    yield sse_encode({
        "type": "meta",
        "agent": "flowpilot",
        "delegated_to": delegated_to,
        "delegation_reason": delegation_reason,
        "model": model,
        "display_name": display_name,
        "capabilities": capabilities,
        "provider": provider,
        "active_skill": active_skill_meta,
        "sql_context": {
            k: v for k, v in (sql_context or {}).items() if k != "fallback_reply"
        } if sql_context else None,
    })

    full_parts: list[str] = []

    def _build_fallback() -> str:
        sections: list[str] = []
        if "autosys" in delegated_to and active_skill is not None:
            sections.append(
                "### AutoSys Agent Report\n"
                + _local_fallback(model, last_user, active_skill)
            )
        if "store-credit" in delegated_to and sql_context is not None:
            sections.append(sql_context["fallback_reply"])
        return "\n\n---\n\n".join(sections)

    if not api_key:
        fallback_reply = _build_fallback()
        async for delta in stream_markdown_chunks(fallback_reply):
            full_parts.append(delta)
            yield sse_encode({"type": "delta", "delta": delta})
    else:
        try:
            agent_names = ", ".join(
                "AutoSys Agent" if a == "autosys" else "Store Credit Agent"
                for a in delegated_to
            )
            supervisor_sys = (
                "You are **AI FlowPilot**, the primary Supervisor & Orchestrator Agent for the 7-Eleven Operations Console.\n"
                f"For this request, you have delegated execution to: **{agent_names}** ({delegation_reason}).\n"
                "Synthesize the specialist agent telemetry, SQL results, and runbook playbooks into a clear, well-structured Markdown response."
            )
            if autosys_prompt_text:
                supervisor_sys += f"\n\n[AutoSys Agent Telemetry & Skill Context]\n{autosys_prompt_text}"
            if sql_context:
                supervisor_sys += (
                    f"\n\n[Store Credit Agent Read-Only SQL & Business Rule Context]\n"
                    f"Intent: {sql_context['intent']}\n"
                    f"Executed SQL:\n{sql_context['sql']}\n"
                    f"SQL Result Rows ({sql_context['row_count']} rows, top 15):\n{sql_context['rows'][:15]}\n"
                    f"Matched Rules: {sql_context['matched_rules']}\n"
                    f"Validation Summary: {sql_context['validation_summary']}\n"
                    f"Baseline Research:\n{sql_context['fallback_reply']}"
                )

            prompt = ChatPromptTemplate.from_messages([
                SystemMessage(content=supervisor_sys),
                MessagesPlaceholder(variable_name="history"),
            ])
            formatted_messages = prompt.format_messages(history=history)
            async for delta in _stream_chat_model(
                model=model,
                api_key=api_key,
                base_url=base_url,
                messages=formatted_messages,
                temperature=0.15,
            ):
                full_parts.append(delta)
                yield sse_encode({"type": "delta", "delta": delta})
        except Exception as exc:
            provider = "local-fallback"
            if not full_parts:
                fallback_reply = (
                    f"{_build_fallback()}\n\n"
                    f"*(7ai-platform gateway error for `{display_name}`: {exc})*"
                )
                async for delta in stream_markdown_chunks(fallback_reply):
                    full_parts.append(delta)
                    yield sse_encode({"type": "delta", "delta": delta})

    full_reply = "".join(full_parts)
    yield sse_encode({
        "type": "done",
        "agent": "flowpilot",
        "delegated_to": delegated_to,
        "delegation_reason": delegation_reason,
        "model": model,
        "display_name": display_name,
        "capabilities": capabilities,
        "provider": provider,
        "active_skill": active_skill_meta,
        "sql_context": {
            k: v for k, v in (sql_context or {}).items() if k != "fallback_reply"
        } if sql_context else None,
        "reply": full_reply,
    })
    yield "data: [DONE]\n\n"
