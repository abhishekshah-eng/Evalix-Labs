/** One function per backend endpoint, grouped by resource. */

import { API_BASE, apiFetch } from "./client";
import type {
  JudgeEstimate,
  JudgeTrial,
  Judge,
  JudgeDetails,
  JudgeRenderOut,
  JudgeText,
  JudgeVersion,
  ExternalBenchmark,
  ExternalBenchmarkPatch,
  ExternalCategory,
  ExternalLab,
  ExternalModel,
  ExternalSource,
  ExternalSyncRun,
  Ledger,
  ManualScoreIn,
  BenchmarkInfo,
  ArchiveTree,
  Collection,
  CollectionTree,
  CollectionPlan,
  Dataset,
  FilesPage,
  ReferencesPage,
  DatasetImport,
  DatasetImportSummary,
  DatasetTarget,
  HfDescribe,
  HfSearchResult,
  ImportFile,
  ImportOptions,
  MappingSpec,
  PreviewResult,
  SamplingSpec,
  ValidationPolicy,
  DatasetSample,
  EvaluationRun,
  Evaluator,
  Experiment,
  ExperimentCreate,
  ExperimentProgress,
  ExperimentSummary,
  ConfigEditorSchema,
  ConfigSample,
  ConfigValidation,
  ConnectionTest,
  CatalogGroup,
  CatalogLab,
  CatalogModel,
  CatalogPage,
  CatalogProvider,
  CatalogQuery,
  CatalogStatus,
  CostCompare,
  CostCompareRequest,
  CostEstimate,
  CostEstimateRequest,
  IntegrationCreate,
  ProviderConnection,
  ProviderInfo,
  ProviderModel,
  InferenceConfig,
  InferenceConfigDetail,
  Leaderboard,
  Model,
  ModelScore,
  Overview,
  Page,
  PromptCreate,
  PromptDetails,
  PromptDraft,
  PromptFileText,
  PromptTemplate,
  PromptText,
  PromptVersion,
  RunDetail,
  SampleDetail,
  SampleRow,
  ScoreBand,
  ScoreOutcome,
  UUID,
  GpuMachine,
  GpuSettings,
  HostKey,
  MachineCheck,
  MachineCreate,
  InstallOptions,
  VllmInstallDetail,
  VllmInstallJob,
  FoundModelFolder,
  HfTokenStatus,
  HubLookup,
  HubSearchResult,
  MachineModel,
  MachineModelDetail,
  BenchmarkSave,
  DeploymentConfigs,
  RunRow,
  SavedBenchmark,
  SavedBenchmarkDetail,
} from "./types";

export const leaderboardApi = {
  overview: () => apiFetch<Overview>("/overview"),
  boards: () => apiFetch<BenchmarkInfo[]>("/boards"),
  leaderboard: (slug: string, allRuns = false) =>
    apiFetch<Leaderboard>(`/leaderboard/${slug}`, { query: { all_runs: allRuns } }),
  modelScores: (slug: string) => apiFetch<ModelScore[]>(`/models/${slug}/scores`),
};

export const datasetsApi = {
  list: () => apiFetch<Dataset[]>("/datasets"),
  get: (slug: string) => apiFetch<Dataset>(`/datasets/${slug}`),
  samples: (slug: string, version: number, q: { split?: string; subset?: string; q?: string; limit?: number; offset?: number }) =>
    apiFetch<Page<DatasetSample>>(`/datasets/${slug}/versions/${version}/samples`, { query: q }),
  files: (slug: string, q: FilesQuery) => apiFetch<FilesPage>(`/datasets/${slug}/files`, { query: q }),
  references: (slug: string, version: number, q: { status?: string; q?: string; limit?: number; offset?: number }) =>
    apiFetch<ReferencesPage>(`/datasets/${slug}/versions/${version}/references`, { query: q }),
};
export type FilesQuery = { dir?: string; q?: string; role?: string; referenced?: boolean; kind?: string; limit?: number; offset?: number };

