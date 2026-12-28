from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from frontierlm.core.config import get_settings
from frontierlm.db.session import get_session
from frontierlm.modules.trash.service import Kind, TrashService

router = APIRouter(prefix="/trash", tags=["trash"])


class TrashIds(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)


class TrashItemOut(BaseModel):
    kind: str
    ident: str
    name: str
    deleted_at: datetime
    purge_at: datetime
    kept_because: str | None = None


class TrashOut(BaseModel):
    retention_days: int
    counts: dict[str, int]
    items: list[TrashItemOut]


class MovedOut(BaseModel):
    count: int


class PurgeOut(BaseModel):
    deleted: list[str]
    kept: dict[str, str]


def _service(session: AsyncSession) -> TrashService:
    return TrashService(session, get_settings().trash_retention_days)


@router.get("", response_model=TrashOut)
async def list_trash(kind: Kind | None = Query(None), session: AsyncSession = Depends(get_session)):
    svc = _service(session)
    return TrashOut(
        retention_days=get_settings().trash_retention_days,
        counts=await svc.counts(),
        items=[TrashItemOut(**vars(i)) for i in await svc.items(kind)],
    )


@router.post("/empty", response_model=PurgeOut)
async def empty(session: AsyncSession = Depends(get_session)):
    r = await _service(session).purge_all()
    return PurgeOut(deleted=r.deleted, kept=r.kept)


@router.post("/{kind}", response_model=MovedOut)
async def move_to_trash(kind: Kind, body: TrashIds, session: AsyncSession = Depends(get_session)):
    return MovedOut(count=await _service(session).move(kind, body.ids))


@router.post("/{kind}/restore", response_model=MovedOut)
async def restore(kind: Kind, body: TrashIds, session: AsyncSession = Depends(get_session)):
    return MovedOut(count=await _service(session).restore(kind, body.ids))


@router.post("/{kind}/purge", response_model=PurgeOut)
async def purge(kind: Kind, body: TrashIds, session: AsyncSession = Depends(get_session)):
    r = await _service(session).purge(kind, body.ids)
    return PurgeOut(deleted=r.deleted, kept=r.kept)
