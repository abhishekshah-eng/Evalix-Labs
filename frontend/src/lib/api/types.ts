/** Types mirroring the backend Pydantic schemas (evalix/modules/<module>/schemas.py). */

export type UUID = string;

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

// ---- datasets ------------------------------------------------------------------------------
export type DatasetVersionStatus = "importing" | "ready" | "failed";

export interface SubsetInfo {
  name: string;
  category: string;
  subcategory?: string;
}

export interface DatasetVersion {
  id: UUID;
  version: number;
  status: DatasetVersionStatus;
  source_revision: string | null;
  checksum: string | null;
  storage_uri: string | null;
  num_samples: number;
  splits: Record<string, number>;
  subsets: Record<string, SubsetInfo>;
  error: string | null;
  created_at: string;
  task_type?: string | null;
  import_id?: UUID | null;
  parent_version_id?: UUID | null;
  import_options?: Record<string, unknown>;
}

export interface Dataset {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  task_type: string;
  modality: string;
  category: string;
  source: Record<string, string>;
  loader: string;
  created_at: string;
  versions: DatasetVersion[];
  collection_id?: UUID | null;
  collection_path?: string | null;
  parent_id?: UUID | null;
  deleted_at?: string | null;
}

export interface DatasetSample {
  id: UUID;
  split: string;
  ordinal: number;
  external_id: string;
  subset: string | null;
  category: string | null;
  input: { question?: string; choices?: string[]; subject_name?: string; [k: string]: unknown };
  reference: { answer?: string; [k: string]: unknown };
  metadata: Record<string, unknown>;
  task_type?: string | null;
  assets?: SampleAsset[];
  source_file?: string | null;
  source_line?: number | null;
}

export interface SampleAsset {
  asset_id?: UUID;
  sha256?: string;
  kind: string;
  mime?: string;
  size?: number;
  name?: string;
  role?: string;
  url?: string;
}

// ---- dataset imports --------------------------------------------------------------------------
export type ImportStatus = "uploading" | "inspecting" | "configuring" | "queued" | "processing" | "completed" | "failed" | "cancelled";
export type ImportSourceType = "upload" | "url" | "huggingface" | "dataset_version";
export type TaskType = "multiple_choice" | "short_answer" | "math" | "classification" | "generation" | "multimodal_qa" | "chat";

export interface TransformStep {
  op: string;
  args?: Record<string, unknown>;
}
export interface FieldSource {
  kind: "path" | "combine" | "template" | "constant";
  path?: string;
  paths?: string[];
  template?: string;
  value?: unknown;
}
export interface FieldMapping {
  target: string;
  source: FieldSource;
  transforms?: TransformStep[];
  default?: unknown;
}
export interface AssetMapping {
  path: string;
  kind?: "auto" | "image" | "audio" | "video" | "document";
  role?: string;
  resolve?: "auto" | "bytes" | "archive_path" | "url";
}
export interface MappingSpec {
  task_type: TaskType;
  fields: FieldMapping[];
  assets: AssetMapping[];
  unmapped: "metadata" | "drop";
  default_split: string;
}
export interface SamplingSpec {
  enabled: boolean;
  size_mode: "count" | "percent";
  size: number;
  method: "deterministic" | "random";
  seed?: number | null;
  stratify_by: ("split" | "category" | "subset")[];
  splits?: string[] | null;
  seed_used?: number;
}
export interface ValidationPolicy {
  on_invalid: "skip" | "fail";
  max_invalid_percent: number;
  dedupe: "skip_duplicates" | "keep" | "fail";
}
export interface DatasetTarget {
  name?: string | null;
  slug?: string | null;
  existing_slug?: string | null;
  description?: string;
  category?: string;
}
export interface SchemaField {
  path: string;
  role: string | null;
  type: string;
  depth: number;
  types: Record<string, number>;
  distinct: number;
  distinct_capped: boolean;
  examples: unknown[];
  item_type: string | null;
  avg_length: number | null;
  list_length: number | null;
  null_percent: number;
}
export interface DataFileInfo {
  name: string;
  format: string;
  size: number | null;
  split_hint: string | null;
  rows: number | null;
}
export interface Inspection {
  data_files: DataFileInfo[];
  schema: SchemaField[];
  total_rows: number | null;
  profiled_rows: number;
  split_hints: Record<string, number>;
  preview_rows: { file: string; split_hint: string | null; row: Record<string, unknown> }[];
  archive_assets?: number;
}
export interface ImportFile {
  file_id: string;
  name: string;
  size: number;
  status: "uploading" | "uploaded";
  part_size: number;
  parts_total: number;
  sha256?: string | null;
}
export interface IssueExample {
  file: string;
  row: number;
  field: string | null;
  message: string;
}
export interface IssueSummary {
  code: string;
  label: string;
  count: number;
  examples: IssueExample[];
}
export interface ImportReport {
  rows_read?: number;
  rows_valid?: number;
  rows_written?: number;
  invalid_records?: number;
  duplicates_skipped?: number;
  skipped_by_split?: number;
  issues?: IssueSummary[];
  sampling?: Partial<SamplingSpec> & { population?: number; selected?: number; strata?: Record<string, { selected: number; population: number }> };
  splits?: Record<string, number>;
  assets_bytes_written?: number;
  duration_s?: number;
  identical_to_version?: number;
}
export interface ImportProgress {
  stage?: string;
  rows_read?: number;
  rows_valid?: number;
  rows_invalid?: number;
  rows_selected?: number;
  rows_written?: number;
  rows_per_s?: number;
  elapsed_s?: number;
  dataset?: string;
  files_total?: number;
  files_hashed?: number;
  blobs_total?: number;
  blobs_uploaded?: number;
  blobs_new?: number;
  bytes_uploaded?: number;
}
export interface DatasetImport {
  id: UUID;
  name: string;
  status: ImportStatus;
  source_type: ImportSourceType;
  source: Record<string, unknown>;
  files: ImportFile[];
  source_revision: string | null;
  inspection: Partial<Inspection>;
  suggestion: { mapping?: MappingSpec; notes?: string[] };
  mapping: Partial<MappingSpec>;
  sampling: Partial<SamplingSpec>;
  validation: Partial<ValidationPolicy>;
  target: DatasetTarget;
  progress: ImportProgress;
  report: ImportReport;
  error: string | null;
  error_code: string | null;
  attempts: number;
  cancel_requested: boolean;
  dataset_id: UUID | null;
  dataset_version_id: UUID | null;
  dataset_slug: string | null;
  dataset_version: number | null;
  collection?: CollectionPlan | Record<string, never> | null;
  checkpoint?: Record<string, unknown>;
  collection_id?: UUID | null;
  collection_slug?: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  finished_at: string | null;
}
export interface DatasetImportSummary {
  id: UUID;
  name: string;
  status: ImportStatus;
  source_type: ImportSourceType;
  progress: ImportProgress;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  dataset_slug: string | null;
  dataset_version: number | null;
  total_rows: number | null;
  rows_written: number | null;
}
export interface ImportOptions {
  formats: string[];
  extensions: string[];
  max_file_bytes: number;
  part_bytes: number;
  transforms: { op: string; description: string }[];
  task_types: {
    value: TaskType;
    label: string;
    description: string;
    required_input: string[];
    required_reference: string[];
    requires_assets: boolean;
    evaluator: string | null;
  }[];
}
export interface PreviewResult {
  rows: number;
  valid: number;
  invalid: number;
  issues: { code: string; label: string; count: number }[];
  samples: {
    file: string;
    row: number;
    valid: boolean;
    issues: { code: string; label: string; field: string | null; message: string }[];
    sample: {
      external_id: string;
      split: string;
      subset: string | null;
      category: string | null;
      task_type: string;
      input: Record<string, unknown>;
      reference: Record<string, unknown>;
      metadata: Record<string, unknown>;
      assets: { path: string; kind: string; role: string }[];
    } | null;
  }[];
  splits: Record<string, number>;
  mapping_errors: string[];
}
export interface HfSearchResult {
  repo: string;
  downloads: number;
  likes: number;
  gated: boolean;
  tags: string[];
  last_modified: string | null;
}
export interface HfDescribe {
  repo: string;
  sha: string | null;
  license?: string | null;
  gated: boolean;
  description: string;
  downloads?: number | null;
  configs: { name: string; splits: { split: string; num_rows: number | null }[] }[];
}

