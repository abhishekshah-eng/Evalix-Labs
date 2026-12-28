from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from frontierlm.core.schemas import ORMModel
from frontierlm.modules.experiments.models import ExperimentStatus
from frontierlm.modules.experiments.schemas import BenchmarkProtocol, RunTarget


class BenchmarkSave(BaseModel):
    """What the run page sends to save a benchmark: the experiment request without starting it."""

    name: str = Field(..., min_length=1, max_length=200)
    description: str = Field("", max_length=2000)
    dataset_slug: str
    dataset_version: int | None = Field(None, description="Pinned; defaults to the latest ready version")
    prompt_version_id: uuid.UUID
    protocol: BenchmarkProtocol = Field(default_factory=BenchmarkProtocol)
    targets: list[RunTarget] = Field(..., min_length=1, max_length=50)
    form: dict[str, Any] = Field(default_factory=dict, description="The run page's fields, to refill it")


class BenchmarkRunIn(BaseModel):
    name: str | None = Field(
        None, max_length=200, description="Defaults to the benchmark's name and the time"
    )


class LastExperiment(BaseModel):
    id: uuid.UUID
    status: ExperimentStatus
    created_at: datetime


class BenchmarkOut(ORMModel):
    id: uuid.UUID
    benchmark_key: str
    version: int
    name: str
    description: str
    dataset_id: uuid.UUID
    spec: dict[str, Any]
    form: dict[str, Any]
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
    # Filled in by the service
    benchmark_uid: uuid.UUID | None = None  # v1's id: the benchmark's id across versions
    first_created_at: datetime | None = None
    versions: int = 1
    experiments: int = 0  # started from this version
    all_experiments: int = 0  # started from any version
    dataset_name: str | None = None
    dataset_deleted: bool = False
    newer_dataset_version: int | None = None
    models: list[str] = []
    prompt: str | None = None
    last_experiment: LastExperiment | None = None


class BenchmarkExperiment(BaseModel):
    id: uuid.UUID
    name: str
    status: ExperimentStatus
    version: int
    runs: int
    created_at: datetime
    finished_at: datetime | None


class BenchmarkDetail(BaseModel):
    latest: BenchmarkOut
    versions: list[BenchmarkOut]
    experiments: list[BenchmarkExperiment]
