"""Backend configuration loaded from backend/.env (or environment variables)."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(_ENV_PATH)

HOST: str = os.getenv("HOST", "127.0.0.1")
PORT: int = int(os.getenv("PORT", "8000"))
CORS_ORIGINS: list[str] = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
SWEEP_INTERVAL_S: int = int(os.getenv("SWEEP_INTERVAL_S", "4"))

MODEL_CATALOG: list[dict[str, Any]] = [
    {
        "id": "7ai-azure-foundry-decision-1",
        "display_name": "Microsoft-Decision-1",
        "vendor": "Azure Foundry",
        "capabilities": ["decision"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "7ai-azure-foundry-gpt-6-luna",
        "display_name": "GPT-6-Luna",
        "vendor": "Azure Foundry",
        "capabilities": ["chat"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "7ai-azure-foundry-gpt-6.1-sol",
        "display_name": "GPT-6.1-Sol",
        "vendor": "Azure Foundry",
        "capabilities": ["chat"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "7ai-azure-foundry-gpt-realtime-2.1",
        "display_name": "GPT-Realtime-2.1",
        "vendor": "Azure Foundry",
        "capabilities": ["speech"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "7ai-azure-foundry-gpt-realtime-2.1-mini",
        "display_name": "GPT-Realtime-2.1-Mini",
        "vendor": "Azure Foundry",
        "capabilities": ["speech"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "7ai-bedrock-nova-2-lite",
        "display_name": "Nova 2 Lite",
        "vendor": "AWS Bedrock",
        "capabilities": ["chat"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "7ai-bedrock-titan-embed-text-v2",
        "display_name": "Titan Embed Text v2",
        "vendor": "AWS Bedrock",
        "capabilities": ["embedding"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "gpt-image-1-mini",
        "display_name": "GPT-Image-1-Mini",
        "vendor": "OpenAI",
        "capabilities": ["Image generation"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
    {
        "id": "gpt-image-2.5-flare",
        "display_name": "GPT-Image-2.5-Flare",
        "vendor": "OpenAI",
        "capabilities": ["Image generation"],
        "object": "model",
        "owned_by": "7ai-platform",
    },
]

AVAILABLE_MODELS: list[str] = [m["id"] for m in MODEL_CATALOG]

_env_default_model = (os.getenv("DEFAULT_MODEL") or "").strip()
DEFAULT_MODEL: str = (
    _env_default_model
    if _env_default_model in AVAILABLE_MODELS
    else "7ai-azure-foundry-gpt-6-luna"
)


def get_model_meta(model_id: str) -> dict[str, Any] | None:
    return next((m for m in MODEL_CATALOG if m["id"] == model_id), None)


def openai_settings() -> tuple[str | None, str | None]:
    """Re-read backend/.env so key updates take effect without restart."""
    load_dotenv(_ENV_PATH, override=True)
    key = (
        os.getenv("OPENAI_API_KEY")
        or os.getenv("AI_API_KEY")
        or os.getenv("LITELLM_API_KEY")
        or ""
    ).strip() or None
    base_url = (
        os.getenv("OPENAI_BASE_URL")
        or os.getenv("AI_BASE_URL")
        or os.getenv("LITELLM_BASE_URL")
        or ""
    ).strip() or None
    if base_url:
        base_url = base_url.rstrip("/")
        for suffix in ("/chat/completions", "/models"):
            if base_url.endswith(suffix):
                base_url = base_url[: -len(suffix)].rstrip("/")
    return key, base_url
