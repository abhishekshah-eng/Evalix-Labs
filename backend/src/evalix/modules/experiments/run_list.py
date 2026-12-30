"""The Experiments page lists runs: one row per model run, with its experiment around it."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from evalix.modules.benchmarks.models import Benchmark
from evalix.modules.datasets.models import DatasetVersion
from evalix.modules.evaluation.models import EvaluationRun, EvaluationStatus
from evalix.modules.experiments.models import Experiment, Run, RunStatus
from evalix.modules.inference.models import InferenceJob, JobStatus


class RunRow(BaseModel):
    id: uuid.UUID
    status: RunStatus
    experiment_id: uuid.UUID
    experiment_name: str
    benchmark_id: uuid.UUID | None
    benchmark_key: str | None
    benchmark_name: str | None
    benchmark_version: int | None
    model: str
    model_slug: str
    deployment: str
    adapter: str
    config_key: str
    config_name: str
    config_version: int
    dataset_id: uuid.UUID
    dataset_slug: str
    dataset_name: str
    dataset_version: int
    prompt_slug: str
    prompt_version: int
    total: int
    done: int
    failed: int
    score: float | None
    paused_reason: str | None
    created_at: datetime
    finished_at: datetime | None


async def list_runs(session: AsyncSession, limit: int = 500) -> list[RunRow]:
    runs = (
        await session.scalars(
            select(Run)
            .join(Experiment, Experiment.id == Run.experiment_id)
            .options(
                selectinload(Run.experiment),
                selectinload(Run.model),
                selectinload(Run.deployment),
                selectinload(Run.inference_config),
            )
            .where(Run.deleted_at.is_(None), Experiment.deleted_at.is_(None))
            .order_by(Run.created_at.desc())
            .limit(limit)
        )
    ).all()
    ids = [r.id for r in runs]
    counts: dict[uuid.UUID, dict[str, int]] = {}
    for run_id, status, n in await session.execute(
        select(InferenceJob.run_id, InferenceJob.status, func.count())
        .where(InferenceJob.run_id.in_(ids))
        .group_by(InferenceJob.run_id, InferenceJob.status)
    ):
        counts.setdefault(run_id, {})[str(status)] = n
    scores: dict[uuid.UUID, float | None] = {}
    for run_id, metrics in await session.execute(
        select(EvaluationRun.run_id, EvaluationRun.metrics)
        .where(EvaluationRun.run_id.in_(ids), EvaluationRun.status == EvaluationStatus.COMPLETED)
        .order_by(EvaluationRun.created_at.desc())
    ):
        if run_id not in scores:  # newest evaluation wins
            acc = metrics.get("accuracy")
            scores[run_id] = acc * 100 if isinstance(acc, int | float) else None
    dv_ids = {r.experiment.dataset_version_id for r in runs}
    datasets = dict(
        (
            await session.execute(
                select(DatasetVersion.id, DatasetVersion.dataset_id).where(DatasetVersion.id.in_(dv_ids))
            )
        ).all()
    )
    bench_ids = {r.experiment.benchmark_id for r in runs if r.experiment.benchmark_id}
    benches = {
        b.id: b for b in (await session.scalars(select(Benchmark).where(Benchmark.id.in_(bench_ids)))).all()
    }
    out = []
    for r in runs:
        e, m = r.experiment, r.experiment.manifest
        b = benches.get(e.benchmark_id) if e.benchmark_id else None
        c = counts.get(r.id, {})
        out.append(
            RunRow(
                id=r.id,
                status=r.status,
                experiment_id=e.id,
                experiment_name=e.name,
                benchmark_id=b.id if b else None,
                benchmark_key=b.benchmark_key if b else None,
                benchmark_name=b.name if b else None,
                benchmark_version=b.version if b else None,
                model=r.model.display_name,
                model_slug=r.model.slug,
                deployment=r.deployment.name,
                adapter=r.deployment.adapter,
                config_key=r.inference_config.config_key,
                config_name=r.inference_config.name,
                config_version=r.inference_config.version,
                dataset_id=datasets.get(e.dataset_version_id, e.dataset_version_id),
                dataset_slug=m["dataset"]["slug"],
                dataset_name=m["dataset"]["name"],
                dataset_version=m["dataset"]["version"],
                prompt_slug=m["prompt"]["slug"],
                prompt_version=m["prompt"]["version"],
                total=r.total_jobs,
                done=c.get(JobStatus.SUCCEEDED.value, 0),
                failed=c.get(JobStatus.FAILED.value, 0),
                score=scores.get(r.id),
                paused_reason=r.paused_reason,
                created_at=r.created_at,
                finished_at=r.finished_at,
            )
        )
    return out
