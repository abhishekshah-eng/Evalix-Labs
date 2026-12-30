from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from evalix.core.schemas import ORMModel

SLUG = r"^[a-z0-9][a-z0-9\-_.]{1,98}$"


class Score(BaseModel):
    """Judges grade on a numeric scale; a run's result is the mean score."""

    type: Literal["score"] = "score"
    min: int = Field(0, ge=0, le=100)
    max: int = Field(100, ge=1, le=100)

    @model_validator(mode="after")
    def _range(self) -> Score:
        if self.min >= self.max:
            raise ValueError("min must be below max")
        return self


class JudgeVersionCreate(BaseModel):
    system_prompt: str | None = None
    user_template: str = Field(..., min_length=1)
    verdict: Score = Field(default_factory=Score)
    deployment_id: uuid.UUID | None = None
    inference_config_id: uuid.UUID | None = None
    send_images: bool = Field(False, description="Attach the record's images to the judge's request")
    notes: str = ""


class JudgeCreate(JudgeVersionCreate):
    slug: str | None = Field(None, pattern=SLUG, description="Made from the name when left out")
    name: str = Field(..., min_length=1, max_length=200)
    description: str = ""
    task_type: str | None = None


class JudgeUpdate(BaseModel):
    """Details that don't change how the judge grades (no new version)."""

    name: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = None
    task_type: str | None = None


class JudgeVersionOut(ORMModel):
    id: uuid.UUID
    version: int
    system_prompt: str | None
    user_template: str
    verdict: dict
    deployment_id: uuid.UUID | None
    inference_config_id: uuid.UUID | None
    send_images: bool = False
    variables: list[str]
    notes: str
    checksum: str
    created_at: datetime


class JudgeOut(ORMModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    task_type: str | None
    created_at: datetime
    updated_at: datetime | None = None
    deleted_at: datetime | None = None
    versions: list[JudgeVersionOut] = []


class JudgeRender(BaseModel):
    """Render unsaved judge text: variables, syntax errors and, with a sample, the messages."""

    system_prompt: str | None = None
    user_template: str = ""
    sample_id: uuid.UUID | None = None
    output: str = Field("", description="A model answer to grade in the preview")


class JudgeMessage(BaseModel):
    role: str
    content: str


class JudgeRenderOut(BaseModel):
    variables: list[str]
    error: str | None = None
    messages: list[JudgeMessage] = []
