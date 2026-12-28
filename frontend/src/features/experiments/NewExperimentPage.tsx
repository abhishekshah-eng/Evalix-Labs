import { useQueryClient } from "@tanstack/react-query";
import { BookmarkPlus, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { flash } from "@/components/ui/Flash";
import { InfoTip } from "@/components/ui/InfoTip";
import { Select } from "@/components/ui/Select";
import { ConfigSummary } from "@/features/configs/ConfigSummary";
import { CollectionPicker, latestReady, type Selection } from "@/features/experiments/CollectionPicker";
import { benchmarksApi, experimentsApi } from "@/lib/api/endpoints";
import {
  useCollections,
  useConfigFits,
  useCreateExperiment,
  useDatasets,
  useEvaluators,
  useInferenceConfigs,
  useModels,
  usePrompts,
  useSavedBenchmark,
  useSavedBenchmarks,
  queryKeys,
} from "@/hooks/queries";
import type { BenchmarkSave, InferenceConfig, SavedBenchmark } from "@/lib/api/types";
import { fmtInt, humanize } from "@/lib/format";

type Scope = "smoke" | "per_subject" | "full";

// Default scoring per canonical task type (mirrors backend dataset_imports.domain.TASKS).
const EVALUATOR_FOR_TASK: Record<string, string> = {
  multiple_choice: "mcq_letter",
  math: "numeric_match",
  short_answer: "exact_match",
  classification: "exact_match",
  multimodal_qa: "exact_match",
  generation: "exact_match",
  chat: "exact_match",
};

type Source = "dataset" | "collection";

export function NewExperimentPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const datasets = useDatasets();
  const prompts = usePrompts();
  const models = useModels();
  const configs = useInferenceConfigs();
  const evaluators = useEvaluators();
  const create = useCreateExperiment();
  const fits = useConfigFits();
  const qc = useQueryClient();
  const saved = useSavedBenchmarks();
  const fromKey = params.get("benchmark") ?? "";
  const fromV = Number(params.get("v")) || undefined;
  const from = useSavedBenchmark(fromKey, fromV);
  const fromB: SavedBenchmark | undefined = from.data
    ? (from.data.versions.find((b) => b.version === fromV) ?? from.data.latest)
    : undefined;
  const copying = params.get("copy") === "1";
  const [filled, setFilled] = useState<{ id: string; done: boolean } | null>(null);
  const [saving, setSaving] = useState<null | "create" | "version" | "update">(null);
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [datasetSlug, setDatasetSlug] = useState(params.get("dataset") ?? "");
  const [split, setSplit] = useState("");
  const [promptVersionId, setPromptVersionId] = useState("");
  const [scope, setScope] = useState<Scope>("per_subject");
  const [perSubject, setPerSubject] = useState(10);
  const [seed, setSeed] = useState(0);
  const [evaluator, setEvaluator] = useState("mcq_letter");
  const [targets, setTargets] = useState<Record<string, string>>({}); // deployment_id → config_id
  const [provider, setProvider] = useState("all");
  const collections = useCollections();
  const usableCollections = useMemo(
    () => (collections.data ?? []).filter((c) => c.datasets.some((d) => (latestReady(d)?.num_samples ?? 0) > 0)),
    [collections.data],
  );
  const [source, setSource] = useState<Source>(params.get("collection") ? "collection" : "dataset");
  const [collectionSlug, setCollectionSlug] = useState(params.get("collection") ?? "");
  const collection = usableCollections.find((c) => c.slug === collectionSlug) ?? usableCollections[0];
  const [selection, setSelection] = useState<Selection>({});
  const [creating, setCreating] = useState<{ done: number; total: number; error?: string } | null>(null);
  const picked = useMemo(
    () =>
      (collection?.datasets ?? [])
        .map((d) => ({ d, splits: [...(selection[d.id] ?? [])] }))
        .filter((x) => x.splits.length > 0),
    [collection, selection],
  );
  const pickedSamples = picked.reduce(
    (n, { d, splits }) => n + splits.reduce((m, sp) => m + (latestReady(d)?.splits?.[sp] ?? 0), 0),
    0,
  );

  const readyDatasets = useMemo(() => (datasets.data ?? []).filter((d) => d.versions.some((v) => v.status === "ready")), [datasets.data]);
  const dataset = readyDatasets.find((d) => d.slug === datasetSlug);
  const version = dataset?.versions.filter((v) => v.status === "ready").sort((a, b) => b.version - a.version)[0];
  const splits = useMemo(() => Object.keys(version?.splits ?? {}), [version]);
  const prompt = prompts.data?.find((p) => p.versions.some((v) => v.id === promptVersionId));
  const promptVersion = prompt?.versions.find((v) => v.id === promptVersionId);
  // Few-shot exemplars come from another split (dev for MMLU); without one the prompt runs zero-shot.
  const fewshotSplit = splits.includes("dev") && split !== "dev" ? "dev" : (splits.find((s) => s !== split && s !== "test") ?? null);
  const wantedShots = promptVersion?.default_num_shots ?? 0;
  const numShots = fewshotSplit ? wantedShots : 0;
  const matchingPrompts = useMemo(
    () => (prompts.data ?? []).filter((p) => !dataset || p.task_type === dataset.task_type),
    [prompts.data, dataset],
  );

  useEffect(() => {
    if (!dataset && readyDatasets.length) setDatasetSlug(readyDatasets[0].slug);
  }, [readyDatasets, dataset]);
  // When the dataset changes: pick its eval split, a prompt for its task type and the default evaluator.
  useEffect(() => {
    if (!dataset) return;
    setSplit((cur) => (splits.includes(cur) ? cur : splits.includes("test") ? "test" : (splits[0] ?? "test")));
    setEvaluator(EVALUATOR_FOR_TASK[dataset.task_type] ?? "exact_match");
    const own = matchingPrompts.find((p) => p.slug.startsWith(`${dataset.slug}-`));
    const generic = matchingPrompts.find((p) => p.slug.startsWith("generic-"));
    const chosen = own ?? generic ?? matchingPrompts[0] ?? prompts.data?.[0];
    setPromptVersionId(chosen?.versions[0]?.id ?? "");
  }, [dataset?.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refill the page from a saved benchmark: the dataset first, then (after the effect above has
  // picked its defaults) everything else.
  useEffect(() => {
    if (!fromB || filled?.id === fromB.id) return;
    setSource("dataset");
    setDatasetSlug(fromB.spec.dataset_slug);
    setFilled({ id: fromB.id, done: false });
  }, [fromB?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fromB || !filled || filled.id !== fromB.id || filled.done || dataset?.slug !== fromB.spec.dataset_slug) return;
    const f = fromB.form as Partial<{ scope: Scope; perSubject: number; name: string }>;
    const proto = fromB.spec.protocol;
    if (proto.split) setSplit(proto.split);
    setPromptVersionId(fromB.spec.prompt_version_id);
    if (proto.evaluator) setEvaluator(proto.evaluator);
    setSeed(proto.sample_seed ?? 0);
    setScope(f.scope ?? (proto.max_samples || proto.max_samples_per_subset ? "per_subject" : "full"));
    setPerSubject(f.perSubject ?? 10);
    setTargets(Object.fromEntries(fromB.spec.targets.map((t) => [t.deployment_id, t.inference_config_id])));
    setName(f.name ?? "");
    setFilled({ id: fromB.id, done: true });
  }, [dataset?.slug, filled]); // eslint-disable-line react-hooks/exhaustive-deps

  const numSubjects = source === "dataset" && version ? Object.keys(version.subsets).length : 0;
  const hasSubjects = numSubjects > 0;
  const testSize = source === "collection" ? pickedSamples : (version?.splits?.[split] ?? 0);
  const smokeSize = hasSubjects ? numSubjects * 2 : 10;
  const samplesPerRun =
    scope === "full" ? testSize : scope === "smoke" ? Math.min(smokeSize, testSize) : Math.min(hasSubjects ? numSubjects * perSubject : perSubject, testSize);

  const deployments = useMemo(
    () => (models.data ?? []).flatMap((m) => m.deployments.filter((d) => d.is_active).map((d) => ({ model: m, d }))),
    [models.data],
  );
  const providers = useMemo(() => [...new Set(deployments.map(({ model }) => model.provider))].sort(), [deployments]);
  // Per deployment: its model's configs, then configs for any model, each checked server-side.
  const fitsBy = useMemo(() => new Map((fits.data ?? []).map((d) => [d.deployment_id, d.configs])), [fits.data]);
  const configById = useMemo(
    () =>
      new Map<string, InferenceConfig>(
        [...(configs.data ?? []), ...(fits.data ?? []).flatMap((d) => d.configs.map((f) => f.config))].map((c) => [c.id, c]),
      ),
    [configs.data, fits.data],
  );
  const [configFirst, setConfigFirst] = useState("");
  const reloadConfigs = () => {
    void fits.refetch();
    void configs.refetch();
  };
  const reloadButton = (
    <button
      type="button"
      onClick={reloadConfigs}
      disabled={fits.isFetching}
      title="Reload configs"
      aria-label="Reload configs"
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:opacity-50"
    >
      <RefreshCw className={`h-4 w-4 ${fits.isFetching ? "animate-spin" : ""}`} />
    </button>
  );
  const usable = (depId: string) => (fitsBy.get(depId) ?? []).filter((f) => !f.errors.length).map((f) => f.config);
  /** Why a deployment can't use the config picked first; null when it can. */
  const whyNot = (depId: string, configId: string) => {
    const fit = (fitsBy.get(depId) ?? []).find((f) => f.config.id === configId);
    if (fit) return fit.errors.length ? fit.errors.join("; ") : null;
    const c = configById.get(configId);
    return `made for ${c?.model?.display_name ?? "another model"}`;
  };
  const pickConfig = (id: string) => {
    setConfigFirst(id);
    if (!id) return;
    setTargets((t) => {
      const next = { ...t };
      deployments.forEach(({ d }) => {
        if (!whyNot(d.id, id)) next[d.id] = id;
      });
      return next;
    });
  };
  const configChoices = useMemo(() => {
    const seen = new Map<string, InferenceConfig>();
    configById.forEach((c) => !seen.has(c.id) && seen.set(c.id, c));
    return [...seen.values()]
      .sort((a, b) => (a.model?.display_name ?? "~").localeCompare(b.model?.display_name ?? "~") || a.name.localeCompare(b.name))
      .map((c) => ({
        value: c.id,
        label: `${c.name} · v${c.version}`,
        hint: c.config_key,
        group: c.model?.display_name ?? "Any model",
      }));
  }, [configById]);
  const visible = deployments.filter(({ model }) => provider === "all" || model.provider === provider);

  const toggleTarget = (depId: string) =>
    setTargets((t) => {
      const next = { ...t };
      if (next[depId]) delete next[depId];
      else {
        const options = usable(depId);
        const preferred =
          options.find((c) => c.id === configFirst) ??
          options.find((c) => c.model && c.config_key.endsWith("--default")) ??
          options[0];
        if (preferred) next[depId] = preferred.id;
      }
      return next;
    });

  const promptFor = (taskType: string, slug: string) => {
    const list = (prompts.data ?? []).filter((p) => p.task_type === taskType);
    const chosen = list.find((p) => p.slug.startsWith(`${slug}-`)) ?? list.find((p) => p.slug.startsWith("generic-")) ?? list[0];
    return chosen;
  };
  const targetList = () => Object.entries(targets).map(([deployment_id, inference_config_id]) => ({ deployment_id, inference_config_id }));

  /** One experiment per selected dataset, each on the JSONL files (splits) picked for it. */
  const submitCollection = async () => {
    setCreating({ done: 0, total: picked.length });
    const ids: string[] = [];
    try {
      for (const { d, splits } of picked) {
        const p = promptFor(d.task_type, d.slug);
        if (!p) throw new Error(`No prompt for ${humanize(d.task_type)} tasks (${d.name})`);
        const exp = await experimentsApi.create({
          name: `${name || collection!.name} · ${d.name}`,
          dataset_slug: d.slug,
          dataset_version: latestReady(d)?.version,
          prompt_version_id: p.versions[0].id,
          protocol: {
            split: splits[0],
            splits,
            num_shots: 0,
            fewshot_split: null,
            max_samples_per_subset: null,
            max_samples: scope === "full" ? null : scope === "smoke" ? 10 : perSubject,
            sample_seed: seed,
            evaluator: EVALUATOR_FOR_TASK[d.task_type] ?? "exact_match",
          },
          targets: targetList(),
          start: true,
        });
        ids.push(exp.id);
        setCreating({ done: ids.length, total: picked.length });
      }
      navigate(ids.length === 1 ? `/experiments/${ids[0]}` : "/experiments");
    } catch (e) {
      setCreating({ done: ids.length, total: picked.length, error: (e as Error).message });
    }
  };

  /** What the dataset path runs, and what a saved benchmark stores. */
  const request = () => ({
    dataset_slug: datasetSlug,
    prompt_version_id: promptVersionId,
    protocol: {
      split,
      num_shots: numShots,
      fewshot_split: numShots ? fewshotSplit : null,
      max_samples_per_subset: !hasSubjects || scope === "full" ? null : scope === "smoke" ? 2 : perSubject,
      max_samples: hasSubjects || scope === "full" ? null : scope === "smoke" ? smokeSize : perSubject,
      sample_seed: seed,
      evaluator,
    },
    targets: targetList(),
  });

  const openSave = (mode: "create" | "version" | "update") => {
    setSaveName(
      mode !== "create" ? (fromB?.name ?? "") : copying && fromB ? `${fromB.name} (copy)` : name || dataset?.name || "",
    );
    setSaveDesc(mode === "create" && !copying ? "" : (fromB?.description ?? ""));
    setSaveError(null);
    setSaving(mode);
  };
  const [savePending, setSavePending] = useState(false);
  const save = async () => {
    const body: BenchmarkSave = {
      ...request(),
      name: saveName.trim(),
      description: saveDesc,
      form: { scope, perSubject, name },
    };
    setSavePending(true);
    setSaveError(null);
    try {
      const b =
        saving === "update" && fromB
          ? await benchmarksApi.update(fromB.benchmark_key, fromB.version, body)
          : saving === "version" && fromB
            ? await benchmarksApi.newVersion(fromB.benchmark_key, body)
            : await benchmarksApi.create(body);
      void qc.invalidateQueries({ queryKey: queryKeys.savedBenchmarks });
      const path = `/benchmarks/${b.benchmark_key}`;
      flash({
        title: saving === "update" ? `Updated ${b.name} v${b.version}` : `Saved ${b.name} v${b.version}`,
        body: "Run it from here any time; it keeps these exact settings.",
        path,
      });
      navigate(b.version > 1 ? `${path}?v=${b.version}` : path);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSavePending(false);
    }
  };

  const submit = () => {
    if (source === "collection") {
      void submitCollection();
      return;
    }
    create.mutate(
      {
        ...request(),
        name: name || `${dataset?.name ?? datasetSlug} · ${new Date().toLocaleString()}`,
        start: true,
      },
      {
        onSuccess: (exp) => {
          flash({ title: `Started ${exp.name}`, body: "Progress updates live on this page.", path: `/experiments/${exp.id}` });
          navigate(`/experiments/${exp.id}`);
        },
      },
    );
  };

  // The chosen models' own prompts first, then prompts for any model, then other models' prompts.
  const promptGroups = useMemo(() => {
    const chosen = new Set(deployments.filter(({ d }) => targets[d.id] !== undefined).map(({ model }) => model.id));
    const list = matchingPrompts.length ? matchingPrompts : (prompts.data ?? []);
    const groups: [string, typeof list][] = [
      ["For the selected models", list.filter((p) => p.model && chosen.has(p.model.id))],
      ["Any model", list.filter((p) => !p.model)],
      ["Other models", list.filter((p) => p.model && !chosen.has(p.model.id))],
    ];
    return groups.filter(([, l]) => l.length);
  }, [deployments, targets, matchingPrompts, prompts.data]);

  if (datasets.isLoading || prompts.isLoading || models.isLoading || configs.isLoading || fits.isLoading || collections.isLoading) return <Spinner />;
  if (!readyDatasets.length) {
    return (
      <Card className="p-8 text-center text-sm text-stone-600">
        No dataset is ready yet. <Link className="link" to="/datasets/import">Import a dataset first →</Link>
      </Card>
    );
  }

  const selectedTargets = Object.keys(targets).length;
  const missingCreds = deployments.filter(({ d }) => targets[d.id] && !d.credential_configured);

  return (
    <>
      <PageHeader
        back={{ to: "/experiments", label: "Back to experiments" }} title="Run an experiment" description="Everything you choose here is frozen into the experiment manifest, so the result is reproducible. Save it as a benchmark to run the same setup again later." />
      <Card className="mb-6 flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-medium text-stone-800">Start from a saved benchmark</span>
        <Select
          className="w-72"
          value={fromKey}
          onChange={(e) =>
            navigate(e.target.value ? `/experiments/new?benchmark=${e.target.value}` : "/experiments/new", { replace: true })
          }
          options={[
            { value: "", label: (saved.data ?? []).length ? "None: set it up here" : "No saved benchmarks yet" },
            ...(saved.data ?? []).map((b) => ({ value: b.benchmark_key, label: `${b.name} · v${b.version}` })),
          ]}
        />
        {fromB && (
          <span className="text-sm text-stone-500">
            Filled from{" "}
            <Link className="link" to={`/benchmarks/${fromB.benchmark_key}?v=${fromB.version}`}>
              {fromB.name} v{fromB.version}
            </Link>
            {copying ? ". Save it to make a separate benchmark." : ". Changes here don't touch it until you save."}
          </span>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="1 · Dataset & prompt"
              actions={
                usableCollections.length > 0 && (
                  <Tabs
                    tabs={[
                      { value: "dataset", label: "Dataset" },
                      { value: "collection", label: "Collection" },
                    ]}
                    value={source}
                    onChange={setSource}
                  />
                )
              }
            />
            {source === "collection" && collection ? (
              <div className="space-y-4 p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Experiment name" hint="Each dataset's name is added to it.">
                    <input className={`${inputClass} w-full`} placeholder={collection.name} value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Field label="Collection" hint="Pick datasets or single JSONL files below; referenced assets come along automatically.">
                    <Select
                      className={`${inputClass} w-full`}
                      value={collection.slug}
                      onChange={(e) => {
                        setCollectionSlug(e.target.value);
                        setSelection({});
                      }}
                    >
                      {usableCollections.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <CollectionPicker collection={collection} selection={selection} onSelection={setSelection} />
                <p className="text-xs text-stone-500">
                  Prompt and evaluator are chosen per dataset from its task type. Each selected dataset becomes its own experiment.
                </p>
              </div>
            ) : (
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Experiment name">
                <input className={`${inputClass} w-full`} placeholder="e.g. MMLU baseline — Gemini 2.5" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field
                label="Dataset"
                hint={version && `v${version.version} · ${humanize(dataset?.task_type ?? "")} · ${fmtInt(version.num_samples)} samples${hasSubjects ? ` · ${numSubjects} subjects` : ""}`}
              >
                <Select className={`${inputClass} w-full`} value={datasetSlug} onChange={(e) => setDatasetSlug(e.target.value)}>
                  {readyDatasets.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}
                </Select>
              </Field>
              <Field label="Evaluation split" hint={`${fmtInt(testSize)} samples`}>
                <Select className={`${inputClass} w-full`} value={split} onChange={(e) => setSplit(e.target.value)}>
                  {splits.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              </Field>
              <Field
                label="Prompt"
                hint={
                  promptVersion &&
                  (wantedShots && !fewshotSplit
                    ? `Needs ${wantedShots} exemplars but the dataset has no second split — runs 0-shot`
                    : `${numShots}-shot${numShots ? ` (exemplars from the ${fewshotSplit} split)` : ""}`)
                }
              >
                <Select className={`${inputClass} w-full`} value={promptVersionId} onChange={(e) => setPromptVersionId(e.target.value)}>
                  {promptGroups.map(([label, list]) => (
                    <optgroup key={label} label={label}>
                      {list.flatMap((p) =>
                        p.versions.map((v) => <option key={v.id} value={v.id}>{p.name} · v{v.version}{p.model && label !== "For the selected models" ? ` · ${p.model.display_name}` : ""}</option>),
                      )}
                    </optgroup>
                  ))}
                </Select>
              </Field>
              <Field label="Evaluator">
                <Select className={`${inputClass} w-full`} value={evaluator} onChange={(e) => setEvaluator(e.target.value)}>
                  {evaluators.data?.map((ev) => <option key={ev.name} value={ev.name}>{ev.name} v{ev.version}</option>)}
                </Select>
              </Field>
            </div>
            )}
          </Card>

          <Card>
            <CardHeader title="2 · Sample scope" subtitle="Free-tier API keys have low rate limits — start small, then run the full set." />
            <div className="space-y-3 p-5">
              {([
                ["smoke", "Smoke test", hasSubjects ? `2 per subject (~${smokeSize} questions)` : `${smokeSize} samples`],
                ["per_subject", hasSubjects ? "Stratified sample" : "Sample", hasSubjects ? "N questions per subject, seeded and reproducible" : "N samples, seeded and reproducible"],
                ["full", source === "collection" ? "Everything selected" : `Full ${split} split`, `All ${fmtInt(testSize)} samples`],
              ] as [Scope, string, string][]).map(([value, label, hint]) => (
                <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${scope === value ? "border-brand-400 bg-brand-50/50" : "border-stone-200"}`}>
                  <input type="radio" className="mt-1" checked={scope === value} onChange={() => setScope(value)} />
                  <div className="flex-1">
                    <div className="text-sm font-medium text-stone-900">{label}</div>
                    <div className="text-xs text-stone-500">{hint}</div>
                    {value === "per_subject" && scope === "per_subject" && (
                      <div className="mt-2 flex gap-3">
                        <Field label={hasSubjects ? "Per subject" : "Samples"}>
                          <input type="number" min={1} max={500} className={`${inputClass} w-28`} value={perSubject} onChange={(e) => setPerSubject(Math.max(1, Number(e.target.value)))} />
                        </Field>
                        <Field label="Seed">
                          <input type="number" className={`${inputClass} w-28`} value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
                        </Field>
                      </div>
                    )}
                  </div>
                </label>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="3 · Models & inference configs"
              subtitle="Each selected deployment becomes one run. Pick a model to see the configs it can use, or pick a config first."
              actions={
                providers.length > 1 && (
                  <Tabs
                    tabs={[{ value: "all", label: "All" }, ...providers.map((p) => ({ value: p, label: p }))]}
                    value={provider}
                    onChange={setProvider}
                  />
                )
              }
            />
            {fits.error && (
              <div className="flex flex-wrap items-center gap-3 border-b border-line bg-rose-50 px-5 py-3 text-sm text-rose-800">
                Couldn't load configs: {(fits.error as Error).message}
                <Button size="sm" variant="secondary" loading={fits.isFetching} onClick={reloadConfigs}>
                  <RefreshCw className="h-3.5 w-3.5" /> Try again
                </Button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
              <span className="text-sm text-stone-600">Start from a config</span>
              <Select
                className="w-80"
                value={configFirst}
                onChange={(e) => pickConfig(e.target.value)}
                options={[{ value: "", label: "None: pick per model" }, ...configChoices]}
              />
              {configFirst && (
                <span className="text-xs text-stone-500">Selected on every model it fits. The ⓘ next to a model says why it doesn't.</span>
              )}
            </div>
            <div className="divide-y divide-stone-100">
              {visible.map(({ model, d }) => {
                const offered = fitsBy.get(d.id) ?? [];
                const options = usable(d.id);
                const selected = targets[d.id] ? configById.get(targets[d.id]) : undefined;
                const blocked = configFirst && !targets[d.id] ? whyNot(d.id, configFirst) : null;
                return (
                  <div key={d.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className={`flex min-w-[14rem] flex-1 items-center gap-3 ${options.length ? "cursor-pointer" : "opacity-60"}`}>
                        <input type="checkbox" disabled={!options.length} checked={!!targets[d.id]} onChange={() => toggleTarget(d.id)} />
                        <ModelLogo provider={model.provider} model={`${model.slug} ${model.display_name}`} />
                        <div>
                          <div className="text-sm font-medium text-stone-900">{model.display_name}</div>
                          <div className="text-xs text-stone-500">
                            {model.provider} · {d.adapter} · {d.rate_limit_rpm ? `${d.rate_limit_rpm} RPM` : "no rate limit"}
                            {!d.credential_configured && <span className="ml-1 text-amber-700">· {d.credential_ref} not set</span>}
                          </div>
                        </div>
                      </label>
                      {blocked && (
                        <InfoTip label={`Why ${model.display_name} can't use this config`}>
                          {configById.get(configFirst)?.name} can't run on {model.display_name}: {blocked}.
                        </InfoTip>
                      )}
                      {!offered.length ? (
                        <span className="flex items-center gap-2 text-xs">
                          <Link to={`/configs/new?model=${model.slug}`} className="link">No configs — add one →</Link>
                          {reloadButton}
                        </span>
                      ) : !options.length ? (
                        <span className="flex items-center gap-1 text-xs text-stone-500">
                          No config fits this model
                          <InfoTip label="Why no config fits">
                            <ul className="space-y-1.5">
                              {offered.map((f) => (
                                <li key={f.config.id}>
                                  <span className="font-medium text-stone-900">{f.config.name}</span>: {f.errors.join("; ")}
                                </li>
                              ))}
                            </ul>
                          </InfoTip>
                          <Link to={`/configs/new?model=${model.slug}`} className="link ml-2">Add one →</Link>
                          {reloadButton}
                        </span>
                      ) : (
                        targets[d.id] !== undefined && (
                          <span className="flex items-center gap-2">
                          <Select
                            className="w-80"
                            value={targets[d.id]}
                            onChange={(e) => setTargets((t) => ({ ...t, [d.id]: e.target.value }))}
                            options={offered.map((f) => ({
                              value: f.config.id,
                              label: `${f.config.name} · v${f.config.version}`,
                              hint: f.config.config_key,
                              group: f.config.model ? `For ${model.display_name}` : "Any model",
                              disabled: f.errors.length > 0,
                              info: f.errors.length ? `Can't run on ${model.display_name}: ${f.errors.join("; ")}` : undefined,
                            }))}
                          />
                          {reloadButton}
                          </span>
                        )
                      )}
                    </div>
                    {selected && (
                      <div className="mt-2 pl-7">
                        <ConfigSummary params={selected.params} options={selected.provider_options} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        <div>
          <Card className="sticky top-20">
            <CardHeader title="Summary" />
            <dl className="space-y-2 p-5 text-sm">
              {source === "collection" ? (
                <>
                  <div className="flex justify-between"><dt className="text-stone-500">Collection</dt><dd className="font-medium">{collection?.name}</dd></div>
                  <div className="flex justify-between"><dt className="text-stone-500">Datasets</dt><dd className="font-medium">{picked.length}</dd></div>
                  {picked.map(({ d, splits }) => (
                    <div key={d.id} className="flex justify-between gap-3 text-xs text-stone-500">
                      <dt className="truncate">{d.name}</dt>
                      <dd className="truncate text-right font-mono">{splits.join(", ")}</dd>
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <div className="flex justify-between"><dt className="text-stone-500">Dataset</dt><dd className="font-medium">{dataset?.name}</dd></div>
                  <div className="flex justify-between"><dt className="text-stone-500">Prompt</dt><dd className="font-medium">{prompt?.slug}@v{promptVersion?.version}</dd></div>
                </>
              )}
              <div className="flex justify-between"><dt className="text-stone-500">Shots</dt><dd className="font-medium">{numShots}</dd></div>
              <div className="flex justify-between"><dt className="text-stone-500">Questions / run</dt><dd className="font-medium tabular-nums">{fmtInt(samplesPerRun)}</dd></div>
              <div className="flex justify-between"><dt className="text-stone-500">Runs</dt><dd className="font-medium">{selectedTargets * (source === "collection" ? picked.length : 1)}</dd></div>
              <div className="flex justify-between border-t border-stone-100 pt-2"><dt className="text-stone-500">Total API calls</dt><dd className="font-semibold tabular-nums">{fmtInt(samplesPerRun * selectedTargets)}</dd></div>
              {deployments.filter(({ d }) => targets[d.id] && d.rate_limit_rpm).map(({ model, d }) => (
                <div key={d.id} className="flex justify-between text-xs text-stone-500">
                  <dt>~time for {model.display_name}</dt>
                  <dd>{Math.ceil(samplesPerRun / d.rate_limit_rpm!)} min</dd>
                </div>
              ))}
            </dl>
            {missingCreds.length > 0 && (
              <div className="mx-5 mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                {missingCreds.map(({ d }) => d.credential_ref).filter((v, i, a) => a.indexOf(v) === i).join(", ")} not set — those runs will
                auto-pause until you add the key to <code>.env</code> and restart the workers, then press Resume.
              </div>
            )}
            {create.error && <ErrorState error={create.error} />}
            {creating?.error && (
              <div className="mx-5 mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
                Created {creating.done} of {creating.total}: {creating.error}
              </div>
            )}
            <div className="p-5 pt-0">
              <Button
                className="w-full"
                disabled={!selectedTargets || (source === "collection" ? !picked.length : !promptVersionId)}
                loading={create.isPending || (!!creating && !creating.error)}
                onClick={submit}
              >
                Run experiment
              </Button>
              {source === "dataset" && (
                <div className="mt-2 flex gap-2">
                  {fromB && !copying ? (
                    <>
                      {fromB.experiments === 0 && (
                        <Button variant="secondary" className="flex-1" disabled={!selectedTargets || !promptVersionId} onClick={() => openSave("update")}>
                          Update v{fromB.version}
                        </Button>
                      )}
                      <Button variant="secondary" className="flex-1" disabled={!selectedTargets || !promptVersionId} onClick={() => openSave("version")}>
                        Save as new version
                      </Button>
                    </>
                  ) : (
                    <Button variant="secondary" className="w-full" disabled={!selectedTargets || !promptVersionId} onClick={() => openSave("create")}>
                      <BookmarkPlus className="h-4 w-4" /> Save as benchmark
                    </Button>
                  )}
                </div>
              )}
              <p className="mt-2 text-center text-xs text-stone-500">{source === "collection" ? `${picked.length} ${picked.length === 1 ? "experiment" : "experiments"} · ` : ""}{scope === "full" ? (source === "collection" ? "Everything selected" : `Full ${split} split`) : scope === "smoke" ? "Smoke test" : hasSubjects ? `${perSubject} per subject` : `${perSubject} samples`} · seed {seed}</p>
            </div>
          </Card>
        </div>
      </div>
      <Dialog
        open={!!saving}
        onClose={() => setSaving(null)}
        title={saving === "update" ? `Update ${fromB?.name} v${fromB?.version}` : saving === "version" ? `New version of ${fromB?.name}` : "Save as benchmark"}
      >
        <div className="space-y-4">
          <p className="text-sm text-stone-600">
            Saves this dataset ({dataset?.name}, version pinned), prompt, sample scope and {selectedTargets}{" "}
            {selectedTargets === 1 ? "model" : "models"} with their configs. Nothing runs now.
          </p>
          <Field label="Name">
            <input className={`${inputClass} w-full`} value={saveName} autoFocus onChange={(e) => setSaveName(e.target.value)} />
          </Field>
          <Field label="Description" hint="Optional">
            <textarea className={`${inputClass} h-20 w-full py-2`} value={saveDesc} onChange={(e) => setSaveDesc(e.target.value)} />
          </Field>
          {saveError && <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">{saveError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSaving(null)}>
              Cancel
            </Button>
            <Button disabled={!saveName.trim()} loading={savePending} onClick={() => void save()}>
              {saving === "update" ? `Update v${fromB?.version}` : saving === "version" ? "Save new version" : "Save benchmark"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
