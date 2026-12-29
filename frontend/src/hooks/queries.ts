/** React Query hooks — the only place components touch the API layer. */

import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  judgesApi,
  collectionsApi,
  configsApi,
  datasetsApi,
  evaluationApi,
  externalApi,
  importsApi,
  benchmarksApi,
  experimentsApi,
  leaderboardApi,
  promptsApi,
  registryApi,
  runsApi,
} from "@/lib/api/endpoints";
import type { FilesQuery } from "@/lib/api/endpoints";
import type { ExperimentCreate, ExternalBenchmarkPatch, ManualScoreIn, ExperimentStatus, RunStatus, ScoreBand,
  ScoreOutcome, UUID } from "@/lib/api/types";

export const queryKeys = {
  overview: ["overview"] as const,
  boards: ["boards"] as const,
  savedBenchmarks: ["saved-benchmarks"] as const,
  savedBenchmark: (key: string, v?: number) => ["saved-benchmarks", key, v ?? null] as const,
  runs: ["runs"] as const,
  leaderboard: (slug: string, all: boolean) => ["leaderboard", slug, all] as const,
  modelScores: (slug: string) => ["model-scores", slug] as const,
  datasets: ["datasets"] as const,
  dataset: (slug: string) => ["datasets", slug] as const,
  loaders: ["loaders"] as const,
  samples: (slug: string, v: number, q: object) => ["samples", slug, v, q] as const,
  collections: ["collections"] as const,
  collection: (slug: string) => ["collections", slug] as const,
  collectionTree: (slug: string, q: object) => ["collections", slug, "tree", q] as const,
  archiveTree: (id: string, q: object, stamp: string) => ["imports", id, "archive-tree", q, stamp] as const,
  files: (slug: string, q: object) => ["datasets", slug, "files", q] as const,
  references: (slug: string, v: number, q: object) => ["datasets", slug, "references", v, q] as const,
  imports: (q: object = {}) => ["imports", q] as const,
  importItem: (id: UUID) => ["imports", "detail", id] as const,
  importOptions: ["imports", "options"] as const,
  hfSearch: (q: string) => ["hf", "search", q] as const,
  hfDescribe: (repo: string) => ["hf", "describe", repo] as const,
  prompts: ["prompts"] as const,
  prompt: (slug: string) => ["prompts", "detail", slug] as const,
  judges: ["judges"] as const,
  judge: (slug: string) => ["judges", "detail", slug] as const,
  models: ["models"] as const,
  providers: ["providers"] as const,
  model: (slug: string) => ["models", slug] as const,
  configs: (q: object = {}) => ["inference-configs", q] as const,
  configFits: ["inference-configs", "compatibility"] as const,
  config: (key: string) => ["inference-configs", "detail", key] as const,
  evaluators: ["evaluators"] as const,
  experiments: ["experiments"] as const,
  experiment: (id: UUID) => ["experiments", id] as const,
  progress: (id: UUID) => ["experiments", id, "progress"] as const,
  run: (id: UUID) => ["runs", id] as const,
  runSamples: (id: UUID, q: object) => ["runs", id, "samples", q] as const,
  runSample: (id: UUID, jobId: UUID) => ["runs", id, "samples", jobId] as const,
};

const ACTIVE_EXPERIMENT: ExperimentStatus[] = ["running"];
const ACTIVE_RUN: RunStatus[] = ["pending", "running", "evaluating"];

export const useOverview = () => useQuery({ queryKey: queryKeys.overview, queryFn: leaderboardApi.overview });
export const useBoards = () => useQuery({ queryKey: queryKeys.boards, queryFn: leaderboardApi.boards });
export const useSavedBenchmarks = () =>
  useQuery({ queryKey: queryKeys.savedBenchmarks, queryFn: benchmarksApi.list });
export const useSavedBenchmark = (key: string, v?: number) =>
  useQuery({ queryKey: queryKeys.savedBenchmark(key, v), queryFn: () => benchmarksApi.get(key, v), enabled: !!key });
/** Model runs as rows; refreshes while any is still going. */
export const useRuns = () =>
  useQuery({
    queryKey: queryKeys.runs,
    queryFn: runsApi.list,
    refetchInterval: (q) =>
      q.state.data?.some((r) => ["pending", "running", "evaluating"].includes(r.status)) ? 5000 : false,
  });