export const collectionsApi = {
  list: () => apiFetch<Collection[]>("/collections"),
  get: (slug: string) => apiFetch<Collection>(`/collections/${slug}`),
  tree: (slug: string, q: { dir?: string; q?: string; role?: string; limit?: number; offset?: number }) =>
    apiFetch<CollectionTree>(`/collections/${slug}/files`, { query: q }),
  regenerateManifest: (slug: string) =>
    apiFetch<{ manifest_uri: string }>(`/collections/${slug}/manifest`, { method: "POST" }),
};
export const manifestUrl = (slug: string, download = false) =>
  `${API_BASE}/collections/${slug}/manifest${download ? "?download=true" : ""}`;

export const assetUrl = (assetId: string) => `${API_BASE}/assets/${assetId}`;
export const assetThumbUrl = (assetId: string, w = 160) => `${API_BASE}/assets/${assetId}/thumb?w=${w}`;
/** A file straight from an uploaded ZIP (before import), optionally as a thumbnail. */
export const archiveFileUrl = (importId: string, path: string, w?: number) =>
  `${API_BASE}/imports/${importId}/archive-file?path=${encodeURIComponent(path)}${w ? `&w=${w}` : ""}`;
export const exportUrl = (slug: string, version: number, urls: "api" | "s3" | "asset" = "api", split?: string) =>
  `${API_BASE}/datasets/${slug}/versions/${version}/export.jsonl?urls=${urls}${split ? `&split=${encodeURIComponent(split)}` : ""}`;

type ImportConfig = {
  collection?: CollectionPlan;
  mapping?: Partial<MappingSpec>;
  sampling?: Partial<SamplingSpec>;
  validation?: Partial<ValidationPolicy>;
  target?: DatasetTarget;
};
export type ImportSourceIn =
  | { type: "upload"; name?: string }
  | { type: "url"; url: string; name?: string }
  | { type: "huggingface"; repo: string; config?: string | null; splits?: string[] | null; name?: string }
  | { type: "dataset_version"; dataset_slug: string; version: number; name?: string };

export const importsApi = {
  options: () => apiFetch<ImportOptions>("/imports/options"),
  list: (q: { q?: string; status?: string; limit?: number; offset?: number } = {}) =>
    apiFetch<Page<DatasetImportSummary>>("/imports", { query: q }),
  get: (id: UUID) => apiFetch<DatasetImport>(`/imports/${id}`),
  create: (source: ImportSourceIn, target?: DatasetTarget) =>
    apiFetch<DatasetImport>("/imports", { method: "POST", body: { source, target } }),
  remove: (id: UUID) => apiFetch<void>(`/imports/${id}`, { method: "DELETE" }),
  addFile: (id: UUID, file: { name: string; size: number; content_type?: string }) =>
    apiFetch<ImportFile>(`/imports/${id}/files`, { method: "POST", body: file }),
  completeFile: (id: UUID, fileId: string) =>
    apiFetch<ImportFile>(`/imports/${id}/files/${fileId}/complete`, { method: "POST" }),
  removeFile: (id: UUID, fileId: string) => apiFetch<void>(`/imports/${id}/files/${fileId}`, { method: "DELETE" }),
  inspect: (id: UUID) => apiFetch<DatasetImport>(`/imports/${id}/inspect`, { method: "POST" }),
  configure: (id: UUID, body: ImportConfig) => apiFetch<DatasetImport>(`/imports/${id}/config`, { method: "PUT", body }),
  preview: (id: UUID, mapping: Partial<MappingSpec>, dataset?: string) =>
    apiFetch<PreviewResult>(`/imports/${id}/preview`, { method: "POST", body: { mapping, dataset } }),
  archiveTree: (id: UUID, q: { dir?: string; q?: string; role?: string; limit?: number; offset?: number }) =>
    apiFetch<ArchiveTree>(`/imports/${id}/archive-tree`, { query: q }),
  recheck: (id: UUID, collection: CollectionPlan) =>
    apiFetch<DatasetImport>(`/imports/${id}/collection/recheck`, { method: "POST", body: { collection } }),
  estimate: (id: UUID, sampling: Partial<SamplingSpec>) =>
    apiFetch<{ population: number | null; selected: number | null; seed: number | null }>(`/imports/${id}/estimate`, {
      method: "POST",
      body: { sampling },
    }),
  start: (id: UUID, body: ImportConfig) => apiFetch<DatasetImport>(`/imports/${id}/start`, { method: "POST", body }),
  retry: (id: UUID) => apiFetch<DatasetImport>(`/imports/${id}/retry`, { method: "POST" }),
  cancel: (id: UUID) => apiFetch<DatasetImport>(`/imports/${id}/cancel`, { method: "POST" }),
  hfSearch: (q: string) => apiFetch<HfSearchResult[]>("/imports/huggingface/search", { query: { q } }),
  hfDescribe: (repo: string) => apiFetch<HfDescribe>("/imports/huggingface/describe", { query: { repo } }),
};

