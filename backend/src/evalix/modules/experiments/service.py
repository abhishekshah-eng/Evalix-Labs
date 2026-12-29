"""Experiment lifecycle: create (freeze manifest) → start → pause/resume/cancel → progress."""

from __future__ import annotations

import uuid
from collections import defaultdict
from collections.abc import Sequence
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from evalix.core.errors import InvalidStateError, NotFoundError, ValidationError
from evalix.core.hashing import checksum
from evalix.core.logging import get_logger
from evalix.core.time import utcnow
from evalix.infra.queue import Queue, get_queue
from evalix.modules.benchmarks.models import Benchmark
from evalix.modules.datasets.models import DatasetSample, DatasetVersion
from evalix.modules.datasets.service import DatasetService
from evalix.modules.evaluation.judging import resolve_evaluator
from evalix.modules.experiments.manifest import build_manifest, run_entry
from evalix.modules.experiments.models import (
    ACTIVE_RUN_STATUSES,
    TERMINAL_RUN_STATUSES,
    Experiment,
    ExperimentStatus,
    Run,
    RunStatus,
)
from evalix.modules.experiments.schemas import (
    ExperimentCreate,
    ExperimentProgress,
    ExperimentSummary,
    RunProgress,
)
from evalix.modules.inference.models import (
    OPEN_JOB_STATUSES,
    InferenceAttempt,
    InferenceJob,
    InferenceResult,
    JobStatus,
)
from evalix.modules.inference_configs.service import InferenceConfigService
from evalix.modules.inference_configs.validation import compat_errors
from evalix.modules.prompts.service import PromptService
from evalix.modules.registry.service import RegistryService

log = get_logger(__name__)


def derive_experiment_status(run_statuses: Sequence[RunStatus]) -> ExperimentStatus:
    if not run_statuses:
        return ExperimentStatus.DRAFT
    if any(s in ACTIVE_RUN_STATUSES for s in run_statuses):
        return ExperimentStatus.RUNNING
    if any(s == RunStatus.PAUSED for s in run_statuses):
        return ExperimentStatus.PAUSED
    if any(s == RunStatus.COMPLETED for s in run_statuses):
        return ExperimentStatus.COMPLETED
    if all(s == RunStatus.CANCELLED for s in run_statuses):
        return ExperimentStatus.CANCELLED
    return ExperimentStatus.FAILED


async def refresh_experiment_status(session: AsyncSession, experiment_id: uuid.UUID) -> ExperimentStatus:
    """Recompute an experiment's status from its runs (called after every run transition)."""
    await session.flush()  # autoflush is off: make pending run status changes visible to the query
    exp = await session.get(Experiment, experiment_id)
    if exp is None or exp.status == ExperimentStatus.DRAFT:
        return ExperimentStatus.DRAFT
    statuses = (await session.scalars(select(Run.status).where(Run.experiment_id == experiment_id))).all()
    new = derive_experiment_status(statuses)
    if new != exp.status:
        exp.status = new
        if all(s in TERMINAL_RUN_STATUSES for s in statuses):
            exp.finished_at = exp.finished_at or utcnow()
    return new


