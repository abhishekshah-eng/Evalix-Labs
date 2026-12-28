from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from frontierlm.db.session import get_session
from frontierlm.modules.benchmarks.schemas import BenchmarkDetail, BenchmarkOut, BenchmarkRunIn, BenchmarkSave
from frontierlm.modules.benchmarks.service import BenchmarkService
from frontierlm.modules.experiments.schemas import ExperimentOut

router = APIRouter(tags=["benchmarks"])


@router.get("/benchmarks", response_model=list[BenchmarkOut])
async def list_benchmarks(session: AsyncSession = Depends(get_session)):
    return await BenchmarkService(session).list()


@router.post("/benchmarks", response_model=BenchmarkOut, status_code=status.HTTP_201_CREATED)
async def save_benchmark(body: BenchmarkSave, session: AsyncSession = Depends(get_session)):
    return await BenchmarkService(session).create(body)


@router.get("/benchmarks/{key}", response_model=BenchmarkDetail)
async def get_benchmark(
    key: str, v: int | None = Query(None, ge=1), session: AsyncSession = Depends(get_session)
):
    return await BenchmarkService(session).get(key, v)


@router.post("/benchmarks/{key}/versions", response_model=BenchmarkOut, status_code=status.HTTP_201_CREATED)
async def new_version(key: str, body: BenchmarkSave, session: AsyncSession = Depends(get_session)):
    return await BenchmarkService(session).new_version(key, body)


@router.put("/benchmarks/{key}/versions/{version}", response_model=BenchmarkOut)
async def update_version(
    key: str, version: int, body: BenchmarkSave, session: AsyncSession = Depends(get_session)
):
    return await BenchmarkService(session).update(key, version, body)


@router.post("/benchmarks/{key}/run", response_model=ExperimentOut, status_code=status.HTTP_201_CREATED)
async def run_benchmark(
    key: str,
    body: BenchmarkRunIn,
    v: int | None = Query(None, ge=1),
    session: AsyncSession = Depends(get_session),
):
    return await BenchmarkService(session).run(key, v, body.name)
