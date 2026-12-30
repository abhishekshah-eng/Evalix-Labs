"""model catalogue: providers and models synced from models.dev and LiteLLM

Revision ID: a3d8c1f5b7e2
Revises: f7d1b5c8e9a3
Create Date: 2026-12-30
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "a3d8c1f5b7e2"
down_revision = "f7d1b5c8e9a3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "catalog_providers",
        sa.Column("id", sa.String(100), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("doc_url", sa.String(500)),
        sa.Column("logo_svg", sa.Text()),
        sa.Column("models", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "catalog_models",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider_id", sa.String(100), nullable=False),
        sa.Column("model_id", sa.String(300), nullable=False),
        sa.Column("name", sa.String(300), nullable=False),
        sa.Column("family", sa.String(200)),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("input_modalities", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("output_modalities", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("released", sa.Date()),
        sa.Column("context_window", sa.Integer()),
        sa.Column("max_output", sa.Integer()),
        sa.Column("input_price", sa.Float()),
        sa.Column("output_price", sa.Float()),
        sa.Column("cache_read_price", sa.Float()),
        sa.Column("cache_write_price", sa.Float()),
        sa.Column("prices", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("regions", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("region_groups", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("features", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("deprecated", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("deprecation_date", sa.Date()),
        sa.Column("sources", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("provider_id", "model_id"),
    )
    op.create_index("ix_catalog_models_provider_id", "catalog_models", ["provider_id"])
    op.create_index("ix_catalog_models_kind", "catalog_models", ["kind"])


def downgrade() -> None:
    op.drop_table("catalog_models")
    op.drop_table("catalog_providers")