// ---- prompts --------------------------------------------------------------------------------
export interface PromptVersion {
  id: UUID;
  version: number;
  system_prompt: string | null;
  user_template: string;
  default_num_shots: number;
  variables: string[];
  notes: string;
  checksum: string;
  created_at: string;
  edited_at: string | null;
  /** Experiments that ran with this version; a used version can't be edited in place. */
  experiments: number;
}

export interface PromptModel {
  id: UUID;
  slug: string;
  display_name: string;
  provider: string;
}

export interface PromptTemplate {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  task_type: string;
  created_at: string;
  updated_at: string | null;
  model: PromptModel | null;
  versions: PromptVersion[];
  deleted_at?: string | null;
}

export interface PromptText {
  system_prompt: string | null;
  user_template: string;
  default_num_shots: number;
  notes: string;
}

export interface PromptCreate extends PromptText {
  name: string;
  description: string;
  task_type: string;
  model_id: UUID | null;
}

export interface PromptDetails {
  name?: string;
  description?: string;
  task_type?: string;
  model_id?: UUID | null;
}

export interface PromptDraft {
  variables: string[];
  error: string | null;
  messages: { role: string; content: string }[];
}

export interface PromptFileText {
  name: string;
  text: string;
  pages: number | null;
  truncated: boolean;
}

// ---- registry --------------------------------------------------------------------------------
export type ModelType = "proprietary" | "open_weight";

export interface Deployment {
  id: UUID;
  model_id: UUID;
  created_at: string;
  name: string;
  pathway: "api" | "gpu";
  adapter: string;
  provider_model_id: string;
  endpoint_url: string | null;
  credential_ref: string | null;
  credential_configured: boolean;
  /** masked ending of the key in use, e.g. "••••a91f"; never the key */
  credential_hint: string | null;
  rate_limit_rpm: number | null;
  max_concurrency: number;
  is_active: boolean;
  settings: Record<string, unknown>;
}

export interface ModelCapabilities {
  thinking?: "none" | "optional" | "required";
  thinking_control?: "budget" | "level" | null;
  thinking_budget_range?: [number, number] | null;
  thinking_levels?: string[] | null;
  max_output_tokens?: number | null;
  supports_temperature?: boolean;
  supports_seed?: boolean;
  vision?: boolean | null;
}

export interface Model {
  id: UUID;
  slug: string;
  created_at: string;
  display_name: string;
  provider: string;
  family: string | null;
  model_type: ModelType;
  context_window: number | null;
  input_price_per_mtok: string | null;
  output_price_per_mtok: string | null;
  release_date: string | null;
  description: string;
  capabilities: ModelCapabilities;
  deployments: Deployment[];
  deleted_at?: string | null;
}

/** Common generation settings of a YAML inference config (`generation:` block). */
export interface GenerationParams {
  temperature?: number | null;
  top_p?: number | null;
  top_k?: number | null;
  max_output_tokens: number;
  stop_sequences?: string[];
  seed?: number | null;
  thinking_budget?: number | null; // legacy configs only
}

export type ProviderOptions = Record<string, Record<string, unknown>>;

/** One version of a YAML inference config, id `<model-id>--<variant>`. */
export interface InferenceConfig {
  id: UUID;
  config_key: string;
  version: number;
  name: string;
  description: string;
  tags: string[];
  model: { id: UUID; slug: string; display_name: string; provider: string } | null;
  params: GenerationParams;
  provider_options: ProviderOptions;
  yaml_source: string;
  source: string;
  checksum: string;
  created_at: string;
  num_versions: number;
  deleted_at?: string | null;
  /** Stable id of the config: its v1's id. */
  config_uid?: UUID | null;
  /** When v1 was created (list responses only). */
  first_created_at?: string | null;
  /** Experiments that ran this version; a used version can't change. */
  experiments?: number;
  /** Experiments and runs that used any version (list responses only). */
  used_experiments?: number;
  used_runs?: number;
}

export interface InferenceConfigDetail {
  latest: InferenceConfig;
  versions: InferenceConfig[];
}

