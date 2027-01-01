"""Provider integrations: the catalog the "Add model" screen shows, a connection test that sends
one tiny request with unsaved settings, the models an API key can use, and saving a model with
its deployment (and encrypted key) in one step.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field, SecretStr, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.core.config import get_settings
from evalix.core.errors import ConflictError, ValidationError
from evalix.modules.inference.adapters import ADAPTERS, bedrock
from evalix.modules.inference.adapters.anthropic import API_VERSION as ANTHROPIC_VERSION
from evalix.modules.inference.adapters.anthropic import DEFAULT_BASE_URL as ANTHROPIC_URL
from evalix.modules.inference.adapters.openai_compatible import AZURE_DEFAULT_API_VERSION
from evalix.modules.inference.adapters.vertex import (
    DEFAULT_LOCATION,
    TOKENS,
    api_host,
    model_url,
    parse_credentials,
)
from evalix.modules.inference.types import DeploymentSpec, ErrorCode, InferenceError, InferenceRequest
from evalix.modules.inference_configs.domain import ConfigKind
from evalix.modules.registry import credentials, kind_probe, self_hosted
from evalix.modules.registry.bedrock_models import BEDROCK_MODELS
from evalix.modules.registry.capabilities import known_capabilities
from evalix.modules.registry.models import Deployment, Model, ModelType, Pathway

ProviderId = Literal[
    "gemini",
    "vertex_ai",
    "bedrock",
    "openai",
    "anthropic",
    "azure_openai",
    "openrouter",
    "deepseek",
    "zai",
    "tencent",
    "minimax",
    "moonshot",
    "nvidia",
    "alibaba",
    "self_hosted",
]
OPENAI_URL = "https://api.openai.com/v1"
OPENROUTER_URL = "https://openrouter.ai/api/v1"
TEST_PROMPT = "Reply with the single word: OK"


@dataclass(frozen=True)
class FieldSpec:
    key: str
    label: str
    kind: Literal["text", "secret", "url", "select", "textarea", "choice", "number"] = "text"
    required: bool = False
    placeholder: str = ""
    help: str = ""
    default: str | None = None
    options: tuple[str, ...] = ()  # for kind 'choice'
    group: str = ""  # fields with a group are shown together under that heading


@dataclass(frozen=True)
class Provider:
    id: ProviderId
    name: str
    vendor: str  # Model.provider ('google', 'openai', 'anthropic', 'azure')
    adapter: str
    description: str
    docs_url: str
    key_url: str
    lists_models: bool
    fields: list[FieldSpec] = field(default_factory=list)


_KEY = FieldSpec("api_key", "API key", "secret", True)


@dataclass(frozen=True)
class Hosted:
    """A lab's own API at fixed addresses. Addresses, docs and key names are models.dev's provider
    entries (models.dev/api.json, Dec 2026); the first region is the default."""

    name: str
    vendor: str
    adapter: str
    description: str
    docs_url: str
    endpoints: dict[str, str]  # region slug → base URL
    default_model: str
    catalog_id: str  # the provider in the model catalogue, for the known-model fallback and prices


HOSTED: dict[str, Hosted] = {
    "deepseek": Hosted(
        "DeepSeek",
        "deepseek",
        "openai_compatible",
        "DeepSeek's own API (OpenAI-compatible).",
        "https://api-docs.deepseek.com/quick_start/pricing",
        {"global": "https://api.deepseek.com"},
        "deepseek-flash",
        "deepseek",
    ),
    "zai": Hosted(
        "Z.ai (Zhipu)",
        "zhipu",
        "openai_compatible",
        "GLM models through Z.ai, or Zhipu's BigModel platform in China (OpenAI-compatible).",
        "https://docs.z.ai/guides/overview/pricing",
        {
            "international": "https://api.z.ai/api/paas/v4",
            "china": "https://open.bigmodel.cn/api/paas/v4",
        },
        "glm-5.4",
        "zai",
    ),
    "tencent": Hosted(
        "Tencent TokenHub",
        "tencent",
        "openai_compatible",
        "Hunyuan (Hy) and other models through Tencent Cloud's TokenHub (OpenAI-compatible).",
        "https://cloud.tencent.com/document/product/1823/130050",
        {"china": "https://tokenhub.tencentmaas.com/v1"},
        "hy4-flash",
        "tencent-tokenhub",
    ),
    "minimax": Hosted(
        "MiniMax",
        "minimax",
        "anthropic",  # models.dev lists MiniMax's Anthropic-compatible API; the adapter adds /v1/messages
        "MiniMax M-series models through MiniMax's Anthropic-compatible API.",
        "https://platform.minimax.io/docs/guides/quickstart",
        {"international": "https://api.minimax.io/anthropic", "china": "https://api.minimax.cn/anthropic"},
        "MiniMax-M4",
        "minimax",
    ),
    "moonshot": Hosted(
        "Moonshot AI (Kimi)",
        "moonshotai",
        "openai_compatible",
        "Kimi models through Moonshot's own API (OpenAI-compatible).",
        "https://platform.kimi.ai/docs/api/chat",
        {"international": "https://api.moonshot.ai/v1", "china": "https://api.moonshot.cn/v1"},
        "kimi-k3.2-flash",
        "moonshotai",
    ),
    "nvidia": Hosted(
        "NVIDIA NIM",
        "nvidia",
        "openai_compatible",
        "Nemotron and open models hosted on NVIDIA's API catalog (OpenAI-compatible).",
        "https://docs.api.nvidia.com/nim/",
        {"global": "https://integrate.api.nvidia.com/v1"},
        "nvidia/nemotron-3-ultra-550b-a55b",
        "nvidia",
    ),
    "alibaba": Hosted(
        "Alibaba Model Studio",
        "alibaba",
        "openai_compatible",
        "Qwen and other models through Alibaba Cloud Model Studio, DashScope (OpenAI-compatible).",
        "https://www.alibabacloud.com/help/en/model-studio/models",
        {
            "international": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
            "china": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        },
        "qwen4-35b-a3b",
        "alibaba",
    ),
}


def _hosted_provider(pid: str, h: Hosted) -> Provider:
    fields = [_KEY, FieldSpec("model_id", "Model", "select", True, h.default_model)]
    if len(h.endpoints) > 1:
        regions = tuple(h.endpoints)
        fields.append(FieldSpec("location", "Region", "choice", True, default=regions[0], options=regions))
    return Provider(pid, h.name, h.vendor, h.adapter, h.description, h.docs_url, h.docs_url, True, fields)  # type: ignore[arg-type]


PROVIDERS: dict[str, Provider] = {
    p.id: p
    for p in [
        Provider(
            "gemini",
            "Google Gemini",
            "google",
            "gemini",
            "Gemini models through the Gemini API (Google AI Studio).",
            "https://ai.google.dev/gemini-api/docs",
            "https://aistudio.google.com/apikey",
            True,
            [
                FieldSpec(**{**_KEY.__dict__, "placeholder": "AIza…"}),
                FieldSpec("model_id", "Model", "select", True, "gemini-2.5-flash"),
            ],
        ),
        Provider(
            "vertex_ai",
            "Vertex AI",
            "google",
            "vertex_ai",
            "Gemini models in your Google Cloud project, signed in with OAuth user credentials.",
            "https://cloud.google.com/vertex-ai/generative-ai/docs/model-reference/inference",
            "https://console.cloud.google.com/apis/credentials",
            True,
            [
                FieldSpec("client_id", "Client ID", required=True, placeholder="…apps.googleusercontent.com"),
                FieldSpec("client_secret", "Client secret", "secret", True, "GOCSPX-…"),
                FieldSpec("refresh_token", "Refresh token", "secret", True, "1//…"),
                FieldSpec("project_id", "Project ID", required=True, placeholder="my-gcp-project"),
                FieldSpec(
                    "location",
                    "Region",
                    placeholder=DEFAULT_LOCATION,
                    help="Where the model runs, e.g. us-central1, europe-west4 or global.",
                    default=DEFAULT_LOCATION,
                ),
                FieldSpec("model_id", "Model", "select", True, "gemini-2.5-flash"),
            ],
        ),
        Provider(
            "bedrock",
            "AWS Bedrock",
            "amazon",
            "bedrock",
            "Claude, Llama, Mistral, Nova, DeepSeek and other models in your AWS account.",
            "https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html",
            "https://console.aws.amazon.com/iam/home#/security_credentials",
            True,
            [
                FieldSpec("access_key_id", "Access key ID", required=True, placeholder="AKIA…"),
                FieldSpec("secret_access_key", "Secret access key", "secret", True, "wJalr…"),
                FieldSpec(
                    "session_token",
                    "Session token",
                    "secret",
                    placeholder="optional",
                    help="Only for temporary credentials.",
                ),
                FieldSpec(
                    "location",
                    "Region",
                    placeholder=bedrock.DEFAULT_REGION,
                    help="Where the model runs, e.g. us-east-1, us-west-2 or eu-central-1.",
                    default=bedrock.DEFAULT_REGION,
                ),
                FieldSpec(
                    "model_id", "Model", "select", True, "us.anthropic.claude-sonnet-4-5-20250929-v1:0"
                ),
            ],
        ),
        Provider(
            "openai",
            "OpenAI",
            "openai",
            "openai_compatible",
            "GPT and o-series models through the OpenAI API.",
            "https://platform.openai.com/docs/api-reference/chat",
            "https://platform.openai.com/api-keys",
            True,
            [
                FieldSpec(**{**_KEY.__dict__, "placeholder": "sk-…"}),
                FieldSpec("model_id", "Model", "select", True, "gpt-4.1"),
                FieldSpec("organization", "Organization ID", placeholder="org-…", help="Optional"),
                FieldSpec(
                    "endpoint_url",
                    "Base URL",
                    "url",
                    placeholder=OPENAI_URL,
                    help="Optional. Change only for a proxy or an OpenAI-compatible server.",
                ),
            ],
        ),
        Provider(
            "openrouter",
            "OpenRouter",
            "openrouter",
            "openai_compatible",
            "Hundreds of models from many labs through one OpenRouter key.",
            "https://openrouter.ai/docs/api-reference/overview",
            "https://openrouter.ai/settings/keys",
            True,
            [
                FieldSpec(**{**_KEY.__dict__, "placeholder": "sk-or-…"}),
                FieldSpec("model_id", "Model", "select", True, "moonshotai/kimi-k2.5"),
            ],
        ),
        Provider(
            "anthropic",
            "Anthropic Claude",
            "anthropic",
            "anthropic",
            "Claude models through the Anthropic Messages API.",
            "https://docs.anthropic.com/en/api/messages",
            "https://console.anthropic.com/settings/keys",
            True,
            [
                FieldSpec(**{**_KEY.__dict__, "placeholder": "sk-ant-…"}),
                FieldSpec("model_id", "Model", "select", True, "claude-sonnet-4-5"),
            ],
        ),
        Provider(
            "azure_openai",
            "Azure OpenAI",
            "azure",
            "azure_openai",
            "OpenAI models deployed in your Azure OpenAI resource.",
            "https://learn.microsoft.com/azure/ai-services/openai/reference",
            "https://portal.azure.com/#view/Microsoft_Azure_ProjectOxford/CognitiveServicesHub/~/OpenAI",
            False,
            [
                FieldSpec(
                    "endpoint_url",
                    "Endpoint",
                    "url",
                    True,
                    "https://<resource>.openai.azure.com",
                    "Keys and Endpoint page of your Azure OpenAI resource.",
                ),
                _KEY,
                FieldSpec(
                    "model_id",
                    "Deployment name",
                    required=True,
                    placeholder="gpt-4o-prod",
                    help="The name you gave the deployment in Azure, not the model name.",
                ),
                FieldSpec("api_version", "API version", default=AZURE_DEFAULT_API_VERSION),
            ],
        ),
        Provider(
            "self_hosted",
            "Self-hosted (vLLM)",
            "self-hosted",
            "openai_compatible",
            "A model you serve on your own GPUs with vLLM, SGLang, TGI, Ollama or any "
            "OpenAI-compatible server. Give its URL; Evalix Labs benchmarks it like any API.",
            "https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html",
            "https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html#api-key",
            True,
            [
                FieldSpec(
                    "endpoint_url",
                    "Server URL",
                    "url",
                    True,
                    "http://10.0.0.5:8000",
                    "Where the server listens; /v1 is added if missing. For a server on this "
                    "machine use host.docker.internal, not localhost.",
                ),
                FieldSpec(
                    "api_key",
                    "API key",
                    "secret",
                    False,
                    "the value of --api-key",
                    "Only if the server was started with an API key.",
                ),
                FieldSpec("model_id", "Model", "select", True, "Qwen/Qwen3-8B"),
                FieldSpec(
                    "engine",
                    "Engine",
                    "choice",
                    placeholder="Detected when you test",
                    options=tuple(self_hosted.ENGINES),
                    group="Hardware (optional)",
                ),
                FieldSpec("gpu", "GPU", placeholder="NVIDIA H100 80GB", group="Hardware (optional)"),
                FieldSpec("gpu_count", "GPU count", "number", placeholder="1", group="Hardware (optional)"),
                FieldSpec(
                    "quantization",
                    "Precision / quantization",
                    placeholder="bf16, fp8, awq…",
                    group="Hardware (optional)",
                ),
                FieldSpec(
                    "gpu_hour_cost",
                    "Cost per GPU-hour (USD)",
                    "number",
                    placeholder="2.50",
                    help="For reports; tokens on your own GPUs have no per-token price.",
                    group="Hardware (optional)",
                ),
            ],
        ),
    ]
}
# the labs' own APIs go before self-hosted, which stays last
PROVIDERS = {
    **{k: v for k, v in PROVIDERS.items() if k != "self_hosted"},
    **{pid: _hosted_provider(pid, h) for pid, h in HOSTED.items()},
    "self_hosted": PROVIDERS["self_hosted"],
}


# ---- request bodies -------------------------------------------------------------------------------
class Connection(BaseModel):
    """Everything needed to reach one model. The key is either typed in (``api_key``) or read from
    an environment variable (``credential_env``)."""

    provider: ProviderId
    kind: ConfigKind = "chat"  # what the model makes; decides which endpoint the test calls
    api_key: SecretStr | None = None
    credential_env: str | None = Field(None, pattern=r"^[A-Z][A-Z0-9_]*$", max_length=100)
    model_id: str = Field("", max_length=200)
    endpoint_url: str | None = Field(None, max_length=500)
    api_version: str | None = Field(None, max_length=40, pattern=r"^[0-9a-z\-.]+$")
    organization: str | None = Field(None, max_length=100)
    # Vertex AI (OAuth user credentials + where to run)
    client_id: str | None = Field(None, max_length=300)
    client_secret: SecretStr | None = None
    refresh_token: SecretStr | None = None
    project_id: str | None = Field(None, max_length=100, pattern=r"^[a-z][a-z0-9\-]{3,61}[a-z0-9]$")
    location: str | None = Field(None, max_length=40, pattern=r"^[a-z0-9\-]+$")
    # AWS Bedrock (access key pair, optional session token; region in ``location``)
    access_key_id: str | None = Field(None, max_length=128, pattern=r"^[A-Z0-9]{16,128}$")
    secret_access_key: SecretStr | None = None
    session_token: SecretStr | None = None
    # Self-hosted: what the server runs on (shown and recorded, not used to connect)
    engine: str | None = Field(None, max_length=40)
    gpu: str | None = Field(None, max_length=100)
    gpu_count: int | None = Field(None, ge=1, le=1024)
    quantization: str | None = Field(None, max_length=40)
    gpu_hour_cost: float | None = Field(None, ge=0, le=10_000)

    @field_validator(
        "endpoint_url",
        "organization",
        "credential_env",
        "client_id",
        "access_key_id",
        "project_id",
        "location",
        "engine",
        "gpu",
        "quantization",
        "gpu_count",
        "gpu_hour_cost",
        mode="before",
    )
    @classmethod
    def _blank(cls, v: Any) -> Any:
        return (v.strip() or None) if isinstance(v, str) else v

    @field_validator("endpoint_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v and not re.match(r"^https?://[^\s/]+", v):
            raise ValueError("must be an http(s) URL")
        return v.rstrip("/") if v else v

    @model_validator(mode="after")
    def _key(self) -> Connection:
        if self.provider == "azure_openai" and not self.endpoint_url:
            raise ValueError("Azure OpenAI needs the resource endpoint")
        if self.provider == "vertex_ai" and not self.project_id:
            raise ValueError("Vertex AI needs the Google Cloud project ID")
        if self.provider == "self_hosted" and not self.endpoint_url:
            raise ValueError("enter the server URL")
        return self

    def typed_secret(self) -> str | None:
        """The secret entered on the form (for Vertex AI: the three OAuth values as one JSON)."""
        if self.provider == "vertex_ai":
            parts = {
                "client_id": (self.client_id or "").strip(),
                "client_secret": self.client_secret.get_secret_value().strip() if self.client_secret else "",
                "refresh_token": self.refresh_token.get_secret_value().strip() if self.refresh_token else "",
            }
            if not any(parts.values()):
                return None
            missing = [k.replace("_", " ") for k, v in parts.items() if not v]
            if missing:
                raise ValidationError(
                    "enter the " + (" and ".join(missing) if len(missing) < 3 else ", ".join(missing))
                )
            return json.dumps({"type": "authorized_user", **parts})
        if self.provider == "bedrock":
            aws = {
                "access_key_id": (self.access_key_id or "").strip(),
                "secret_access_key": self.secret_access_key.get_secret_value().strip()
                if self.secret_access_key
                else "",
            }
            if not any(aws.values()):
                return None
            if not all(aws.values()):
                raise ValidationError("enter both the access key ID and the secret access key")
            token = self.session_token.get_secret_value().strip() if self.session_token else ""
            return json.dumps({"type": "aws", **aws, **({"session_token": token} if token else {})})
        if self.api_key and self.api_key.get_secret_value().strip():
            return self.api_key.get_secret_value().strip()
        return None

    def secret(self) -> str | None:
        if typed := self.typed_secret():
            return typed
        if self.api_key and self.api_key.get_secret_value().strip():
            return self.api_key.get_secret_value().strip()
        if self.credential_env:
            return get_settings().resolve_secret(self.credential_env)
        return None

    def need_secret(self) -> str:
        key = self.secret()
        if not key and self.provider == "self_hosted":
            return ""  # many self-hosted servers take no key
        if not key:
            raise ValidationError(
                f"environment variable {self.credential_env} is not set"
                if self.credential_env and not self.typed_secret()
                else "enter the client ID, client secret and refresh token"
                if self.provider == "vertex_ai"
                else "enter the access key ID and secret access key"
                if self.provider == "bedrock"
                else "enter an API key"
            )
        return key

    def deployment_settings(self) -> dict[str, Any]:
        out: dict[str, Any] = {"provider": self.provider}  # lets adapters pick the API's field names
        if self.provider == "azure_openai":
            out["api_version"] = self.api_version or AZURE_DEFAULT_API_VERSION
        if self.provider == "vertex_ai":
            out["project_id"] = self.project_id
            out["location"] = self.location or DEFAULT_LOCATION
        if self.provider == "bedrock":
            out["location"] = self.location or bedrock.DEFAULT_REGION
        if (h := HOSTED.get(self.provider)) and len(h.endpoints) > 1:
            out["location"] = self._region(h)
        if self.provider == "openai":
            out["max_tokens_param"] = "max_completion_tokens"
            if self.organization:
                out["organization"] = self.organization
        if self.provider == "self_hosted":
            hardware = {
                "engine": self.engine,
                "gpu": self.gpu,
                "gpu_count": self.gpu_count,
                "quantization": self.quantization,
                "gpu_hour_cost": self.gpu_hour_cost,
            }
            out |= {k: v for k, v in hardware.items() if v not in (None, "")}
        return out

    def _region(self, h: Hosted) -> str:
        if self.location and self.location not in h.endpoints:
            raise ValidationError(f"region must be one of: {', '.join(h.endpoints)}")
        return self.location or next(iter(h.endpoints))

    def endpoint(self) -> str | None:
        if self.provider == "openai":
            return self.endpoint_url or OPENAI_URL
        if self.provider == "openrouter":
            return OPENROUTER_URL
        if h := HOSTED.get(self.provider):
            return h.endpoints[self._region(h)]
        if self.provider == "self_hosted" and self.endpoint_url:
            return self_hosted.normalize_url(self.endpoint_url)
        return self.endpoint_url

    def spec(self) -> DeploymentSpec:
        return DeploymentSpec(
            id="connection-test",
            adapter=PROVIDERS[self.provider].adapter,
            provider_model_id=self.model_id.strip(),
            endpoint_url=self.endpoint(),
            credential_ref=None,
            rate_limit_rpm=None,
            max_concurrency=1,
            settings=self.deployment_settings(),
        )


class IntegrationCreate(Connection):
    """Saving a model: the connection, the model's full id (``model_id``) and a display name.
    Rate limits and concurrency use defaults and are tuned later on the deployment."""

    display_name: str = Field(min_length=1, max_length=200)
    family: str | None = Field(None, max_length=100)
    description: str = Field("", max_length=2000)
    context_window: int | None = Field(None, ge=1)
    input_price_per_mtok: float | None = Field(None, ge=0, le=100_000)
    output_price_per_mtok: float | None = Field(None, ge=0, le=100_000)

    @model_validator(mode="after")
    def _model(self) -> IntegrationCreate:
        if not self.model_id.strip():
            raise ValueError(
                "enter the model identifier"
                if self.provider != "azure_openai"
                else "enter the deployment name"
            )
        return self


# ---- operations -----------------------------------------------------------------------------------
def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=httpx.Timeout(30, connect=10), follow_redirects=False)


async def test_connection(conn: Connection) -> dict[str, Any]:
    """Send one tiny request with these settings; nothing is saved."""
    if not conn.model_id.strip():
        raise ValidationError(
            "choose a model first" if conn.provider != "azure_openai" else "enter the deployment name"
        )
    key = conn.need_secret()
    started = time.perf_counter()
    async with _client() as http:
        try:
            adapter = ADAPTERS[PROVIDERS[conn.provider].adapter](conn.spec(), api_key=key, http=http)
            if conn.kind != "chat":
                if conn.kind not in adapter.kinds:
                    raise InferenceError(
                        ErrorCode.CONFIG_ERROR,
                        f"{PROVIDERS[conn.provider].name} can't call {conn.kind} models yet",
                    )
                done = await adapter.run_kind(kind_probe.probe(conn.kind, adapter.name))
                return kind_probe.summary(done)
            resp = await adapter.generate(
                InferenceRequest(
                    messages=[{"role": "user", "content": TEST_PROMPT}], params={"max_output_tokens": 256}
                )
            )
        except InferenceError as exc:
            message = exc.message
            if conn.provider == "self_hosted":
                message = self_hosted.explain(conn.endpoint() or "", exc.code.value, exc.message)
            return {
                "ok": False,
                "code": exc.code.value,
                "message": message,
                "status_code": exc.status_code,
                "latency_ms": int((time.perf_counter() - started) * 1000),
            }
        server = (
            await self_hosted.server_info(http, conn.endpoint() or "", key or None)
            if conn.provider == "self_hosted"
            else None
        )
    out: dict[str, Any] = {
        "ok": True,
        "latency_ms": resp.latency_ms,
        "model_version": resp.model_version,
        "reply": resp.text.strip()[:200],
        "finish_reason": resp.finish_reason.value,
        "input_tokens": resp.usage.input_tokens,
        "output_tokens": resp.usage.output_tokens,
    }
    if server is not None:
        out["server"] = server
    return out


async def list_models(conn: Connection) -> list[dict[str, Any]]:
    """The chat models this key can use, newest names first where the provider says so."""
    key = conn.need_secret()
    async with _client() as http:
        try:
            if conn.provider == "gemini":
                base = get_settings().gemini_base_url.rstrip("/")
                r = await http.get(
                    f"{base}/models", params={"pageSize": 1000}, headers={"x-goog-api-key": key}
                )
                _raise(r)
                return [
                    {
                        "id": m["name"].removeprefix("models/"),
                        "label": m.get("displayName") or m["name"],
                        "context_window": m.get("inputTokenLimit"),
                        "description": m.get("description") or "",
                    }
                    for m in r.json().get("models", [])
                    if "generateContent" in (m.get("supportedGenerationMethods") or [])
                ]
            if conn.provider == "vertex_ai":
                return await _vertex_models(conn, key, http)
            if conn.provider == "bedrock":
                return await _bedrock_models(conn, key, http)
            if conn.provider == "openrouter":
                return await _openrouter_models(key, http)
            if conn.provider in HOSTED:
                return await _hosted_models(conn, key, http)
            if conn.provider == "self_hosted":
                return await self_hosted.list_models(http, conn.endpoint() or "", key or None)
            if conn.provider == "openai":
                headers = {"authorization": f"Bearer {key}"}
                if conn.organization:
                    headers["openai-organization"] = conn.organization
                r = await http.get(f"{conn.endpoint()}/models", headers=headers)
                _raise(r)
                ids = sorted((m["id"] for m in r.json().get("data", [])), reverse=True)
                skip = (
                    "embedding",
                    "tts",
                    "whisper",
                    "dall-e",
                    "moderation",
                    "transcribe",
                    "image",
                    "realtime",
                )
                return [{"id": i, "label": i} for i in ids if not any(s in i for s in skip)]
            if conn.provider == "anthropic":
                r = await http.get(
                    f"{ANTHROPIC_URL}/v1/models",
                    params={"limit": 1000},
                    headers={"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION},
                )
                _raise(r)
                return [
                    {"id": m["id"], "label": m.get("display_name") or m["id"]}
                    for m in r.json().get("data", [])
                ]
        except httpx.HTTPError as exc:
            raise ValidationError(f"couldn't reach the provider: {type(exc).__name__}") from exc
    return []  # Azure: deployments are named by the user


# Checked one by one when Google's model catalogue is closed to the account (it needs a quota
# project the caller may not be allowed to use). Every current Gemini model with a published id on
# https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions (Dec 2026); the two
# previews are on the models page without an id and were confirmed through the API.
VERTEX_GEMINI = [
    ("gemini-helium", "Gemini Helium"),
    ("gemini-4-neon", "Gemini Neon"),
    ("gemini-4-hydrogen", "Gemini Hydrogen"),
    ("gemini-4-carbon", "Gemini Carbon"),
    ("gemini-4-argon", "Gemini Argon"),
    ("gemini-3.8-flash", "Gemini 3.8 Flash"),
    ("gemini-3.7-flash", "Gemini 3.7 Flash"),
    ("gemini-3.6-flash", "Gemini 3.6 Flash"),
    ("gemini-3.5-flash", "Gemini 3.5 Flash"),
    ("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"),
    ("gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite"),
    ("gemini-3.1-pro-preview", "Gemini 3.1 Pro (preview)"),
    ("gemini-3-flash-preview", "Gemini 3 Flash (preview)"),
    ("gemini-2.5-pro", "Gemini 2.5 Pro"),
    ("gemini-2.5-flash", "Gemini 2.5 Flash"),
    ("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite"),
    ("gemini-omni-1.2-flash", "Gemini Omni 1.2 Flash · omni"),
    ("gemini-3-pro-image", "Gemini 3 Pro Image · image"),
    ("gemini-3.1-flash-image", "Gemini 3.1 Flash Image · image"),
    ("gemini-3.1-flash-lite-image", "Gemini 3.1 Flash-Lite Image · image"),
    ("gemini-2.5-flash-image", "Gemini 2.5 Flash Image · image"),
    ("gemini-nano-banana-3", "Gemini Nano Banana 3 · image"),
    ("gemini-nano-banana-2.1", "Gemini Nano Banana 2.1 · image"),
    ("gemini-3.8-live", "Gemini 3.8 Live · live audio"),
    ("gemini-live-2.5-flash-native-audio", "Gemini 2.5 Flash Native Audio · live audio"),
    ("gemini-4-live-translate", "Gemini 4 Live Translate · live audio"),
    ("gemini-3.8-flash-cyber", "Gemini 3.8 Flash Cyber"),
    ("gemini-helium-cyber-permissive", "Gemini Helium Cyber Permissive · allowlist only"),
    ("gemini-4-neon-cyber-permissive", "Gemini Neon Cyber Permissive · allowlist only"),
    ("gemini-4-carbon-cyber-permissive", "Gemini Carbon Cyber Permissive · allowlist only"),
    ("gemini-4-argon-cyber-permissive", "Gemini Argon Cyber Permissive · allowlist only"),
    ("gemini-embedding-2", "Gemini Embedding 2 · embedding"),
    ("gemini-embedding-001", "Gemini Embedding 001 · embedding"),
]


# Add model provider → its catalogue provider
CATALOG_PROVIDER = {
    "vertex_ai": "google-vertex",
    "bedrock": "amazon-bedrock",
    "gemini": "google",
    "openai": "openai",
    "anthropic": "anthropic",
    "azure_openai": "azure",
    **{pid: h.catalog_id for pid, h in HOSTED.items()},
}


async def directory(session: AsyncSession, provider: str) -> list[dict[str, Any]]:
    """Every known model of a provider, unchecked: the synced catalogue, else the list kept here."""
    from evalix.modules.catalog.router import models_for  # catalog imports registry models

    # the Vertex connection calls Gemini's API, so partner models (Claude, Llama…) on Vertex are left out
    prefix = "gemini" if provider == "vertex_ai" else ""
    if (cid := CATALOG_PROVIDER.get(provider)) and (rows := await models_for(session, cid, prefix)):
        return rows
    kept: list[tuple[str, str, int | None]] = (
        [(i, n, None) for i, n in VERTEX_GEMINI]
        if provider == "vertex_ai"
        else BEDROCK_MODELS
        if provider == "bedrock"
        else []
    )
    return [{"id": i, "label": n, "context_window": c, "source": "directory"} for i, n, c in kept]


async def _vertex_models(conn: Connection, key: str, http: httpx.AsyncClient) -> list[dict[str, Any]]:
    """Sign in (which checks the credentials), then list Google's Gemini models for the region."""
    try:
        creds = parse_credentials(key)
        token = await TOKENS.get(creds, http)
    except InferenceError as exc:
        raise ValidationError(exc.message) from exc
    location = conn.location or DEFAULT_LOCATION
    auth = {"authorization": f"Bearer {token}"}
    r = await http.get(
        f"{api_host(location, creds['universe_domain'])}/v1beta1/publishers/google/models",
        params={"pageSize": 300, "listAllVersions": "false"},
        headers={**auth, "x-goog-user-project": conn.project_id or ""},
    )
    found: list[dict[str, Any]] = []
    if r.status_code == 200:
        for m in r.json().get("publisherModels", []):
            mid = str(m.get("name", "")).rsplit("/", 1)[-1]
            if mid.startswith("gemini") and "embedding" not in mid:
                found.append({"id": mid, "label": mid, "source": "catalogue"})
    if not found:
        found = await _vertex_checked(conn.project_id or "", location, creds["universe_domain"], auth, http)
    return sorted(found, key=lambda m: m["id"], reverse=True)


