from dataclasses import dataclass

import pytest

from evalix.core.errors import ValidationError
from evalix.modules.experiments.sampling import select_samples
from evalix.modules.prompts.renderer import render_messages
from evalix.seed import GENERIC_TEMPLATES


@dataclass
class S:
    external_id: str
    subset: str | None
    ordinal: int


SAMPLES = [S(f"test:{i:05d}", "a" if i % 2 else "b", i) for i in range(100)]


def test_select_samples_is_deterministic_and_respects_limits() -> None:
    one = select_samples(SAMPLES, subsets=None, max_per_subset=5, max_total=None, seed=1)
    two = select_samples(SAMPLES, subsets=None, max_per_subset=5, max_total=None, seed=1)
    assert [s.external_id for s in one] == [s.external_id for s in two]
    assert len(one) == 10
    other_seed = select_samples(SAMPLES, subsets=None, max_per_subset=5, max_total=None, seed=2)
    assert {s.external_id for s in other_seed} != {s.external_id for s in one}
    only_a = select_samples(SAMPLES, subsets=["a"], max_per_subset=None, max_total=7, seed=0)
    assert len(only_a) == 7 and all(s.subset == "a" for s in only_a)


SAMPLE = {
    "question": "Capital of France?",
    "choices": ["Paris", "Rome", "Oslo", "Bern"],
    "subject_name": "Geography",
}


def test_generic_mcq_prompt_renders_choices() -> None:
    mcq = next(t for t in GENERIC_TEMPLATES if t.slug == "generic-mcq-0shot")
    [msg] = render_messages(
        system_prompt=mcq.system_prompt, user_template=mcq.user_template, sample_input=SAMPLE
    )
    assert "A. Paris\nB. Rome\nC. Oslo\nD. Bern" in msg.content


def test_render_rejects_unknown_variables() -> None:
    with pytest.raises(ValidationError):
        render_messages(system_prompt=None, user_template="{{ nope }}", sample_input=SAMPLE)
