from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from frontierlm.db.base import Base, Timestamps, Trashable, UUIDPrimaryKey


class Benchmark(UUIDPrimaryKey, Timestamps, Trashable, Base):
    """One version of a saved benchmark. ``benchmark_key`` names it across versions.

    Datasets, prompts and configs are referenced by id without foreign keys: a benchmark and
    the things it points at can each be deleted on their own.
    """

    __tablename__ = "benchmarks"
    __table_args__ = (UniqueConstraint("benchmark_key", "version"),)

    benchmark_key: Mapped[str] = mapped_column(String(150), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    dataset_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # The experiment request (dataset version pinned) plus the run page's form, to refill it exactly.
    spec: Mapped[dict[str, Any]] = mapped_column()
    form: Mapped[dict[str, Any]] = mapped_column(default=dict)
    checksum: Mapped[str] = mapped_column(String(64))
