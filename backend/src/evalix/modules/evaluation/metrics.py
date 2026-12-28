"""Aggregate per-sample scores into benchmark metrics.

Definitions (shown in the UI so numbers are never ambiguous):
  accuracy      = correct / answered            (answered = model returned output, valid or not)
  coverage      = answered / planned            (inference failures lower coverage, not accuracy)
  ci95          = Wilson score interval on accuracy
  macro_accuracy= unweighted mean of per-subset accuracies

LLM judges grade on a scale instead: "accuracy" then holds the mean score (0..1 of the judge's
scale), primary_metric is "mean_score", and ci95 is a normal interval on that mean.
"""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class ScoredItem:
    subset: str | None
    category: str | None
    answered: bool
    valid: bool
    correct: bool
    score: float | None = None  # 0..1, for scored (LLM-judge) evaluations


def wilson_interval(successes: int, n: int, z: float = 1.959964) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def mean_interval(values: list[float], z: float = 1.959964) -> tuple[float, float]:
    n = len(values)
    if n == 0:
        return (0.0, 0.0)
    mean = sum(values) / n
    sd = math.sqrt(sum((v - mean) ** 2 for v in values) / (n - 1)) if n > 1 else 0.0
    half = z * sd / math.sqrt(n)
    return (max(0.0, mean - half), min(1.0, mean + half))


def _group(items: list[ScoredItem], scored: bool = False) -> dict[str, Any]:
    answered = [i for i in items if i.answered]
    correct = sum(1 for i in answered if i.correct)
    n = len(answered)
    if scored:
        values = [i.score or 0.0 for i in answered]
        accuracy = sum(values) / n if n else None
        lo, hi = mean_interval(values)
    else:
        accuracy = correct / n if n else None
        lo, hi = wilson_interval(correct, n)
    return {
        "accuracy": accuracy,
        "ci95": [lo, hi] if n else None,
        "correct": correct,
        "answered": n,
        "planned": len(items),
        "invalid": sum(1 for i in answered if not i.valid),
    }


def compute_metrics(items: list[ScoredItem], scored: bool = False) -> dict[str, Any]:
    overall = _group(items, scored)
    by_subset: dict[str, list[ScoredItem]] = defaultdict(list)
    by_category: dict[str, list[ScoredItem]] = defaultdict(list)
    for item in items:
        by_subset[item.subset or "all"].append(item)
        by_category[item.category or "Other"].append(item)

    subsets = {k: _group(v, scored) for k, v in sorted(by_subset.items())}
    subset_accs = [g["accuracy"] for g in subsets.values() if g["accuracy"] is not None]
    planned = len(items)
    return {
        "primary_metric": "mean_score" if scored else "accuracy",
        **overall,
        "macro_accuracy": sum(subset_accs) / len(subset_accs) if subset_accs else None,
        "coverage": overall["answered"] / planned if planned else 0.0,
        "inference_failed": planned - overall["answered"],
        "invalid_rate": overall["invalid"] / overall["answered"] if overall["answered"] else None,
        "by_category": {k: _group(v, scored) for k, v in sorted(by_category.items())},
        "by_subset": subsets,
    }