/** A JSON Schema object property, as the editor uses it. */
export interface JsonSchemaField {
  type?: string;
  anyOf?: JsonSchemaField[];
  enum?: (string | number)[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
}
export interface ObjectSchema {
  properties: Record<string, JsonSchemaField>;
}
export type ConfigKind =
  | "chat"
  | "transcription"
  | "speech"
  | "image"
  | "video"
  | "embedding"
  | "rerank";

export interface ConfigEditorSchema {
  kinds?: ConfigKind[];
  generation: ObjectSchema;
  provider_options: Record<string, ObjectSchema>;
  /** Settings block of each kind other than chat, keyed by kind. */
  [kind: string]: ObjectSchema | Record<string, ObjectSchema> | ConfigKind[] | undefined;
}

export interface ConfigValidation {
  valid: boolean;
  errors: string[];
  /** Saved anyway, e.g. the model isn't registered yet. */
  warnings?: string[];
  config_key: string | null;
  model: string | null;
  normalized: Record<string, unknown> | null;
  current_version: number | null;
  changed: boolean | null;
}

// ---- experiments ------------------------------------------------------------------------------
export type ExperimentStatus = "draft" | "running" | "paused" | "completed" | "failed" | "cancelled";
export type RunStatus = "pending" | "running" | "paused" | "evaluating" | "completed" | "failed" | "cancelled";

export interface BenchmarkProtocol {
  split: string;
  /** several splits at once (collection imports: one per JSONL file) */
  splits?: string[] | null;
  num_shots: number;
  fewshot_split: string | null;
  generations_per_sample: number;
  subsets: string[] | null;
  max_samples_per_subset: number | null;
  max_samples: number | null;
  sample_seed: number;
  evaluator: string;
  max_attempts: number;
}

export interface ExperimentCreate {
  name: string;
  description?: string;
  dataset_slug: string;
  dataset_version?: number | null;
  prompt_version_id: UUID;
  protocol: Partial<BenchmarkProtocol>;
  targets: { deployment_id: UUID; inference_config_id: UUID }[];
  start?: boolean;
  benchmark_id?: UUID | null;
}

export interface ModelBrief {
  id: UUID;
  slug: string;
  display_name: string;
  provider: string;
}

export interface Run {
  id: UUID;
  experiment_id: UUID;
  status: RunStatus;
  total_jobs: number;
  paused_reason: string | null;
  error: string | null;
  model: ModelBrief;
  deployment_id: UUID;
  inference_config_id: UUID;
  created_at: string;
  started_at: string | null;
  inference_finished_at: string | null;
  finished_at: string | null;
}

export interface ManifestRunEntry {
  model: { id?: UUID; slug: string; display_name: string; provider: string; model_type: string };
  deployment: { id?: UUID; name: string; adapter: string; provider_model_id: string; pathway: string; rate_limit_rpm: number | null };
  inference_config: {
    id?: UUID;
    name: string;
    config_key?: string;
    version?: number;
    params: GenerationParams;
    provider_options?: ProviderOptions;
    checksum: string;
    source?: string;
    yaml?: string;
  };
}

export interface Manifest {
  schema_version: number;
  platform_version: string;
  dataset: { slug: string; name: string; version: number; checksum: string; source_revision: string; version_id?: UUID };
  prompt: { slug: string; version: number; checksum: string; system_prompt: string | null; user_template: string; version_id?: UUID };
  protocol: BenchmarkProtocol;
  evaluator: { name: string; version: string; config?: { judge?: { name: string; slug: string; version: number; version_id: UUID } } };
  runs: Record<UUID, ManifestRunEntry>;
}

export interface Experiment {
  id: UUID;
  name: string;
  description: string;
  status: ExperimentStatus;
  protocol: BenchmarkProtocol;
  manifest: Manifest;
  manifest_checksum: string;
  benchmark_id?: UUID | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  runs: Run[];
  deleted_at?: string | null;
}

export interface ExperimentSummary {
  id: UUID;
  name: string;
  status: ExperimentStatus;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  dataset: string;
  num_runs: number;
  models: string[];
}

export interface RunProgress {
  run_id: UUID;
  status: RunStatus;
  total: number;
  by_status: Record<string, number>;
  completed: number;
  failed: number;
  errors_by_code: Record<string, number>;
  failed_attempts_by_code: Record<string, number>;
  input_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  cost_usd: number | null;
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  paused_reason: string | null;
}

export interface ExperimentProgress {
  experiment_id: UUID;
  status: ExperimentStatus;
  runs: RunProgress[];
}

// ---- evaluation / results ----------------------------------------------------------------------
export interface GroupMetrics {
  accuracy: number | null;
  ci95: [number, number] | null;
  correct: number;
  answered: number;
  planned: number;
  invalid: number;
}

export interface EvaluationMetrics extends GroupMetrics {
  primary_metric: string;
  macro_accuracy: number | null;
  coverage: number;
  inference_failed: number;
  invalid_rate: number | null;
  by_subset: Record<string, GroupMetrics>;
  /** LLM-judge evaluations: per-field accuracy when the judge returns "fields". */
  by_field?: Record<string, { correct: number; total: number; accuracy: number | null }>;
  judge?: {
    calls: number;
    failed: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number | null;
    avg_latency_ms?: number | null;
    p95_latency_ms?: number | null;
  };
  progress?: { done: number; total: number };
  score_bands?: { full: number; half_up: number; below_half: number };
  usage?: {
    results: number;
    input_tokens: number;
    output_tokens: number;
    reasoning_tokens: number;
    cost_usd: number | null;
    avg_latency_ms: number | null;
    p50_latency_ms: number | null;
    p95_latency_ms: number | null;
  };
}

export interface EvaluationRun {
  id: UUID;
  run_id: UUID;
  evaluator: string;
  evaluator_version: string;
  status: "pending" | "running" | "completed" | "failed";
  config: Record<string, unknown>;
  metrics: EvaluationMetrics;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface Evaluator {
  name: string;
  version: string;
  description: string;
  task_types: string[];
}

export interface RunDetail {
  run: Run;
  manifest_entry: ManifestRunEntry;
  experiment_name: string;
  dataset: Manifest["dataset"];
  prompt: Manifest["prompt"];
  protocol: BenchmarkProtocol;
  evaluation: EvaluationRun | null;
}

export type ScoreOutcome = "correct" | "incorrect" | "invalid" | "inference_failed";

/** LLM-judge rows by score: full marks, at least half, below half. */
export type ScoreBand = "full" | "half_up" | "below_half";
export interface SampleRow {
  job_id: UUID;
  sample_id: UUID;
  external_id: string;
  subset: string | null;
  question: string | null;
  expected_answer: string | null;
  extracted_answer: string | null;
  outcome: ScoreOutcome | null;
  /** LLM-judge rows: the judge's score on its own scale. */
  judge_score?: number | null;
  job_status: string;
  output_text: string | null;
  finish_reason: string | null;
  latency_ms: number | null;
  input_tokens?: number | null;
  output_tokens: number | null;
  reasoning_tokens?: number | null;
  judge_input_tokens?: number | null;
  judge_output_tokens?: number | null;
  judge_latency_ms?: number | null;
  error_code: string | null;
}

export interface SampleDetail extends SampleRow {
  input: DatasetSample["input"];
  reference: DatasetSample["reference"];
  request: {
    messages: { role: string; content: string; attachments?: { sha256: string; mime: string; asset_id: string | null }[] }[];
    params: GenerationParams;
  } | null;
  raw_response: Record<string, unknown> | null;
  attempts: { attempt: number; error_code: string; error_message: string; status_code: number | null; created_at: string }[];
  score_details: Record<string, unknown> | null;
}

// ---- leaderboard ---------------------------------------------------------------------------------
export interface Conditions {
  dataset_version: number;
  split: string;
  prompt: string;
  num_shots: number;
  sample_scope: string;
  evaluator: string;
  generation: Partial<GenerationParams>;
  key: string;
}

export interface LeaderboardRow {
  rank: number;
  model: {
    slug: string;
    display_name: string;
    provider: string;
    model_type: ModelType;
    context_window: number | null;
    input_price_per_mtok: number | null;
    output_price_per_mtok: number | null;
  };
  run_id: UUID;
  experiment_id: UUID;
  experiment_name: string;
  score: number | null;
  ci95: [number, number] | null;
  macro_score: number | null;
  coverage: number;
  answered: number;
  planned: number;
  conditions: Conditions;
  comparable: boolean;
  cost_usd: number | null;
  avg_latency_ms: number | null;
  evaluated_at: string;
}

export interface BenchmarkInfo {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  category: string;
  task_type: string;
  num_models: number;
  top_score: number | null;
  top_model: string | null;
}

/** A leaderboard row tagged with its benchmark (when several boards are shown together). */
export type BoardRow = LeaderboardRow & { benchmark?: { slug: string; name: string } };

export interface Leaderboard {
  benchmark: BenchmarkInfo;
  rows: LeaderboardRow[];
  reference_conditions: string | null;
}

export interface ModelScore {
  benchmark: string;
  benchmark_name: string;
  category: string;
  score: number | null;
  ci95: [number, number] | null;
  coverage: number;
  run_id: UUID;
  experiment_id: UUID;
  experiment_name: string;
  dataset_version: number | null;
  dataset_version_id: UUID | null;
  scored: boolean;
  conditions: Conditions;
  evaluated_at: string;
}

export interface Overview {
  models: number;
  benchmarks: number;
  experiments: number;
  evaluated_runs: number;
  samples_scored: number;
}

// ---- ZIP collections ------------------------------------------------------------------------
/** A plan for importing one ZIP as a collection of datasets (backend collection/config.py). */
export interface CollectionFilePlan {
  path: string;
  split: string;
  subset: string | null;
  include: boolean;
}
export interface PathAlias {
  source: string;
  target: string;
}
export interface ResolverSettings {
  aliases: PathAlias[];
  auto_prefix: boolean;
  case_sensitive: boolean;
  allow_filename: boolean;
}
export interface CollectionDatasetPlan {
  key: string;
  name: string;
  root: string;
  /** key of the dataset folder directly above this one (hierarchy only, not file ownership) */
  parent?: string | null;
  /** the collection's top folder: always created, even without JSONL files */
  is_root?: boolean;
  include: boolean;
  files: CollectionFilePlan[];
  asset_fields: string[];
  manual: Record<string, string>;
  mapping: Partial<MappingSpec> | null;
  slug: string | null;
  description: string;
}
export interface CollectionPlan {
  name: string;
  slug: string | null;
  datasets: CollectionDatasetPlan[];
  resolver: ResolverSettings;
  include_unreferenced: boolean;
}
export type MatchStatus =
  | "manual_match"
  | "exact_match"
  | "normalized_match"
  | "prefix_match"
  | "suffix_match"
  | "filename_match"
  | "ambiguous"
  | "not_found"
  | "external_url"
  | "inline";
export interface RefResolution {
  field: string;
  reference: string;
  status: MatchStatus;
  method: string;
  path: string | null;
  candidates: string[];
  hint: string | null;
}
export interface RefIssue extends RefResolution {
  file: string;
  line: number;
}
export interface DatasetCheck {
  key: string;
  records: number;
  references: number;
  unique_references: number;
  by_status: Partial<Record<MatchStatus, number>>;
  rows_with_problems: number;
  unreadable: number;
  files: Record<string, number>;
  splits: Record<string, number>;
  issues: RefIssue[];
  preview: { file: string; line: number; split: string; refs: RefResolution[] }[];
  prefix_rules: { source: string; target: string; support?: number; votes?: number }[];
}
export interface FolderSummary {
  dir: string;
  role: string;
  files: number;
  bytes: number;
  referenced: number;
}
export interface CollectionTotals {
  files: number;
  bytes: number;
  assets: number;
  asset_bytes: number;
  referenced: number;
  unreferenced_assets: number;
  jsonl_files: number;
  by_role: Record<string, { files: number; bytes: number }>;
  stored_blobs?: number;
  duplicate_files?: number;
}
export interface DetectedDataset {
  asset_dirs: string[];
  shared_root?: boolean;
  prefix_rules: { source: string; target: string }[];
  detected_fields: { path: string; rows: number; values: number; example: string; row_share: number }[];
}
export interface CollectionInspection extends Partial<Inspection> {
  mode: "collection";
  archive: { name: string; size: number; sha256: string };
  wrapper: string | null;
  flags: string[];
  detected: Record<string, DetectedDataset>;
  datasets: Record<string, { schema: SchemaField[]; preview_rows: Inspection["preview_rows"]; notes: string[]; total_rows: number; suggested_mapping?: MappingSpec }>;
  checks: Record<string, DatasetCheck>;
  folders: FolderSummary[];
  totals: CollectionTotals;
  index_stats: Record<string, unknown>;
}
export interface CollectionReport extends ImportReport {
  mode: "collection";
  collection: string;
  totals: CollectionTotals;
  datasets: {
    key: string;
    name: string;
    dataset_id: UUID | null;
    version_id: UUID;
    rows_read?: number;
    rows_written?: number;
    invalid_records?: number;
    splits?: Record<string, number>;
    references?: { total: number; unique: number; by_status: Partial<Record<MatchStatus, number>> };
  }[];
  dataset_reports: Record<string, ImportReport>;
  checks: Record<string, Pick<DatasetCheck, "records" | "references" | "unique_references" | "by_status" | "rows_with_problems">>;
  folders: FolderSummary[];
}
export const isCollectionInspection = (i: Partial<Inspection> | undefined): i is CollectionInspection =>
  (i as { mode?: string } | undefined)?.mode === "collection";

export interface CollectionVersion {
  version: number;
  status: DatasetVersionStatus;
  num_samples: number;
  splits: Record<string, number>;
  subsets: Record<string, SubsetInfo>;
}
export interface Collection {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  created_at: string;
  import_id: UUID | null;
  source: Record<string, unknown>;
  summary: { totals?: CollectionTotals; flags?: string[] };
  root_path: string | null;
  manifest_uri: string | null;
  datasets: CollectionDataset[];
  deleted_at?: string | null;
}
export interface CollectionDataset {
  id: UUID;
  slug: string;
  name: string;
  task_type: string;
  modality: string;
  root: string | null;
  key: string | null;
  parent_id: UUID | null;
  is_root: boolean;
  /** JSONL files this dataset owns (its own folder only), by original file name */
  files: { name: string; path: string; split: string | null; records: number | null }[];
  versions: CollectionVersion[];
}
export interface TreeFolder {
  path: string;
  name: string;
  files: number;
  bytes: number;
  data_files: number;
  dataset: { id: UUID; slug: string; name: string; is_root: boolean } | null;
}
export interface TreeFile {
  path: string;
  name: string;
  role: string;
  size: number;
  kind: string | null;
  mime: string | null;
  sha256: string | null;
  asset_id: UUID | null;
  ref_count: number;
  dataset_id: UUID | null;
}
export interface CollectionTree extends Page<TreeFile> {
  dir: string;
  root: string;
  folders: TreeFolder[];
  here: TreeFolder["dataset"];
}
/** The uploaded ZIP during review, straight from the import's file index. */
export interface ArchiveTreeFile {
  path: string;
  dir: string;
  name: string;
  role: string;
  note: string | null;
  size: number;
  kind: string | null;
  mime: string | null;
  ref_count: number;
  split: string | null;
}
export interface ArchiveTree extends Page<ArchiveTreeFile> {
  dir: string;
  root: string;
  folders: { dir: string; name: string; files: number; bytes: number; referenced: number; data: number }[];
  totals: { files: number; bytes: number; referenced: number; data: number };
}
export interface DatasetFileRow {
  id: UUID;
  path: string;
  rel_path: string;
  dir: string;
  name: string;
  role: string;
  note: string | null;
  size: number;
  sha256: string | null;
  kind: string | null;
  mime: string | null;
  asset_id: UUID | null;
  ref_count: number;
}
export interface FilesPage extends Page<DatasetFileRow> {
  dir: string;
  folders: { dir: string; name: string; files: number; bytes: number; referenced: number }[];
  totals: Record<string, number>;
}
export interface AssetReferenceRow {
  id: UUID;
  reference: string;
  record_dir: string;
  status: MatchStatus;
  method: string;
  path: string | null;
  sha256: string | null;
  asset_id: UUID | null;
  candidates: string[];
  hint: string | null;
  occurrences: number;
}
export interface ReferencesPage extends Page<AssetReferenceRow> {
  by_status: Partial<Record<MatchStatus, number>>;
}

// ---- provider integrations ("Add model") ----------------------------------------------------------
export type ProviderId =
  | "gemini"
  | "vertex_ai"
  | "bedrock"
  | "openai"
  | "anthropic"
  | "azure_openai"
  | "openrouter"
  | "deepseek"
  | "zai"
  | "tencent"
  | "minimax"
  | "moonshot"
  | "nvidia"
  | "alibaba"
  | "self_hosted";

export interface ProviderField {
  key:
    | "api_key"
    | "model_id"
    | "endpoint_url"
    | "api_version"
    | "organization"
    | "client_id"
    | "client_secret"
    | "refresh_token"
    | "project_id"
    | "location"
    | "engine"
    | "gpu"
    | "gpu_count"
    | "quantization"
    | "gpu_hour_cost";
  label: string;
  kind: "text" | "secret" | "url" | "select" | "textarea" | "choice" | "number";
  required: boolean;
  placeholder: string;
  help: string;
  default: string | null;
  /** choices for kind "choice" */
  options: string[];
  /** fields sharing a group are shown together under it */
  group: string;
}

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  vendor: string;
  adapter: string;
  description: string;
  docs_url: string;
  key_url: string;
  lists_models: boolean;
  /** Model kinds this provider's adapter can call; chat first. */
  kinds?: ConfigKind[];
  fields: ProviderField[];
}

export interface ProviderConnection {
  provider: ProviderId;
  /** What the model makes; decides which endpoint the test calls. */
  kind?: ConfigKind;
  api_key?: string | null;
  credential_env?: string | null;
  model_id: string;
  endpoint_url?: string | null;
  api_version?: string | null;
  organization?: string | null;
  /** Vertex AI: OAuth user credentials and where to run */
  client_id?: string | null;
  client_secret?: string | null;
  refresh_token?: string | null;
  project_id?: string | null;
  location?: string | null;
  /** AWS Bedrock: access key pair (region in location) */
  access_key_id?: string | null;
  secret_access_key?: string | null;
  session_token?: string | null;
  /** Self-hosted: what the server runs on (recorded, not used to connect) */
  engine?: string | null;
  gpu?: string | null;
  gpu_count?: number | null;
  quantization?: string | null;
  gpu_hour_cost?: number | null;
}

export interface ProviderModel {
  id: string;
  label: string;
  context_window?: number | null;
  /** USD per 1M tokens, when the list or the catalogue gives them. */
  input_price?: number | null;
  output_price?: number | null;
  description?: string;
  /** Vertex: "checked" when the catalogue was closed and known ids were tried one by one. */
  source?: "catalogue" | "checked" | "directory";
  global_only?: boolean;
}

export interface ConnectionTest {
  ok: boolean;
  /** Set for kinds other than chat; reply then describes the output. */
  kind?: ConfigKind;
  latency_ms: number;
  model_version?: string | null;
  reply?: string;
  finish_reason?: string;
  input_tokens?: number | null;
  output_tokens?: number | null;
  code?: string;
  message?: string;
  status_code?: number | null;
  /** Self-hosted: the engine and version the server reported */
  server?: { engine: string | null; version: string | null; healthy: boolean | null };
}

/** Saving a model: ``model_id`` is its identifier, the provider's full model id. */
export interface IntegrationCreate extends ProviderConnection {
  display_name: string;
  family?: string | null;
  description?: string;
  context_window?: number | null;
  input_price_per_mtok?: number | null;
  output_price_per_mtok?: number | null;
}

// ---- model catalogue (models.dev + LiteLLM, synced daily) -------------------------------------
export type CatalogKind = "chat" | "embedding" | "image" | "video" | "speech" | "transcription" | "rerank" | "other";

export interface CatalogModel {
  provider: string;
  provider_name: string;
  model_id: string;
  name: string;
  family: string | null;
  kind: CatalogKind;
  /** The model's maker (models.dev), and its canonical id across providers, e.g. "anthropic/claude-opus-5-6". */
  lab: string | null;
  lab_name: string | null;
  canonical_id: string | null;
  knowledge: string | null;
  input_modalities: string[];
  output_modalities: string[];
  released: string | null;
  context_window: number | null;
  max_output: number | null;
  /** USD per 1M tokens (or per image/second, per the key name). */
  prices: Record<string, number>;
  regions: string[];
  region_groups: string[];
  features: Record<string, boolean>;
  deprecated: boolean;
  deprecation_date: string | null;
  sources: string[];
  first_seen_at: string;
  /** The Add model provider that can connect to it, if any. */
  addable_as: ProviderId | null;
}

/** Capability flags from models.dev; a missing key means not published. */
export type CatalogFeature = "reasoning" | "tool_call" | "structured_output" | "temperature" | "open_weights";

/** One model across every provider that lists it (the by-model view). Prices are the lowest offered. */
export interface CatalogGroup {
  canonical_id: string;
  name: string;
  kind: CatalogKind;
  lab: string | null;
  lab_name: string | null;
  providers: number;
  released: string | null;
  context_window: number | null;
  max_output: number | null;
  prices: Record<string, number>;
  features: Partial<Record<CatalogFeature, boolean>>;
  deprecated: boolean;
}

export interface CatalogLab {
  id: string;
  name: string;
  models: number;
}

export interface CatalogStatus {
  status?: "running" | "ok" | "failed";
  last_sync_at?: string;
  last_attempt_at?: string;
  requested_at?: string;
  error?: string | null;
  models?: number;
  providers?: number;
}

export interface CatalogPage<T = CatalogModel> {
  total: number;
  items: T[];
  kinds: Partial<Record<CatalogKind, number>>;
  status: CatalogStatus;
}

export interface CatalogProvider {
  id: string;
  name: string;
  models: number;
  doc_url: string | null;
  has_logo: boolean;
  logo_mono: boolean;
  addable_as: ProviderId | null;
}

export interface CatalogQuery {
  q?: string;
  tab?: "all" | "new" | "deprecated";
  kind?: string[];
  provider?: string[];
  lab?: string[];
  features?: string[];
  inputs?: string[];
  region?: string[];
  sort?: string;
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

// ---- external benchmark scores (results published by others) ---------------------------------
export type Provenance = "lab" | "benchmark" | "independent" | "third_party" | "upstream";
export type MatchState = "none" | "auto" | "manual" | "ignored";
export type SyncStatus = "queued" | "running" | "succeeded" | "failed";

export interface ExternalLab {
  key: string;
  name: string;
  logo: string | null;
  homepage: string | null;
}

export interface ExternalSourceBrief {
  slug: string;
  name: string;
  logo: string | null;
  homepage: string | null;
}

export interface ExternalSource extends ExternalSourceBrief {
  id: UUID;
  connector: string;
  description: string;
  license: string | null;
  citation: string;
  runner: string | null;
  default_provenance: Provenance;
  credential_ref: string | null;
  credential_configured: boolean;
  credential_url: string | null;
  needs_key: boolean;
  /** "stored": entered here, encrypted; "env": from the environment variable */
  key_source: "stored" | "env" | null;
  key_hint: string | null;
  enabled: boolean;
  schedule_hours: number | null;
  origin: string;
  last_sync_at: string | null;
  last_status: SyncStatus | null;
  last_error: string | null;
  last_stats: Record<string, number>;
  scores: number;
  models: number;
  linked_models: number;
  next_sync_at: string | null;
}

export interface ExternalSyncRun {
  id: UUID;
  status: SyncStatus;
  trigger: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  stats: Record<string, number>;
  error: string | null;
}

export interface ExternalCategory {
  key: string;
  label: string;
  description: string;
}

export interface ExternalBenchmark {
  id: UUID;
  key: string;
  name: string;
  category: string | null;
  unit: string;
  lower_is_better: boolean;
  description: string;
  url: string | null;
  ranking_weight: number | null;
  aliases: string[];
  origin: string;
  edited: boolean;
  scores: number;
}

export interface ExternalBenchmarkPatch {
  name?: string;
  category?: string;
  clear_category?: boolean;
  unit?: string;
  lower_is_better?: boolean;
  url?: string;
  ranking_weight?: number;
  clear_ranking_weight?: boolean;
}

export interface OurModelBrief {
  slug: string;
  display_name: string;
  provider: string;
}

export interface ExternalModel {
  id: UUID;
  source: ExternalSourceBrief;
  key: string;
  name: string;
  lab: string | null;
  match: MatchState;
  model: OurModelBrief | null;
  suggestion: OurModelBrief | null;
  scores: number;
}

export interface LedgerRow {
  id: UUID;
  benchmark: ExternalBenchmark;
  value: number;
  stderr: number | null;
  setting: string;
  provenance: Provenance;
  runner: string | null;
  runner_lab: ExternalLab | null;
  source: ExternalSourceBrief;
  source_url: string | null;
  source_label: string | null;
  notes: string;
  as_of: string | null;
  external_name: string;
  best: { value: number; model_name: string; model_slug: string | null; source: string } | null;
  gap: number | null;
  counts: boolean;
  weight: number | null;
  editable: boolean;
}

export interface LedgerGroup {
  key: string;
  label: string;
  description: string;
  rows: LedgerRow[];
}

export interface Ledger {
  model: OurModelBrief;
  lab: ExternalLab | null;
  results: number;
  benchmarks: number;
  sources: ExternalSource[];
  last_synced_at: string | null;
  groups: LedgerGroup[];
  lab_reported: LedgerRow[];
  pending_suggestions: number;
}

export interface ManualScoreIn {
  model_slug: string;
  benchmark_key?: string;
  benchmark_name?: string;
  category?: string;
  unit?: string;
  lower_is_better?: boolean;
  value: number;
  setting?: string;
  provenance?: Provenance;
  /** the lab or team that published the number */
  runner: string;
  source_url: string;
  source_label?: string;
  as_of?: string;
  notes?: string;
}

// ---- GPU machines ----

export type CheckStepStatus = "pass" | "warn" | "fail" | "skip";

export interface CheckStep {
  id: string;
  label: string;
  severity: "required" | "warning" | "info";
  status: CheckStepStatus;
  summary: string;
  fix: string;
  data: Record<string, unknown>;
}

export interface MachineCheck {
  id: UUID;
  machine_id: UUID;
  status: "queued" | "running" | "completed" | "failed";
  result: "ready" | "warning" | "unusable" | null;
  steps: CheckStep[];
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface AcceleratorDevice {
  index: number;
  name: string;
  uuid?: string;
  memory_total?: number | null;
  memory_used?: number | null;
  memory_free?: number | null;
  driver?: string;
  compute_capability?: number | null;
  arch?: string | null;
  utilization?: number | null;
  features: string[];
}

export interface AcceleratorFamily {
  id: string;
  label: string;
  fallback: boolean;
  devices: AcceleratorDevice[];
}

export interface VllmInstall {
  method: "docker" | "python";
  version: string;
  tag?: string;
  image?: string;
  python?: string;
  size?: string | null;
}

export interface VllmServer {
  kind: "docker" | "process";
  id: string;
  image?: string;
  command?: string;
  ports: string;
  name?: string;
}

export interface InstallMethodFact {
  id: string;
  label: string;
  available: boolean;
  missing: string[];
}

export interface MachineFacts {
  accelerators?: AcceleratorFamily[];
  runtimes?: { accelerator: string; label: string; version: string | null; ok: boolean; text: string }[];
  device_count?: number;
  memory_per_device?: number | null;
  accelerator_memory_total?: number | null;
  accelerator_memory_free?: number | null;
  os?: string;
  kernel?: string;
  cpu_model?: string | null;
  cpu_threads?: number | null;
  memory_total?: number;
  memory_free?: number;
  disk_total?: number;
  disk_free?: number;
  disk_mount?: string;
  python?: string | null;
  uv?: string | null;
  version?: string;
  vllm_installs?: VllmInstall[];
  servers?: VllmServer[];
  install_methods?: InstallMethodFact[];
  recommended_install?: string | null;
}

export type MachineStatus = "new" | "checking" | "ready" | "warning" | "unusable" | "unreachable";

export interface GpuMachine {
  id: UUID;
  name: string;
  host: string;
  port: number;
  username: string;
  auth_method: "key" | "password";
  credential_hint: string | null;
  key_fingerprint: string | null;
  host_key_fingerprint: string;
  workspace: string;
  status: MachineStatus;
  facts: MachineFacts;
  last_checked_at: string | null;
  created_at: string;
  latest_check: MachineCheck | null;
}

export interface HostKey {
  public_key: string;
  fingerprint: string;
  algorithm: string;
}

export interface MachineCreate {
  name: string;
  host: string;
  port: number;
  username: string;
  auth_method: "key" | "password";
  private_key?: string;
  passphrase?: string;
  password?: string;
  host_key: string;
  workspace?: string;
}

export interface GpuSettings {
  ssh_port: number;
  username: string;
  workspace: string;
  auth_methods: ("key" | "password")[];
  accelerators: { id: string; label: string; fallback: boolean; vendor: string }[];
  install_methods: { id: string; label: string; requires: string[] }[];
  checks: { id: string; label: string; section: "machine" | "serving" }[];
  cpu_vendors: Record<string, string>;
}

export type InstallStatus = "queued" | "running" | "completed" | "failed" | "cancelling" | "cancelled" | "removed";

export interface VllmInstallJob {
  id: UUID;
  machine_id: UUID;
  method: "docker" | "python";
  accelerator: string;
  version: string;
  target: string;
  status: InstallStatus;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface VllmInstallDetail extends VllmInstallJob {
  log: string;
}

export interface InstallMethodOption {
  id: "docker" | "python";
  label: string;
  available: boolean;
  missing: string[];
  recommended: boolean;
  target: string | null;
  versions: { version: string; tag: string; published: string | null }[];
  versions_error: string | null;
}

export interface InstallOptions {
  accelerator: { id: string; label: string };
  methods: InstallMethodOption[];
}

export type ModelFileStatus = "queued" | "downloading" | "verifying" | "ready" | "failed" | "cancelling" | "cancelled" | "removed";

export interface MachineModel {
  id: UUID;
  machine_id: UUID;
  source: "huggingface" | "path";
  repo_id: string | null;
  revision: string | null;
  commit_sha: string | null;
  path: string;
  status: ModelFileStatus;
  total_bytes: number | null;
  done_bytes: number | null;
  info: {
    architectures?: string[];
    weight_format?: string;
    license?: string | null;
    gated?: boolean | string;
    parameters?: number | null;
    pipeline_tag?: string | null;
  };
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface MachineModelDetail extends MachineModel {
  files: { name: string; size: number; sha256?: string | null }[];
  config: Record<string, unknown> | null;
  log: string;
}

export interface HubSearchResult {
  repo_id: string;
  downloads: number | null;
  pipeline_tag: string | null;
}

export interface HubLookup {
  repo_id: string;
  revision: string;
  sha: string;
  gated: boolean | string;
  access: boolean;
  private: boolean;
  license: string | null;
  pipeline_tag: string | null;
  architectures: string[];
  parameters: number | null;
  files: { name: string; size: number; sha256: string | null }[];
  total_bytes: number;
  weight_format: string;
  warnings: string[];
  path: string;
  disk_free: number | null;
  fits_disk: boolean;
  already: string | null;
  last_modified: string | null;
}

export interface FoundModelFolder {
  path: string;
  size: number | null;
  weight_files: number;
  architecture: string | null;
  repo_id: string | null;
  commit: string | null;
  by_evalix: boolean;
  added: string | null;
}

export interface HfTokenStatus {
  source: "saved" | "environment" | null;
  hint: string | null;
  user?: string;
}

/** The run page's fields, saved with a benchmark so the page can be refilled exactly. */
export type BenchmarkForm = Record<string, unknown>;

export interface BenchmarkSave {
  name: string;
  description?: string;
  dataset_slug: string;
  dataset_version?: number | null;
  prompt_version_id: UUID;
  protocol: Partial<BenchmarkProtocol>;
  targets: { deployment_id: UUID; inference_config_id: UUID }[];
  form?: BenchmarkForm;
}

/** One version of a saved benchmark: a ready-to-run experiment setup. */
export interface SavedBenchmark {
  id: UUID;
  benchmark_key: string;
  version: number;
  name: string;
  description: string;
  dataset_id: UUID;
  spec: Omit<ExperimentCreate, "name" | "start"> & { dataset_version: number };
  form: BenchmarkForm;
  created_at: string;
  updated_at: string;
  benchmark_uid: UUID | null;
  first_created_at: string | null;
  versions: number;
  experiments: number;
  all_experiments: number;
  dataset_name: string | null;
  dataset_deleted: boolean;
  newer_dataset_version: number | null;
  models: string[];
  prompt: string | null;
  last_experiment: { id: UUID; status: ExperimentStatus; created_at: string } | null;
}

export interface SavedBenchmarkDetail {
  latest: SavedBenchmark;
  versions: SavedBenchmark[];
  experiments: {
    id: UUID;
    name: string;
    status: ExperimentStatus;
    version: number;
    runs: number;
    created_at: string;
    finished_at: string | null;
  }[];
}

/** One model run, listed as a row on the Experiments page. */
export interface RunRow {
  id: UUID;
  status: RunStatus;
  experiment_id: UUID;
  experiment_name: string;
  benchmark_id: UUID | null;
  benchmark_key: string | null;
  benchmark_name: string | null;
  benchmark_version: number | null;
  model: string;
  model_slug: string;
  deployment: string;
  adapter: string;
  config_key: string;
  config_name: string;
  config_version: number;
  dataset_id: UUID;
  dataset_slug: string;
  dataset_name: string;
  dataset_version: number;
  prompt_slug: string;
  prompt_version: number;
  total: number;
  done: number;
  failed: number;
  score: number | null;
  paused_reason: string | null;
  created_at: string;
  finished_at: string | null;
}

/** A config offered for one deployment; ``errors`` says why it can't run there (empty = fits). */
export interface ConfigFit {
  config: InferenceConfig;
  errors: string[];
}
export interface DeploymentConfigs {
  deployment_id: UUID;
  configs: ConfigFit[];
}

// ---- LLM-as-judge evaluators ------------------------------------------------------------------
/** Judges score on a scale; older versions may still be pass/fail or carry a pass mark. */
export type ScoreVerdict = { type: "score"; min: number; max: number; pass_at?: number };
export type JudgeVerdict = { type: "pass_fail" } | ScoreVerdict;
export interface JudgeVersion {
  id: UUID;
  version: number;
  system_prompt: string | null;
  user_template: string;
  verdict: JudgeVerdict;
  deployment_id: UUID | null;
  inference_config_id: UUID | null;
  send_images: boolean;
  variables: string[];
  notes: string;
  checksum: string;
  created_at: string;
}
export interface Judge {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  task_type: string | null;
  created_at: string;
  updated_at: string | null;
  deleted_at?: string | null;
  versions: JudgeVersion[];
}
export interface JudgeText {
  system_prompt: string | null;
  user_template: string;
  verdict: JudgeVerdict;
  deployment_id: UUID | null;
  inference_config_id: UUID | null;
  send_images: boolean;
  notes: string;
}
export interface JudgeDetails {
  name: string;
  description: string;
  task_type: string | null;
}
export interface JudgeRenderOut {
  variables: string[];
  error: string | null;
  messages: { role: string; content: string }[];
}
export interface JudgeEstimate {
  evaluator: string;
  version: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
  judge_model: string;
}
export interface JudgeTrialRow {
  sample_id: UUID;
  external_id: string;
  output: string | null;
  expected: string | null;
  correct: boolean | null;
  verdict: unknown;
  reasoning: string | null;
  fields: Record<string, boolean> | null;
  error: string | null;
  reply: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
}
export interface JudgeTrial {
  evaluator: string;
  version: string;
  rows: JudgeTrialRow[];
}

// ---- cost calculator ---------------------------------------------------------------------------
export interface CostUsage {
  input_tokens: number;
  output_tokens: number;
}

/** Prompt caching: a prefix of every prompt is written once, then read until it expires. */
export interface CostCaching {
  /** USD per 1M tokens. */
  read_price: number;
  /** Empty: a write costs the normal input price. */
  write_price?: number | null;
  /** 0–1: share of each prompt that is cached. */
  prefix_share: number;
  /** Empty: the write overhead is ignored. */
  ttl_minutes?: number | null;
  /** A hit resets the TTL; off means the cache is rewritten every TTL. */
  refresh_on_hit?: boolean;
}

export interface CostEstimateRequest {
  /** USD per 1M tokens. */
  input_price: number;
  output_price: number;
  average: CostUsage;
  maximum?: CostUsage | null;
  requests: number;
  /** How long the requests are spread over. */
  duration_minutes?: number | null;
  caching?: CostCaching | null;
  provider?: string | null;
  model_id?: string | null;
}

export interface CostBreakdown extends CostUsage {
  cached_prefix_tokens: number;
  cache_writes: number;
  cache_hits: number;
  /** The part of every prompt that is never cached. */
  input_cost: number;
  cache_read_cost: number;
  cache_write_cost: number;
  output_cost: number;
  /** Negative when cache writes cost more than reads save. */
  cache_savings: number;
  per_request: number;
  total: number;
  total_tokens: number;
  per_hour: number | null;
  per_day: number | null;
  per_month: number | null;
  per_year: number | null;
}

export interface CostEstimate {
  estimate: CostBreakdown;
  worst_case: CostBreakdown | null;
  requests: number;
  duration_minutes: number | null;
  input_price: number;
  output_price: number;
  caching: CostCaching | null;
  provider: string | null;
  model_id: string | null;
}

/** Caching shared by every model in a comparison; each model brings its own cache prices. */
export type CostCacheSettings = Pick<CostCaching, "prefix_share" | "ttl_minutes" | "refresh_on_hit">;

export interface CostModelPrices {
  key: string;
  name?: string | null;
  provider?: string | null;
  model_id?: string | null;
  input_price: number;
  output_price: number;
  cache_read_price?: number | null;
  cache_write_price?: number | null;
}

export interface CostCompareRequest {
  models: CostModelPrices[];
  average: CostUsage;
  maximum?: CostUsage | null;
  requests: number;
  duration_minutes?: number | null;
  caching?: CostCacheSettings | null;
}

export interface CostCompareRow {
  key: string;
  name: string | null;
  provider: string | null;
  model_id: string | null;
  input_price: number;
  output_price: number;
  cache_read_price: number | null;
  cache_write_price: number | null;
  /** False when caching is on but the model has no cache read price. */
  cached: boolean;
  estimate: CostBreakdown;
  worst_case: CostBreakdown | null;
}

export interface CostCompare {
  /** Cheapest estimate first. */
  rows: CostCompareRow[];
  cheapest: string;
  requests: number;
  duration_minutes: number | null;
}

/** A hand-written sample inference config for one model. */
export interface ConfigSample {
  file: string;
  id: string;
  model: string;
  name: string;
  yaml: string;
}
