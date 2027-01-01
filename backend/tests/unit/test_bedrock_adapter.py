"""AWS Bedrock: Converse requests and replies, errors, signing and model listing (no network)."""

from __future__ import annotations

import json

import httpx
import pytest

from evalix.core.errors import ValidationError
from evalix.modules.inference.adapters.bedrock import (
    BedrockAdapter,
    build_payload,
    developer_of,
    error_from,
    parse_credentials,
    parse_response,
    signed_headers,
)
from evalix.modules.inference.types import (
    DeploymentSpec,
    ErrorCode,
    FinishReason,
    InferenceError,
    InferenceRequest,
)
from evalix.modules.registry import credentials
from evalix.modules.registry.providers import Connection, _bedrock_models

CREDS = {"access_key_id": "AKIAEXAMPLEKEY12345", "secret_access_key": "not-a-real-secret"}
SECRET = json.dumps({"type": "aws", **CREDS})


def _spec(model: str = "us.anthropic.claude-sonnet-4-5-20250929-v1:0") -> DeploymentSpec:
    return DeploymentSpec("d", "bedrock", model, None, None, None, 1, {"location": "us-west-2"})


def test_payload_has_system_alternating_roles_and_settings() -> None:
    req = InferenceRequest(
        messages=[
            {"role": "system", "content": "Be brief."},
            {"role": "user", "content": "a"},
            {"role": "user", "content": "b"},
            {"role": "assistant", "content": "c"},
        ],
        params={
            "max_output_tokens": 50,
            "temperature": 0,
            "top_p": 0.9,
            "top_k": 40,
            "stop_sequences": ["X"],
        },
        options={"thinking_budget": 2048},
    )
    p = build_payload("us.anthropic.claude-x", req)
    assert p["system"] == [{"text": "Be brief."}]
    assert [m["role"] for m in p["messages"]] == ["user", "assistant"]
    assert p["messages"][0]["content"] == [{"text": "a"}, {"text": "b"}]
    assert p["inferenceConfig"] == {"maxTokens": 50, "temperature": 0, "topP": 0.9, "stopSequences": ["X"]}
    assert p["additionalModelRequestFields"] == {
        "top_k": 40,
        "thinking": {"type": "enabled", "budget_tokens": 2048},
    }


def test_top_k_goes_in_each_familys_field() -> None:
    req = InferenceRequest(messages=[{"role": "user", "content": "a"}], params={"top_k": 40})
    assert build_payload("us.anthropic.claude-x", req)["additionalModelRequestFields"] == {"top_k": 40}
    nova = build_payload("amazon.nova-lite-v1:0", req)["additionalModelRequestFields"]
    assert nova == {"inferenceConfig": {"topK": 40}}
    with pytest.raises(InferenceError, match="additional_model_request_fields"):
        build_payload("meta.llama3-70b-instruct-v1:0", req)
    own = InferenceRequest(
        messages=req.messages, params={"top_k": 40}, options={"additional_model_request_fields": {"top_k": 5}}
    )
    assert build_payload("mistral.x", own)["additionalModelRequestFields"] == {"top_k": 5}


def test_images_become_image_blocks() -> None:
    sha = "a" * 64
    req = InferenceRequest(
        messages=[
            {"role": "user", "content": "what?", "attachments": [{"sha256": sha, "mime": "image/png"}]}
        ],
        params={},
        media={sha: b"\x89PNG"},
    )
    blocks = build_payload("amazon.nova-pro-v1:0", req)["messages"][0]["content"]
    assert blocks[0]["image"]["format"] == "png" and blocks[0]["image"]["source"]["bytes"]
    assert blocks[1] == {"text": "what?"}


def test_parse_response_reads_text_usage_and_stop() -> None:
    body = {
        "output": {"message": {"content": [{"reasoningContent": {}}, {"text": "OK"}]}},
        "stopReason": "max_tokens",
        "usage": {"inputTokens": 12, "outputTokens": 3},
    }
    r = parse_response(body, 40, "req-1")
    assert (r.text, r.finish_reason, r.usage.input_tokens, r.usage.output_tokens) == (
        "OK",
        FinishReason.LENGTH,
        12,
        3,
    )
    assert r.provider_request_id == "req-1"


@pytest.mark.parametrize(
    ("status", "kind", "msg", "code"),
    [
        (429, "ThrottlingException", "slow down", ErrorCode.RATE_LIMITED),
        (403, "AccessDeniedException", "no access to model", ErrorCode.AUTH_FAILED),
        (400, "ValidationException", "The provided model identifier is invalid.", ErrorCode.MODEL_NOT_FOUND),
        (
            400,
            "ValidationException",
            "Invocation with on-demand throughput isn't supported",
            ErrorCode.MODEL_NOT_FOUND,
        ),
        (400, "ServiceQuotaExceededException", "quota", ErrorCode.QUOTA_EXHAUSTED),
        (424, "ModelNotReadyException", "warming up", ErrorCode.PROVIDER_UNAVAILABLE),
    ],
)
def test_errors_map_by_type(status: int, kind: str, msg: str, code: ErrorCode) -> None:
    resp = httpx.Response(status, json={"message": msg}, headers={"x-amzn-errortype": f"{kind}:http://x"})
    assert error_from(resp).code == code