export const useLeaderboard = (slug: string | undefined, allRuns = false) =>
  useQuery({
    queryKey: queryKeys.leaderboard(slug ?? "", allRuns),
    queryFn: () => leaderboardApi.leaderboard(slug!, allRuns),
    enabled: !!slug,
  });
/** Several leaderboards at once; each row is tagged with its benchmark. */
export const useLeaderboards = (slugs: string[], allRuns = false) =>
  useQueries({
    queries: slugs.map((slug) => ({
      queryKey: queryKeys.leaderboard(slug, allRuns),
      queryFn: () => leaderboardApi.leaderboard(slug, allRuns),
    })),
    combine: (results) => ({
      isLoading: results.some((r) => r.isLoading),
      isFetching: results.some((r) => r.isFetching),
      refetch: () => Promise.all(results.map((r) => r.refetch())),
      error: results.find((r) => r.error)?.error ?? null,
      rows: results.flatMap((r) =>
        (r.data?.rows ?? []).map((row) => ({ ...row, benchmark: { slug: r.data!.benchmark.slug, name: r.data!.benchmark.name } })),
      ),
    }),
  });
export const useModelScores = (slug: string) =>
  useQuery({ queryKey: queryKeys.modelScores(slug), queryFn: () => leaderboardApi.modelScores(slug) });

export const useDatasets = () =>
  useQuery({
    queryKey: queryKeys.datasets,
    queryFn: datasetsApi.list,
    refetchInterval: (q) => (q.state.data?.some((d) => d.versions.some((v) => v.status === "importing")) ? 2000 : false),
  });
export const useCollectionTree = (
  slug: string,
  q: { dir?: string; q?: string; role?: string; limit?: number; offset?: number },
) =>
  useQuery({
    queryKey: queryKeys.collectionTree(slug, q),
    queryFn: () => collectionsApi.tree(slug, q),
    placeholderData: keepPreviousData,
  });
/** ``stamp`` (the import's updated_at) refreshes the listing after the plan is saved. */
export const useArchiveTree = (
  id: string,
  q: { dir?: string; q?: string; role?: string; limit?: number; offset?: number },
  stamp: string,
) =>
  useQuery({
    queryKey: queryKeys.archiveTree(id, q, stamp),
    queryFn: () => importsApi.archiveTree(id, q),
    placeholderData: keepPreviousData,
  });
export const useCollections = () => useQuery({ queryKey: queryKeys.collections, queryFn: collectionsApi.list });
export const useCollection = (slug: string | null | undefined) =>
  useQuery({ queryKey: queryKeys.collection(slug ?? ""), queryFn: () => collectionsApi.get(slug!), enabled: !!slug });
export const useDatasetFiles = (slug: string, q: FilesQuery, enabled = true) =>
  useQuery({
    queryKey: queryKeys.files(slug, q),
    queryFn: () => datasetsApi.files(slug, q),
    enabled,
    placeholderData: keepPreviousData,
  });
export const useDatasetReferences = (slug: string, version: number | undefined, q: { status?: string; q?: string; limit?: number; offset?: number }) =>
  useQuery({
    queryKey: queryKeys.references(slug, version ?? 0, q),
    queryFn: () => datasetsApi.references(slug, version!, q),
    enabled: version !== undefined,
    placeholderData: keepPreviousData,
  });
export const useLoaders = () => useQuery({ queryKey: queryKeys.loaders, queryFn: datasetsApi.loaders });
export const useDatasetSamples = (
  slug: string,
  version: number | undefined,
  q: { split?: string; subset?: string; q?: string; limit?: number; offset?: number },
) =>
  useQuery({
    queryKey: queryKeys.samples(slug, version ?? 0, q),
    queryFn: () => datasetsApi.samples(slug, version!, q),
    enabled: version !== undefined,
    placeholderData: keepPreviousData,
  });
export function useImportDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (loader: string) => datasetsApi.import(loader),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.datasets }),
  });
}

export const useDataset = (slug: string) =>
  useQuery({ queryKey: queryKeys.dataset(slug), queryFn: () => datasetsApi.get(slug) });

// ---- dataset imports ----------------------------------------------------------------------------
const ACTIVE_IMPORT = ["inspecting", "queued", "processing"];
export const useImportOptions = () =>
  useQuery({ queryKey: queryKeys.importOptions, queryFn: importsApi.options, staleTime: Infinity });
