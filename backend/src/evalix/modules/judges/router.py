from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.db.session import get_session
from evalix.modules.judges.schemas import (
    JudgeCreate,
    JudgeOut,
    JudgeRender,
    JudgeRenderOut,
    JudgeUpdate,
    JudgeVersionCreate,
    JudgeVersionOut,
)
from evalix.modules.judges.service import JudgeService

router = APIRouter(prefix="/judges", tags=["judges"])


@router.get("", response_model=list[JudgeOut])
async def list_judges(session: AsyncSession = Depends(get_session)):
    return await JudgeService(session).list()


@router.post("", response_model=JudgeOut, status_code=status.HTTP_201_CREATED)
async def create_judge(body: JudgeCreate, session: AsyncSession = Depends(get_session)):
    return await JudgeService(session).create(body)


@router.post("/render", response_model=JudgeRenderOut)
async def render_judge(body: JudgeRender, session: AsyncSession = Depends(get_session)):
    """Live preview of unsaved judge text against a sample and a typed-in model answer."""
    return await JudgeService(session).render(body)


@router.get("/{slug}", response_model=JudgeOut)
async def get_judge(slug: str, session: AsyncSession = Depends(get_session)):
    return await JudgeService(session).get(slug)


@router.patch("/{slug}", response_model=JudgeOut)
async def update_judge(slug: str, body: JudgeUpdate, session: AsyncSession = Depends(get_session)):
    return await JudgeService(session).update(slug, body)


@router.post("/{slug}/versions", response_model=JudgeVersionOut, status_code=status.HTTP_201_CREATED)
async def create_version(slug: str, body: JudgeVersionCreate, session: AsyncSession = Depends(get_session)):
    svc = JudgeService(session)
    return await svc.add_version(await svc.get(slug), body)
