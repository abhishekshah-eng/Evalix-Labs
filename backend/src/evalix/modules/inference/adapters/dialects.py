"""How each OpenAI-compatible API spells the controls that Evalix configs share.

Field names are from each provider's API reference (checked 2026-12-31): Alibaba Model Studio
deep-thinking guide, OpenRouter reasoning-tokens guide, Mistral chat reference, Z.ai thinking
mode, Kimi chat reference, vLLM/SGLang chat templates.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlparse

from evalix.modules.inference.types import DeploymentSpec, ErrorCode, InferenceError

# Lab APIs recognised by host, so a lab registered through self_hosted still gets its own fields
_HOSTS = (
    ("openrouter.ai", "openrouter"),
    ("dashscope", "alibaba"),
    ("aliyuncs.com", "alibaba"),
    ("api.mistral.ai", "mistral"),
    ("api.z.ai", "zai"),
    ("bigmodel.cn", "zai"),
    ("moonshot.", "moonshot"),
)
_PROVIDERS = {"openrouter": "openrouter", "alibaba": "alibaba", "zai": "zai", "moonshot": "moonshot"}
_TEMPLATE_ENGINES = {"vllm", "sglang"}
DIALECTS = ("openai", "alibaba", "openrouter", "mistral", "zai", "moonshot", "vllm")
_RESERVED = {"model", "messages"}


def dialect(dep: DeploymentSpec) -> str:
    """The deployment's API style: set explicitly, else from its host, provider or engine."""
    if d := dep.settings.get("api_dialect"):
        return str(d)
    host = urlparse(dep.endpoint_url or "").hostname or ""
    for fragment, name in _HOSTS:
        if fragment in host:
            return name
    if str(dep.settings.get("engine") or "").lower() in _TEMPLATE_ENGINES:
        return "vllm"
    return _PROVIDERS.get(str(dep.settings.get("provider") or ""), "openai")


def _unsupported(key: str, d: str) -> InferenceError:
    return InferenceError(
        ErrorCode.CONFIG_ERROR,
        f"{key} isn't a control of this API ({d}); set the field it uses in extra_body instead",
    )


def apply(d: str, payload: dict[str, Any], opts: dict[str, Any]) -> None:
    """Write the config's options into ``payload`` the way API style ``d`` expects them."""
    opts = {k: v for k, v in opts.items() if v is not None}
    thinking = opts.pop("thinking", None)
    budget = opts.pop("thinking_budget", None)
    preserve = opts.pop("preserve_thinking", None)
    extra = opts.pop("extra_body", None) or {}

    if d == "alibaba":
        if thinking:
            payload["enable_thinking"] = thinking == "enabled"
        if budget is not None:
            payload["thinking_budget"] = budget
        if preserve is not None:
            payload["preserve_thinking"] = preserve
    elif d == "openrouter":
        reasoning: dict[str, Any] = {}
        if effort := opts.pop("reasoning_effort", None):
            reasoning["effort"] = effort
        if budget is not None:
            if "effort" in reasoning:
                raise InferenceError(ErrorCode.CONFIG_ERROR, "OpenRouter takes effort or a budget, not both")
            reasoning["max_tokens"] = budget
        if thinking:
            reasoning["enabled"] = thinking == "enabled"
        if preserve is not None:
            raise _unsupported("preserve_thinking", d)
        if reasoning:
            payload["reasoning"] = reasoning
    elif d == "vllm":
        if budget is not None:
            raise _unsupported("thinking_budget", d)
        if preserve is not None:
            raise _unsupported("preserve_thinking", d)
        if thinking:  # Qwen3-style templates; the config's own chat_template_kwargs win
            kwargs = {"enable_thinking": thinking == "enabled"} | (opts.get("chat_template_kwargs") or {})
            opts["chat_template_kwargs"] = kwargs
    else:  # DeepSeek-style thinking object (DeepSeek, Z.ai, Moonshot, MiniMax, Tencent, ...)
        if budget is not None:
            raise _unsupported("thinking_budget", d)
        obj: dict[str, Any] = {"type": thinking} if thinking else {}
        if preserve is not None:
            if d == "zai":
                obj["clear_thinking"] = not preserve
            elif d == "moonshot":
                if preserve:
                    obj["keep"] = "all"
            else:
                raise _unsupported("preserve_thinking", d)
        if obj:
            payload["thinking"] = obj

    if d == "mistral" and "seed" in payload:
        payload["random_seed"] = payload.pop("seed")
    payload.update(opts)
    if clash := _RESERVED & extra.keys():
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"extra_body can't set {', '.join(sorted(clash))}")
    payload.update(extra)