export const useImports = (q: { q?: string; status?: string; limit?: number; offset?: number } = {}) =>
  useQuery({
    queryKey: queryKeys.imports(q),
    queryFn: () => importsApi.list(q),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.items.some((i) => ACTIVE_IMPORT.includes(i.status)) ? 2000 : false),
  });
export const useImport = (id: UUID | undefined) =>
  useQuery({
    queryKey: queryKeys.importItem(id ?? ""),
    queryFn: () => importsApi.get(id!),
    enabled: !!id,
    refetchInterval: (query) => (query.state.data && ACTIVE_IMPORT.includes(query.state.data.status) ? 1000 : false),
  });
export const useHfSearch = (q: string) =>
  useQuery({
    queryKey: queryKeys.hfSearch(q),
    queryFn: () => importsApi.hfSearch(q),
    enabled: q.trim().length >= 2,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
export const useHfDescribe = (repo: string | null) =>
  useQuery({ queryKey: queryKeys.hfDescribe(repo ?? ""), queryFn: () => importsApi.hfDescribe(repo!), enabled: !!repo, staleTime: 300_000 });

export const usePrompts = () => useQuery({ queryKey: queryKeys.prompts, queryFn: () => promptsApi.list() });
export const usePrompt = (slug: string | undefined) =>
  useQuery({ queryKey: queryKeys.prompt(slug ?? ""), queryFn: () => promptsApi.get(slug!), enabled: !!slug });
export const useModels = () => useQuery({ queryKey: queryKeys.models, queryFn: registryApi.models });
export const useProviders = () =>
  useQuery({ queryKey: queryKeys.providers, queryFn: registryApi.providers, staleTime: Infinity });
export const useModel = (slug: string) =>
  useQuery({ queryKey: queryKeys.model(slug), queryFn: () => registryApi.model(slug) });
export const useInferenceConfigs = (q: { model?: string; provider?: string } = {}) =>
  useQuery({ queryKey: queryKeys.configs(q), queryFn: () => configsApi.list(q) });
/** Per deployment: the configs it can use, each checked against the model and adapter. */
export const useConfigFits = () => useQuery({ queryKey: queryKeys.configFits, queryFn: configsApi.compatibility });
export const useInferenceConfig = (key: string | null) =>
  useQuery({ queryKey: queryKeys.config(key ?? ""), queryFn: () => configsApi.get(key!), enabled: !!key });
export const useValidateConfig = () => useMutation({ mutationFn: (yaml: string) => configsApi.validate(yaml) });
export function useCreateConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (yaml: string) => configsApi.create(yaml),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["inference-configs"] }),
  });
}
export const useJudges = () => useQuery({ queryKey: queryKeys.judges, queryFn: judgesApi.list });
export const useJudge = (slug: string | undefined) =>
  useQuery({ queryKey: queryKeys.judge(slug ?? ""), queryFn: () => judgesApi.get(slug!), enabled: !!slug });
export const useEvaluators = () => useQuery({ queryKey: queryKeys.evaluators, queryFn: evaluationApi.evaluators });

export const useExperiments = () =>
  useQuery({
    queryKey: queryKeys.experiments,
    queryFn: experimentsApi.list,
    refetchInterval: (q) => (q.state.data?.some((e) => ACTIVE_EXPERIMENT.includes(e.status)) ? 3000 : false),
  });
export const useExperiment = (id: UUID) =>
  useQuery({
    queryKey: queryKeys.experiment(id),
    queryFn: () => experimentsApi.get(id),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.runs.some((r) => ACTIVE_RUN.includes(r.status)) ? 2000 : false),
  });
export const useExperimentProgress = (id: UUID, live: boolean) =>
  useQuery({
    queryKey: queryKeys.progress(id),
    queryFn: () => experimentsApi.progress(id),
    enabled: !!id,
    refetchInterval: live ? 2000 : false,
  });
export function useCreateExperiment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ExperimentCreate) => experimentsApi.create(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.experiments });
      void qc.invalidateQueries({ queryKey: queryKeys.runs });
    },
  });
}
export function useExperimentAction(id: UUID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: "start" | "pause" | "resume" | "cancel") => experimentsApi.action(id, action),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.experiments }),
  });
}

export const useRun = (id: UUID) =>
  useQuery({
    queryKey: queryKeys.run(id),
    queryFn: () => runsApi.get(id),
    refetchInterval: (q) => (q.state.data && ACTIVE_RUN.includes(q.state.data.run.status) ? 3000 : false),
  });
