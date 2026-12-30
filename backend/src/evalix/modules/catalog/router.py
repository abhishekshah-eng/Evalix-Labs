"""Catalogue API: browse every provider's models with prices and limits."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.db.session import get_session
from evalix.modules.catalog import sync
from evalix.modules.catalog.models import CatalogModel, CatalogProvider
from evalix.modules.catalog.sources import title_of
from evalix.modules.registry.providers import HOSTED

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
    **{h.catalog_id: pid for pid, h in HOSTED.items()},
}
SORTS = {
    "released": CatalogModel.released,
    "name": CatalogModel.name,
    "context": CatalogModel.context_window,
    "max_output": CatalogModel.max_output,
    "input": CatalogModel.input_price,
    "output": CatalogModel.output_price,
    "cache_read": CatalogModel.cache_read_price,
    "cache_write": CatalogModel.cache_write_price,
    "provider": CatalogModel.provider_id,
    "lab": CatalogModel.lab,
}
FEATURES = ("reasoning", "tool_call", "structured_output", "temperature", "open_weights")


def _out(m: CatalogModel, provider_name: str, labs: dict[str, str]) -> dict[str, Any]:
    return {
        "provider": m.provider_id,
        "provider_name": provider_name,
        "model_id": m.model_id,
        "name": m.name,
        "family": m.family,
        "kind": m.kind,
        "lab": m.lab,
        "lab_name": _lab_name(m.lab, labs),
        "canonical_id": m.canonical_id,
        "knowledge": m.knowledge,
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


def _lab_name(lab: str | None, names: dict[str, str]) -> str | None:
    # models.dev names a lab when it is also a provider; otherwise the id is only formatted
    return (names.get(lab) or title_of(lab)) if lab else None


async def _names(session: AsyncSession, ids: set[str | None]) -> dict[str, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = await session.execute(
        select(CatalogProvider.id, CatalogProvider.name).where(CatalogProvider.id.in_(ids))
    )
    return dict(rows.all())


class Filters:
    """Query filters shared by the listing and the by-model view."""

    def __init__(
        self,
        q: str = "",
        tab: Literal["all", "new", "deprecated"] = "all",
        kind: list[str] = Query(default_factory=list, description="any of: chat, embedding, image, video, …"),
        provider: list[str] = Query(default_factory=list),
        lab: list[str] = Query(default_factory=list),
        inputs: list[str] = Query(default_factory=list, description="must support every one"),
        features: list[str] = Query(default_factory=list, description="must have every one, e.g. tool_call"),
        region: list[str] = Query(default_factory=list, description="hosted in any of these groups"),
    ) -> None:
        conds: list[Any] = []
        if q.strip():
            like = f"%{q.strip().lower()}%"
            conds.append(
                or_(
                    func.lower(CatalogModel.name).like(like),
                    func.lower(CatalogModel.model_id).like(like),
                    func.lower(CatalogModel.provider_id).like(like),
                    func.lower(CatalogModel.lab).like(like),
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
        if lab:
            conds.append(CatalogModel.lab.in_(lab))
        for mod in inputs:
            conds.append(CatalogModel.input_modalities.contains([mod]))
        for f in features:
            if f in FEATURES:
                conds.append(CatalogModel.features.contains({f: True}))
        if region:
            conds.append(or_(*(CatalogModel.region_groups.contains([g]) for g in region)))
        self.conds = conds

    def apply(self, stmt: Any) -> Any:
        stmt = stmt.join(CatalogProvider, CatalogProvider.id == CatalogModel.provider_id, isouter=True)
        return stmt.where(and_(*self.conds)) if self.conds else stmt


async def _kinds(session: AsyncSession) -> dict[str, int]:
    rows = await session.execute(select(CatalogModel.kind, func.count()).group_by(CatalogModel.kind))
    return dict(rows.all())


@router.get("/models")
async def list_models(
    filters: Filters = Depends(),
    sort: str = "released",
    order: Literal["asc", "desc"] = "desc",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """One row per provider listing."""
    total = await session.scalar(filters.apply(select(func.count()).select_from(CatalogModel))) or 0
    col = SORTS.get(sort, CatalogModel.released)
    ordered = col.asc().nulls_last() if order == "asc" else col.desc().nulls_last()
    stmt = filters.apply(select(CatalogModel, CatalogProvider.name).select_from(CatalogModel))
    rows = (
        await session.execute(stmt.order_by(ordered, CatalogModel.name).limit(limit).offset(offset))
    ).all()
    names = await _names(session, {m.lab for m, _ in rows})
    return {
        "total": total,
        "items": [_out(m, name or m.provider_id, names) for m, name in rows],
        "kinds": await _kinds(session),
        "status": await sync.status(),
    }


def _any(feature: str) -> Any:
    return func.bool_or(CatalogModel.features[feature].as_boolean()).label(feature)


@router.get("/models/grouped")
async def list_grouped(
    filters: Filters = Depends(),
    sort: str = "released",
    order: Literal["asc", "desc"] = "desc",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """One row per model across providers (models.dev's canonical id). Prices are the lowest offered."""
    cols = {
        "released": func.min(CatalogModel.released).label("released"),
        "context": func.max(CatalogModel.context_window).label("context_window"),
        "max_output": func.max(CatalogModel.max_output).label("max_output"),
        "input": func.min(CatalogModel.input_price).label("input"),
        "output": func.min(CatalogModel.output_price).label("output"),
        "cache_read": func.min(CatalogModel.cache_read_price).label("cache_read"),
        "cache_write": func.min(CatalogModel.cache_write_price).label("cache_write"),
        "providers": func.count(func.distinct(CatalogModel.provider_id)).label("providers"),
        "lab": func.min(CatalogModel.lab).label("lab"),
        # the shortest listed name drops regional suffixes like "(US)"
        "name": func.min(CatalogModel.name).label("name"),
    }
    short_name = (func.array_agg(aggregate_order_by(CatalogModel.name, func.length(CatalogModel.name))))[1]
    base = filters.apply(
        select(
            CatalogModel.canonical_id,
            short_name.label("display_name"),
            func.min(CatalogModel.kind).label("kind"),
            func.bool_and(CatalogModel.deprecated).label("deprecated"),
            *cols.values(),
            *(_any(f) for f in FEATURES),
        ).select_from(CatalogModel)
    ).where(CatalogModel.canonical_id.is_not(None))
    grouped = base.group_by(CatalogModel.canonical_id)
    total = await session.scalar(select(func.count()).select_from(grouped.subquery())) or 0
    key = cols.get(sort, cols["released"])
    ordered = key.asc().nulls_last() if order == "asc" else key.desc().nulls_last()
    rows = (
        (
            await session.execute(
                grouped.order_by(ordered, CatalogModel.canonical_id).limit(limit).offset(offset)
            )
        )
        .mappings()
        .all()
    )
    names = await _names(session, {r["lab"] for r in rows})
    items = [
        {
            "canonical_id": r["canonical_id"],
            "name": r["display_name"],
            "kind": r["kind"],
            "lab": r["lab"],
            "lab_name": _lab_name(r["lab"], names),
            "providers": r["providers"],
            "released": r["released"],
            "context_window": r["context_window"],
            "max_output": r["max_output"],
            "prices": {k: r[k] for k in ("input", "output", "cache_read", "cache_write") if r[k] is not None},
            "features": {f: r[f] for f in FEATURES if r[f] is not None},
            "deprecated": bool(r["deprecated"]),
        }
        for r in rows
    ]
    return {"total": total, "items": items, "kinds": await _kinds(session), "status": await sync.status()}


@router.get("/models/by-canonical")
async def listings_of(
    canonical_id: str, session: AsyncSession = Depends(get_session)
) -> list[dict[str, Any]]:
    """Every provider listing of one model, cheapest first."""
    rows = (
        await session.execute(
            select(CatalogModel, CatalogProvider.name)
            .join(CatalogProvider, CatalogProvider.id == CatalogModel.provider_id, isouter=True)
            .where(CatalogModel.canonical_id == canonical_id)
            .order_by(CatalogModel.input_price.asc().nulls_last(), CatalogModel.provider_id)
        )
    ).all()
    names = await _names(session, {m.lab for m, _ in rows})
    return [_out(m, name or m.provider_id, names) for m, name in rows]


@router.get("/labs")
async def list_labs(session: AsyncSession = Depends(get_session)) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            select(CatalogModel.lab, func.count(func.distinct(CatalogModel.canonical_id)))
            .where(CatalogModel.lab.is_not(None))
            .group_by(CatalogModel.lab)
        )
    ).all()
    names = await _names(session, {lab for lab, _ in rows})
    out = [{"id": lab, "name": _lab_name(lab, names), "models": n} for lab, n in rows]
    return sorted(out, key=lambda x: (-x["models"], x["name"] or ""))


@router.get("/models/lookup")
async def lookup(
    provider: str, model_id: str, session: AsyncSession = Depends(get_session)
) -> dict[str, Any] | None:
    """One model's catalogue entry, to fill in context and prices when it is added."""
    m = await session.scalar(
        select(CatalogModel).where(CatalogModel.provider_id == provider, CatalogModel.model_id == model_id)
    )
    return _out(m, provider, {}) if m else None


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