export const promptsApi = {
  list: (model?: string) => apiFetch<PromptTemplate[]>("/prompts", { query: { model } }),
  get: (slug: string) => apiFetch<PromptTemplate>(`/prompts/${slug}`),
  create: (body: PromptCreate) => apiFetch<PromptTemplate>("/prompts", { method: "POST", body }),
  update: (slug: string, body: PromptDetails) => apiFetch<PromptTemplate>(`/prompts/${slug}`, { method: "PATCH", body }),
  addVersion: (slug: string, body: PromptText) =>
    apiFetch<PromptVersion>(`/prompts/${slug}/versions`, { method: "POST", body }),
  editVersion: (slug: string, version: number, body: PromptText) =>
    apiFetch<PromptVersion>(`/prompts/${slug}/versions/${version}`, { method: "PUT", body }),
  render: (body: { system_prompt: string | null; user_template: string; sample_id?: UUID; num_shots?: number }) =>
    apiFetch<PromptDraft>("/prompts/render", { method: "POST", body }),
  extract: (file: File) => apiFetch<PromptFileText>("/prompts/extract", { method: "POST", body: file, query: { name: file.name } }),
};

export const judgesApi = {
  list: () => apiFetch<Judge[]>("/judges"),
  get: (slug: string) => apiFetch<Judge>(`/judges/${slug}`),
  create: (body: JudgeDetails & JudgeText) => apiFetch<Judge>("/judges", { method: "POST", body }),
  update: (slug: string, body: JudgeDetails) => apiFetch<Judge>(`/judges/${slug}`, { method: "PATCH", body }),
  addVersion: (slug: string, body: JudgeText) =>
    apiFetch<JudgeVersion>(`/judges/${slug}/versions`, { method: "POST", body }),
  render: (body: { system_prompt: string | null; user_template: string; sample_id?: UUID; output?: string }) =>
    apiFetch<JudgeRenderOut>("/judges/render", { method: "POST", body }),
};

const catalogParams = (q: CatalogQuery) => {
  const p = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => {
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  });
  return p.toString();
};

export const catalogApi = {
  models: (q: CatalogQuery) => apiFetch<CatalogPage>(`/catalog/models?${catalogParams(q)}`),
  grouped: (q: CatalogQuery) => apiFetch<CatalogPage<CatalogGroup>>(`/catalog/models/grouped?${catalogParams(q)}`),
  listingsOf: (canonicalId: string) =>
    apiFetch<CatalogModel[]>(`/catalog/models/by-canonical?canonical_id=${encodeURIComponent(canonicalId)}`),
  labs: () => apiFetch<CatalogLab[]>("/catalog/labs"),
  providers: () => apiFetch<CatalogProvider[]>("/catalog/providers"),
  lookup: (provider: string, modelId: string) =>
    apiFetch<CatalogModel | null>(
      `/catalog/models/lookup?provider=${encodeURIComponent(provider)}&model_id=${encodeURIComponent(modelId)}`,
    ),
  logoUrl: (provider: string) => `${API_BASE}/catalog/providers/${encodeURIComponent(provider)}/logo.svg`,
  status: () => apiFetch<CatalogStatus>("/catalog/status"),
  refresh: () => apiFetch<CatalogStatus>("/catalog/refresh", { method: "POST" }),
};

