<p align="center">
  <img src="frontend/public/brand/evalix-mark.svg" alt="Evalix Labs logo" width="88" height="88">
</p>

<h1 align="center">Evalix Labs</h1>

<p align="center">Reproducible benchmarks for API and GPU-hosted AI models.</p>

<sub>Formerly FrontierLM. The Python package and CLI are `evalix`; the database, object-store bucket and Docker project keep the old `frontierlm` names so existing data stays in place.</sub>

A benchmarking platform for frontier AI models — **API models** (Google Gemini, Vertex AI, AWS Bedrock, OpenAI,
Azure OpenAI, Anthropic, OpenRouter, DeepSeek, Z.ai, Tencent TokenHub, MiniMax, Moonshot AI, NVIDIA NIM and Alibaba
Model Studio) and **GPU-hosted open-weight models** (vLLM / SGLang through the OpenAI-compatible adapter).
The UI follows the [BenchLM.ai](https://benchlm.ai) model: leaderboards, benchmark and model directories,
compare and methodology — but every score comes from our own reproducible runs.

**MVP scope:** MMLU (57 subjects, 14,042 test questions) on the Gemini API, end to end.

```
Dataset version ─► Prompt version ─► Experiment (frozen manifest) ─► Jobs (sample × model)
      │                                                                  │  Redis Streams
      ▼                                                                  ▼
 S3 (Parquet)                                         Inference workers ─► Adapter (Gemini / Vertex / vLLM)
 Postgres (samples)                                          │ results (stored once)
                                                             ▼
                              Evaluation workers ─► scores + metrics ─► Leaderboard / Compare / Inspector
```

## Quick start (Docker)

```bash
cp .env.example .env          # no model API keys go here; add them in the app
make up                       # postgres, redis, object store, migrations+seed, api, workers, web
docker compose exec api evalix dataset import mmlu    # or use the Datasets page
docker compose exec api evalix users create --email you@example.com --admin  # prints a password once
```

Open **http://localhost:3000**, add a key for a model under *Models*, then *Run benchmark* → pick MMLU, a sample scope (start with the smoke test or 10 per
subject — the Gemini free tier allows only 5–15 requests/minute) and Gemini 2.5 Flash → *Start*.

API docs: http://localhost:8000/api/v1/docs · Health: `/ready` · Queues: `/queues` · Prometheus: `/metrics`

## Signing in

Everything except sign-in needs an account. Only people an admin adds can sign in (*avatar → People*), with a
password or with the Google account for their email. Create the first admin with `evalix users create --admin`.

To offer **Continue with Google**, create an OAuth client (Google Cloud Console → APIs & Services → Credentials →
*OAuth client ID* → *Web application*), add the redirect URI `<PUBLIC_URL>/api/v1/auth/google/callback`, and set
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `PUBLIC_URL` in `.env`. With `AUTH_ALLOWED_DOMAINS` set
(e.g. `["example.com"]`), only emails at those domains can sign in or be added, and anyone with a Google account
there gets in as a member without being added first.

## Local development

```bash
make setup        # .venv + backend deps, frontend deps, .env
make infra        # postgres, redis, object store in Docker
make migrate seed import-mmlu
make api          # http://localhost:8000
make worker       # all queues
make web          # http://localhost:5173 (proxies /api to :8000)
make check        # ruff + pytest + tsc
```

## Repository layout

