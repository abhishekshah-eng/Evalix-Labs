"""saved benchmarks; experiments remember theirs; runs can be trashed on their own

Revision ID: b3e8d2a9c4f1
Revises: a7d3e9c51f20
Create Date: 2026-12-28 18:00:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b3e8d2a9c4f1"
down_revision: str | Sequence[str] | None = "a7d3e9c51f20"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "benchmarks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("benchmark_key", sa.String(150), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("dataset_id", sa.Uuid(), nullable=False),
        sa.Column("spec", postgresql.JSONB(), nullable=False),
        sa.Column("form", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("benchmark_key", "version"),
    )
    op.create_index(op.f("ix_benchmarks_benchmark_key"), "benchmarks", ["benchmark_key"])
    op.create_index(op.f("ix_benchmarks_dataset_id"), "benchmarks", ["dataset_id"])
    op.create_index(op.f("ix_benchmarks_deleted_at"), "benchmarks", ["deleted_at"])
    op.add_column("experiments", sa.Column("benchmark_id", sa.Uuid(), nullable=True))
    op.create_index(op.f("ix_experiments_benchmark_id"), "experiments", ["benchmark_id"])
    op.add_column("runs", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index(op.f("ix_runs_deleted_at"), "runs", ["deleted_at"])


def downgrade() -> None:
    op.drop_index(op.f("ix_runs_deleted_at"), table_name="runs")
    op.drop_column("runs", "deleted_at")
    op.drop_index(op.f("ix_experiments_benchmark_id"), table_name="experiments")
    op.drop_column("experiments", "benchmark_id")
    op.drop_table("benchmarks")
