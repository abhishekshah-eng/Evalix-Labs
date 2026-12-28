"""mark known Gemini models as accepting images where that isn't set yet

Revision ID: d5b8f2a1c3e4
Revises: c4a7e1f0b2d3
Create Date: 2026-12-28
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d5b8f2a1c3e4"
down_revision = "c4a7e1f0b2d3"
branch_labels = None
depends_on = None

SLUGS = ("gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite")


def upgrade() -> None:
    op.get_bind().execute(
        sa.text(
            "UPDATE models SET capabilities = capabilities || '{\"vision\": true}'::jsonb "
            "WHERE slug = ANY(:slugs) AND NOT capabilities ? 'vision'"
        ),
        {"slugs": list(SLUGS)},
    )


def downgrade() -> None:
    pass
