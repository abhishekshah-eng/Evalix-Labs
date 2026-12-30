from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from evalix.core.errors import ConflictError, NotFoundError, ValidationError
from evalix.core.hashing import checksum
from evalix.core.time import utcnow
from evalix.modules.datasets.models import DatasetSample
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.judges.models import Judge, JudgeVersion
from evalix.modules.judges.schemas import JudgeCreate, JudgeRender, JudgeUpdate, JudgeVersionCreate
from evalix.modules.prompts.renderer import ImageList, render_context, template_variables
from evalix.modules.prompts.service import slugify
from evalix.modules.registry.models import Deployment

# What a judge template can use, besides the sample's own input fields at top level.
JUDGE_VARIABLES = ("input", "reference", "output", "images")


def judge_context(sample_input: dict[str, Any], reference: dict[str, Any], output: str) -> dict[str, Any]:
    return {
        **sample_input,
        "input": sample_input,
        "reference": reference,
        "output": output,
        "images": ImageList(),
    }


def _variables(body: JudgeVersionCreate | JudgeRender) -> list[str]:
    return sorted(
        set(template_variables(body.user_template)) | set(template_variables(body.system_prompt or ""))
    )


def _checksum(body: JudgeVersionCreate) -> str:
    return checksum(
        {
            "system_prompt": body.system_prompt,
            "user_template": body.user_template,
            "verdict": body.verdict.model_dump(),
            "deployment_id": str(body.deployment_id or ""),
            "inference_config_id": str(body.inference_config_id or ""),
            "send_images": body.send_images,
        }
    )


class JudgeService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    def _query(self):  # type: ignore[no-untyped-def]
        return select(Judge).options(selectinload(Judge.versions))

    async def list(self) -> Sequence[Judge]:
        stmt = self._query().where(Judge.deleted_at.is_(None)).order_by(Judge.name)
        return (await self.session.scalars(stmt)).all()

    async def get(self, slug: str) -> Judge:
        judge = await self.session.scalar(self._query().where(Judge.slug == slug))
        if judge is None:
            raise NotFoundError(f"Judge '{slug}' not found")
        return judge

    async def _check_refs(self, body: JudgeVersionCreate) -> None:
        if body.deployment_id and not await self.session.get(Deployment, body.deployment_id):
            raise ValidationError("that judge model deployment doesn't exist")
        if body.inference_config_id and not await self.session.get(InferenceConfig, body.inference_config_id):
            raise ValidationError("that inference config doesn't exist")
        _variables(body)  # syntax errors before anything is written

    async def create(self, body: JudgeCreate) -> Judge:
        await self._check_refs(body)
        if body.slug:
            if await self.session.scalar(select(Judge.id).where(Judge.slug == body.slug)):
                raise ConflictError(f"Judge '{body.slug}' already exists")
            slug = body.slug
        else:
            base, slug, n = slugify(body.name), slugify(body.name), 2
            while await self.session.scalar(select(Judge.id).where(Judge.slug == slug)):
                slug, n = f"{base}-{n}", n + 1
        judge = Judge(
            slug=slug, name=body.name.strip(), description=body.description, task_type=body.task_type
        )
        self.session.add(judge)
        await self.session.flush()
        await self.add_version(judge, body)
        self.session.expire(judge)
        return await self.get(slug)

    async def update(self, slug: str, body: JudgeUpdate) -> Judge:
        judge = await self.get(slug)
        for key, value in body.model_dump(exclude_unset=True).items():
            if key == "name" and value is not None:
                value = value.strip()
            if value is not None or key == "task_type":
                setattr(judge, key, value)
        judge.updated_at = utcnow()
        await self.session.flush()
        self.session.expire(judge)
        return await self.get(slug)

    async def add_version(self, judge: Judge, body: JudgeVersionCreate) -> JudgeVersion:
        """A new version; identical content returns the existing one."""
        await self._check_refs(body)
        digest = _checksum(body)
        existing = await self.session.scalar(
            select(JudgeVersion).where(JudgeVersion.judge_id == judge.id, JudgeVersion.checksum == digest)
        )
        if existing:
            return existing
        current = await self.session.scalar(
            select(func.max(JudgeVersion.version)).where(JudgeVersion.judge_id == judge.id)
        )
        jv = JudgeVersion(
            judge_id=judge.id,
            version=int(current or 0) + 1,
            system_prompt=body.system_prompt,
            user_template=body.user_template,
            verdict=body.verdict.model_dump(),
            deployment_id=body.deployment_id,
            inference_config_id=body.inference_config_id,
            send_images=body.send_images,
            variables=_variables(body),
            notes=body.notes,
            checksum=digest,
        )
        self.session.add(jv)
        judge.updated_at = utcnow()
        await self.session.flush()
        return jv

    async def render(self, body: JudgeRender) -> dict[str, Any]:
        try:
            variables = _variables(body)
        except ValidationError as exc:
            return {"variables": [], "error": exc.message, "messages": []}
        if body.sample_id is None:
            return {"variables": variables, "error": None, "messages": []}
        sample = await self.session.get(DatasetSample, body.sample_id)
        if sample is None:
            raise NotFoundError("Sample not found")
        try:
            msgs = render_context(
                body.system_prompt,
                body.user_template,
                judge_context(sample.input, sample.reference, body.output),
            )
        except ValidationError as exc:
            return {"variables": variables, "error": exc.message, "messages": []}
        return {"variables": variables, "error": None, "messages": [m.to_dict() for m in msgs]}
