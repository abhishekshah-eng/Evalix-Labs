"""Registry of dataset loaders. Add new public benchmarks here (GSM8K, HumanEval, GPQA, ...)."""

from __future__ import annotations

from evalix.core.errors import NotFoundError
from evalix.modules.datasets.loaders.base import DatasetLoader
from evalix.modules.datasets.loaders.mmlu import MMLULoader

LOADERS: dict[str, type[DatasetLoader]] = {MMLULoader.slug: MMLULoader}


def get_loader(slug: str) -> type[DatasetLoader]:
    try:
        return LOADERS[slug]
    except KeyError as exc:
        raise NotFoundError(f"Unknown dataset loader '{slug}'", details={"available": list(LOADERS)}) from exc
