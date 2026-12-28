"""merge prompt edits with gpu and external scores

Revision ID: d2b8f6a3e190
Revises: c7e1a4d9f052, 9b1d4e6a2f83
Create Date: 2026-12-28 10:30:00+00:00
"""

from collections.abc import Sequence

revision: str = "d2b8f6a3e190"
down_revision: str | Sequence[str] | None = ("c7e1a4d9f052", "9b1d4e6a2f83")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
