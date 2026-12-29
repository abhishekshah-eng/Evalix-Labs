from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.db.session import get_session
from evalix.modules.evaluation.evaluators import EVALUATORS
from evalix.modules.evaluation.judge_tools import JudgeEstimate, JudgeTrial, JudgeTrialOut, estimate, trial
from evalix.modules.evaluation.schemas import EvaluationRequest, EvaluationRunOut, EvaluatorOut
from evalix.modules.evaluation.service import EvaluationService

router = APIRouter(tags=["evaluation"])


@router.get("/evaluators", response_model=list[EvaluatorOut])
async def list_evaluators():
    return [e.describe() for e in EVALUATORS.values()]


@router.get("/runs/{run_id}/evaluations", response_model=list[EvaluationRunOut])
async def list_evaluations(run_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    return await EvaluationService(session).list_for_run(run_id)


@router.post(
    "/runs/{run_id}/evaluations", response_model=EvaluationRunOut, status_code=status.HTTP_202_ACCEPTED
)
async def rescore_run(
    run_id: uuid.UUID, body: EvaluationRequest, session: AsyncSession = Depends(get_session)
):
    """Re-score stored outputs (e.g. with a newer evaluator) without re-running inference."""
    return await EvaluationService(session).request_evaluation(run_id, body.evaluator, body.config)


@router.post("/evaluations/{evaluation_id}/resume", response_model=EvaluationRunOut)
async def resume_evaluation(evaluation_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    """LLM-judge evaluations: grade again only the rows the judge failed on."""
    return await EvaluationService(session).resume(evaluation_id)


@router.get("/runs/{run_id}/evaluations/estimate", response_model=JudgeEstimate)
async def estimate_judge(run_id: uuid.UUID, evaluator: str, session: AsyncSession = Depends(get_session)):
    """How many judge calls scoring this run takes, and roughly what they cost."""
    return await estimate(session, run_id, evaluator)


@router.post("/runs/{run_id}/evaluations/try", response_model=JudgeTrialOut)
async def try_judge(run_id: uuid.UUID, body: JudgeTrial, session: AsyncSession = Depends(get_session)):
    """Grade a few rows now and return the verdicts. Nothing is saved."""
    return await trial(session, run_id, body)