```
backend/src/evalix/
  core/          settings, logging, errors, hashing, shared schemas
  db/            SQLAlchemy base + async sessions          migrations/ (Alembic)
  infra/         object store (S3), Redis Streams queue, GCRA rate limiter, Prometheus metrics
  modules/       one package per domain, each with models · schemas · service · router
    datasets/      loaders (MMLU), versioned import, sample browsing
    prompts/       versioned Jinja templates, sandboxed renderer, few-shot selection
    registry/      models + capabilities · deployments (API/GPU, credential *ref*, RPM) · provider cards
    catalog/       model catalogue: daily sync from models.dev + LiteLLM, filters, logos
    inference_configs/  versioned YAML configs: parser, validation, sync, API
    experiments/   protocol, frozen manifest, lifecycle, progress, sample inspector
    inference/     adapters (gemini, vertex, bedrock, openai_compatible, anthropic), orchestrator, job executor
    evaluation/    evaluators (mcq_letter, exact_match), metrics (Wilson CI), re-scoring
    leaderboard/   rankings, comparable-conditions check, model scores, overview
  workers/       queue consumers (control, inference, evaluation) + reconciler
  cli.py         evalix api | worker | seed | dataset import | configs validate/sync
configs/inference/  one YAML per model configuration: <model-id>--<variant>.yaml
frontend/src/
  lib/api/       typed client, types, endpoints        hooks/  React Query hooks
  components/    ui primitives + app layout            features/  one folder per page area
```

## Design decisions

