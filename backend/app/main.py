"""AIFlowPilot API — FastAPI entrypoint for AutoSys Proactive Agent Console."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from . import chat, config, skills, store, store_credit

_SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


class SendEventRequest(BaseModel):
    event: str


class TriggerAgentRequest(BaseModel):
    model: Optional[str] = None
    skill_id: Optional[str] = None


class DispatchResearchRequest(BaseModel):
    remediate: bool = False


@asynccontextmanager
async def lifespan(_: FastAPI):
    store.seed()
    store_credit.init_db()
    task = asyncio.create_task(store.watcher())
    yield
    task.cancel()


app = FastAPI(title="AIFlowPilot AutoSys Agent API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/stats")
def stats():
    return store.stats()


@app.get("/api/agent/status")
def agent_status():
    return store.agent_status()


@app.get("/api/skills")
@app.get("/api/agent/skills")
def get_skills():
    return {
        "agent_profile": "generic-it-incident-response",
        "system_prompt": skills.GENERIC_INCIDENT_RESPONSE_PROMPT,
        "skills": skills.list_skills(),
    }


@app.get("/api/skills/{skill_id}")
def get_skill(skill_id: str):
    sk = skills.get_skill(skill_id)
    if not sk:
        raise HTTPException(status_code=404, detail="Skill not found")
    return sk


@app.get("/api/flows")
@app.get("/api/jobs")
def flows():
    return store.list_flows()


@app.get("/api/runs")
def runs(
    status: Optional[str] = Query(default=None),
    flow_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, le=400),
):
    return store.list_runs(status=status, flow_id=flow_id, limit=limit)


@app.get("/api/runs/{run_id}")
def run(run_id: str):
    r = store.get_run(run_id)
    if not r:
        raise HTTPException(status_code=404, detail="Run not found")
    return r


@app.post("/api/flows/{flow_id}/runs", status_code=201)
def trigger_run(flow_id: str):
    r = store.trigger_run(flow_id)
    if not r:
        raise HTTPException(status_code=404, detail="Flow not found")
    return r


@app.post("/api/flows/{flow_id}/fail", status_code=201)
async def fail_flow(
    flow_id: str,
    req: Optional[TriggerAgentRequest] = Body(default=None),
    model: Optional[str] = Query(default=None),
    skill_id: Optional[str] = Query(default=None),
):
    selected_model = req.model if req and req.model else model
    selected_skill = req.skill_id if req and req.skill_id else skill_id
    try:
        r = await store.fail_flow(flow_id, model=selected_model, skill_id=selected_skill)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if not r:
        raise HTTPException(status_code=404, detail="Flow not found")
    return r


@app.post("/api/runs/{run_id}/fail", status_code=201)
async def fail_run(
    run_id: str,
    req: Optional[TriggerAgentRequest] = Body(default=None),
    model: Optional[str] = Query(default=None),
    skill_id: Optional[str] = Query(default=None),
):
    selected_model = req.model if req and req.model else model
    selected_skill = req.skill_id if req and req.skill_id else skill_id
    try:
        r = await store.fail_run(run_id, model=selected_model, skill_id=selected_skill)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if not r:
        raise HTTPException(status_code=404, detail="Run not found")
    return r


@app.post("/api/flows/{flow_id}/sendevent")
def send_event(flow_id: str, req: SendEventRequest):
    valid_events = {
        "FORCE_STARTJOB",
        "JOB_ON_HOLD",
        "JOB_OFF_HOLD",
        "JOB_ON_ICE",
        "JOB_OFF_ICE",
        "KILLJOB",
        "CHANGE_STATUS_SU",
        "CHANGE_STATUS_IN",
    }
    if req.event not in valid_events:
        raise HTTPException(status_code=400, detail=f"Unsupported sendevent: {req.event}")
    res = store.send_event(flow_id, req.event)
    if not res:
        raise HTTPException(status_code=404, detail="Flow not found")
    return res


@app.post("/api/runs/{run_id}/trigger-agent")
async def trigger_agent_run(
    run_id: str,
    req: Optional[TriggerAgentRequest] = Body(default=None),
    model: Optional[str] = Query(default=None),
    skill_id: Optional[str] = Query(default=None),
):
    selected_model = req.model if req and req.model else model
    selected_skill = req.skill_id if req and req.skill_id else skill_id
    try:
        finding = await store.trigger_agent_for_run(run_id, model=selected_model, skill_id=selected_skill)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if not finding:
        raise HTTPException(status_code=404, detail="Run not found")
    return finding


@app.post("/api/flows/{flow_id}/trigger-agent")
async def trigger_agent_flow(
    flow_id: str,
    req: Optional[TriggerAgentRequest] = Body(default=None),
    model: Optional[str] = Query(default=None),
    skill_id: Optional[str] = Query(default=None),
):
    selected_model = req.model if req and req.model else model
    selected_skill = req.skill_id if req and req.skill_id else skill_id
    try:
        finding = await store.trigger_agent_for_flow(flow_id, model=selected_model, skill_id=selected_skill)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if not finding:
        raise HTTPException(status_code=404, detail="Flow not found")
    return finding


@app.get("/api/findings")
def findings(status: Optional[str] = Query(default=None)):
    return store.list_findings(status=status)


@app.post("/api/findings/{finding_id}/actions/{action_id}/approve")
def approve_finding_action(finding_id: str, action_id: str):
    f = store.approve_finding_action(finding_id, action_id)
    if not f:
        raise HTTPException(status_code=404, detail="Finding or action not found")
    return f


@app.post("/api/findings/{finding_id}/actions/{action_id}/reject")
def reject_finding_action(finding_id: str, action_id: str):
    f = store.reject_finding_action(finding_id, action_id)
    if not f:
        raise HTTPException(status_code=404, detail="Finding or action not found")
    return f


@app.post("/api/findings/{finding_id}/{action}")
def finding_action(finding_id: str, action: str):
    if action not in ("acknowledge", "resolve"):
        raise HTTPException(status_code=400, detail="action must be acknowledge|resolve")
    f = store.set_finding_status(finding_id, "acknowledged" if action == "acknowledge" else "resolved")
    if not f:
        raise HTTPException(status_code=404, detail="Finding not found")
    return f


@app.get("/api/chat/models")
@app.get("/api/models")
def chat_models():
    api_key, _ = config.openai_settings()
    return {
        "object": "list",
        "data": config.MODEL_CATALOG,
        "models": config.AVAILABLE_MODELS,
        "default": config.DEFAULT_MODEL,
        "configured": bool(api_key),
    }


@app.post("/api/chat")
async def chat_complete(req: chat.ChatRequest, request: Request):
    accept = (request.headers.get("accept") or "").lower()
    if req.stream or "text/event-stream" in accept:
        return StreamingResponse(
            chat.stream_chat(req),
            media_type="text/event-stream",
            headers=_SSE_HEADERS,
        )
    try:
        return await chat.run_chat(req)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/chat/stream")
async def chat_stream_post(req: chat.ChatRequest):
    return StreamingResponse(
        chat.stream_chat(req),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@app.post("/api/flowpilot/chat/stream")
async def flowpilot_chat_stream_post(req: chat.ChatRequest):
    return StreamingResponse(
        chat.stream_flowpilot_chat(req),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@app.get("/api/chat/stream")
async def chat_stream_get(
    q: str = Query(..., min_length=1),
    model: Optional[str] = Query(default=None),
    skill_id: Optional[str] = Query(default=None),
):
    req = chat.ChatRequest(
        model=model,
        skill_id=skill_id,
        messages=[chat.ChatMessage(role="user", content=q)],
        stream=True,
    )
    return StreamingResponse(
        chat.stream_chat(req),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@app.get("/api/store-credit/overview")
def store_credit_overview():
    return store_credit.validate_all_sales()


@app.get("/api/store-credit/tables/{table_name}")
def store_credit_table(table_name: str, limit: int = Query(default=100, le=500)):
    try:
        return store_credit.list_table_preview(table_name, limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/store-credit/sql")
def store_credit_sql(req: store_credit.StoreCreditSQLRequest):
    try:
        return store_credit.execute_readonly_sql(req.sql)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"SQL execution error: {exc}") from exc


@app.post("/api/store-credit/chat")
async def store_credit_chat(req: store_credit.StoreCreditChatRequest, request: Request):
    accept = (request.headers.get("accept") or "").lower()
    if req.stream or "text/event-stream" in accept:
        return StreamingResponse(
            store_credit.stream_store_credit_chatbot(req),
            media_type="text/event-stream",
            headers=_SSE_HEADERS,
        )
    try:
        return await store_credit.ask_store_credit_chatbot(req)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/store-credit/chat/stream")
async def store_credit_chat_stream_post(req: store_credit.StoreCreditChatRequest):
    return StreamingResponse(
        store_credit.stream_store_credit_chatbot(req),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@app.get("/api/store-credit/chat/stream")
async def store_credit_chat_stream_get(
    question: str = Query(..., min_length=1),
    model: Optional[str] = Query(default=None),
):
    req = store_credit.StoreCreditChatRequest(
        question=question,
        model=model,
        stream=True,
    )
    return StreamingResponse(
        store_credit.stream_store_credit_chatbot(req),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@app.post("/api/store-credit/sales/{sale_id}/dispatch")
def store_credit_dispatch(
    sale_id: int,
    req: Optional[DispatchResearchRequest] = Body(default=None),
):
    try:
        remediate = bool(req and req.remediate)
        return store_credit.dispatch_research_and_next_steps(sale_id, remediate=remediate)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/store-credit/reset")
def store_credit_reset():
    store_credit.init_db(force=True)
    return store_credit.validate_all_sales()



if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=config.HOST, port=config.PORT, reload=True)
