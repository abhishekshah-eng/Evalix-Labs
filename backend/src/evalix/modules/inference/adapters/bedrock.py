"""AWS Bedrock adapter: the Converse API, which takes one request shape for every model on Bedrock.

Requests are signed with SigV4 from an access key pair (optionally a session token), stored as one
JSON secret. The region is the deployment's ``location`` setting.
"""

from __future__ import annotations

import json
import time
from typing import Any
from urllib.parse import quote

import httpx
from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials
from pydantic import Field

from evalix.modules.inference.adapters.base import (
    InferenceAdapter,
    ProviderOptions,
    classify_http_error,
    parse_retry_after,
)
from evalix.modules.inference.media import b64, parts
from evalix.modules.inference.types import (
    DeploymentSpec,
    ErrorCode,
    FinishReason,
    InferenceError,
    InferenceRequest,
    InferenceResponse,
    Usage,
)
from evalix.modules.registry.capabilities import ModelCapabilities

DEFAULT_REGION = "us-east-1"
# Cross-region inference profile ids start with one of these, e.g. us.anthropic.claude-…
PROFILE_PREFIXES = ("us-gov.", "us.", "eu.", "apac.", "global.", "jp.", "au.", "ca.", "in.")


class BedrockOptions(ProviderOptions):
    """``provider_options.bedrock``: settings Converse passes through to the model."""

    thinking_budget: int | None = Field(
        None, ge=1024, description="Claude extended thinking: token budget (below max_output_tokens)"
    )
    additional_model_request_fields: dict[str, Any] | None = Field(
        None, description="Model-specific fields sent as-is, e.g. {'top_k': 40}"
    )

    def capability_errors(self, caps: ModelCapabilities) -> list[str]:
        if caps.thinking == "none" and self.thinking_budget:
            return ["this model has no extended thinking; remove thinking_budget"]
        return []


_FINISH = {
    "end_turn": FinishReason.STOP,
    "stop_sequence": FinishReason.STOP,
    "max_tokens": FinishReason.LENGTH,
    "model_context_window_exceeded": FinishReason.LENGTH,
    "content_filtered": FinishReason.CONTENT_FILTER,
    "guardrail_intervened": FinishReason.CONTENT_FILTER,
}
_IMAGE_FORMATS = {
    "image/png": "png",
    "image/jpeg": "jpeg",
    "image/jpg": "jpeg",
    "image/gif": "gif",
    "image/webp": "webp",
}


def parse_credentials(raw: str | None) -> dict[str, str]:
    """The stored secret: ``{"access_key_id", "secret_access_key", "session_token"?}``."""
    try:
        data = json.loads(raw or "")
    except ValueError:
        data = None
    if not isinstance(data, dict) or not data.get("access_key_id") or not data.get("secret_access_key"):
        raise InferenceError(ErrorCode.CONFIG_ERROR, "Bedrock needs an access key ID and secret access key")
    return {k: str(v) for k, v in data.items() if v}


def developer_of(model_id: str) -> str:
    """Who made a Bedrock model, from its id ('us.anthropic.claude-…' → 'anthropic')."""
    mid = model_id.strip().rsplit("/", 1)[-1].lower()
    for p in PROFILE_PREFIXES:
        if mid.startswith(p):
            mid = mid[len(p) :]
            break
    return mid.split(".", 1)[0] or "amazon"


def signed_headers(
    creds: dict[str, str], service: str, region: str, method: str, url: str, body: bytes | None
) -> dict[str, str]:
    """SigV4 headers for one request; ``body`` must be the exact bytes sent."""
    headers = {"content-type": "application/json"} if body is not None else {}
    req = AWSRequest(method=method, url=url, data=body or b"", headers=headers)
    SigV4Auth(
        Credentials(creds["access_key_id"], creds["secret_access_key"], creds.get("session_token")),
        service,
        region,
    ).add_auth(req)
    return dict(req.headers.items())


def _content(m: dict[str, Any], media: dict[str, bytes]) -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    for mime, _, data in parts(m, media):
        fmt = _IMAGE_FORMATS.get(mime.lower())
        if fmt is None:
            raise InferenceError(ErrorCode.INVALID_REQUEST, f"Bedrock doesn't take {mime} images")
        blocks.append({"image": {"format": fmt, "source": {"bytes": b64(data)}}})
    if m["content"]:
        blocks.append({"text": m["content"]})
    return blocks


def _put_top_k(model: str, top_k: int, extra: dict[str, Any]) -> None:
    """Converse has no top_k field; each model family takes it in additionalModelRequestFields."""
    dev = developer_of(model)
    if dev == "anthropic":
        extra.setdefault("top_k", top_k)
    elif dev == "amazon" and "nova" in model.lower():  # Nova user guide, Converse API page
        extra.setdefault("inferenceConfig", {}).setdefault("topK", top_k)
    elif "top_k" not in extra:
        raise InferenceError(
            ErrorCode.CONFIG_ERROR,
            "top_k has no known field for this Bedrock model; put this model's own field in "
            "additional_model_request_fields",
        )


