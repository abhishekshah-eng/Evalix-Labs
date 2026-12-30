"""catalogue: lab, canonical model id and knowledge cut-off

Revision ID: b4e9d2a6c8f1
Revises: a3d8c1f5b7e2
Create Date: 2026-12-30
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b4e9d2a6c8f1"
down_revision = "a3d8c1f5b7e2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("catalog_models", sa.Column("lab", sa.String(100)))
    op.add_column("catalog_models", sa.Column("canonical_id", sa.String(300)))
    op.add_column("catalog_models", sa.Column("knowledge", sa.String(20)))
    op.create_index("ix_catalog_models_lab", "catalog_models", ["lab"])
    op.create_index("ix_catalog_models_canonical_id", "catalog_models", ["canonical_id"])


def downgrade() -> None:
    op.drop_index("ix_catalog_models_canonical_id", "catalog_models")
    op.drop_index("ix_catalog_models_lab", "catalog_models")
    for c in ("knowledge", "canonical_id", "lab"):
        op.drop_column("catalog_models", c)
