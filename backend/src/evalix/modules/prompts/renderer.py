"""Prompt rendering with a sandboxed Jinja environment.

Templates get the sample's ``input`` fields at top level (e.g. ``question``, ``choices``), plus:
  ``examples`` – few-shot exemplars, each ``{"input": {...}, "reference": {...}}``
  ``letters``  – "ABCDEFGHIJ" for labelling options
  ``images``   – the sample's images as base64 data URLs; using it puts them in the prompt text
                 instead of attaching them to the request
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from jinja2 import StrictUndefined, TemplateSyntaxError, meta
from jinja2.sandbox import SandboxedEnvironment

from evalix.core.errors import ValidationError

LETTERS = "ABCDEFGHIJ"

_env = SandboxedEnvironment(
    undefined=StrictUndefined, keep_trailing_newline=False, trim_blocks=False, autoescape=False
)
# ``{{ x | json }}``: readable JSON (tojson escapes <, > and & for HTML).
_env.filters["json"] = lambda v, indent=2: json.dumps(v, ensure_ascii=False, indent=indent)


@dataclass(frozen=True, slots=True)
class ChatMessage:
    role: str  # system | user | assistant
    content: str
    attachments: list[dict[str, Any]] = field(default_factory=list)  # [{sha256, mime, asset_id}]

    def to_dict(self) -> dict[str, Any]:
        d: dict[str, Any] = {"role": self.role, "content": self.content}
        if self.attachments:
            d["attachments"] = self.attachments
        return d


class ImageList(list[str]):
    """The ``images`` prompt variable: ``{{ images }}`` prints every image, ``{{ images[0] }}`` one."""

    def __str__(self) -> str:
        return "\n".join(self)


def template_variables(source: str) -> list[str]:
    try:
        ast = _env.parse(source)
    except TemplateSyntaxError as exc:
        raise ValidationError(f"Invalid prompt template: {exc.message} (line {exc.lineno})") from exc
    return sorted(meta.find_undeclared_variables(ast))


def uses_images(system_prompt: str | None, user_template: str) -> bool:
    """Whether the prompt places images itself through the ``images`` variable."""
    return any("images" in template_variables(t) for t in (system_prompt, user_template) if t)


def render_messages(
    *,
    system_prompt: str | None,
    user_template: str,
    sample_input: dict[str, Any],
    examples: list[dict[str, Any]] | None = None,
    images: list[str] | None = None,
    attachments: list[dict[str, Any]] | None = None,
) -> list[ChatMessage]:
    """``images`` fills the prompt variable; ``attachments`` go on the user message."""
    context = {
        **sample_input,
        "input": sample_input,
        "examples": examples or [],
        "letters": LETTERS,
        "images": ImageList(images or []),
    }
    return render_context(system_prompt, user_template, context, attachments)


def render_context(
    system_prompt: str | None,
    user_template: str,
    context: dict[str, Any],
    attachments: list[dict[str, Any]] | None = None,
) -> list[ChatMessage]:
    """System and user messages from templates rendered with ``context``."""
    try:
        user = _env.from_string(user_template).render(context).strip()
        system = _env.from_string(system_prompt).render(context).strip() if system_prompt else ""
    except Exception as exc:  # undefined variable, sandbox violation, ...
        raise ValidationError(f"Prompt rendering failed: {exc}") from exc
    messages: list[ChatMessage] = []
    if system:
        messages.append(ChatMessage("system", system))
    messages.append(ChatMessage("user", user, list(attachments or [])))
    return messages