class ExperimentService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ---- queries ------------------------------------------------------------------------
    async def get(self, experiment_id: uuid.UUID) -> Experiment:
        exp = await self.session.scalar(
            select(Experiment)
            .options(selectinload(Experiment.runs).selectinload(Run.model))
            .where(Experiment.id == experiment_id)
        )
        if exp is None:
            raise NotFoundError(f"Experiment {experiment_id} not found")
        return exp

    async def get_run(self, run_id: uuid.UUID) -> Run:
        run = await self.session.scalar(
            select(Run).options(selectinload(Run.model), selectinload(Run.experiment)).where(Run.id == run_id)
        )
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        return run

    async def list(self, limit: int = 100, offset: int = 0) -> list[ExperimentSummary]:
        exps = (
            await self.session.scalars(
                select(Experiment)
                .options(selectinload(Experiment.runs).selectinload(Run.model))
                .where(Experiment.deleted_at.is_(None))
                .order_by(Experiment.created_at.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
        return [
            ExperimentSummary(
                id=e.id,
                name=e.name,
                status=e.status,
                created_at=e.created_at,
                started_at=e.started_at,
                finished_at=e.finished_at,
                dataset=f"{e.manifest['dataset']['name']} v{e.manifest['dataset']['version']}",
                num_runs=len(e.runs),
                models=[r.model.display_name for r in e.runs],
            )
            for e in exps
        ]

    # ---- create -------------------------------------------------------------------------
    async def check(self, body: ExperimentCreate) -> tuple[DatasetVersion, Any, list[tuple[Any, Any]]]:
        """Everything create() validates, without writing: the dataset version, prompt version and
        each target's deployment and config."""
        datasets = DatasetService(self.session)
        dv = await datasets.get_version(body.dataset_slug, body.dataset_version)
        await datasets.assert_ready(dv)
        dv = await self.session.scalar(
            select(DatasetVersion)
            .options(selectinload(DatasetVersion.dataset))
            .where(DatasetVersion.id == dv.id)
        )
        assert dv is not None
        protocol = body.protocol
        missing = [sp for sp in protocol.eval_splits() if sp not in dv.splits]
        if missing:
            raise ValidationError(f"Splits {missing} not in dataset (have {sorted(dv.splits)})")
        if protocol.num_shots and protocol.fewshot_split not in dv.splits:
            raise ValidationError(f"Few-shot split '{protocol.fewshot_split}' not in dataset")
        if protocol.subsets:
            unknown = sorted(set(protocol.subsets) - set(dv.subsets))
            if unknown:
                raise ValidationError(f"Unknown subsets: {unknown}")
        await resolve_evaluator(self.session, protocol.evaluator)  # validates the name (or judge)

        prompt_version = await PromptService(self.session).get_version(body.prompt_version_id)
        has_images = await self.session.scalar(
            select(DatasetSample.id)
            .where(
                DatasetSample.dataset_version_id == dv.id,
                DatasetSample.assets.contains([{"kind": "image"}]),
            )
            .limit(1)
        )
        registry = RegistryService(self.session)
        targets = []
        for target in body.targets:
            deployment = await registry.get_deployment(target.deployment_id)
            if not deployment.is_active:
                raise ValidationError(f"Deployment '{deployment.name}' is inactive")
            config = await InferenceConfigService(self.session).get(target.inference_config_id)
            problems = compat_errors(config, deployment.model, deployment.adapter)
            if has_images and (deployment.model.capabilities or {}).get("vision") is False:
                problems.append("the dataset has images and this model doesn't accept them")
            if problems:
                raise ValidationError(
                    f"Config '{config.config_key}' can't run on {deployment.model.display_name} "
                    f"({deployment.name}): {'; '.join(problems)}"
                )
            targets.append((deployment, config))
        return dv, prompt_version, targets

    async def _evaluator(self, name: str) -> dict[str, Any]:
        ev = await resolve_evaluator(self.session, name)
        return (
            ev
            if ev.get("config") and ev["name"].startswith("judge:")
            else {"name": ev["name"], "version": ev["version"]}
        )

    async def create(self, body: ExperimentCreate, benchmark_id: uuid.UUID | None = None) -> Experiment:
        dv, prompt_version, targets = await self.check(body)
        benchmark_id = benchmark_id or body.benchmark_id
        if benchmark_id and not await self.session.get(Benchmark, benchmark_id):
            raise NotFoundError(f"Benchmark {benchmark_id} not found")

        exp = Experiment(
            name=body.name,
            description=body.description,
            status=ExperimentStatus.DRAFT,
            dataset_version_id=dv.id,
            prompt_version_id=prompt_version.id,
            protocol=body.protocol.model_dump(),
            manifest={},
            benchmark_id=benchmark_id,
            manifest_checksum="",
        )
        self.session.add(exp)
        await self.session.flush()

        run_entries: dict[str, dict] = {}
        for deployment, config in targets:
            run = Run(
                experiment_id=exp.id,
                model_id=deployment.model_id,
                deployment_id=deployment.id,
                inference_config_id=config.id,
                status=RunStatus.PENDING,
            )
            self.session.add(run)
            await self.session.flush()
            run_entries[str(run.id)] = run_entry(deployment.model, deployment, config)

        exp.manifest = build_manifest(
            dataset_version=dv,
            prompt_version=prompt_version,
            protocol=exp.protocol,
            runs=run_entries,
            evaluator=await self._evaluator(exp.protocol["evaluator"]),
        )
        exp.manifest_checksum = checksum(exp.manifest)
        await self.session.flush()
        log.info("experiment.created", experiment_id=str(exp.id), runs=len(run_entries))
        if body.start:
            await self.start(exp.id)
        return await self.get(exp.id)

    # ---- lifecycle ------------------------------------------------------------------------
    async def start(self, experiment_id: uuid.UUID) -> Experiment:
        exp = await self.get(experiment_id)
        if exp.status != ExperimentStatus.DRAFT:
            raise InvalidStateError(f"Experiment is {exp.status}; only drafts can be started")
        exp.status = ExperimentStatus.RUNNING
        exp.started_at = utcnow()
        run_ids = [r.id for r in exp.runs]
        await self.session.commit()  # workers must see the rows before the messages
        queue = get_queue(Queue.CONTROL)
        for run_id in run_ids:
            await queue.publish({"type": "plan_run", "run_id": str(run_id)})
        log.info("experiment.started", experiment_id=str(experiment_id))
        return await self.get(experiment_id)

    async def pause(self, experiment_id: uuid.UUID, reason: str = "Paused by user") -> Experiment:
        exp = await self.get(experiment_id)
        await self._pause(exp.runs, reason)
        await refresh_experiment_status(self.session, exp.id)
        await self.session.flush()
        return await self.get(experiment_id)

    async def resume(self, experiment_id: uuid.UUID) -> Experiment:
        exp = await self.get(experiment_id)
        await self._resume(exp.runs, [exp.id])
        return await self.get(experiment_id)

    async def cancel(self, experiment_id: uuid.UUID) -> Experiment:
        exp = await self.get(experiment_id)
        if exp.status == ExperimentStatus.DRAFT:
            exp.status = ExperimentStatus.CANCELLED
        await self._cancel(exp.runs)
        await refresh_experiment_status(self.session, exp.id)
        await self.session.flush()
        return await self.get(experiment_id)

    async def act_on_runs(self, action: str, run_ids: Sequence[uuid.UUID]) -> int:
        """Pause, resume or cancel single runs; their experiments' statuses follow."""
        runs = list(
            (
                await self.session.scalars(select(Run).where(Run.id.in_(run_ids), Run.deleted_at.is_(None)))
            ).all()
        )
        if not runs:
            raise NotFoundError("No runs found with those ids")
        experiments = list({r.experiment_id for r in runs})
        if action == "resume":
            await self._resume(runs, experiments)
            return len(runs)
        if action == "pause":
            await self._pause(runs, "Paused by user")
        elif action == "cancel":
            await self._cancel(runs)
        else:
            raise ValidationError("Action must be pause, resume or cancel")
        for exp_id in experiments:
            await refresh_experiment_status(self.session, exp_id)
        await self.session.commit()
        return len(runs)

    async def _pause(self, runs: Sequence[Run], reason: str) -> None:
        for run in runs:
            if run.status in (RunStatus.PENDING, RunStatus.RUNNING):
                run.status = RunStatus.PAUSED
                run.paused_reason = reason

    async def _resume(self, runs: Sequence[Run], experiment_ids: Sequence[uuid.UUID]) -> None:
        to_resume = [r for r in runs if r.status == RunStatus.PAUSED]
        if not to_resume:
            raise InvalidStateError("No paused runs to resume")
        for run in to_resume:
            # Runs that never got planned go back to PENDING; others continue RUNNING.
            run.status = RunStatus.RUNNING if run.total_jobs else RunStatus.PENDING
            run.paused_reason = None
        for exp_id in experiment_ids:
            await refresh_experiment_status(self.session, exp_id)
        await self.session.commit()
        queue = get_queue(Queue.CONTROL)
        for run in to_resume:
            await queue.publish({"type": "plan_run", "run_id": str(run.id)})  # planner re-dispatches

    async def _cancel(self, runs: Sequence[Run]) -> None:
        for run in runs:
            if run.status not in TERMINAL_RUN_STATUSES:
                run.status = RunStatus.CANCELLED
                run.finished_at = utcnow()
                await self.session.execute(
                    update(InferenceJob)
                    .where(InferenceJob.run_id == run.id, InferenceJob.status.in_(OPEN_JOB_STATUSES))
                    .values(status=JobStatus.CANCELLED, finished_at=utcnow())
                )

    # ---- progress / failure analysis -----------------------------------------------------
    async def progress(self, experiment_id: uuid.UUID) -> ExperimentProgress:
        exp = await self.get(experiment_id)
        run_ids = [r.id for r in exp.runs]
        by_status: dict[uuid.UUID, dict[str, int]] = defaultdict(dict)
        for run_id, status, n in await self.session.execute(
            select(InferenceJob.run_id, InferenceJob.status, func.count())
            .where(InferenceJob.run_id.in_(run_ids))
            .group_by(InferenceJob.run_id, InferenceJob.status)
        ):
            by_status[run_id][str(status)] = n

        errors: dict[uuid.UUID, dict[str, int]] = defaultdict(dict)
        for run_id, code, n in await self.session.execute(
            select(InferenceJob.run_id, InferenceJob.error_code, func.count())
            .where(InferenceJob.run_id.in_(run_ids), InferenceJob.status == JobStatus.FAILED)
            .group_by(InferenceJob.run_id, InferenceJob.error_code)
        ):
            errors[run_id][code or "UNKNOWN"] = n

        attempts: dict[uuid.UUID, dict[str, int]] = defaultdict(dict)
        for run_id, code, n in await self.session.execute(
            select(InferenceAttempt.run_id, InferenceAttempt.error_code, func.count())
            .where(InferenceAttempt.run_id.in_(run_ids))
            .group_by(InferenceAttempt.run_id, InferenceAttempt.error_code)
        ):
            attempts[run_id][code] = n

        usage = {
            row.run_id: row
            for row in await self.session.execute(
                select(
                    InferenceResult.run_id,
                    func.coalesce(func.sum(InferenceResult.input_tokens), 0).label("inp"),
                    func.coalesce(func.sum(InferenceResult.output_tokens), 0).label("out"),
                    func.coalesce(func.sum(InferenceResult.reasoning_tokens), 0).label("rsn"),
                    func.sum(InferenceResult.cost_usd).label("cost"),
                    func.avg(InferenceResult.latency_ms).label("avg_lat"),
                    func.percentile_cont(0.95).within_group(InferenceResult.latency_ms).label("p95_lat"),
                )
                .where(InferenceResult.run_id.in_(run_ids))
                .group_by(InferenceResult.run_id)
            )
        }

        runs = []
        for run in exp.runs:
            counts = by_status.get(run.id, {})
            u = usage.get(run.id)
            runs.append(
                RunProgress(
                    run_id=run.id,
                    status=run.status,
                    total=run.total_jobs,
                    by_status=counts,
                    completed=counts.get(JobStatus.SUCCEEDED.value, 0),
                    failed=counts.get(JobStatus.FAILED.value, 0),
                    errors_by_code=errors.get(run.id, {}),
                    failed_attempts_by_code=attempts.get(run.id, {}),
                    input_tokens=int(u.inp) if u else 0,
                    output_tokens=int(u.out) if u else 0,
                    reasoning_tokens=int(u.rsn) if u else 0,
                    cost_usd=float(u.cost) if u and u.cost is not None else None,  # None: no model prices
                    avg_latency_ms=float(u.avg_lat) if u and u.avg_lat is not None else None,
                    p95_latency_ms=float(u.p95_lat) if u and u.p95_lat is not None else None,
                    paused_reason=run.paused_reason,
                )
            )
        return ExperimentProgress(experiment_id=exp.id, status=exp.status, runs=runs)