export const costApi = {
  estimate: (body: CostEstimateRequest) =>
    apiFetch<CostEstimate>("/cost/estimate", { method: "POST", body }),
  compare: (body: CostCompareRequest) =>
    apiFetch<CostCompare>("/cost/compare", { method: "POST", body }),
};

export const registryApi = {
  models: () => apiFetch<Model[]>("/models"),
  model: (slug: string) => apiFetch<Model>(`/models/${slug}`),
  setPrices: (
    slug: string,
    body: { input_price_per_mtok: number | null; output_price_per_mtok: number | null; backfill: boolean },
  ) => apiFetch<{ results_filled: number; judge_calls_filled: number }>(`/models/${slug}/prices`, { method: "PUT", body }),
  providers: () => apiFetch<ProviderInfo[]>("/providers"),
  providerModels: (body: ProviderConnection) =>
    apiFetch<ProviderModel[]>("/providers/models", { method: "POST", body }),
  providerDirectory: (provider: string) => apiFetch<ProviderModel[]>(`/providers/${provider}/directory`),
  testConnection: (body: ProviderConnection) =>
    apiFetch<ConnectionTest>("/providers/test", { method: "POST", body }),
  createIntegration: (body: IntegrationCreate) =>
    apiFetch<Model>("/integrations", { method: "POST", body }),
};

export const externalApi = {
  ledger: (slug: string) => apiFetch<Ledger>(`/models/${slug}/ledger`),
  sources: () => apiFetch<ExternalSource[]>("/external/sources"),
  patchSource: (slug: string, body: { enabled?: boolean; schedule_hours?: number; clear_schedule?: boolean }) =>
    apiFetch<ExternalSource[]>(`/external/sources/${slug}`, { method: "PATCH", body }),
  saveKey: (slug: string, api_key: string) =>
    apiFetch<ExternalSource[]>(`/external/sources/${slug}/key`, { method: "PUT", body: { api_key } }),
  removeKey: (slug: string) => apiFetch<ExternalSource[]>(`/external/sources/${slug}/key`, { method: "DELETE" }),
  sync: (slug: string) => apiFetch<ExternalSyncRun>(`/external/sources/${slug}/sync`, { method: "POST" }),
  runs: (slug: string) => apiFetch<ExternalSyncRun[]>(`/external/sources/${slug}/runs`),
  categories: () => apiFetch<ExternalCategory[]>("/external/categories"),
  labs: () => apiFetch<ExternalLab[]>("/external/labs"),
  benchmarks: (q: { q?: string; category?: string } = {}) =>
    apiFetch<ExternalBenchmark[]>("/external/benchmarks", { query: q }),
  patchBenchmark: (key: string, body: ExternalBenchmarkPatch) =>
    apiFetch<ExternalBenchmark>(`/external/benchmarks/${encodeURIComponent(key)}`, { method: "PATCH", body }),
  models: (q: { state?: string; source?: string; q?: string; limit?: number; offset?: number }) =>
    apiFetch<Page<ExternalModel>>("/external/models", { query: q }),
  link: (id: UUID, body: { model_slug?: string | null; ignore?: boolean }) =>
    apiFetch<void>(`/external/models/${id}/link`, { method: "PUT", body }),
  addScore: (body: ManualScoreIn) => apiFetch<{ id: UUID }>("/external/scores", { method: "POST", body }),
  deleteScore: (id: UUID) => apiFetch<void>(`/external/scores/${id}`, { method: "DELETE" }),
};

