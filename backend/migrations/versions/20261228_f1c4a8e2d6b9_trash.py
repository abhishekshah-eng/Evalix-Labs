"""trash: deleted_at on models, datasets, collections, prompts, configs and experiments

Revision ID: f1c4a8e2d6b9
Revises: e5a9c3f7b214
Create Date: 2026-12-28 13:00:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f1c4a8e2d6b9"
down_revision: str | Sequence[str] | None = "e5a9c3f7b214"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("models", "datasets", "dataset_collections", "prompt_templates", "inference_configs", "experiments")


def upgrade() -> None:
    for t in TABLES:
        op.add_column(t, sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
        op.create_index(op.f(f"ix_{t}_deleted_at"), t, ["deleted_at"])


def downgrade() -> None:
    for t in TABLES:
        op.drop_index(op.f(f"ix_{t}_deleted_at"), table_name=t)
        op.drop_column(t, "deleted_at")
