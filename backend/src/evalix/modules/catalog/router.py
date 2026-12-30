"""Catalogue API: browse every provider's models with prices and limits."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.db.session import get_session
from evalix.modules.catalog import sync
from evalix.modules.catalog.models import CatalogModel, CatalogProvider

router = APIRouter(prefix="/catalog", tags=["catalog"])

NEW_WITHIN = timedelta(days=30)
# catalogue provider → the Add model provider that can connect to it
ADDABLE = {
    "google-vertex": "vertex_ai",
    "amazon-bedrock": "bedrock",
    "google": "gemini",
    "openai": "openai",
    "anthropic": "anthropic",
    "azure": "azure_openai",
}
SORTS = {
    "released": CatalogModel.released,
    "name": CatalogModel.name,
    "context": CatalogModel.context_window,
    "input": CatalogModel.input_price,
    "output": CatalogModel.output_price,
    "cache_read": CatalogModel.cache_read_price,
    "cache_write": CatalogModel.cache_write_price,
    "provider": CatalogModel.provider_id,
}


def _out(m: CatalogModel, provider_name: str) -> dict[str, Any]:
    return {
        "provider": m.provider_id,
        "provider_name": provider_name,
        "model_id": m.model_id,
        "name": m.name,
        "family": m.family,
        "kind": m.kind,
        "input_modalities": m.input_modalities,
        "output_modalities": m.output_modalities,
        "released": m.released,
        "context_window": m.context_window,
        "max_output": m.max_output,
        "prices": m.prices,
        "regions": m.regions,
        "region_groups": m.region_groups,
        "features": m.features,
        "deprecated": m.deprecated,
        "deprecation_date": m.deprecation_date,
        "sources": m.sources,
        "first_seen_at": m.first_seen_at,
        "addable_as": ADDABLE.get(m.provider_id),
    }


@router.get("/models")
async def list_models(
    q: str = "",
    tab: Literal["all", "new", "deprecated"] = "all",
    kind: list[str] = Query(
        default_factory=list, description="any of: chat, embedding, image, video, speech, …"
    ),
    provider: list[str] = Query(default_factory=list),
    inputs: list[str] = Query(default_factory=list, description="must support every one"),
    region: list[str] = Query(default_factory=list, description="hosted in any of these groups"),
    sort: str = "released",
    order: Literal["asc", "desc"] = "desc",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    conds = []
    if q.strip():
        like = f"%{q.strip().lower()}%"
        conds.append(
            or_(
                func.lower(CatalogModel.name).like(like),
                func.lower(CatalogModel.model_id).like(like),
                func.lower(CatalogModel.provider_id).like(like),
                func.lower(CatalogProvider.name).like(like),
            )
        )
    if tab == "new":
        recent = datetime.now(UTC) - NEW_WITHIN
        conds.append(or_(CatalogModel.released >= recent.date(), CatalogModel.first_seen_at >= recent))
        conds.append(CatalogModel.deprecated.is_(False))
    elif tab == "deprecated":
        conds.append(CatalogModel.deprecated.is_(True))
    if kind:
        conds.append(CatalogModel.kind.in_(kind))
    if provider:
        conds.append(CatalogModel.provider_id.in_(provider))
    for mod in inputs:
        conds.append(CatalogModel.input_modalities.contains([mod]))
    if region:
        conds.append(or_(*(CatalogModel.region_groups.contains([g]) for g in region)))
    base = select(CatalogModel, CatalogProvider.name).join(
        CatalogProvider, CatalogProvider.id == CatalogModel.provider_id, isouter=True
    )
    where = and_(*conds) if conds else None
    stmt = base.where(where) if where is not None else base
    count_stmt = (
        select(func.count())
        .select_from(CatalogModel)
        .join(CatalogProvider, CatalogProvider.id == CatalogModel.provider_id, isouter=True)
    )
    total = await session.scalar(count_stmt.where(where) if where is not None else count_stmt) or 0
    col = SORTS.get(sort, CatalogModel.released)
    ordered = col.asc().nulls_last() if order == "asc" else col.desc().nulls_last()
    rows = (
        await session.execute(stmt.order_by(ordered, CatalogModel.name).limit(limit).offset(offset))
    ).all()
    kinds = dict(
        (await session.execute(select(CatalogModel.kind, func.count()).group_by(CatalogModel.kind))).all()
    )
    return {
        "total": total,
        "items": [_out(m, name or m.provider_id) for m, name in rows],
        "kinds": kinds,
        "status": await sync.status(),
    }


@router.get("/models/lookup")
async def lookup(
    provider: str, model_id: str, session: AsyncSession = Depends(get_session)
) -> dict[str, Any] | None:
    """One model's catalogue entry, to fill in context and prices when it is added."""
    m = await session.scalar(
        select(CatalogModel).where(CatalogModel.provider_id == provider, CatalogModel.model_id == model_id)
    )
    return _out(m, provider) if m else None


@router.get("/providers")
async def list_providers(session: AsyncSession = Depends(get_session)) -> list[dict[str, Any]]:
    rows = (
        await session.scalars(
            select(CatalogProvider).where(CatalogProvider.models > 0).order_by(CatalogProvider.name)
        )
    ).all()
    return [
        {
            "id": p.id,
            "name": p.name,
            "models": p.models,
            "doc_url": p.doc_url,
            "has_logo": p.logo_svg is not None,
            # single-colour logos are drawn in the text colour, so they show in light and dark mode
            "logo_mono": p.logo_svg is not None and "currentcolor" in p.logo_svg.lower(),
            "addable_as": ADDABLE.get(p.id),
        }
        for p in rows
    ]


@router.get("/providers/{provider_id}/logo.svg")
async def provider_logo(provider_id: str, session: AsyncSession = Depends(get_session)) -> Response:
    svg = await session.scalar(select(CatalogProvider.logo_svg).where(CatalogProvider.id == provider_id))
    if not svg:
        raise HTTPException(404, "no logo")
    return Response(
        svg,
        media_type="image/svg+xml",
        headers={
            "cache-control": "public, max-age=86400",
            "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
            "x-content-type-options": "nosniff",
        },
    )


@router.get("/status")
async def catalog_status() -> dict[str, Any]:
    return await sync.status()


@router.post("/refresh")
async def refresh() -> dict[str, Any]:
    """Ask the worker to sync now (it checks every minute)."""
    return await sync.request_refresh()


# used by the registry when a provider's own model list can't be loaded
async def models_for(session: AsyncSession, provider_id: str, prefix: str = "") -> list[dict[str, Any]]:
    """Chat models only: that is what a connection is evaluated with."""
    rows = (
        await session.scalars(
            select(CatalogModel)
            .where(
                CatalogModel.provider_id == provider_id,
                CatalogModel.deprecated.is_(False),
                CatalogModel.kind == "chat",
                CatalogModel.model_id.startswith(prefix),
            )
            .order_by(CatalogModel.released.desc().nulls_last(), CatalogModel.model_id)
        )
    ).all()
    return [
        {
            "id": m.model_id,
            "label": m.name,
            "context_window": m.context_window,
            "input_price": m.prices.get("input"),
            "output_price": m.prices.get("output"),
            "source": "directory",
        }
        for m in rows
    ]