export const useRunSamples = (
  id: UUID,
  q: { subset?: string; outcome?: ScoreOutcome | ""; band?: ScoreBand | ""; search?: string; limit?: number; offset?: number },
) =>
  useQuery({
    queryKey: queryKeys.runSamples(id, q),
    queryFn: () => runsApi.samples(id, q),
    placeholderData: keepPreviousData,
  });
export const useRunSample = (id: UUID, jobId: UUID | null) =>
  useQuery({
    queryKey: queryKeys.runSample(id, jobId ?? ""),
    queryFn: () => runsApi.sample(id, jobId!),
    enabled: !!jobId,
  });
export function useRescore(runId: UUID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (evaluator?: string) => runsApi.rescore(runId, evaluator),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["runs", runId] }),
  });
}
/** The run's evaluations, newest first; polls while one is scoring. */
export const useEvaluations = (runId: UUID) =>
  useQuery({
    queryKey: ["runs", runId, "evaluations"],
    queryFn: () => runsApi.evaluations(runId),
    refetchInterval: (q) => (q.state.data?.some((e) => e.status === "pending" || e.status === "running") ? 2500 : false),
  });

// ---- external benchmark scores ---------------------------------------------------------------
const ext = {
  all: ["external"] as const,
  ledger: (slug: string) => ["external", "ledger", slug] as const,
  sources: ["external", "sources"] as const,
  runs: (slug: string) => ["external", "runs", slug] as const,
  categories: ["external", "categories"] as const,
  benchmarks: (q: object) => ["external", "benchmarks", q] as const,
  models: (q: object) => ["external", "models", q] as const,
};

export const useLedger = (slug: string) =>
  useQuery({ queryKey: ext.ledger(slug), queryFn: () => externalApi.ledger(slug), enabled: !!slug });

/** Sources refresh while one of them is syncing. */
export const useExternalSources = () =>
  useQuery({
    queryKey: ext.sources,
    queryFn: externalApi.sources,
    refetchInterval: (q) =>
      q.state.data?.some((s) => s.last_status === "queued" || s.last_status === "running") ? 3000 : false,
  });

export const useSyncRuns = (slug: string | null) =>
  useQuery({ queryKey: ext.runs(slug ?? ""), queryFn: () => externalApi.runs(slug!), enabled: !!slug });

export const useExternalCategories = () =>
  useQuery({ queryKey: ext.categories, queryFn: externalApi.categories, staleTime: 5 * 60_000 });

export const useExternalBenchmarks = (q: { q?: string; category?: string } = {}) =>
  useQuery({ queryKey: ext.benchmarks(q), queryFn: () => externalApi.benchmarks(q), placeholderData: keepPreviousData });

export const useExternalModels = (q: { state?: string; source?: string; q?: string; limit?: number; offset?: number }) =>
  useQuery({ queryKey: ext.models(q), queryFn: () => externalApi.models(q), placeholderData: keepPreviousData });

function useExternalMutation<A>(fn: (a: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ext.all }) });
}

export const useSaveSourceKey = () =>
  useExternalMutation((a: { slug: string; apiKey: string }) => externalApi.saveKey(a.slug, a.apiKey));
export const useRemoveSourceKey = () => useExternalMutation((slug: string) => externalApi.removeKey(slug));
export const useSyncSource = () => useExternalMutation((slug: string) => externalApi.sync(slug));
export const usePatchSource = () =>
  useExternalMutation((a: { slug: string; enabled?: boolean; schedule_hours?: number; clear_schedule?: boolean }) => {
    const { slug, ...body } = a;
    return externalApi.patchSource(slug, body);
  });
export const usePatchExternalBenchmark = () =>
  useExternalMutation((a: { key: string; body: ExternalBenchmarkPatch }) => externalApi.patchBenchmark(a.key, a.body));
export const useLinkExternalModel = () =>
  useExternalMutation((a: { id: UUID; model_slug?: string | null; ignore?: boolean }) => {
    const { id, ...body } = a;
    return externalApi.link(id, body);
  });
export const useAddExternalScore = () => useExternalMutation((body: ManualScoreIn) => externalApi.addScore(body));
export const useDeleteExternalScore = () => useExternalMutation((id: UUID) => externalApi.deleteScore(id));