async def _vertex_checked(
    project: str, location: str, universe: str, auth: dict[str, str], http: httpx.AsyncClient
) -> list[dict[str, Any]]:
    """The known Gemini ids this project can call, tried with countTokens (free) in the region,
    then in ``global``, where Google serves its newest models first."""

    async def reaches(mid: str, where: str) -> bool:
        url = model_url(project, where, mid, universe).rsplit(":", 1)[0] + ":countTokens"
        body = {"contents": [{"role": "user", "parts": [{"text": "hi"}]}]}
        try:
            return (await http.post(url, json=body, headers=auth)).status_code == 200
        except httpx.HTTPError:
            return False

    async def check(mid: str, label: str) -> dict[str, Any] | None:
        if await reaches(mid, location):
            return {"id": mid, "label": label, "source": "checked"}
        if location != "global" and await reaches(mid, "global"):
            return {
                "id": mid,
                "label": f"{label} · global region only",
                "source": "checked",
                "global_only": True,
            }
        return None

    found = [m for m in await asyncio.gather(*(check(i, n) for i, n in VERTEX_GEMINI)) if m]
    if not found:
        raise ValidationError(
            f"couldn't list models: Google's model catalogue needs the Service Usage Consumer role on "
            f"project {project}, and none of the known Gemini models answered in {location} or global"
        )
    return found


