from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from evalix.db.session import get_session
from evalix.modules.inference.adapters import ADAPTERS
from evalix.modules.inference_configs.domain import KIND_SETTINGS, KINDS, GenerationSettings
from evalix.modules.inference_configs.parser import ConfigError, parse_spec
from evalix.modules.inference_configs.schemas import (
    ConfigFit,
    ConfigValidation,
    ConfigYaml,
    DeploymentConfigs,
    InferenceConfigDetail,
    InferenceConfigOut,
)
from evalix.modules.inference_configs.service import InferenceConfigService
from evalix.modules.inference_configs.validation import compat_errors
from evalix.modules.registry.models import Deployment, Model

router = APIRouter(prefix="/inference-configs", tags=["inference-configs"])
SAMPLES_DIR = Path(__file__).parent / "samples"


def _out(cfg, n: int = 1) -> InferenceConfigOut:
    out = InferenceConfigOut.model_validate(cfg)
    out.num_versions = n
    return out


@router.get("", response_model=list[InferenceConfigOut])
async def list_configs(
    model: str | None = Query(None, description="Model id, e.g. gemini-2.5-flash"),
    provider: str | None = Query(None, description="Provider, e.g. Google"),
    include_legacy: bool = False,
    session: AsyncSession = Depends(get_session),
):
    """Latest version of every config, optionally filtered by model or provider."""
    svc = InferenceConfigService(session)
    rows = await svc.repo.list_latest(model_slug=model, provider=provider, include_legacy=include_legacy)
    used = await svc.usage([cfg.id for cfg, *_ in rows])
    used_all = await svc.usage_by_key([cfg.config_key for cfg, *_ in rows])
    outs = []
    for cfg, n, first, uid in rows:
        out = _out(cfg, n)
        out.first_created_at = first
        out.config_uid = uid
        out.experiments = used.get(cfg.id, 0)
        out.used_experiments, out.used_runs = used_all.get(cfg.config_key, (0, 0))
        outs.append(out)
    return outs


@router.get("/compatibility", response_model=list[DeploymentConfigs])
async def compatibility(session: AsyncSession = Depends(get_session)):
    """For each active deployment: its model's configs, then configs for any model, each checked
    against the model's capabilities and the deployment's adapter."""
    rows = await InferenceConfigService(session).repo.list_latest(
        model_slug=None, provider=None, include_legacy=True
    )
    deployments = (
        await session.scalars(
            select(Deployment)
            .join(Model, Model.id == Deployment.model_id)
            .where(Deployment.is_active.is_(True), Model.deleted_at.is_(None))
            .options(selectinload(Deployment.model))
        )
    ).all()
    out = []
    for d in deployments:
        own = [(cfg, n) for cfg, n, _, _ in rows if cfg.model_id == d.model_id]
        anyone = [(cfg, n) for cfg, n, _, _ in rows if cfg.model_id is None and cfg.source == "legacy"]
        fits = [
            ConfigFit(config=_out(cfg, n), errors=compat_errors(cfg, d.model, d.adapter))
            for cfg, n in own + anyone
        ]
        out.append(DeploymentConfigs(deployment_id=d.id, configs=fits))
    return out


@router.post("", response_model=InferenceConfigOut, status_code=status.HTTP_201_CREATED)
async def register_config(body: ConfigYaml, response: Response, session: AsyncSession = Depends(get_session)):
    """Create a config, or a new version of it. Identical content returns the current version (200)."""
    result = await InferenceConfigService(session).register(body.yaml, source="api")
    if not result.created:
        response.status_code = status.HTTP_200_OK
    versions = await InferenceConfigService(session).versions(result.config.config_key)
    return _out(result.config, len(versions))


@router.post("/validate", response_model=ConfigValidation)
async def validate_config(body: ConfigYaml, session: AsyncSession = Depends(get_session)):
    svc = InferenceConfigService(session)
    try:
        v = await svc.validate(body.yaml)
    except ConfigError as exc:
        return ConfigValidation(valid=False, errors=exc.errors)
    latest = await svc.repo.latest(v.spec.id)
    return ConfigValidation(
        valid=True,
        config_key=v.spec.id,
        model=v.spec.model,
        warnings=[]
        if v.model
        else [f"{v.spec.model} isn't registered yet. The config saves now and links to it once you add it."],
        normalized=v.spec.model_dump(mode="json"),
        current_version=latest.version if latest else None,
        changed=latest is None or latest.checksum != v.checksum,
    )


@router.get("/options-schema")
async def options_schema() -> dict:
    """JSON Schema of each adapter's ``provider_options`` block (for editors and the UI)."""
    return {name: adapter.options_model.model_json_schema() for name, adapter in ADAPTERS.items()}


@router.get("/editor-schema")
async def editor_schema() -> dict:
    """What the YAML editor offers: generation settings and each adapter's options."""
    return {
        "kinds": list(KINDS),
        "generation": GenerationSettings.model_json_schema(),
        **{kind: cls.model_json_schema() for kind, cls in KIND_SETTINGS.items()},
        "provider_options": {name: a.options_model.model_json_schema() for name, a in ADAPTERS.items()},
    }


@router.get("/samples")
async def samples() -> list[dict]:
    """Hand-written sample configs, one per model, from the samples folder."""
    out = []
    for path in sorted(SAMPLES_DIR.glob("*.yaml")):
        text = path.read_text()
        try:
            spec = parse_spec(text)
        except ConfigError:  # left out; the test suite catches a broken sample
            continue
        out.append({"file": path.name, "id": spec.id, "model": spec.model, "name": spec.name, "yaml": text})
    return out


@router.get("/{config_key}", response_model=InferenceConfigDetail)
async def get_config(config_key: str, session: AsyncSession = Depends(get_session)):
    svc = InferenceConfigService(session)
    versions = await svc.versions(config_key)
    used = await svc.usage([v.id for v in versions])
    outs = [_out(v, len(versions)) for v in versions]
    for o in outs:
        o.experiments = used.get(o.id, 0)
        o.config_uid = versions[-1].id
    return InferenceConfigDetail(latest=outs[0], versions=outs)


@router.put("/{config_key}/versions/{version}", response_model=InferenceConfigOut)
async def edit_version(
    config_key: str, version: int, body: ConfigYaml, session: AsyncSession = Depends(get_session)
):
    """Change a version in place while no experiment has used it."""
    svc = InferenceConfigService(session)
    cfg = await svc.edit_version(config_key, version, body.yaml)
    return _out(cfg, len(await svc.versions(config_key)))