export const configsApi = {
  list: (q: { model?: string; provider?: string } = {}) =>
    apiFetch<InferenceConfig[]>("/inference-configs", { query: q }),
  get: (key: string) => apiFetch<InferenceConfigDetail>(`/inference-configs/${key}`),
  compatibility: () => apiFetch<DeploymentConfigs[]>("/inference-configs/compatibility"),
  validate: (yaml: string) =>
    apiFetch<ConfigValidation>("/inference-configs/validate", { method: "POST", body: { yaml } }),
  create: (yaml: string) => apiFetch<InferenceConfig>("/inference-configs", { method: "POST", body: { yaml } }),
  editVersion: (key: string, version: number, yaml: string) =>
    apiFetch<InferenceConfig>(`/inference-configs/${key}/versions/${version}`, { method: "PUT", body: { yaml } }),
  editorSchema: () => apiFetch<ConfigEditorSchema>("/inference-configs/editor-schema"),
  samples: () => apiFetch<ConfigSample[]>("/inference-configs/samples"),
};

export const experimentsApi = {
  list: () => apiFetch<ExperimentSummary[]>("/experiments"),
  get: (id: UUID) => apiFetch<Experiment>(`/experiments/${id}`),
  progress: (id: UUID) => apiFetch<ExperimentProgress>(`/experiments/${id}/progress`),
  create: (body: ExperimentCreate) => apiFetch<Experiment>("/experiments", { method: "POST", body }),
  action: (id: UUID, action: "start" | "pause" | "resume" | "cancel") =>
    apiFetch<Experiment>(`/experiments/${id}/${action}`, { method: "POST" }),
};

export const benchmarksApi = {
  list: () => apiFetch<SavedBenchmark[]>("/benchmarks"),
  get: (key: string, v?: number) => apiFetch<SavedBenchmarkDetail>(`/benchmarks/${key}`, { query: { v } }),
  create: (body: BenchmarkSave) => apiFetch<SavedBenchmark>("/benchmarks", { method: "POST", body }),
  newVersion: (key: string, body: BenchmarkSave) =>
    apiFetch<SavedBenchmark>(`/benchmarks/${key}/versions`, { method: "POST", body }),
  update: (key: string, version: number, body: BenchmarkSave) =>
    apiFetch<SavedBenchmark>(`/benchmarks/${key}/versions/${version}`, { method: "PUT", body }),
  run: (key: string, v?: number, name?: string) =>
    apiFetch<Experiment>(`/benchmarks/${key}/run`, { method: "POST", query: { v }, body: { name: name || null } }),
};

export const runsApi = {
  list: () => apiFetch<RunRow[]>("/runs"),
  act: (action: "pause" | "resume" | "cancel", run_ids: UUID[]) =>
    apiFetch<{ updated: number }>("/runs/actions", { method: "POST", body: { action, run_ids } }),
  get: (id: UUID) => apiFetch<RunDetail>(`/runs/${id}`),
  samples: (
    id: UUID,
    q: { subset?: string; outcome?: ScoreOutcome | ""; band?: ScoreBand | ""; search?: string; limit?: number; offset?: number },
  ) => apiFetch<Page<SampleRow>>(`/runs/${id}/samples`, { query: q }),
  sample: (id: UUID, jobId: UUID) => apiFetch<SampleDetail>(`/runs/${id}/samples/${jobId}`),
  evaluations: (id: UUID) => apiFetch<EvaluationRun[]>(`/runs/${id}/evaluations`),
  rescore: (id: UUID, evaluator?: string) =>
    apiFetch<EvaluationRun>(`/runs/${id}/evaluations`, { method: "POST", body: { evaluator } }),
  estimateJudge: (id: UUID, evaluator: string) =>
    apiFetch<JudgeEstimate>(`/runs/${id}/evaluations/estimate`, { query: { evaluator } }),
  tryJudge: (id: UUID, evaluator: string, limit = 5) =>
    apiFetch<JudgeTrial>(`/runs/${id}/evaluations/try`, { method: "POST", body: { evaluator, limit } }),
  resumeEvaluation: (evaluationId: UUID) =>
    apiFetch<EvaluationRun>(`/evaluations/${evaluationId}/resume`, { method: "POST" }),
};

