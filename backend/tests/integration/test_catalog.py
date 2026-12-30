"""Catalogue sync writes and listing filters. Set TEST_DATABASE_URL to an empty, migrated database."""

from __future__ import annotations

import contextlib
import json

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from evalix.modules.catalog import router as catalog
from evalix.modules.catalog import sync
from evalix.modules.registry import providers

from ..unit.test_catalog_sources import LITELLM, MODELS_DEV
from .test_trash import URL, session  # noqa: F401  (session is a fixture)

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")


def _http(fail_litellm: bool = False) -> httpx.AsyncClient:
    def handle(req: httpx.Request) -> httpx.Response:
        if req.url.host == "models.dev" and req.url.path == "/api.json":
            return httpx.Response(200, json=MODELS_DEV)
        if req.url.host == "models.dev":  # logos
            return httpx.Response(
                200,
                text='<svg xmlns="http://www.w3.org/2000/svg"/>',
                headers={"content-type": "image/svg+xml"},
            )
        if fail_litellm:
            return httpx.Response(503)
        return httpx.Response(200, content=json.dumps(LITELLM))

    return httpx.AsyncClient(transport=httpx.MockTransport(handle))


@pytest.fixture
async def clean(session, monkeypatch):  # noqa: F811
    await session.execute(text("TRUNCATE catalog_models, catalog_providers"))
    await session.execute(text("DELETE FROM app_settings WHERE key = 'catalog_sync'"))
    await session.commit()
    engine = create_async_engine(URL)  # type: ignore[arg-type]
    factory = async_sessionmaker(engine, expire_on_commit=False)

    @contextlib.asynccontextmanager
    async def scope():  # the sync writes through this: the test database, never the real one
        async with factory() as s:
            yield s
            await s.commit()

    monkeypatch.setattr(sync, "session_scope", scope)
    yield session
    await engine.dispose()


async def _list(session, **kw):  # noqa: F811
    defaults = dict(
        q="",
        tab="all",
        kind=[],
        provider=[],
        inputs=[],
        region=[],
        sort="released",
        order="desc",
        limit=50,
        offset=0,
    )
    return await catalog.list_models(session=session, **{**defaults, **kw})


async def test_sync_writes_one_row_per_model_and_filters_work(clean) -> None:
    async with _http() as http:
        st = await sync.sync(http)
    assert st["status"] == "ok" and st["models"] == 4
    out = await _list(clean)
    assert out["total"] == 4  # the deprecated embedding model is kept, on the Deprecated tab
    assert {m["model_id"] for m in out["items"]} == {
        "us.anthropic.claude-x-v1:0",
        "meta.llama-z-v1:0",
        "gemini-q",
        "text-embedding-z",
    }
    assert (await _list(clean, tab="deprecated"))["total"] == 1
    assert (await _list(clean, kind=["embedding", "speech"]))["total"] == 1
    assert (await _list(clean, region=["Europe"]))["total"] == 1
    assert (await _list(clean, inputs=["text", "pdf"]))["total"] == 1
    assert (await _list(clean, q="claude"))["items"][0]["addable_as"] == "bedrock"
    assert (await _list(clean, sort="input", order="asc"))["items"][0]["model_id"] == "meta.llama-z-v1:0"
    logo = await catalog.provider_logo("amazon-bedrock", session=clean)
    assert logo.media_type == "image/svg+xml"
    assert [m["id"] for m in await providers.directory(clean, "vertex_ai")] == ["gemini-q"]
    known = await providers.directory(clean, "bedrock")
    assert {m["id"] for m in known} == {"us.anthropic.claude-x-v1:0", "meta.llama-z-v1:0"}


async def test_a_failed_source_keeps_the_last_good_copy(clean) -> None:
    async with _http() as http:
        await sync.sync(http)
    async with _http(fail_litellm=True) as http:
        st = await sync.sync(http)
    assert st["status"] == "failed" and "litellm" in st["error"]
    assert (await _list(clean))["total"] == 4


async def test_refresh_request_makes_a_sync_due(clean) -> None:
    async with _http() as http:
        await sync.sync(http)
        assert await sync.sync_if_due(http) is False
        await sync.request_refresh()
        assert await sync.sync_if_due(http) is True
