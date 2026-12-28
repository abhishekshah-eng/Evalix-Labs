"""Trash: soft-deleted models, datasets, collections, prompts, configs, benchmarks, experiments and runs.

Items stay restorable for ``trash_retention_days``; after that they are purged unless a past
experiment still uses them, which keeps every scored run reproducible.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Literal

from sqlalchemy import delete, distinct, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.core.errors import NotFoundError, ValidationError
from evalix.core.logging import get_logger
from evalix.core.time import utcnow
from evalix.modules.benchmarks.models import Benchmark
from evalix.modules.datasets.models import Dataset, DatasetCollection, DatasetVersion
from evalix.modules.experiments.models import Experiment, Run
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.judges.models import Judge
from evalix.modules.prompts.models import PromptTemplate, PromptVersion
from evalix.modules.registry.models import Model

log = get_logger(__name__)

Kind = Literal[
    "models", "datasets", "collections", "prompts", "judges", "configs", "benchmarks", "experiments", "runs"
]
KINDS: tuple[Kind, ...] = (
    "models",
    "datasets",
    "collections",
    "prompts",
    "judges",
    "configs",
    "benchmarks",
    "experiments",
    "runs",
)
_BY_UUID = ("experiments", "runs")
# A run is shown by its model's name.
_RUN_NAME = select(Model.display_name).where(Model.id == Run.model_id).scalar_subquery()

# Each kind: its table, the column the UI addresses it by, and the column shown as its name.
_TABLE: dict[str, Any] = {
    "models": (Model, Model.slug, Model.display_name),
    "datasets": (Dataset, Dataset.slug, Dataset.name),
    "collections": (DatasetCollection, DatasetCollection.slug, DatasetCollection.name),
    "prompts": (PromptTemplate, PromptTemplate.slug, PromptTemplate.name),
    "judges": (Judge, Judge.slug, Judge.name),
    "configs": (InferenceConfig, InferenceConfig.config_key, InferenceConfig.name),
    "benchmarks": (Benchmark, Benchmark.benchmark_key, Benchmark.name),
    "experiments": (Experiment, Experiment.id, Experiment.name),
    "runs": (Run, Run.id, _RUN_NAME),
}


@dataclass
class TrashItem:
    kind: str
    ident: str
    name: str
    deleted_at: datetime
    purge_at: datetime
    kept_because: str | None = None


@dataclass
class PurgeResult:
    deleted: list[str] = field(default_factory=list)
    kept: dict[str, str] = field(default_factory=dict)


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


class TrashService:
    def __init__(self, session: AsyncSession, retention_days: int) -> None:
        self.session = session
        self.retention = timedelta(days=retention_days)

    def _table(self, kind: str) -> tuple[Any, Any, Any]:
        if kind not in _TABLE:
            raise ValidationError(f"Unknown kind '{kind}'. Use one of: {', '.join(KINDS)}")
        return _TABLE[kind]

    def _idents(self, kind: str, idents: Sequence[str]) -> list[Any]:
        if not idents:
            raise ValidationError("Choose at least one item")
        if kind not in _BY_UUID:
            return list(idents)
        try:
            return [uuid.UUID(i) for i in idents]
        except ValueError as e:
            raise ValidationError(f"{kind.capitalize()} ids must be UUIDs") from e

    async def move(self, kind: str, idents: Sequence[str]) -> int:
        table, col, _ = self._table(kind)
        keys = self._idents(kind, idents)
        res = await self.session.execute(
            update(table).where(col.in_(keys), table.deleted_at.is_(None)).values(deleted_at=utcnow())
        )
        if not res.rowcount:  # type: ignore[attr-defined]
            found = await self.session.scalar(select(func.count()).select_from(table).where(col.in_(keys)))
            if not found:
                raise NotFoundError(f"No {kind} found with those ids")
        await self.session.commit()
        log.info("trash.moved", kind=kind, count=len(keys))
        return len(keys)

    async def restore(self, kind: str, idents: Sequence[str]) -> int:
        table, col, _ = self._table(kind)
        keys = self._idents(kind, idents)
        await self.session.execute(update(table).where(col.in_(keys)).values(deleted_at=None))
        await self.session.commit()
        log.info("trash.restored", kind=kind, count=len(keys))
        return len(keys)

    async def _trashed(self, kind: str, keys: list[Any] | None = None) -> list[tuple[Any, str, datetime]]:
        table, col, name = self._table(kind)
        stmt = select(col, func.max(name), func.min(table.deleted_at)).where(table.deleted_at.is_not(None))
        if keys is not None:
            stmt = stmt.where(col.in_(keys))
        rows = await self.session.execute(stmt.group_by(col).order_by(func.min(table.deleted_at).desc()))
        return [(k, n, d) for k, n, d in rows.all()]

    async def _in_use(self, kind: str, keys: list[Any]) -> dict[Any, str]:
        """Why each item can't be purged yet: what still points at it."""
        if not keys or kind in ("experiments", "collections", "benchmarks", "runs", "judges"):
            return {}
        if kind == "prompts":
            rows = await self.session.execute(
                select(PromptTemplate.slug, func.count(distinct(Experiment.id)))
                .join(PromptVersion, PromptVersion.template_id == PromptTemplate.id)
                .join(Experiment, Experiment.prompt_version_id == PromptVersion.id)
                .where(PromptTemplate.slug.in_(keys))
                .group_by(PromptTemplate.slug)
            )
            return {k: f"Used by {_plural(n, 'experiment')}" for k, n in rows.all()}
        if kind == "datasets":
            rows = await self.session.execute(
                select(Dataset.slug, func.count(distinct(Experiment.id)))
                .join(DatasetVersion, DatasetVersion.dataset_id == Dataset.id)
                .join(Experiment, Experiment.dataset_version_id == DatasetVersion.id)
                .where(Dataset.slug.in_(keys))
                .group_by(Dataset.slug)
            )
            return {k: f"Used by {_plural(n, 'experiment')}" for k, n in rows.all()}
        if kind == "configs":
            rows = await self.session.execute(
                select(InferenceConfig.config_key, func.count(distinct(Run.experiment_id)))
                .join(Run, Run.inference_config_id == InferenceConfig.id)
                .where(InferenceConfig.config_key.in_(keys))
                .group_by(InferenceConfig.config_key)
            )
            return {k: f"Used by {_plural(n, 'experiment')}" for k, n in rows.all()}
        # models: past runs, and configs written for the model
        runs = await self.session.execute(
            select(Model.slug, func.count(distinct(Run.experiment_id)))
            .join(Run, Run.model_id == Model.id)
            .where(Model.slug.in_(keys))
            .group_by(Model.slug)
        )
        cfgs = await self.session.execute(
            select(Model.slug, func.count(distinct(InferenceConfig.config_key)))
            .join(InferenceConfig, InferenceConfig.model_id == Model.id)
            .where(Model.slug.in_(keys))
            .group_by(Model.slug)
        )
        reasons: dict[Any, list[str]] = {}
        for k, n in runs.all():
            reasons.setdefault(k, []).append(_plural(n, "experiment"))
        for k, n in cfgs.all():
            reasons.setdefault(k, []).append(_plural(n, "config"))
        return {k: "Used by " + " and ".join(v) for k, v in reasons.items()}

    async def items(self, kind: str | None = None) -> list[TrashItem]:
        out: list[TrashItem] = []
        for k in [kind] if kind else KINDS:
            rows = await self._trashed(k)
            used = await self._in_use(k, [r[0] for r in rows])
            out += [
                TrashItem(k, str(key), name, at, at + self.retention, used.get(key)) for key, name, at in rows
            ]
        return sorted(out, key=lambda i: i.deleted_at, reverse=True)

    async def counts(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for k in KINDS:
            table, col, _ = self._table(k)
            out[k] = (
                await self.session.scalar(
                    select(func.count(distinct(col))).where(table.deleted_at.is_not(None))
                )
            ) or 0
        return out

    async def purge(
        self, kind: str, idents: Sequence[str] | None = None, before: datetime | None = None
    ) -> PurgeResult:
        """Permanently delete trashed items; ones still in use are kept and reported."""
        table, col, _ = self._table(kind)
        rows = await self._trashed(kind, self._idents(kind, idents) if idents is not None else None)
        if before is not None:
            rows = [r for r in rows if r[2] <= before]
        keys = [r[0] for r in rows]
        used = await self._in_use(kind, keys)
        result = PurgeResult(kept={str(k): why for k, why in used.items()})
        gone = [k for k in keys if k not in used]
        if gone:
            await self.session.execute(delete(table).where(col.in_(gone), table.deleted_at.is_not(None)))
            await self.session.commit()
            result.deleted = [str(k) for k in gone]
            log.info("trash.purged", kind=kind, count=len(gone))
        return result

    async def purge_all(self, before: datetime | None = None) -> PurgeResult:
        """Purge every kind. Experiments go first, which can free the prompts, configs and
        datasets they used."""
        out = PurgeResult()
        kinds = (
            "runs",
            "experiments",
            "benchmarks",
            "collections",
            "prompts",
            "judges",
            "configs",
            "datasets",
            "models",
        )
        for kind in kinds:
            r = await self.purge(kind, before=before)
            out.deleted += r.deleted
            out.kept.update(r.kept)
        return out

    async def purge_expired(self) -> int:
        return len((await self.purge_all(utcnow() - self.retention)).deleted)
