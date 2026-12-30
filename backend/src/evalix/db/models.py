"""Import every ORM model so that Base.metadata is complete (used by Alembic)."""

from evalix.db.base import Base
from evalix.modules.auth.models import User, UserSession
from evalix.modules.benchmarks.models import Benchmark
from evalix.modules.catalog.models import CatalogModel, CatalogProvider
from evalix.modules.dataset_imports.models import DatasetAsset, DatasetImport
from evalix.modules.datasets.models import Dataset, DatasetSample, DatasetVersion
from evalix.modules.evaluation.models import EvaluationRun, SampleScore
from evalix.modules.experiments.models import Experiment, Run
from evalix.modules.external_scores.models import (
    ExternalBenchmark,
    ExternalCategory,
    ExternalLab,
    ExternalModel,
    ExternalScore,
    ExternalSource,
    ExternalSyncRun,
)
from evalix.modules.gpu.models import GpuMachine, MachineCheckRun, MachineModel, VllmInstall
from evalix.modules.inference.models import InferenceAttempt, InferenceJob, InferenceResult
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.judges.models import Judge, JudgeVersion
from evalix.modules.prompts.models import PromptTemplate, PromptVersion
from evalix.modules.registry.models import AppSetting, Credential, Deployment, Model

__all__ = [
    "AppSetting",
    "Base",
    "Benchmark",
    "CatalogModel",
    "CatalogProvider",
    "Credential",
    "Dataset",
    "DatasetAsset",
    "DatasetImport",
    "DatasetSample",
    "DatasetVersion",
    "Deployment",
    "EvaluationRun",
    "Experiment",
    "ExternalBenchmark",
    "ExternalCategory",
    "ExternalLab",
    "ExternalModel",
    "ExternalScore",
    "ExternalSource",
    "ExternalSyncRun",
    "GpuMachine",
    "InferenceAttempt",
    "InferenceConfig",
    "InferenceJob",
    "InferenceResult",
    "Judge",
    "JudgeVersion",
    "MachineCheckRun",
    "MachineModel",
    "Model",
    "PromptTemplate",
    "PromptVersion",
    "Run",
    "SampleScore",
    "User",
    "UserSession",
    "VllmInstall",
]
