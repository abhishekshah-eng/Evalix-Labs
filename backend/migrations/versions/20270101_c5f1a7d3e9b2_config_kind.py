"""inference configs: model kind (chat, speech, image, …)

Revision ID: c5f1a7d3e9b2
Revises: b4e9d2a6c8f1
Create Date: 2027-01-01
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "c5f1a7d3e9b2"
down_revision = "b4e9d2a6c8f1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "inference_configs", sa.Column("kind", sa.String(20), nullable=False, server_default="chat")
    )
    op.create_index("ix_inference_configs_kind", "inference_configs", ["kind"])


def downgrade() -> None:
    op.drop_index("ix_inference_configs_kind", "inference_configs")
    op.drop_column("inference_configs", "kind")
