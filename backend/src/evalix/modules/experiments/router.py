from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.core.schemas import Page
from evalix.db.session import get_session
from evalix.modules.evaluation.models import ScoreOutcome
from evalix.modules.evaluation.schemas import EvaluationRunOut
from evalix.modules.evaluation.service import EvaluationService
from evalix.modules.experiments.run_list import RunRow, list_runs
from evalix.modules.experiments.run_queries import (
    SampleDetail,
    SampleRow,
    ScoreBand,
    get_run_sample,
    list_run_samples,
)
from evalix.modules.experiments.schemas import (
    ExperimentCreate,
    ExperimentOut,
    ExperimentProgress,
    ExperimentSummary,
    RunOut,
)
from evalix.modules.experiments.service import ExperimentService

router = APIRouter(tags=["experiments"])


@router.get("/experiments", response_model=list[ExperimentSummary])
async def list_experiments(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_session),
):
    return await ExperimentService(session).list(limit, offset)


@router.post("/experiments", response_model=ExperimentOut, status_code=status.HTTP_201_CREATED)
async def create_experiment(body: ExperimentCreate, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).create(body)


@router.get("/experiments/{experiment_id}", response_model=ExperimentOut)
async def get_experiment(experiment_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).get(experiment_id)


@router.get("/experiments/{experiment_id}/progress", response_model=ExperimentProgress)
async def experiment_progress(experiment_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).progress(experiment_id)


@router.post("/experiments/{experiment_id}/start", response_model=ExperimentOut)
async def start_experiment(experiment_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).start(experiment_id)


@router.post("/experiments/{experiment_id}/pause", response_model=ExperimentOut)
async def pause_experiment(experiment_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).pause(experiment_id)


@router.post("/experiments/{experiment_id}/resume", response_model=ExperimentOut)
async def resume_experiment(experiment_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).resume(experiment_id)


@router.post("/experiments/{experiment_id}/cancel", response_model=ExperimentOut)
async def cancel_experiment(experiment_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await ExperimentService(session).cancel(experiment_id)


class RunAction(BaseModel):
    action: Literal["pause", "resume", "cancel"]
    run_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=500)


@router.get("/runs", response_model=list[RunRow])
async def runs(limit: int = Query(500, ge=1, le=2000), session: AsyncSession = Depends(get_session)):
    return await list_runs(session, limit)


@router.post("/runs/actions")
async def run_action(body: RunAction, session: AsyncSession = Depends(get_session)):
    return {"updated": await ExperimentService(session).act_on_runs(body.action, body.run_ids)}


class RunDetail(BaseModel):
    run: RunOut
    manifest_entry: dict[str, Any]
    experiment_name: str
    dataset: dict[str, Any]
    prompt: dict[str, Any]
    protocol: dict[str, Any]
    evaluation: EvaluationRunOut | None


@router.get("/runs/{run_id}", response_model=RunDetail)
async def get_run(run_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    run = await ExperimentService(session).get_run(run_id)
    manifest = run.experiment.manifest
    latest = await EvaluationService(session).latest_completed(run_id)
    return RunDetail(
        run=RunOut.model_validate(run),
        manifest_entry=manifest["runs"].get(str(run_id), {}),
        experiment_name=run.experiment.name,
        dataset=manifest["dataset"],
        prompt={k: v for k, v in manifest["prompt"].items()},
        protocol=manifest["protocol"],
        evaluation=EvaluationRunOut.model_validate(latest) if latest else None,
    )


@router.get("/runs/{run_id}/samples", response_model=Page[SampleRow])
async def run_samples(
    run_id: uuid.UUID,
    subset: str | None = None,
    outcome: ScoreOutcome | None = None,
    band: ScoreBand | None = Query(None, description="LLM-judge rows by score"),
    search: str | None = Query(None, max_length=200),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_session),
):
    rows, total = await list_run_samples(
        session, run_id, subset=subset, outcome=outcome, band=band, search=search, limit=limit, offset=offset
    )
    return Page[SampleRow](items=rows, total=total, limit=limit, offset=offset)


@router.get("/runs/{run_id}/samples/{job_id}", response_model=SampleDetail)
async def run_sample(run_id: uuid.UUID, job_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await get_run_sample(session, run_id, job_id)