export const evaluationApi = {
  evaluators: () => apiFetch<Evaluator[]>("/evaluators"),
};

export const gpuApi = {
  settings: () => apiFetch<GpuSettings>("/gpu/settings"),
  scan: (host: string, port: number) =>
    apiFetch<HostKey>("/gpu/machines/scan", { method: "POST", body: { host, port } }),
  machines: () => apiFetch<GpuMachine[]>("/gpu/machines"),
  machine: (id: UUID) => apiFetch<GpuMachine>(`/gpu/machines/${id}`),
  create: (body: MachineCreate) => apiFetch<GpuMachine>("/gpu/machines", { method: "POST", body }),
  update: (id: UUID, body: { name?: string; workspace?: string }) =>
    apiFetch<GpuMachine>(`/gpu/machines/${id}`, { method: "PATCH", body }),
  remove: (id: UUID) => apiFetch<void>(`/gpu/machines/${id}`, { method: "DELETE" }),
  recheck: (id: UUID) => apiFetch<MachineCheck>(`/gpu/machines/${id}/checks`, { method: "POST" }),
  trustHostKey: (id: UUID, host_key: string) =>
    apiFetch<GpuMachine>(`/gpu/machines/${id}/host-key`, { method: "POST", body: { host_key } }),
  installOptions: (id: UUID) => apiFetch<InstallOptions>(`/gpu/machines/${id}/install-options`),
  installs: (id: UUID) => apiFetch<VllmInstallJob[]>(`/gpu/machines/${id}/installs`),
  install: (id: UUID, method: string, version: string) =>
    apiFetch<VllmInstallJob>(`/gpu/machines/${id}/installs`, { method: "POST", body: { method, version } }),
  installDetail: (id: UUID) => apiFetch<VllmInstallDetail>(`/gpu/installs/${id}`),
  cancelInstall: (id: UUID) => apiFetch<VllmInstallJob>(`/gpu/installs/${id}/cancel`, { method: "POST" }),
  removeInstall: (id: UUID) => apiFetch<VllmInstallJob>(`/gpu/installs/${id}`, { method: "DELETE" }),
  hfToken: () => apiFetch<HfTokenStatus>("/gpu/huggingface/token"),
  saveHfToken: (token: string) => apiFetch<HfTokenStatus>("/gpu/huggingface/token", { method: "PUT", body: { token } }),
  deleteHfToken: () => apiFetch<void>("/gpu/huggingface/token", { method: "DELETE" }),
  hubSearch: (q: string) => apiFetch<HubSearchResult[]>(`/gpu/huggingface/search?q=${encodeURIComponent(q)}`),
  hubLookup: (id: UUID, repo_id: string, revision: string) =>
    apiFetch<HubLookup>(`/gpu/machines/${id}/models/lookup`, { method: "POST", body: { repo_id, revision } }),
  models: (id: UUID) => apiFetch<MachineModel[]>(`/gpu/machines/${id}/models`),
  downloadModel: (id: UUID, repo_id: string, revision: string) =>
    apiFetch<MachineModel>(`/gpu/machines/${id}/models`, { method: "POST", body: { repo_id, revision } }),
  scanModels: (id: UUID) => apiFetch<FoundModelFolder[]>(`/gpu/machines/${id}/models/scan`, { method: "POST" }),
  addModelFolder: (id: UUID, path: string) =>
    apiFetch<MachineModel>(`/gpu/machines/${id}/models/folder`, { method: "POST", body: { path } }),
  modelDetail: (id: UUID) => apiFetch<MachineModelDetail>(`/gpu/models/${id}`),
  cancelModel: (id: UUID) => apiFetch<MachineModel>(`/gpu/models/${id}/cancel`, { method: "POST" }),
  removeModel: (id: UUID, deleteFiles: boolean) =>
    apiFetch<MachineModel>(`/gpu/models/${id}?delete_files=${deleteFiles}`, { method: "DELETE" }),
};
