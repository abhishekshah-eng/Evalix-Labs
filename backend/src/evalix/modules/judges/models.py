from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from evalix.db.base import Base, CreatedAt, Timestamps, Trashable, UUIDPrimaryKey


class Judge(UUIDPrimaryKey, Timestamps, Trashable, Base):
    """An LLM-as-judge evaluator: a model grades each output with a prompt."""

    __tablename__ = "judges"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    task_type: Mapped[str | None] = mapped_column(String(50))  # None: any task

    versions: Mapped[list[JudgeVersion]] = relationship(
        back_populates="judge", order_by="JudgeVersion.version.desc()"
    )


class JudgeVersion(UUIDPrimaryKey, CreatedAt, Base):
    """Judge prompt, model and verdict format. Saving changed content creates a new version."""

    __tablename__ = "judge_versions"
    __table_args__ = (UniqueConstraint("judge_id", "version"), UniqueConstraint("judge_id", "checksum"))

    judge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("judges.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    system_prompt: Mapped[str | None] = mapped_column(Text)
    user_template: Mapped[str] = mapped_column(Text)
    # {"type": "score", "min": 0, "max": 100}; older versions may also carry pass_fail or pass_at
    verdict: Mapped[dict[str, Any]] = mapped_column()
    deployment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("deployments.id", ondelete="SET NULL"))
    inference_config_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("inference_configs.id", ondelete="SET NULL")
    )
    send_images: Mapped[bool] = mapped_column(Boolean, default=False)  # attach the record's images
    variables: Mapped[list[Any]] = mapped_column(default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    checksum: Mapped[str] = mapped_column(String(64))

    judge: Mapped[Judge] = relationship(back_populates="versions")
