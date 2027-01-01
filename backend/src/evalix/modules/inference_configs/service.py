"""Use cases: validate, register (new version if changed), sync a directory of YAML files."""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.core.errors import ConflictError, NotFoundError
from evalix.core.logging import get_logger
from evalix.modules.inference_configs.domain import InferenceConfigSpec
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.inference_configs.parser import ConfigError, parse_spec
from evalix.modules.inference_configs.repository import InferenceConfigRepository
from evalix.modules.inference_configs.validation import (
    validate_against_capabilities,
    validate_provider_options,
)
from evalix.modules.registry.capabilities import effective_capabilities
from evalix.modules.registry.models import Model

log = get_logger(__name__)


@dataclass(slots=True)
class ValidatedConfig:
    spec: InferenceConfigSpec
    model: Model | None
    checksum: str


@dataclass(slots=True)
class RegisterResult:
    config: InferenceConfig
    created: bool  # False → content identical to the latest version


@dataclass(slots=True)
class SyncItem:
    file: str
    config_key: str | None
    status: str  # created | unchanged | error
    version: int | None = None
    errors: list[str] | None = None


def validate_file_name(file_name: str, spec: InferenceConfigSpec) -> list[str]:
    stem = file_name.rsplit(".", 1)[0]
    if stem != spec.id:
        return [f"file name '{file_name}' must be '{spec.id}.yaml' (the config id)"]
    return []


class InferenceConfigService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = InferenceConfigRepository(session)

    # ---- queries ----------------------------------------------------------------------------
    async def get(self, config_id: uuid.UUID) -> InferenceConfig:
        cfg = await self.repo.get(config_id)
        if cfg is None:
            raise NotFoundError(f"Inference config {config_id} not found")
        return cfg

    async def versions(self, config_key: str) -> list[InferenceConfig]:
        rows = list(await self.repo.versions(config_key))
        if not rows:
            raise NotFoundError(f"Inference config '{config_key}' not found")
        return rows

    # ---- validation -------------------------------------------------------------------------
    async def validate(self, yaml_text: str) -> ValidatedConfig:
        spec = parse_spec(yaml_text)
        spec, errors = validate_provider_options(spec)
        model = await self.session.scalar(select(Model).where(Model.slug == spec.model))
        # A model that isn't registered yet is fine: the config links to it once it is.
        if model is not None and (made := (model.metadata_ or {}).get("kind", "chat")) != spec.kind:
            errors.append(f"kind: {model.display_name} is a {made} model; set kind: {made}")
        if model is not None and not errors:
            caps = effective_capabilities(model.capabilities, model.slug)
            errors += validate_against_capabilities(spec, caps)
        if errors:
            raise ConfigError(errors)
        return ValidatedConfig(spec=spec, model=model, checksum=spec.content_checksum())

    # ---- commands ---------------------------------------------------------------------------
    async def register(self, yaml_text: str, *, source: str = "api") -> RegisterResult:
        """Store the config; identical content is a no-op, changed content becomes version N+1."""
        validated = await self.validate(yaml_text)
        spec = validated.spec
        latest = await self.repo.latest(spec.id)
        if latest is not None and latest.deleted_at is not None:
            if source.startswith("repo:"):  # a trashed config stays in the Trash on restart
                return RegisterResult(config=latest, created=False)
            raise ConflictError(f"Config '{spec.id}' is in the Trash. Restore it to add a version.")
        if latest is not None and latest.checksum == validated.checksum:
            return RegisterResult(config=latest, created=False)
        cfg = InferenceConfig(
            config_key=spec.id,
            model_id=validated.model.id if validated.model else None,
            version=(latest.version + 1) if latest else 1,
            name=spec.name,
            description=spec.description,
            tags=spec.tags,
            kind=spec.kind,
            params=spec.settings(),
            provider_options=spec.provider_options,
            yaml_source=yaml_text,
            source=source,
            checksum=validated.checksum,
        )
        self.session.add(cfg)
        await self.session.flush()
        log.info("inference_config.registered", config_key=spec.id, version=cfg.version, source=source)
        return RegisterResult(config=await self.get(cfg.id), created=True)

    async def usage(self, config_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
        """How many experiments ran each config version."""
        from evalix.modules.experiments.models import Run  # experiments imports this module

        rows = await self.session.execute(
            select(Run.inference_config_id, func.count(distinct(Run.experiment_id)))
            .where(Run.inference_config_id.in_(config_ids))
            .group_by(Run.inference_config_id)
        )
        return {cid: n for cid, n in rows.all()}

    async def usage_by_key(self, keys: list[str]) -> dict[str, tuple[int, int]]:
        """Experiments and runs that used any version of each config."""
        from evalix.modules.experiments.models import Run

        rows = await self.session.execute(
            select(InferenceConfig.config_key, func.count(distinct(Run.experiment_id)), func.count(Run.id))
            .join(Run, Run.inference_config_id == InferenceConfig.id)
            .where(InferenceConfig.config_key.in_(keys))
            .group_by(InferenceConfig.config_key)
        )
        return {k: (e, r) for k, e, r in rows.all()}

    async def edit_version(self, config_key: str, version: int, yaml_text: str) -> InferenceConfig:
        """Overwrite a version in place, allowed only while no experiment has used it."""
        rows = await self.versions(config_key)
        cfg = next((v for v in rows if v.version == version), None)
        if cfg is None:
            raise NotFoundError(f"{config_key} has no version {version}")
        if cfg.deleted_at is not None:
            raise ConflictError(f"Config '{config_key}' is in the Trash. Restore it first.")
        used = (await self.usage([cfg.id])).get(cfg.id, 0)
        if used:
            raise ConflictError(
                f"v{version} was used by {used} experiment{'s' if used != 1 else ''}, so it can't change; "
                "save as a new version instead"
            )
        if cfg.source.startswith("repo:"):
            raise ConflictError(
                f"v{version} comes from configs/inference/{cfg.source[5:]}; "
                "edit that file or save as a new version"
            )
        validated = await self.validate(yaml_text)
        spec = validated.spec
        if spec.id != config_key:
            raise ConflictError(f"id must stay '{config_key}' when updating; to rename, create a new config")
        clash = next((v for v in rows if v.checksum == validated.checksum and v.id != cfg.id), None)
        if clash:
            raise ConflictError(f"v{clash.version} already has exactly these settings")
        cfg.model_id = validated.model.id
        cfg.name = spec.name
        cfg.description = spec.description
        cfg.tags = spec.tags
        cfg.kind = spec.kind
        cfg.params = spec.settings()
        cfg.provider_options = spec.provider_options
        cfg.yaml_source = yaml_text
        cfg.checksum = validated.checksum
        await self.session.flush()
        log.info("inference_config.edited", config_key=config_key, version=version)
        return await self.get(cfg.id)

    async def sync_documents(self, documents: list[tuple[str, str]]) -> list[SyncItem]:
        """Register ``(file_name, yaml_text)`` documents. Errors are reported per file."""
        items: list[SyncItem] = []
        for file_name, text in documents:
            try:
                spec = parse_spec(text)
                name_errors = validate_file_name(file_name, spec)
                if name_errors:
                    raise ConfigError(name_errors)
                async with self.session.begin_nested():  # one bad file must not roll back the others
                    result = await self.register(text, source=f"repo:{file_name}")
                items.append(
                    SyncItem(
                        file=file_name,
                        config_key=spec.id,
                        status="created" if result.created else "unchanged",
                        version=result.config.version,
                    )
                )
            except ConfigError as exc:
                items.append(SyncItem(file=file_name, config_key=None, status="error", errors=exc.errors))
        return items
