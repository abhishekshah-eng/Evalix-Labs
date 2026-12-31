"""FastAPI application factory."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from evalix import __version__
from evalix.api.errors import install_error_handlers
from evalix.api.health import router as system_router
from evalix.core.config import get_settings
from evalix.core.logging import configure_logging, get_logger
from evalix.db.session import get_engine
from evalix.modules.auth.deps import current_user
from evalix.modules.auth.router import router as auth_router
from evalix.modules.benchmarks.router import router as benchmarks_router
from evalix.modules.catalog.router import router as catalog_router
from evalix.modules.cost.router import router as cost_router
from evalix.modules.dataset_imports.router import assets_router
from evalix.modules.dataset_imports.router import router as imports_router
from evalix.modules.datasets.explorer import collections_router, explorer_router
from evalix.modules.datasets.router import router as datasets_router
from evalix.modules.evaluation.router import router as evaluation_router
from evalix.modules.experiments.router import router as experiments_router
from evalix.modules.external_scores.router import router as external_router
from evalix.modules.gpu.router import router as gpu_router
from evalix.modules.inference_configs.router import router as inference_configs_router
from evalix.modules.judges.router import router as judges_router
from evalix.modules.leaderboard.router import router as leaderboard_router
from evalix.modules.prompts.router import router as prompts_router
from evalix.modules.registry.router import router as registry_router
from evalix.modules.trash.router import router as trash_router

API_PREFIX = "/api/v1"
log = get_logger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    log.info("api.startup", version=__version__)
    yield
    await get_engine().dispose()


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()
    app = FastAPI(
        title="Evalix Labs API",
        version=__version__,
        description="Benchmarking platform for frontier AI models (API and GPU-hosted).",
        lifespan=lifespan,
        docs_url=f"{API_PREFIX}/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    install_error_handlers(app)
    app.include_router(system_router)
    app.include_router(auth_router, prefix=API_PREFIX)
    for router in (
        leaderboard_router,  # before registry so /models/{slug}/scores is not shadowed
        explorer_router,
        collections_router,
        external_router,
        datasets_router,
        prompts_router,
        registry_router,
        benchmarks_router,
        inference_configs_router,
        imports_router,
        assets_router,
        experiments_router,
        gpu_router,
        evaluation_router,
        judges_router,
        trash_router,
        catalog_router,
        cost_router,
    ):
        # Everything else needs a signed-in user.
        app.include_router(router, prefix=API_PREFIX, dependencies=[Depends(current_user)])
    return app


app = create_app()
