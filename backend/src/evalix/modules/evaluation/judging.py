"""LLM-as-judge scoring: a judge model grades each stored output against the record's reference.

The evaluator name is ``judge:<slug>``. The judge version is frozen into the evaluation's config
(prompt, verdict, model, settings), so a re-score always uses what was chosen.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from evalix.core.errors import NotFoundError, ValidationError
from evalix.infra.rate_limiter import RateLimiter
from evalix.infra.storage import get_object_store
from evalix.modules.evaluation.evaluators import get_evaluator
from evalix.modules.inference import media
from evalix.modules.inference.adapters import ADAPTERS
from evalix.modules.inference.types import (
    RETRYABLE_CODES,
    DeploymentSpec,
    InferenceError,
    InferenceRequest,
)
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.judges.models import Judge, JudgeVersion
from evalix.modules.judges.service import judge_context
from evalix.modules.prompts.renderer import render_context
from evalix.modules.registry import credentials
from evalix.modules.registry.models import Deployment

PREFIX = "judge:"
MAX_ATTEMPTS = 4


def is_judge(name: str | None) -> bool:
    return bool(name and name.startswith(PREFIX))


# ---- resolving an evaluator name -----------------------------------------------------------------
async def resolve_evaluator(
    session: AsyncSession, name: str, config: dict[str, Any] | None = None
) -> dict[str, Any]:
    """``{name, version, config}`` for a built-in evaluator or ``judge:<slug>`` (its latest version)."""
    if not is_judge(name):
        ev = get_evaluator(name, config)
        return {"name": ev.name, "version": ev.version, "config": ev.config}
    slug = name[len(PREFIX) :]
    judge = await session.scalar(
        select(Judge)
        .options(selectinload(Judge.versions))
        .where(Judge.slug == slug, Judge.deleted_at.is_(None))
    )
    if judge is None or not judge.versions:
        raise NotFoundError(f"Unknown evaluator '{name}': no judge '{slug}'")
    jv = judge.versions[0]
    return {"name": name, "version": f"v{jv.version}", "config": await judge_snapshot(session, judge, jv)}


async def judge_snapshot(session: AsyncSession, judge: Judge, jv: JudgeVersion) -> dict[str, Any]:
    if jv.deployment_id is None or jv.inference_config_id is None:
        raise ValidationError(f"Judge '{judge.name}' v{jv.version} has no judge model or config yet")
    dep = await session.scalar(
        select(Deployment).options(selectinload(Deployment.model)).where(Deployment.id == jv.deployment_id)
    )
    cfg = await session.get(InferenceConfig, jv.inference_config_id)
    if dep is None or cfg is None:
        raise ValidationError(f"Judge '{judge.name}' v{jv.version}: its model or config no longer exists")
    if cfg.kind != "chat":
        raise ValidationError(f"Judge '{judge.name}' v{jv.version} needs a chat config, not {cfg.kind}")
    m = dep.model
    return {
        "judge": {"slug": judge.slug, "name": judge.name, "version_id": str(jv.id), "version": jv.version},
        "system_prompt": jv.system_prompt,
        "user_template": jv.user_template,
        "verdict": jv.verdict,
        "send_images": jv.send_images,
        "model": {
            "slug": m.slug,
            "display_name": m.display_name,
            "input_price_per_mtok": float(m.input_price_per_mtok) if m.input_price_per_mtok else None,
            "output_price_per_mtok": float(m.output_price_per_mtok) if m.output_price_per_mtok else None,
        },
        "deployment": {
            "id": str(dep.id),
            "adapter": dep.adapter,
            "provider_model_id": dep.provider_model_id,
            "endpoint_url": dep.endpoint_url,
            "credential_ref": dep.credential_ref,  # name only, never the secret
            "rate_limit_rpm": dep.rate_limit_rpm,
            "max_concurrency": dep.max_concurrency,
            "settings": dep.settings,
        },
        "inference_config": {
            "id": str(cfg.id),
            "config_key": cfg.config_key,
            "version": cfg.version,
            "params": cfg.params,
            "provider_options": cfg.provider_options,
        },
    }


# ---- reading the judge's reply -------------------------------------------------------------------
_FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL | re.IGNORECASE)
_PASS = {"pass", "passed", "correct", "true", "yes", "match"}
_FAIL = {"fail", "failed", "incorrect", "false", "no", "mismatch"}


def parse_json_object(text: str) -> dict[str, Any] | None:
    """The JSON object in ``text``: plain, inside a code fence, or between the outer braces."""
    candidates = [text.strip(), *(m.strip() for m in _FENCE.findall(text or ""))]
    start, end = (text or "").find("{"), (text or "").rfind("}")
    if 0 <= start < end:
        candidates.append(text[start : end + 1])
    for c in candidates:
        try:
            obj = json.loads(c)
        except (ValueError, TypeError):
            continue
        if isinstance(obj, dict):
            return obj
    return None


@dataclass(slots=True)
class Verdict:
    score: float  # 0..1
    correct: bool
    raw: Any  # the judge's own verdict or score
    reasoning: str | None
    fields: dict[str, bool] | None


def read_verdict(reply: str, spec: dict[str, Any]) -> Verdict:
    obj = parse_json_object(reply)
    if obj is None:
        raise ValueError("the judge's reply has no JSON object")
    fields = obj.get("fields")
    fields = (
        {str(k): bool(v) for k, v in fields.items() if isinstance(v, bool)}
        if isinstance(fields, dict)
        else None
    )
    reasoning = obj.get("reasoning")
    reasoning = str(reasoning)[:4000] if reasoning is not None else None
    if spec.get("type") == "score":
        raw = obj.get("score")
        try:
            value = float(raw)
        except (TypeError, ValueError):
            raise ValueError(f"the judge's reply has no numeric score (got {raw!r})") from None
        lo, hi = float(spec["min"]), float(spec["max"])
        if not lo <= value <= hi:
            raise ValueError(f"score {value:g} is outside {lo:g}–{hi:g}")
        return Verdict((value - lo) / (hi - lo), value >= hi, raw, reasoning, fields)  # correct = full marks
    raw = obj.get("verdict", obj.get("result"))
    word = str(raw).strip().lower() if raw is not None else ""
    if word in _PASS or raw is True:
        return Verdict(1.0, True, raw, reasoning, fields)
    if word in _FAIL or raw is False:
        return Verdict(0.0, False, raw, reasoning, fields)
    raise ValueError(f"the judge's verdict should be pass or fail (got {raw!r})")


# ---- calling the judge ---------------------------------------------------------------------------
class JudgeFatal(Exception):
    """Every remaining call would fail the same way (bad key, quota, missing model)."""


@dataclass(slots=True)
class Graded:
    verdict: Verdict | None
    error: str | None
    reply: str | None
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float | None = None
    latency_ms: int | None = None
    attempts: int = 0
    details: dict[str, Any] = field(default_factory=dict)


class JudgeRunner:
    """Grades outputs with one frozen judge snapshot; shares the deployment's rate limit."""

    def __init__(
        self, snapshot: dict[str, Any], http: httpx.AsyncClient, limiter: RateLimiter | None = None
    ) -> None:
        self.spec = snapshot
        self.http = http
        self.limiter = limiter
        dep = snapshot["deployment"]
        self.deployment = DeploymentSpec(
            id=dep["id"],
            adapter=dep["adapter"],
            provider_model_id=dep["provider_model_id"],
            endpoint_url=dep.get("endpoint_url"),
            credential_ref=dep.get("credential_ref"),
            rate_limit_rpm=dep.get("rate_limit_rpm"),
            max_concurrency=int(dep.get("max_concurrency") or 4),
            settings=dep.get("settings") or {},
        )
        cls = ADAPTERS.get(self.deployment.adapter)
        if cls is None:
            raise JudgeFatal(f"Unknown adapter '{self.deployment.adapter}'")
        self.adapter_cls = cls
        cfg = snapshot["inference_config"]
        self.params = cfg["params"]
        self.options = cls.options_from(cfg.get("provider_options"))
        self.semaphore = asyncio.Semaphore(self.deployment.max_concurrency)
        self.adapter: Any = None
        self.media = (
            media.MediaLoader(get_object_store(), 20 * 1024**2) if snapshot.get("send_images") else None
        )

    async def open(self, session: AsyncSession) -> None:
        key = await credentials.resolve(session, self.deployment.credential_ref)
        try:
            self.adapter = self.adapter_cls(self.deployment, api_key=key, http=self.http)
        except InferenceError as err:  # e.g. no API key for the judge model
            raise JudgeFatal(f"{err.code.value}: {err.message}") from err

    def messages(
        self, sample_input: dict[str, Any], reference: dict[str, Any], output: str, assets: Any
    ) -> list:
        images = media.sample_images(assets) if self.spec.get("send_images") else []
        return render_context(
            self.spec.get("system_prompt"),
            self.spec["user_template"],
            judge_context(sample_input, reference, output),
            attachments=images,
        )

    def _cost(self, inp: int, out: int) -> float | None:
        m = self.spec["model"]
        if m.get("input_price_per_mtok") is None or m.get("output_price_per_mtok") is None:
            return None
        return float(Decimal(str((inp * m["input_price_per_mtok"] + out * m["output_price_per_mtok"]) / 1e6)))

    async def grade(
        self, *, sample_input: dict[str, Any], reference: dict[str, Any], output: str, assets: Any = None
    ) -> Graded:
        try:
            msgs = self.messages(sample_input, reference, output, assets)
        except ValidationError as exc:
            return Graded(None, f"Judge prompt failed to render: {exc.message}", None)
        request = InferenceRequest(
            messages=[m.to_dict() for m in msgs], params=self.params, options=self.options
        )
        images = [a for m in request.messages for a in m.get("attachments") or []]
        attempt = 0
        while True:
            attempt += 1
            try:
                if images and self.media:
                    request.media = await self.media.load(images)
                if self.limiter:
                    await self.limiter.acquire(f"judge:{self.deployment.id}", self.deployment.rate_limit_rpm)
                async with self.semaphore:
                    started = time.monotonic()
                    resp = await self.adapter.generate(request)
            except InferenceError as err:
                if err.run_fatal:
                    raise JudgeFatal(f"{err.code.value}: {err.message}") from err
                if err.code in RETRYABLE_CODES and attempt < MAX_ATTEMPTS:
                    await asyncio.sleep(_backoff(attempt, err.retry_after))
                    continue
                return Graded(None, f"{err.code.value}: {err.message}"[:2000], None, attempts=attempt)
            u = resp.usage
            inp, out = u.input_tokens or 0, (u.output_tokens or 0) + (u.reasoning_tokens or 0)
            base = Graded(
                None,
                None,
                resp.text,
                input_tokens=inp,
                output_tokens=out,
                cost_usd=self._cost(inp, out),
                latency_ms=resp.latency_ms or int((time.monotonic() - started) * 1000),
                attempts=attempt,
            )
            try:
                base.verdict = read_verdict(resp.text or "", self.spec["verdict"])
            except ValueError as exc:
                base.error = f"Couldn't read the judge's reply: {exc}"
            return base


def _backoff(attempt: int, retry_after: float | None) -> float:
    from evalix.modules.inference.executor import backoff_seconds  # avoid import cycle

    return backoff_seconds(attempt, retry_after)


__all__ = [
    "PREFIX",
    "Graded",
    "JudgeFatal",
    "JudgeRunner",
    "is_judge",
    "parse_json_object",
    "read_verdict",
    "resolve_evaluator",
]
