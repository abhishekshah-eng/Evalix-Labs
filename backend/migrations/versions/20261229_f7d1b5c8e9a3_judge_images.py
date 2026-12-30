"""judges can attach the record's images

Revision ID: f7d1b5c8e9a3
Revises: e6c9a3b4d7f2
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "f7d1b5c8e9a3"
down_revision = "e6c9a3b4d7f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "judge_versions", sa.Column("send_images", sa.Boolean(), nullable=False, server_default=sa.false())
    )


def downgrade() -> None:
    op.drop_column("judge_versions", "send_images")
