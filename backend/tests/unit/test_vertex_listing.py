"""Listing Vertex models when Google's catalogue is closed to the account."""

from __future__ import annotations

import httpx
import pytest

from evalix.core.errors import ValidationError
from evalix.modules.registry.providers import _vertex_checked


def _http(reachable: dict[str, set[str]]) -> httpx.AsyncClient:
    def handle(req: httpx.Request) -> httpx.Response:
        path = req.url.path  # /v1/projects/p/locations/<loc>/publishers/google/models/<id>:countTokens
        loc = path.split("/locations/")[1].split("/")[0]
        mid = path.rsplit("/", 1)[-1].removesuffix(":countTokens")
        return httpx.Response(200 if loc in reachable.get(mid, set()) else 404, json={})

    return httpx.AsyncClient(transport=httpx.MockTransport(handle))


async def test_checks_the_region_then_global() -> None:
    http = _http({"gemini-2.5-pro": {"us-central1", "global"}, "gemini-3.1-pro-preview": {"global"}})
    found = await _vertex_checked("p", "us-central1", "googleapis.com", {}, http)
    by_id = {m["id"]: m for m in found}
    assert set(by_id) == {"gemini-2.5-pro", "gemini-3.1-pro-preview"}
    assert not by_id["gemini-2.5-pro"].get("global_only")
    assert by_id["gemini-3.1-pro-preview"]["global_only"] is True


async def test_global_region_is_checked_once() -> None:
    http = _http({"gemini-3.1-pro-preview": {"global"}})
    found = await _vertex_checked("p", "global", "googleapis.com", {}, http)
    assert [m["id"] for m in found] == ["gemini-3.1-pro-preview"]
    assert not found[0].get("global_only")


async def test_says_why_when_nothing_answers() -> None:
    with pytest.raises(ValidationError, match="Service Usage Consumer"):
        await _vertex_checked("p", "us-central1", "googleapis.com", {}, _http({}))
