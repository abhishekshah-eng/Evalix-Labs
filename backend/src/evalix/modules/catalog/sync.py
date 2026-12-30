"""Daily catalogue sync, run by the control worker; a refresh from the UI asks for one sooner.

A failed fetch keeps the last good copy. Logos are fetched once per provider and kept.
"""

from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import delete, insert, select

from evalix.core.logging import get_logger
from evalix.db.session import session_scope
from evalix.modules.catalog import sources
from evalix.modules.catalog.models import CatalogModel, CatalogProvider
from evalix.modules.registry.models import AppSetting

log = get_logger(__name__)

STATUS_KEY = "catalog_sync"
EVERY = timedelta(hours=24)
STALE = timedelta(minutes=30)  # a "running" sync older than this was cut off
USER_AGENT = "evalix-catalog/1.0"


async def status() -> dict[str, Any]:
    async with session_scope() as session:
        row = await session.get(AppSetting, STATUS_KEY)
        return json.loads(row.value) if row else {}


async def _save_status(**changes: Any) -> dict[str, Any]:
    async with session_scope() as session:
        row = await session.get(AppSetting, STATUS_KEY, with_for_update=True)
        current = json.loads(row.value) if row else {}
        current.update(changes)
        if row:
            row.value = json.dumps(current, default=str)
        else:
            session.add(AppSetting(key=STATUS_KEY, value=json.dumps(current, default=str)))
        return current


async def request_refresh() -> dict[str, Any]:
    return await _save_status(requested_at=datetime.now(UTC).isoformat())


def _due(st: dict[str, Any], now: datetime) -> bool:
    if st.get("status") == "running":
        started = datetime.fromisoformat(st.get("started_at") or "1970-01-01T00:00:00+00:00")
        return now - started > STALE
    last = st.get("last_attempt_at")
    requested = st.get("requested_at")
    if requested and (not last or requested > last):
        return True
    return not last or now - datetime.fromisoformat(last) > (EVERY if st.get("status") == "ok" else STALE)


async def sync_if_due(http: httpx.AsyncClient | None = None) -> bool:
    now = datetime.now(UTC)
    if not _due(await status(), now):
        return False
    await sync(http)
    return True


async def _get_json(http: httpx.AsyncClient, url: str) -> dict[str, Any]:
    r = await http.get(url, headers={"user-agent": USER_AGENT})
    r.raise_for_status()
    data = r.json()
    if not isinstance(data, dict):
        raise ValueError(f"{url} did not return a JSON object")
    return data


async def sync(http: httpx.AsyncClient | None = None) -> dict[str, Any]:
    started = datetime.now(UTC).isoformat()
    await _save_status(status="running", started_at=started, last_attempt_at=started)
    own = http is None
    client = http or httpx.AsyncClient(timeout=httpx.Timeout(90, connect=20), follow_redirects=True)
    try:
        md, ll = await asyncio.gather(
            _get_json(client, sources.MODELS_DEV_URL),
            _get_json(client, sources.LITELLM_URL),
            return_exceptions=True,
        )
        failed = {
            name: f"{type(r).__name__}: {r}"[:300]
            for name, r in (("models.dev", md), ("litellm", ll))
            if isinstance(r, BaseException)
        }
        async with session_scope() as session:
            have = await session.scalar(select(CatalogModel.id).limit(1))
        if failed and (len(failed) == 2 or have is not None):
            # keep the last good copy rather than dropping one source's models
            return await _save_status(
                status="failed", error="; ".join(f"{k}: {v}" for k, v in failed.items())
            )
        entries, providers = sources.merge(
            md if isinstance(md, dict) else {}, ll if isinstance(ll, dict) else {}
        )
        await _write(entries, providers)
        await _fetch_logos(client, [p for p in providers if isinstance(md, dict) and p in md])
        return await _save_status(
            status="ok",
            error="; ".join(f"{k}: {v}" for k, v in failed.items()) or None,
            last_sync_at=datetime.now(UTC).isoformat(),
            models=len(entries),
            providers=len(providers),
            sources=[s for s in ("models.dev", "litellm") if s not in failed],
        )
    except Exception as exc:  # recorded; never crashes the worker
        log.warning("catalog.sync_failed", error=str(exc)[:300])
        return await _save_status(status="failed", error=f"{type(exc).__name__}: {exc}"[:500])
    finally:
        if own:
            await client.aclose()