def test_developer_comes_from_the_model_id() -> None:
    assert developer_of("us.anthropic.claude-sonnet-4-5-20250929-v1:0") == "anthropic"
    assert developer_of("meta.llama3-70b-instruct-v1:0") == "meta"
    assert developer_of("global.amazon.nova-pro-v1:0") == "amazon"


def test_signing_names_service_and_region() -> None:
    h = signed_headers(
        CREDS, "bedrock", "us-west-2", "POST", "https://bedrock-runtime.us-west-2.amazonaws.com/x", b"{}"
    )
    assert "/us-west-2/bedrock/aws4_request" in h["Authorization"]
    assert "X-Amz-Date" in h
    temp = signed_headers(
        {**CREDS, "session_token": "tok"}, "bedrock", "us-east-1", "GET", "https://x.aws/y", None
    )
    assert temp["X-Amz-Security-Token"] == "tok"


def test_credentials_need_both_keys() -> None:
    with pytest.raises(InferenceError):
        parse_credentials(json.dumps({"access_key_id": "AKIA"}))
    assert parse_credentials(SECRET)["secret_access_key"] == "not-a-real-secret"


async def test_generate_posts_to_the_regions_converse_url() -> None:
    seen: dict[str, str] = {}

    def handle(req: httpx.Request) -> httpx.Response:
        seen["url"] = str(req.url)
        seen["auth"] = req.headers.get("authorization", "")
        return httpx.Response(200, json={"output": {"message": {"content": [{"text": "OK"}]}}, "usage": {}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http:
        r = await BedrockAdapter(_spec(), api_key=SECRET, http=http).generate(
            InferenceRequest(messages=[{"role": "user", "content": "hi"}], params={})
        )
    assert r.text == "OK"
    assert seen["url"].startswith("https://bedrock-runtime.us-west-2.amazonaws.com/model/us.anthropic.claude")
    assert seen["url"].endswith("/converse") and "%3A0" in seen["url"]
    assert seen["auth"].startswith("AWS4-HMAC-SHA256")


async def test_listing_keeps_active_text_models_and_profiles() -> None:
    def handle(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/foundation-models":
            return httpx.Response(
                200,
                json={
                    "modelSummaries": [
                        {
                            "modelId": "meta.llama3-70b-instruct-v1:0",
                            "providerName": "Meta",
                            "modelName": "Llama 3 70B",
                            "inferenceTypesSupported": ["ON_DEMAND"],
                            "inputModalities": ["TEXT"],
                            "modelLifecycle": {"status": "ACTIVE"},
                        },
                        {
                            "modelId": "anthropic.claude-sonnet-4-5-20250929-v1:0",
                            "providerName": "Anthropic",
                            "modelName": "Claude Sonnet 4.5",
                            "inferenceTypesSupported": ["INFERENCE_PROFILE"],
                            "inputModalities": ["TEXT"],
                            "modelLifecycle": {"status": "ACTIVE"},
                        },
                        {
                            "modelId": "old.model-v1",
                            "inferenceTypesSupported": ["ON_DEMAND"],
                            "inputModalities": ["TEXT"],
                            "modelLifecycle": {"status": "LEGACY"},
                        },
                        {
                            "modelId": "amazon.titan-embed-text-v2:0",
                            "inferenceTypesSupported": ["ON_DEMAND"],
                            "inputModalities": ["TEXT"],
                            "modelLifecycle": {"status": "ACTIVE"},
                        },
                    ]
                },
            )
        return httpx.Response(
            200,
            json={
                "inferenceProfileSummaries": [
                    {
                        "inferenceProfileId": "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
                        "inferenceProfileName": "US Claude Sonnet 4.5",
                        "status": "ACTIVE",
                    }
                ]
            },
        )

    conn = Connection(provider="bedrock", location="us-east-1")
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http:
        found = await _bedrock_models(conn, SECRET, http)
    assert [m["id"] for m in found] == [
        "meta.llama3-70b-instruct-v1:0",
        "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
    ]


def test_form_secret_and_hint() -> None:
    conn = Connection(provider="bedrock", access_key_id=CREDS["access_key_id"], secret_access_key="s3cret")
    stored = json.loads(conn.typed_secret() or "")
    assert stored["access_key_id"] == CREDS["access_key_id"] and "session_token" not in stored
    assert conn.deployment_settings() == {"provider": "bedrock", "location": "us-east-1"}
    assert credentials.hint(conn.typed_secret() or "") == "AKIAEXAM…"
    with pytest.raises(ValidationError):
        Connection(provider="bedrock", access_key_id=CREDS["access_key_id"]).typed_secret()


async def test_kept_lists_are_used_until_the_catalogue_has_synced(monkeypatch) -> None:
    from evalix.modules.catalog import router as catalog
    from evalix.modules.registry.providers import directory

    async def empty(session, provider_id, prefix=""):  # type: ignore[no-untyped-def]
        return []

    monkeypatch.setattr(catalog, "models_for", empty)
    bedrock_ids = {m["id"] for m in await directory(None, "bedrock")}  # type: ignore[arg-type]
    assert "us.anthropic.claude-sonnet-4-5-20250929-v1:0" in bedrock_ids
    assert all(developer_of(i) != "" for i in bedrock_ids)
    assert "gemini-4-hydrogen" in {m["id"] for m in await directory(None, "vertex_ai")}  # type: ignore[arg-type]
    assert await directory(None, "openrouter") == []  # type: ignore[arg-type]