| Concern | Decision |
|---|---|
| Reproducibility | Dataset, prompt and inference config are immutable + content-addressed. An experiment freezes them (and the protocol and evaluator version) into a checksummed manifest. |
| Inference configs | YAML files named `<model-id>--<variant>.yaml` (e.g. `gemini-2.5-flash--thinking-low`). Common `generation` settings + a per-adapter `provider_options` block (thinking budget/level, reasoning effort…), validated against the adapter's options schema and the model's capabilities (e.g. Pro can't disable thinking). Stored in Postgres (raw YAML + parsed fields + checksum); edits become a new version, so past experiments keep the exact config they ran with. |
| Source of truth | Postgres owns job state; Redis Streams messages carry only IDs (at-least-once, idempotent consumers, `XAUTOCLAIM` for crashed workers, periodic reconciler). |
| Idempotency | `job_key = sha256(run, sample, generation)` with `ON CONFLICT DO NOTHING`; jobs are claimed with a lease. |
| Rate limits | Redis GCRA limiter shared by all workers, per deployment RPM; retries use exponential backoff + jitter and honour provider `RetryInfo`. |
| Failures | Standard error codes. Transient → retry. Run-fatal (bad key, daily quota, unknown model) → **auto-pause** the run, keep jobs queued, resume later. Every failed attempt is recorded. |
| Evaluation | Independent of inference: outputs are stored once and can be re-scored with a newer evaluator at zero API cost. |
| Honest metrics | Accuracy over answered questions, coverage shown separately, Wilson 95% CI, conditions badge when rows are not apples-to-apples, no interpolation. |
| Secrets | Model API keys are entered in the app and stored encrypted; the browser only ever sees the last 4 characters. No model keys live in `.env`. |
| Object storage | Any S3 API. Docker uses SeaweedFS (MinIO no longer publishes images); point `S3_*` at AWS S3 in production. |

## Adding things

- **A benchmark:** add a `DatasetLoader` in `modules/datasets/loaders/` and register it; add a prompt (seed or API) and, if needed, an evaluator.
- **A provider:** add an `InferenceAdapter` in `modules/inference/adapters/` mapping to/from the standard request/response and error codes. A provider that speaks the OpenAI or Anthropic API only needs a `Hosted` entry in `modules/registry/providers.py` (endpoints per region, default model, catalogue id) to get its own card on *Add model*.
- **A provider logo:** put the file in `frontend/public/assets/logos/` (credit its source in that folder's README) and map the catalogue id in `frontend/src/lib/catalogLogos.ts`.
- **A GPU model:** create a deployment with `adapter: openai_compatible`, `pathway: gpu`, `endpoint_url: http://<vllm-host>:8000/v1`.

## Roadmap

1. More benchmarks (GSM8K, GPQA, HumanEval with sandboxed execution, MMLU-Pro) → BenchLM-style weighted overall score.
2. vLLM deployment automation.
3. gRPC API alongside REST; auth/RBAC; Grafana dashboards on the existing Prometheus metrics.

## Model catalog

**More → Model catalog** lists every model that providers offer: about 15,000 listings from 400+ providers and ~100
labs, with context window, max output, prices per 1M tokens, capabilities (reasoning, tool calls, structured output,
temperature, open weights) and release dates. View it *by provider* (one row per listing) or *by model* (one row per
model, with every provider that serves it and the cheapest price). Filter by lab, capability, input type, provider and
hosting region; *Add model* on a listing opens the provider's card with the model and prices filled in.

- **Data.** Merged from [models.dev](https://models.dev) and LiteLLM's model list. The control worker refreshes it
  daily (`POST /api/v1/catalog/refresh` or *Refresh catalog* forces a sync); if a source is down, the last good copy
  stays. API: `/api/v1/catalog` (see `/docs`).
- **Logos.** A colour logo where one exists (LiteLLM's dashboard set, LobeHub's MIT icon set, or the provider's own
  site icon), else models.dev's single-colour logo, else a placeholder. Sources and licences are in
  `frontend/public/assets/logos/README.md`. Logos are their owners' trademarks, used only to identify the provider.

## Inference configs

```bash
# add or edit configs/inference/<model-id>--<variant>.yaml, then
evalix configs validate          # offline: schema, naming, provider options (CI-friendly)
evalix configs sync              # into Postgres: new/changed → new version, unchanged → skipped
```

`docker compose up` syncs the folder automatically. Configs can also be created from the **Configs** page
(YAML editor with live validation) or `POST /api/v1/inference-configs`. See `configs/inference/README.md`
for the format and every provider option.

## Dataset imports

**Datasets → Import dataset** brings in any dataset. Sources: uploaded files (CSV, TSV, JSON, JSONL, Parquet, XLSX, or a ZIP with data files plus media), Hugging Face (searchable, pinned to a commit SHA), a public URL, or a sample of an existing dataset version.

1. **Inspect.** The source is profiled: nested fields, types, null rates and examples. A mapping is suggested, covering task type, ID, question, choices (including `A`–`D` columns), answer, split from file or sheet names, and media fields.
2. **Map.** Each canonical field (`external_id`, `split`, `subset`, `category`, `input.*`, `reference.*`, `metadata.*`) gets a source: a field path, several fields combined, a template, or a constant. Whitelisted transforms (`strip`, `index_to_letter`, `regex_extract`, `map_values`, …) can be applied, and defaults can be set. Unmapped fields are kept in `metadata` or dropped.
3. **Preview.** The recipe runs on sample rows, showing the exact canonical records and validation issues.
4. **Sample (optional).** Choose a count or a percentage, random or deterministic sampling, and optional stratification by split, subset or category.
   - **Deterministic:** each row is ranked by `sha256(seed:external_id)` (default seed `42`). The same file with the same settings always yields the same rows.
   - **Random:** draws a fresh seed and records it, so the sample stays reproducible.
5. **Create.** A worker on the `ingest` queue streams the source in two passes (validate → spool, then write the selected rows) and stores:
   - samples in Postgres;
   - Parquet shards, `manifest.json` (source, revision, file hashes, recipe, sampling and seed, validation policy), `selected_ids` and the report in object storage;
   - media content-addressed under `assets/`.

   Each import creates an immutable, checksummed dataset version; identical content reuses the existing version. Imports report live progress. They can be cancelled, are retried on transient errors, and are recovered if a worker dies.

Every task type has a generic prompt (`generic-*`) and a default evaluator:

| Task type | Default evaluator |
|---|---|
| `multiple_choice` | `mcq_letter` |
| `math` | `numeric_match` |
| Other task types | `exact_match` (final-answer extraction plus normalization) |

So any imported dataset can be benchmarked immediately. API reference: `/api/v1/imports` (see `/docs`).