async def _write(entries: list[sources.Entry], providers: dict[str, dict[str, Any]]) -> None:
    now = datetime.now(UTC)
    counts: dict[str, int] = {}
    for e in entries:
        counts[e.provider] = counts.get(e.provider, 0) + 1
    async with session_scope() as session:
        seen = {
            (p, m): t
            for p, m, t in (
                await session.execute(
                    select(CatalogModel.provider_id, CatalogModel.model_id, CatalogModel.first_seen_at)
                )
            ).all()
        }
        first_sync = not seen
        await session.execute(delete(CatalogModel))
        rows = [
            {
                "provider_id": e.provider[:100],
                "model_id": e.model_id[:300],
                "name": (e.name or e.model_id)[:300],
                "family": (e.family or None) and e.family[:200],
                "kind": e.kind,
                "input_modalities": sorted(e.inputs),
                "output_modalities": sorted(e.outputs),
                "released": e.released,
                "context_window": e.context_window,
                "max_output": e.max_output,
                "input_price": e.prices.get("input"),
                "output_price": e.prices.get("output"),
                "cache_read_price": e.prices.get("cache_read"),
                "cache_write_price": e.prices.get("cache_write"),
                "prices": e.prices,
                "regions": sorted(e.regions),
                "region_groups": e.region_groups(),
                "features": e.features,
                "deprecated": e.deprecated,
                "deprecation_date": e.deprecation_date,
                "sources": sorted(e.sources),
                "lab": e.lab and e.lab[:100],
                "canonical_id": e.canonical_id and e.canonical_id[:300],
                "knowledge": e.knowledge and e.knowledge[:20],
                # on the first sync nothing is "new"; afterwards a model is new from when it appears
                "first_seen_at": seen.get((e.provider, e.model_id))
                or (datetime(2000, 1, 1, tzinfo=UTC) if first_sync else now),
            }
            for e in entries
        ]
        for i in range(0, len(rows), 2000):
            await session.execute(insert(CatalogModel), rows[i : i + 2000])
        existing = {p.id: p for p in (await session.scalars(select(CatalogProvider))).all()}
        for pid, info in providers.items():
            p = existing.get(pid)
            if p is None:
                p = CatalogProvider(id=pid[:100], name=str(info.get("name") or pid)[:200])
                session.add(p)
            p.name = str(info.get("name") or pid)[:200]
            p.doc_url = (info.get("doc") or None) and str(info["doc"])[:500]
            p.models = counts.get(pid, 0)
        for pid, p in existing.items():
            if pid not in providers:
                p.models = 0


async def _fetch_logos(http: httpx.AsyncClient, provider_ids: list[str]) -> None:
    async with session_scope() as session:
        missing = set(
            (
                await session.scalars(
                    select(CatalogProvider.id).where(
                        CatalogProvider.id.in_(provider_ids), CatalogProvider.logo_svg.is_(None)
                    )
                )
            ).all()
        )
    sem = asyncio.Semaphore(8)

    async def one(pid: str) -> tuple[str, str | None]:
        async with sem:
            try:
                r = await http.get(sources.LOGO_URL.format(provider=pid), headers={"user-agent": USER_AGENT})
            except httpx.HTTPError:
                return pid, None
            ok = r.status_code == 200 and "svg" in r.headers.get("content-type", "")
            return pid, sources.safe_svg(r.text) if ok else None

    got = await asyncio.gather(*(one(p) for p in sorted(missing)))
    async with session_scope() as session:
        for pid, svg in got:
            if svg and (p := await session.get(CatalogProvider, pid)):
                p.logo_svg = svg