async def _hosted_models(conn: Connection, key: str, http: httpx.AsyncClient) -> list[dict[str, Any]]:
    """The provider's own model list (OpenAI's /models shape, or Anthropic's /v1/models). When a provider
    has none, the error makes Add model offer the catalogue's list instead."""
    base = conn.endpoint() or ""
    if HOSTED[conn.provider].adapter == "anthropic":
        r = await http.get(
            f"{base}/v1/models", headers={"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION}
        )
    else:
        r = await http.get(f"{base}/models", headers={"authorization": f"Bearer {key}"})
    _raise(r)
    ids = sorted({m["id"] for m in r.json().get("data", []) if isinstance(m.get("id"), str)})
    skip = ("embed", "rerank", "tts", "asr", "whisper", "image", "video", "audio", "ocr")
    return [{"id": i, "label": i} for i in ids if not any(s in i.lower() for s in skip)]


def _per_m(pricing: dict[str, Any], key: str) -> float | None:
    try:
        return round(float(pricing[key]) * 1_000_000, 6) if key in pricing else None
    except (TypeError, ValueError):
        return None


async def _openrouter_models(key: str, http: httpx.AsyncClient) -> list[dict[str, Any]]:
    """OpenRouter's live model list, with context and prices (its prices are per token)."""
    r = await http.get(f"{OPENROUTER_URL}/models", headers={"authorization": f"Bearer {key}"})
    _raise(r)
    out = []
    for m in r.json().get("data", []):
        mid = m.get("id")
        outputs = (m.get("architecture") or {}).get("output_modalities") or ["text"]
        if not isinstance(mid, str) or "text" not in outputs:
            continue
        pricing = m.get("pricing") or {}
        out.append(
            {
                "id": mid,
                "label": m.get("name") or mid,
                "context_window": m.get("context_length"),
                "input_price": _per_m(pricing, "prompt"),
                "output_price": _per_m(pricing, "completion"),
                "source": "catalogue",
            }
        )
    return sorted(out, key=lambda x: x["id"])


async def _bedrock_models(conn: Connection, key: str, http: httpx.AsyncClient) -> list[dict[str, Any]]:
    """Text models the account can call in the region: on-demand models, then inference profiles
    (newer models are often reachable only through a profile such as ``us.anthropic.…``)."""
    try:
        creds = bedrock.parse_credentials(key)
    except InferenceError as exc:
        raise ValidationError(exc.message) from exc
    region = conn.location or bedrock.DEFAULT_REGION
    base = f"https://bedrock.{region}.amazonaws.com"

    async def get(path: str) -> dict[str, Any]:
        url = f"{base}{path}"
        r = await http.get(url, headers=bedrock.signed_headers(creds, "bedrock", region, "GET", url, None))
        _raise(r)
        return r.json()

    found: dict[str, dict[str, Any]] = {}
    models = await get("/foundation-models?byOutputModality=TEXT")
    for m in models.get("modelSummaries", []):
        mid = m.get("modelId", "")
        status = (m.get("modelLifecycle") or {}).get("status", "ACTIVE")
        if (
            status != "ACTIVE"
            or "ON_DEMAND" not in (m.get("inferenceTypesSupported") or [])
            or "embed" in mid
            or "TEXT" not in (m.get("inputModalities") or [])
        ):
            continue
        found[mid] = {"id": mid, "label": f"{m.get('providerName', '')} {m.get('modelName', mid)}".strip()}
    token: str | None = None
    for _ in range(10):
        page = await get("/inference-profiles?maxResults=1000" + (f"&nextToken={token}" if token else ""))
        for p in page.get("inferenceProfileSummaries", []):
            pid = p.get("inferenceProfileId", "")
            if p.get("status") == "ACTIVE" and pid and "embed" not in pid:
                found[pid] = {"id": pid, "label": p.get("inferenceProfileName") or pid}
        token = page.get("nextToken")
        if not token:
            break
    return sorted(found.values(), key=lambda m: m["id"])


def _raise(r: httpx.Response) -> None:
    if r.status_code == 200:
        return
    try:
        body = r.json()
        err = body.get("error") if isinstance(body, dict) else None
        aws = body.get("message") if isinstance(body, dict) else None  # AWS: {"message": …}
        msg = (err.get("message") if isinstance(err, dict) else err) or aws or r.text[:300]
    except ValueError:
        msg = r.text[:300]
    if r.status_code in (401, 403):
        raise ValidationError(f"the provider rejected the credentials: {msg}")
    raise ValidationError(f"the provider answered {r.status_code}: {msg}")


def _slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9\-_.]+", "-", text.lower()).strip("-._")
    return (s or "model")[:99]


