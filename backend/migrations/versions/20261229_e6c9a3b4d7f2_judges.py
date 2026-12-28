"""LLM-as-judge evaluators: judges and their versions

Revision ID: e6c9a3b4d7f2
Revises: d5b8f2a1c3e4
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "e6c9a3b4d7f2"
down_revision = "d5b8f2a1c3e4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "judges",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("slug", sa.String(100), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("task_type", sa.String(50)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_judges_deleted_at", "judges", ["deleted_at"])
    op.create_table(
        "judge_versions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("judge_id", sa.Uuid(), sa.ForeignKey("judges.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("system_prompt", sa.Text()),
        sa.Column("user_template", sa.Text(), nullable=False),
        sa.Column("verdict", postgresql.JSONB(), nullable=False),
        sa.Column("deployment_id", sa.Uuid(), sa.ForeignKey("deployments.id", ondelete="SET NULL")),
        sa.Column(
            "inference_config_id", sa.Uuid(), sa.ForeignKey("inference_configs.id", ondelete="SET NULL")
        ),
        sa.Column("variables", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("judge_id", "version"),
        sa.UniqueConstraint("judge_id", "checksum"),
    )


def downgrade() -> None:
    op.drop_table("judge_versions")
    op.drop_table("judges")
