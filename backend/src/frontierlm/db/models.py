"""Import every ORM model so that Base.metadata is complete (used by Alembic)."""

from frontierlm.db.base import Base
from frontierlm.modules.auth.models import User, UserSession
from frontierlm.modules.benchmarks.models import Benchmark
from frontierlm.modules.dataset_imports.models import DatasetAsset, DatasetImport
from frontierlm.modules.datasets.models import Dataset, DatasetSample, DatasetVersion
from frontierlm.modules.evaluation.models import EvaluationRun, SampleScore
from frontierlm.modules.experiments.models import Experiment, Run
from frontierlm.modules.external_scores.models import (
    ExternalBenchmark,
    ExternalCategory,
    ExternalLab,
    ExternalModel,
    ExternalScore,
    ExternalSource,
    ExternalSyncRun,
)
from frontierlm.modules.gpu.models import GpuMachine, MachineCheckRun, MachineModel, VllmInstall
from frontierlm.modules.inference.models import InferenceAttempt, InferenceJob, InferenceResult
from frontierlm.modules.inference_configs.models import InferenceConfig
from frontierlm.modules.prompts.models import PromptTemplate, PromptVersion
from frontierlm.modules.registry.models import AppSetting, Credential, Deployment, Model

__all__ = [
    "AppSetting",
    "Base",
    "Benchmark",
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
