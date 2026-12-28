"""merge gpu machines and external scores

Revision ID: c7e1a4d9f052
Revises: b4d2f7a91c35, 8e4a1c6d2b57
Create Date: 2026-12-28 10:00:00+00:00
"""

from collections.abc import Sequence

revision: str = "c7e1a4d9f052"
down_revision: str | Sequence[str] | None = ("b4d2f7a91c35", "8e4a1c6d2b57")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
