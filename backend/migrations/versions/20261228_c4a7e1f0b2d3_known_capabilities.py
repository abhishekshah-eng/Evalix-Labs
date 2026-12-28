"""fill in published capabilities for known Gemini models that were added without them

Revision ID: c4a7e1f0b2d3
Revises: b3e8d2a9c4f1
Create Date: 2026-12-28
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op

revision = "c4a7e1f0b2d3"
down_revision = "b3e8d2a9c4f1"
branch_labels = None
depends_on = None

BLANK = {
    "thinking": "none",
    "thinking_control": None,
    "thinking_budget_range": None,
    "thinking_levels": None,
    "max_output_tokens": None,
    "supports_temperature": True,
    "supports_seed": True,
}
KNOWN = {
    "gemini-2.5-pro": ("required", [128, 32768]),
    "gemini-2.5-flash": ("optional", [1, 24576]),
    "gemini-2.5-flash-lite": ("optional", [512, 24576]),
}


def upgrade() -> None:
    conn = op.get_bind()
    for slug, (thinking, budget) in KNOWN.items():
        caps = {
            **BLANK,
            "thinking": thinking,
            "thinking_control": "budget",
            "thinking_budget_range": budget,
            "max_output_tokens": 65536,
        }
        # only rows still blank: never overwrite capabilities someone set
        conn.execute(
            sa.text(
                "UPDATE models SET capabilities = CAST(:caps AS jsonb) "
                "WHERE slug = :slug AND (capabilities = '{}'::jsonb OR capabilities = CAST(:blank AS jsonb))"
            ),
            {"caps": json.dumps(caps), "slug": slug, "blank": json.dumps(BLANK)},
        )


def downgrade() -> None:
    pass
