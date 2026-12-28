"""Saved benchmarks: save the run page's setup, list and version it, and run it as an experiment."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from frontierlm.core.errors import ConflictError, NotFoundError
from frontierlm.core.hashing import checksum
from frontierlm.core.logging import get_logger
from frontierlm.core.time import utcnow
from frontierlm.modules.benchmarks.models import Benchmark
from frontierlm.modules.benchmarks.schemas import (
    BenchmarkDetail,
    BenchmarkExperiment,
    BenchmarkOut,
    BenchmarkSave,
    LastExperiment,
)
from frontierlm.modules.datasets.models import Dataset, DatasetVersion, DatasetVersionStatus
from frontierlm.modules.experiments.models import Experiment, Run
from frontierlm.modules.experiments.schemas import ExperimentCreate
from frontierlm.modules.experiments.service import ExperimentService
from frontierlm.modules.prompts.models import PromptTemplate, PromptVersion
from frontierlm.modules.prompts.service import slugify
from frontierlm.modules.registry.models import Deployment, Model

log = get_logger(__name__)
IST = ZoneInfo("Asia/Kolkata")


class BenchmarkService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ---- saving ---------------------------------------------------------------------------
    async def _spec(self, body: BenchmarkSave) -> tuple[uuid.UUID, dict]:
        """Validate like an experiment, pin the dataset version, and return (dataset id, spec)."""
        request = ExperimentCreate(
            name=body.name,
            dataset_slug=body.dataset_slug,
            dataset_version=body.dataset_version,
            prompt_version_id=body.prompt_version_id,
            protocol=body.protocol,
            targets=body.targets,
            start=False,
        )
        dv, _, _ = await ExperimentService(self.session).check(request)
        spec = request.model_dump(mode="json", exclude={"name", "description", "start"})
        spec["dataset_version"] = dv.version
        return dv.dataset_id, spec

    async def create(self, body: BenchmarkSave) -> BenchmarkOut:
        dataset_id, spec = await self._spec(body)
        base = slugify(body.name)
        key, n = base, 2
        while await self.session.scalar(select(Benchmark.id).where(Benchmark.benchmark_key == key)):
            key, n = f"{base}-{n}", n + 1
        b = Benchmark(
            benchmark_key=key,
            version=1,
            name=body.name.strip(),
            description=body.description,
            dataset_id=dataset_id,
            spec=spec,
            form=body.form,
            checksum=checksum(spec),
        )
        self.session.add(b)
        await self.session.commit()
        log.info("benchmark.created", key=key)
        return (await self._describe([b]))[0]

    async def new_version(self, key: str, body: BenchmarkSave) -> BenchmarkOut:
        versions = await self._versions(key)
        dataset_id, spec = await self._spec(body)
        b = Benchmark(
            benchmark_key=key,
            version=versions[0].version + 1,
            name=body.name.strip(),
            description=body.description,
            dataset_id=dataset_id,
            spec=spec,
            form=body.form,
            checksum=checksum(spec),
        )
        self.session.add(b)
        await self.session.commit()
        return (await self._describe([b]))[0]

    async def update(self, key: str, version: int, body: BenchmarkSave) -> BenchmarkOut:
        """Change a version in place, only while no experiment has been started from it."""
        b = await self._version(key, version)
        if (await self._usage([b.id])).get(b.id):
            raise ConflictError(
                f"Version {version} has already been run, so it can't change. Save a new version instead."
            )
        b.dataset_id, b.spec = await self._spec(body)
        b.name, b.description, b.form = body.name.strip(), body.description, body.form
        b.checksum = checksum(b.spec)
        b.updated_at = utcnow()
        await self.session.commit()
        return (await self._describe([b]))[0]

    # ---- reading --------------------------------------------------------------------------
    async def _versions(self, key: str) -> list[Benchmark]:
        rows = (
            await self.session.scalars(
                select(Benchmark)
                .where(Benchmark.benchmark_key == key, Benchmark.deleted_at.is_(None))
                .order_by(Benchmark.version.desc())
            )
        ).all()
        if not rows:
            raise NotFoundError(f"Benchmark '{key}' not found")
        return list(rows)

    async def _version(self, key: str, version: int | None) -> Benchmark:
        versions = await self._versions(key)
        if version is None:
            return versions[0]
        for b in versions:
            if b.version == version:
                return b
        raise NotFoundError(f"Benchmark '{key}' has no version {version}")

    async def list(self) -> list[BenchmarkOut]:
        rows = (
            await self.session.scalars(
                select(Benchmark)
                .where(Benchmark.deleted_at.is_(None))
                .order_by(Benchmark.benchmark_key, Benchmark.version.desc())
            )
        ).all()
        latest: dict[str, Benchmark] = {}
        for b in rows:
            latest.setdefault(b.benchmark_key, b)
        out = await self._describe(list(latest.values()), all_rows=list(rows))
        return sorted(out, key=lambda b: b.updated_at, reverse=True)

    async def get(self, key: str, version: int | None = None) -> BenchmarkDetail:
        versions = await self._versions(key)
        described = await self._describe(versions, all_rows=versions)
        by_id = {b.id: b.version for b in versions}
        exps = (
            await self.session.execute(
                select(Experiment, func.count(Run.id))
                .outerjoin(Run, (Run.experiment_id == Experiment.id) & Run.deleted_at.is_(None))
                .where(Experiment.benchmark_id.in_(by_id), Experiment.deleted_at.is_(None))
                .group_by(Experiment.id)
                .order_by(Experiment.created_at.desc())
            )
        ).all()
        latest = (
            next((d for d in described if d.version == version), described[0]) if version else described[0]
        )
        return BenchmarkDetail(
            latest=latest,
            versions=described,
            experiments=[
                BenchmarkExperiment(
                    id=e.id,
                    name=e.name,
                    status=e.status,
                    version=by_id[e.benchmark_id],
                    runs=n,
                    created_at=e.created_at,
                    finished_at=e.finished_at,
                )
                for e, n in exps
            ],
        )

    async def _usage(self, ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, int]:
        rows = await self.session.execute(
            select(Experiment.benchmark_id, func.count())
            .where(Experiment.benchmark_id.in_(ids), Experiment.deleted_at.is_(None))
            .group_by(Experiment.benchmark_id)
        )
        return dict(rows.all())

    async def _describe(
        self, shown: list[Benchmark], all_rows: list[Benchmark] | None = None
    ) -> list[BenchmarkOut]:
        """Add names, counts and the last experiment to each benchmark version shown."""
        all_rows = all_rows or shown
        family: dict[str, list[Benchmark]] = {}
        for b in all_rows:
            family.setdefault(b.benchmark_key, []).append(b)
        usage = await self._usage([b.id for b in all_rows])
        last: dict[uuid.UUID, LastExperiment] = {}
        for e in (
            await self.session.scalars(
                select(Experiment)
                .where(Experiment.benchmark_id.in_([b.id for b in all_rows]), Experiment.deleted_at.is_(None))
                .order_by(Experiment.created_at.desc())
            )
        ).all():
            last.setdefault(e.benchmark_id, LastExperiment(id=e.id, status=e.status, created_at=e.created_at))

        datasets = {
            d.id: d
            for d in (
                await self.session.scalars(
                    select(Dataset).where(Dataset.id.in_({b.dataset_id for b in shown}))
                )
            ).all()
        }
        newest = dict(
            (
                await self.session.execute(
                    select(DatasetVersion.dataset_id, func.max(DatasetVersion.version))
                    .where(
                        DatasetVersion.dataset_id.in_(datasets),
                        DatasetVersion.status == DatasetVersionStatus.READY,
                    )
                    .group_by(DatasetVersion.dataset_id)
                )
            ).all()
        )
        dep_ids = {uuid.UUID(t["deployment_id"]) for b in shown for t in b.spec.get("targets", [])}
        models = dict(
            (
                await self.session.execute(
                    select(Deployment.id, Model.display_name)
                    .join(Model, Model.id == Deployment.model_id)
                    .where(Deployment.id.in_(dep_ids))
                )
            ).all()
        )
        pv_ids = {uuid.UUID(b.spec["prompt_version_id"]) for b in shown if b.spec.get("prompt_version_id")}
        prompts = {
            pid: f"{name} v{v}"
            for pid, name, v in await self.session.execute(
                select(PromptVersion.id, PromptTemplate.name, PromptVersion.version)
                .join(PromptTemplate, PromptTemplate.id == PromptVersion.template_id)
                .where(PromptVersion.id.in_(pv_ids))
            )
        }

        out = []
        for b in shown:
            versions = sorted(family.get(b.benchmark_key, [b]), key=lambda x: x.version)
            ds = datasets.get(b.dataset_id)
            pinned = b.spec.get("dataset_version")
            top = newest.get(b.dataset_id)
            latest_exp = max(
                (last[v.id] for v in versions if v.id in last), key=lambda x: x.created_at, default=None
            )
            o = BenchmarkOut.model_validate(b)
            o.benchmark_uid = versions[0].id
            o.first_created_at = versions[0].created_at
            o.versions = len(versions)
            o.experiments = usage.get(b.id, 0)
            o.all_experiments = sum(usage.get(v.id, 0) for v in versions)
            o.dataset_name = ds.name if ds else None
            o.dataset_deleted = ds is None or ds.deleted_at is not None
            o.newer_dataset_version = top if top and pinned and top > pinned else None
            o.models = [models.get(uuid.UUID(t["deployment_id"]), "Removed model") for t in b.spec["targets"]]
            o.prompt = (
                prompts.get(uuid.UUID(b.spec["prompt_version_id"]))
                if b.spec.get("prompt_version_id")
                else None
            )
            o.last_experiment = latest_exp
            out.append(o)
        return out

    # ---- running --------------------------------------------------------------------------
    async def run(self, key: str, version: int | None, name: str | None) -> Experiment:
        b = await self._version(key, version)
        when = datetime.now(IST).strftime("%d %b %Y, %H:%M IST")
        body = ExperimentCreate(name=name or f"{b.name} · {when}", start=True, **b.spec)
        exp = await ExperimentService(self.session).create(body, benchmark_id=b.id)
        log.info("benchmark.run", key=key, version=b.version, experiment_id=str(exp.id))
        return exp