async def create_integration(session: AsyncSession, body: IntegrationCreate) -> Model:
    """A model (reused when its slug exists) plus a deployment holding the connection; a typed
    key is encrypted and stored, never echoed back."""
    p = PROVIDERS[body.provider]
    body.need_secret()
    model_id = body.model_id.strip()
    slug = _slugify(model_id.rsplit("/", 1)[-1] if body.provider != "azure_openai" else body.display_name)
    hosted = body.provider == "self_hosted"
    model = await session.scalar(select(Model).where(Model.slug == slug))
    if model is not None and model.deleted_at is not None:
        raise ConflictError(
            f"{model.display_name} is in the Trash. Restore it from the Trash instead of adding it again."
        )
    if model is not None:
        # Same model, provider and endpoint is a duplicate; another provider is a new listing.
        where = {k: body.deployment_settings().get(k) for k in ("project_id", "location", "organization")}
        candidates = await session.scalars(
            select(Deployment).where(
                Deployment.model_id == model.id,
                Deployment.is_active.is_(True),
                Deployment.adapter == p.adapter,
                Deployment.provider_model_id == model_id,
                Deployment.endpoint_url.is_not_distinct_from(body.endpoint()),
            )
        )
        # Vertex projects/regions and OpenAI organizations are separate listings too.
        same = next(
            (d for d in candidates if all((d.settings or {}).get(k) == v for k, v in where.items())), None
        )
        if same is not None:
            raise ConflictError(
                f"{model.display_name} from {p.name} already exists. "
                "Open it from Models, or pick another provider."
            )
    if model is None:
        model = Model(
            slug=slug,
            display_name=body.display_name.strip(),
            provider=self_hosted.developer_of(model_id)
            if hosted
            else bedrock.developer_of(model_id)
            if body.provider == "bedrock"
            else model_id.split("/", 1)[0].lower()[:50]
            if body.provider in ("openrouter", "nvidia") and "/" in model_id
            else p.vendor,
            model_type=ModelType.OPEN_WEIGHT if hosted else ModelType.PROPRIETARY,
            family=(body.family or "").strip() or None,
            context_window=body.context_window,
            input_price_per_mtok=body.input_price_per_mtok,
            output_price_per_mtok=body.output_price_per_mtok,
            description=body.description,
            capabilities=known_capabilities(model_id).model_dump(),
            metadata_={"added_via": "ui", "integration": body.provider}
            | ({"kind": body.kind} if body.kind != "chat" else {}),
        )
        session.add(model)
        await session.flush()

    name = f"{model_id}@{body.provider}"[:150]
    if await session.scalar(select(Deployment).where(Deployment.name == name)):
        n = 2
        while await session.scalar(select(Deployment).where(Deployment.name == f"{name}-{n}")):
            n += 1
        name = f"{name}-{n}"

    settings = body.deployment_settings() | {"integration": body.provider}
    if typed := body.typed_secret():
        cred = await credentials.store(session, body.provider, typed)
        ref: str | None = f"{credentials.PREFIX}{cred.id}"
        settings["key_hint"] = cred.hint
    elif body.credential_env:
        ref = body.credential_env
        settings["key_hint"] = f"env {body.credential_env}"
    else:
        ref = None  # a self-hosted server without a key
    session.add(
        Deployment(
            model_id=model.id,
            name=name,
            pathway=Pathway.GPU if hosted else Pathway.API,
            adapter=p.adapter,
            provider_model_id=model_id,
            endpoint_url=body.endpoint(),
            credential_ref=ref,
            rate_limit_rpm=None,
            max_concurrency=4,
            settings=settings,
        )
    )
    await session.flush()
    return model


def catalog() -> list[dict[str, Any]]:
    return [
        {
            "id": p.id,
            "name": p.name,
            "vendor": p.vendor,
            "adapter": p.adapter,
            "description": p.description,
            "docs_url": p.docs_url,
            "key_url": p.key_url,
            "lists_models": p.lists_models,
            "kinds": ["chat", *ADAPTERS[p.adapter].kinds],
            "fields": [f.__dict__ for f in p.fields],
        }
        for p in PROVIDERS.values()
    ]
