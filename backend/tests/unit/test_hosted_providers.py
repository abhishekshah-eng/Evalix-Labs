"""The labs' own APIs (DeepSeek, Z.ai, Moonshot …): addresses by region and their model lists."""

from __future__ import annotations

import httpx
import pytest

from evalix.core.errors import ValidationError
from evalix.modules.registry import providers
from evalix.modules.registry.providers import HOSTED, PROVIDERS, Connection


def test_every_hosted_provider_has_a_card_with_its_default_model() -> None:
    for pid, h in HOSTED.items():
        card = PROVIDERS[pid]
        assert card.adapter == h.adapter and card.lists_models
        model = next(f for f in card.fields if f.key == "model_id")
        assert model.placeholder == h.default_model
        region = [f for f in card.fields if f.key == "location"]
        assert bool(region) == (len(h.endpoints) > 1)


def test_region_picks_the_address_and_is_kept_on_the_deployment() -> None:
    china = Connection(provider="moonshot", api_key="k", model_id="kimi-k3.2-flash", location="china")
    assert china.endpoint() == "https://api.moonshot.cn/v1"
    assert china.deployment_settings()["location"] == "china"
    default = Connection(provider="moonshot", api_key="k", model_id="kimi-k3.2-flash")
    assert default.endpoint() == "https://api.moonshot.ai/v1"
    plain = Connection(provider="deepseek", api_key="k", model_id="x")
    assert plain.deployment_settings() == {"provider": "deepseek"}
    with pytest.raises(ValidationError):
        Connection(provider="moonshot", api_key="k", model_id="x", location="mars").endpoint()


def test_minimax_goes_through_the_anthropic_adapter() -> None:
    spec = Connection(provider="minimax", api_key="k", model_id="MiniMax-M4").spec()
    assert spec.adapter == "anthropic" and spec.endpoint_url == "https://api.minimax.io/anthropic"


async def test_model_list_skips_non_chat_models(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    seen: list[str] = []

    def handle(req: httpx.Request) -> httpx.Response:
        seen.append(f"{req.url} {req.headers.get('authorization')}")
        return httpx.Response(200, json={"data": [{"id": "deepseek-flash"}, {"id": "deepseek-embed"}]})

    monkeypatch.setattr(
        providers, "_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handle))
    )
    got = await providers.list_models(Connection(provider="deepseek", api_key="sk-x", model_id=""))
    assert [m["id"] for m in got] == ["deepseek-flash"]
    assert seen == ["https://api.deepseek.com/models Bearer sk-x"]