def build_payload(model: str, request: InferenceRequest) -> dict[str, Any]:
    system = [{"text": m["content"]} for m in request.messages if m["role"] == "system" and m["content"]]
    messages: list[dict[str, Any]] = []
    for m in request.messages:
        if m["role"] == "system":
            continue
        role = "assistant" if m["role"] == "assistant" else "user"
        content = _content(m, request.media)
        if messages and messages[-1]["role"] == role:  # Converse wants roles to alternate
            messages[-1]["content"].extend(content)
        elif content:
            messages.append({"role": role, "content": content})
    p = request.params
    config: dict[str, Any] = {"maxTokens": p.get("max_output_tokens", 1024)}
    for key, wire in (("temperature", "temperature"), ("top_p", "topP")):
        if p.get(key) is not None:
            config[wire] = p[key]
    if p.get("stop_sequences"):
        config["stopSequences"] = p["stop_sequences"]
    payload: dict[str, Any] = {"messages": messages, "inferenceConfig": config}
    if system:
        payload["system"] = system
    extra = dict(request.options.get("additional_model_request_fields") or {})
    if p.get("top_k") is not None:
        _put_top_k(model, p["top_k"], extra)
    if budget := request.options.get("thinking_budget"):
        extra["thinking"] = {"type": "enabled", "budget_tokens": budget}
    if extra:
        payload["additionalModelRequestFields"] = extra
    return payload


def parse_response(body: dict[str, Any], latency_ms: int, request_id: str | None) -> InferenceResponse:
    blocks = ((body.get("output") or {}).get("message") or {}).get("content") or []
    text = "".join(b.get("text", "") for b in blocks if "text" in b)
    usage = body.get("usage") or {}
    return InferenceResponse(
        text=text,
        finish_reason=_FINISH.get(body.get("stopReason") or "end_turn", FinishReason.OTHER),
        usage=Usage(input_tokens=usage.get("inputTokens"), output_tokens=usage.get("outputTokens")),
        latency_ms=latency_ms,
        provider_request_id=request_id,
        raw=body,
    )


def error_from(resp: httpx.Response) -> InferenceError:
    """Bedrock errors name their type in ``x-amzn-errortype``; the message is in the JSON body."""
    kind = (resp.headers.get("x-amzn-errortype") or "").split(":", 1)[0]
    try:
        msg = resp.json().get("message") or resp.text[:500]
    except ValueError:
        msg = resp.text[:500]
    msg = f"{kind}: {msg}" if kind else msg
    retry = parse_retry_after(resp.headers.get("retry-after"))
    if kind == "ServiceQuotaExceededException":
        return InferenceError(ErrorCode.QUOTA_EXHAUSTED, msg, status_code=resp.status_code)
    if kind in ("ModelNotReadyException", "ModelTimeoutException"):
        return InferenceError(
            ErrorCode.PROVIDER_UNAVAILABLE, msg, status_code=resp.status_code, retry_after=retry
        )
    if kind == "ValidationException" and ("model identifier" in msg.lower() or "on-demand" in msg.lower()):
        return InferenceError(ErrorCode.MODEL_NOT_FOUND, msg, status_code=resp.status_code)
    return classify_http_error(resp.status_code, msg, retry)


class BedrockAdapter(InferenceAdapter):
    name = "bedrock"
    options_model = BedrockOptions

    def __init__(self, deployment: DeploymentSpec, *, api_key: str | None, http: httpx.AsyncClient) -> None:
        super().__init__(deployment, api_key=api_key, http=http)
        self.creds = parse_credentials(api_key)
        self.region = str(deployment.settings.get("location") or DEFAULT_REGION)

    async def generate(self, request: InferenceRequest) -> InferenceResponse:
        model = self.deployment.provider_model_id
        url = f"https://bedrock-runtime.{self.region}.amazonaws.com/model/{quote(model, safe='')}/converse"
        body = json.dumps(build_payload(model, request)).encode()
        headers = signed_headers(self.creds, "bedrock", self.region, "POST", url, body)
        started = time.perf_counter()
        try:
            resp = await self.http.post(url, content=body, headers=headers)
        except httpx.TimeoutException as exc:
            raise InferenceError(ErrorCode.TIMEOUT, f"Request timed out: {exc}") from exc
        except httpx.TransportError as exc:
            raise InferenceError(ErrorCode.NETWORK_ERROR, f"{type(exc).__name__}: {exc}") from exc
        latency_ms = int((time.perf_counter() - started) * 1000)
        if resp.status_code != 200:
            raise error_from(resp)
        return parse_response(resp.json(), latency_ms, resp.headers.get("x-amzn-requestid"))
