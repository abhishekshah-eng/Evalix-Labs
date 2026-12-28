"""Images go to the model as request attachments, or inline as base64 when the prompt asks for them."""

from __future__ import annotations

import base64
from typing import Any

import pytest

from evalix.modules.inference import media
from evalix.modules.inference.adapters import gemini
from evalix.modules.inference.adapters.anthropic import build_payload as anthropic_payload
from evalix.modules.inference.adapters.openai_compatible import OpenAICompatibleAdapter
from evalix.modules.inference.types import DeploymentSpec, ErrorCode, InferenceError, InferenceRequest
from evalix.modules.prompts.renderer import render_messages, uses_images

SHA = "a" * 64
PNG = b"\x89PNG fake bytes"
B64 = base64.b64encode(PNG).decode()
ASSETS = [
    {"asset_id": "11111111-1111-1111-1111-111111111111", "sha256": SHA, "kind": "image", "mime": "image/png"},
    {"asset_id": None, "sha256": "b" * 64, "kind": "audio", "mime": "audio/wav"},
]


def request(inline: bool = False) -> InferenceRequest:
    images = media.sample_images(ASSETS)
    msgs = render_messages(
        system_prompt="Be brief.",
        user_template="{{ images }}\nWhat is shown?" if inline else "What is shown?",
        sample_input={},
        images=[media.token(i["sha256"]) for i in images] if inline else None,
        attachments=None if inline else images,
    )
    return InferenceRequest(
        messages=[m.to_dict() for m in msgs], params={"max_output_tokens": 8}, media={SHA: PNG}
    )


def test_only_images_become_attachments() -> None:
    assert media.sample_images(ASSETS) == [
        {"sha256": SHA, "mime": "image/png", "asset_id": ASSETS[0]["asset_id"]}
    ]


def test_attachments_ride_on_the_user_message_without_bytes() -> None:
    user = request().messages[-1]
    assert user["content"] == "What is shown?"
    assert user["attachments"][0]["sha256"] == SHA and "data" not in user["attachments"][0]


def test_gemini_sends_inline_data_before_the_text() -> None:
    parts = gemini.build_payload(request())["contents"][0]["parts"]
    assert parts == [{"inlineData": {"mimeType": "image/png", "data": B64}}, {"text": "What is shown?"}]


def test_openai_sends_image_url_parts() -> None:
    adapter = OpenAICompatibleAdapter(
        DeploymentSpec("d", "openai_compatible", "gpt-x", "http://x", None, None, 1, {}),
        api_key="k",
        http=None,  # type: ignore[arg-type]
    )
    user = adapter.build_payload(request())["messages"][-1]
    assert user == {
        "role": "user",
        "content": [
            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{B64}"}},
            {"type": "text", "text": "What is shown?"},
        ],
    }


def test_anthropic_sends_base64_image_blocks() -> None:
    content = anthropic_payload("claude-x", request())["messages"][0]["content"]
    assert content[0] == {
        "type": "image",
        "source": {"type": "base64", "media_type": "image/png", "data": B64},
    }
    assert content[1] == {"type": "text", "text": "What is shown?"}


def test_text_only_messages_are_unchanged() -> None:
    req = InferenceRequest(messages=[{"role": "user", "content": "hi"}], params={})
    assert gemini.build_payload(req)["contents"][0]["parts"] == [{"text": "hi"}]
    assert anthropic_payload("c", req)["messages"] == [{"role": "user", "content": "hi"}]


def test_images_variable_puts_base64_in_the_text_only_when_sent() -> None:
    assert uses_images(None, "{{ images[0] }} Q") and not uses_images("sys", "{{ question }}")
    req = request(inline=True)
    stored = req.messages[-1]
    assert stored["content"] == f"{media.token(SHA)}\nWhat is shown?" and "attachments" not in stored
    sent = media.inline_tokens(req.messages, req.media, {SHA: "image/png"})
    assert sent[-1]["content"] == f"data:image/png;base64,{B64}\nWhat is shown?"
    assert req.messages[-1]["content"].startswith("⟦image:")  # the stored copy keeps the token


class FakeStore:
    def __init__(self) -> None:
        self.reads = 0

    async def get_bytes(self, key: str) -> bytes:
        self.reads += 1
        return PNG * 10


@pytest.mark.asyncio
async def test_loader_caches_and_enforces_the_request_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    class Result:
        def all(self) -> list[tuple[str, str]]:
            return [(SHA, "assets/x.png")]

    class Session:
        async def execute(self, _: Any) -> Result:
            return Result()

    class Scope:
        async def __aenter__(self) -> Session:
            return Session()

        async def __aexit__(self, *_: Any) -> None:
            return None

    monkeypatch.setattr(media, "session_scope", lambda: Scope())
    store = FakeStore()
    loader = media.MediaLoader(store, max_request_bytes=1000)  # type: ignore[arg-type]
    img = media.sample_images(ASSETS)
    assert (await loader.load(img))[SHA] == PNG * 10
    await loader.load(img)
    assert store.reads == 1

    with pytest.raises(InferenceError) as exc:
        await media.MediaLoader(store, max_request_bytes=10).load(img)  # type: ignore[arg-type]
    assert exc.value.code == ErrorCode.INVALID_REQUEST and not exc.value.run_fatal

    monkeypatch.setattr(Result, "all", lambda self: [])
    with pytest.raises(InferenceError, match="not in storage"):
        await media.MediaLoader(store, max_request_bytes=1000).load(img)  # type: ignore[arg-type]
