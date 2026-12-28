import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, inputClass } from "@/components/ui/Field";
import { useCrumb } from "@/components/layout/crumbs";
import { flash } from "@/components/ui/Flash";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { adapterName } from "@/components/ui/ProviderLogo";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { Toggle } from "@/components/ui/Toggle";
import { ConfigSummary } from "@/features/configs/ConfigSummary";
import { TASK_LABEL, taskLabel } from "@/features/datasets/taskTypes";
import { DeleteButton, InTrashBanner } from "@/features/trash/TrashActions";
import { queryKeys, useConfigFits, useJudge, useModels } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { judgesApi } from "@/lib/api/endpoints";
import type {
  Judge,
  JudgeText,
  JudgeVerdict,
  JudgeVersion,
} from "@/lib/api/types";
import { fmtDateTime } from "@/lib/format";

import { JudgePreview } from "./JudgePreview";
import {
  DEFAULT_SYSTEM,
  defaultTemplate,
  replyFormat,
  verdictLabel,
} from "./verdict";

type Form = {
  name: string;
  description: string;
  task_type: string; // "" = any task
  system: string;
  user: string;
  verdict: JudgeVerdict;
  deployment_id: string;
  inference_config_id: string;
  send_images: boolean;
  notes: string;
};

const PASS_FAIL: JudgeVerdict = { type: "pass_fail" };
const SCORE: JudgeVerdict = { type: "score", min: 1, max: 5, pass_at: 4 };
const EMPTY: Form = {
  name: "",
  description: "",
  task_type: "",
  system: DEFAULT_SYSTEM,
  user: defaultTemplate(PASS_FAIL),
  verdict: PASS_FAIL,
  deployment_id: "",
  inference_config_id: "",
  send_images: false,
  notes: "",
};
// Variables every judge prompt gets, besides the record's own input fields.
const JUDGE_VARS = ["input", "reference", "output"];

const fromJudge = (j: Judge, v: JudgeVersion | undefined): Form => ({
  name: j.name,
  description: j.description,
  task_type: j.task_type ?? "",
  system: v?.system_prompt ?? "",
  user: v?.user_template ?? "",
  verdict: v?.verdict ?? PASS_FAIL,
  deployment_id: v?.deployment_id ?? "",
  inference_config_id: v?.inference_config_id ?? "",
  send_images: v?.send_images ?? false,
  notes: "",
});

const text = (f: Form): JudgeText => ({
  system_prompt: f.system.trim() ? f.system : null,
  user_template: f.user,
  verdict: f.verdict,
  deployment_id: f.deployment_id || null,
  inference_config_id: f.inference_config_id || null,
  send_images: f.send_images,
  notes: f.notes,
});

const sameText = (a: Form, b: Form) =>
  JSON.stringify(text(a)) === JSON.stringify(text(b));

export function JudgeEditorPage() {
  const { slug } = useParams();
  const isNew = !slug;
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const judge = useJudge(slug);
  const models = useModels();
  const fits = useConfigFits();

  const j = judge.data;
  const vNum = Number(params.get("v")) || j?.versions[0]?.version;
  const version = j?.versions.find((v) => v.version === vNum);
  useCrumb(j?.name);

  const [form, setForm] = useState<Form>(EMPTY);
  const [base, setBase] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isNew) {
      setForm(EMPTY);
      setBase(EMPTY);
    } else if (j) {
      const f = fromJudge(j, version);
      setForm(f);
      setBase(f);
    }
  }, [isNew, j, version?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };
  const detailsDirty =
    form.name !== base.name ||
    form.description !== base.description ||
    form.task_type !== base.task_type;
  const textDirty = !sameText(form, base);
  const dirty = detailsDirty || textDirty;

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !busy && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm("You have unsaved changes. Leave without saving?"))
        blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);

  // Judge model: active deployments, then the configs that fit the chosen one.
  const deployments = useMemo(
    () =>
      (models.data ?? []).flatMap((m) =>
        m.deployments.filter((d) => d.is_active).map((d) => ({ model: m, d })),
      ),
    [models.data],
  );
  const dep = deployments.find((x) => x.d.id === form.deployment_id);
  const fitsBy = useMemo(
    () => new Map((fits.data ?? []).map((d) => [d.deployment_id, d.configs])),
    [fits.data],
  );
  const modelOptions = deployments.map(({ model, d }) => ({
    value: d.id,
    label: model.display_name,
    hint: `${adapterName(d.adapter)}${d.credential_configured ? "" : ` · ${d.credential_ref} not set`}`,
    group: model.provider,
    icon: (
      <ModelLogo
        bare
        size="sm"
        provider={model.provider}
        model={`${model.slug} ${model.display_name}`}
      />
    ),
  }));
  const configOptions = (fitsBy.get(form.deployment_id) ?? []).map((f) => ({
    value: f.config.id,
    label: `${f.config.name} · v${f.config.version}`,
    hint: f.config.config_key,
    group: f.config.model
      ? `For ${dep?.model.display_name ?? "this model"}`
      : "Any model",
    disabled: f.errors.length > 0,
    info: f.errors.length
      ? `Can't run on ${dep?.model.display_name}: ${f.errors.join("; ")}`
      : undefined,
  }));
  const config = (fitsBy.get(form.deployment_id) ?? []).find(
    (f) => f.config.id === form.inference_config_id,
  )?.config;

  const chooseModel = (id: string) => {
    const configs = (fitsBy.get(id) ?? []).filter((f) => !f.errors.length);
    const own = configs.find((f) => f.config.model);
    setForm((f) => ({
      ...f,
      deployment_id: id,
      inference_config_id: (own ?? configs[0])?.config.id ?? "",
    }));
  };

  // Changing the verdict also updates the reply-format line, if the prompt still has the old one.
  const chooseVerdict = (v: JudgeVerdict) =>
    setForm((f) => {
      const old = replyFormat(f.verdict);
      return {
        ...f,
        verdict: v,
        user: f.user.includes(old)
          ? f.user.replace(old, replyFormat(v))
          : f.user,
      };
    });

  const draftKey = useDebounced(JSON.stringify([form.system, form.user]), 300);
  const check = useQuery({
    queryKey: ["judge-check", draftKey],
    queryFn: () => {
      const [system, user] = JSON.parse(draftKey) as [string, string];
      return judgesApi.render({
        system_prompt: system || null,
        user_template: user,
      });
    },
    enabled: !!form.user.trim(),
    placeholderData: (prev) => prev,
  });
  const variables = check.data?.variables ?? [];
  const syntaxError = check.data?.error ?? null;
  const scoreError =
    form.verdict.type === "score" &&
    (form.verdict.min >= form.verdict.max ||
      form.verdict.pass_at < form.verdict.min ||
      form.verdict.pass_at > form.verdict.max)
      ? "The pass mark must be between min and max, and min below max."
      : null;
  const valid =
    !!form.name.trim() && !!form.user.trim() && !syntaxError && !scoreError;

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.judges });
  const details = () => ({
    name: form.name.trim(),
    description: form.description,
    task_type: form.task_type || null,
  });

  const create = () =>
    run("create", async () => {
      const created = await judgesApi.create({ ...details(), ...text(form) });
      setBase(form);
      await refresh();
      flash({
        title: `Created judge “${created.name}”`,
        path: `/evaluators/judges/${created.slug}`,
      });
      navigate(`/evaluators/judges/${created.slug}`, { replace: true });
    });

  const saveDetails = () =>
    run("details", async () => {
      await judgesApi.update(slug!, details());
      setBase((b) => ({
        ...b,
        name: form.name.trim(),
        description: form.description,
        task_type: form.task_type,
      }));
      await refresh();
      flash({ title: "Details saved" });
    });

  const saveNewVersion = () =>
    run("new", async () => {
      if (detailsDirty) await judgesApi.update(slug!, details());
      const before = new Set(j!.versions.map((v) => v.version));
      const v = await judgesApi.addVersion(slug!, text(form));
      setBase(form);
      await refresh();
      setParams({ v: String(v.version) }, { replace: true });
      flash(
        before.has(v.version)
          ? {
              tone: "info",
              title: `Nothing new: this is already v${v.version}`,
            }
          : { title: `Saved as v${v.version}` },
      );
    });

  const switchVersion = (n: number) => {
    if (
      textDirty &&
      !window.confirm("Discard your unsaved edits to this version?")
    )
      return;
    setParams({ v: String(n) }, { replace: true });
    setError(null);
  };

  if (!isNew && judge.isLoading) return <Spinner />;
  if (!isNew && judge.error) return <ErrorState error={judge.error} />;
  if (!isNew && !j) return <EmptyState title="Judge not found" />;

  const recordVars = variables.filter(
    (v) => !JUDGE_VARS.includes(v) && v !== "images",
  );

  return (
    <>
      <InTrashBanner
        kind="judges"
        id={j?.slug ?? ""}
        deletedAt={j?.deleted_at}
      />
      <PageHeader
        back={{ to: "/evaluators", label: "Back to evaluators" }}
        actions={
          !isNew && (
            <DeleteButton
              kind="judges"
              id={j?.slug ?? ""}
              name={j?.name ?? ""}
              back="/evaluators"
            />
          )
        }
        title={isNew ? "New LLM judge" : j!.name}
        meta={
          isNew ? undefined : (
            <MetaLine
              items={[
                version ? verdictLabel(version.verdict) : "—",
                j!.task_type ? taskLabel(j!.task_type) : "Any task",
                [
                  j!.versions.length,
                  j!.versions.length === 1 ? "version" : "versions",
                ],
                <span className="font-mono">{j!.slug}</span>,
              ]}
            />
          )
        }
        description={
          isNew
            ? "A judge model grades each answer with this prompt. It gets the record's input, its reference and the model's output."
            : j!.description || undefined
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Details"
              subtitle={
                isNew
                  ? undefined
                  : "Changing these doesn't create a new version."
              }
              actions={
                !isNew &&
                detailsDirty && (
                  <Button
                    size="sm"
                    loading={busy === "details"}
                    disabled={!form.name.trim() || !!busy}
                    onClick={saveDetails}
                  >
                    Save details
                  </Button>
                )
              }
            />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Name">
                <input
                  className={`${inputClass} w-full`}
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="e.g. POD remark judge"
                />
              </Field>
              <Field
                label="Task type"
                hint="Leave as any task, or limit it to datasets of one task type."
              >
                <Select
                  className={`${inputClass} w-full`}
                  value={form.task_type}
                  onChange={(e) => set("task_type", e.target.value)}
                >
                  <option value="">Any task</option>
                  {Object.keys(TASK_LABEL).map((t) => (
                    <option key={t} value={t}>
                      {taskLabel(t)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Description">
                  <input
                    className={`${inputClass} w-full`}
                    value={form.description}
                    onChange={(e) => set("description", e.target.value)}
                    placeholder="Optional: what this judge checks"
                  />
                </Field>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Judge model"
              subtitle="The model that grades, and the settings it runs with. Temperature 0 keeps grades repeatable."
            />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Model">
                <Select
                  className="w-full"
                  value={form.deployment_id}
                  onChange={(e) => chooseModel(e.target.value)}
                  placeholder={
                    deployments.length ? "Select a model…" : "No models yet"
                  }
                  options={modelOptions}
                />
              </Field>
              <Field label="Inference config">
                <div className="flex gap-2">
                  <Select
                    className="min-w-0 flex-1"
                    value={form.inference_config_id}
                    onChange={(e) => set("inference_config_id", e.target.value)}
                    placeholder={
                      !form.deployment_id
                        ? "Pick a model first"
                        : configOptions.length
                          ? "Select a config…"
                          : "No configs for this model"
                    }
                    options={configOptions}
                  />
                  <ReloadButton
                    onReload={() => fits.refetch()}
                    busy={fits.isFetching}
                  />
                </div>
              </Field>
              {config && (
                <div className="text-xs text-stone-500 sm:col-span-2">
                  <ConfigSummary
                    params={config.params}
                    options={config.provider_options}
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <Toggle
                  checked={form.send_images}
                  onChange={(v) => set("send_images", v)}
                  label={
                    <span>
                      Show the judge the record's images
                      <span className="ml-1.5 text-xs text-stone-500">
                        Off by default: comparing an answer with its reference rarely needs them, and images add cost.
                      </span>
                    </span>
                  }
                />
              </div>
              {dep && !dep.d.credential_configured && (
                <p className="text-xs text-amber-700 sm:col-span-2">
                  {dep.model.display_name} has no API key yet: add it on the{" "}
                  <Link className="link" to={`/models/${dep.model.slug}`}>
                    model page
                  </Link>{" "}
                  before running the judge.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Verdict"
              subtitle="What the judge returns for each answer, and what counts as correct."
            />
            <div className="space-y-4 p-5">
              <Tabs<JudgeVerdict["type"]>
                tabs={[
                  { value: "pass_fail", label: "Pass / fail" },
                  { value: "score", label: "Score" },
                ]}
                value={form.verdict.type}
                onChange={(t) =>
                  chooseVerdict(t === "score" ? SCORE : PASS_FAIL)
                }
              />
              {form.verdict.type === "score" && (
                <div className="grid max-w-md grid-cols-3 gap-3">
                  {(["min", "max", "pass_at"] as const).map((k) => (
                    <Field
                      key={k}
                      label={
                        k === "pass_at"
                          ? "Pass at"
                          : k === "min"
                            ? "Min"
                            : "Max"
                      }
                    >
                      <input
                        type="number"
                        step={k === "pass_at" ? 0.5 : 1}
                        className={`${inputClass} w-full`}
                        value={
                          form.verdict.type === "score" ? form.verdict[k] : 0
                        }
                        onChange={(e) => {
                          if (form.verdict.type !== "score") return;
                          chooseVerdict({
                            ...form.verdict,
                            [k]: Number(e.target.value),
                          });
                        }}
                      />
                    </Field>
                  ))}
                </div>
              )}
              {scoreError && (
                <p className="text-sm text-rose-700">{scoreError}</p>
              )}
              <p className="text-xs text-stone-500">
                The prompt must ask for this reply:{" "}
                <code className="text-stone-700">
                  {replyFormat(form.verdict)}
                </code>
                {form.verdict.type === "score" && (
                  <>
                    {" "}
                    · scores of {form.verdict.pass_at} or more count as correct
                  </>
                )}
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Judge prompt"
              subtitle={
                isNew ? (
                  "Becomes v1 when you create the judge."
                ) : version ? (
                  <>
                    Editing v{version.version} · saved{" "}
                    {fmtDateTime(version.created_at)}
                  </>
                ) : undefined
              }
              actions={
                !isNew &&
                j!.versions.length > 1 && (
                  <Select
                    aria-label="Version"
                    className="h-8 rounded-md border border-stone-300 bg-white px-2 pr-7 text-sm text-stone-800"
                    value={vNum}
                    onChange={(e) => switchVersion(Number(e.target.value))}
                  >
                    {j!.versions.map((v, i) => (
                      <option key={v.id} value={v.version}>
                        v{v.version}
                        {i === 0 ? " (latest)" : ""}
                      </option>
                    ))}
                  </Select>
                )
              }
            />
            <div className="space-y-5 p-5">
              <Area
                label="System prompt"
                hint="Optional. Sent as the system message."
                value={form.system}
                onChange={(v) => set("system", v)}
                rows={4}
              />
              <Area
                label="User template"
                hint={
                  <>
                    <code>{"{{ output }}"}</code> is the answer being graded,{" "}
                    <code>{"{{ reference.answer }}"}</code> the expected one,{" "}
                    <code>{"{{ input }}"}</code> the record's input (fields like{" "}
                    <code>{"{{ question }}"}</code> also work).{" "}
                    <code>{"{{ x | json }}"}</code> prints a value as JSON.
                  </>
                }
                value={form.user}
                onChange={(v) => set("user", v)}
                rows={14}
              />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-stone-500">Variables:</span>
                {syntaxError ? (
                  <span className="text-rose-700">{syntaxError}</span>
                ) : variables.length ? (
                  <>
                    {variables
                      .filter((v) => JUDGE_VARS.includes(v))
                      .map((v) => (
                        <code
                          key={v}
                          className="rounded border border-brand-200 bg-brand-50 px-1.5 py-0.5 text-xs text-brand-800"
                        >
                          {v}
                        </code>
                      ))}
                    {recordVars.map((v) => (
                      <code
                        key={v}
                        className="rounded border border-line bg-subtle px-1.5 py-0.5 text-xs text-stone-800"
                        title="From the record's input"
                      >
                        {v}
                      </code>
                    ))}
                    {!variables.includes("output") && (
                      <span className="text-amber-700">
                        The prompt never shows the judge the answer: add{" "}
                        {"{{ output }}"}.
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-stone-400">none</span>
                )}
              </div>
              <Field
                label="Version note"
                hint="What changed, e.g. “stricter on remarks”"
              >
                <input
                  className={`${inputClass} w-full`}
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  placeholder="Optional"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-subtle px-5 py-4">
              <div className="min-w-0 text-sm">
                {error ? (
                  <span className="text-rose-700">{error}</span>
                ) : dirty ? (
                  <span className="text-stone-600">Unsaved changes</span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {dirty && !isNew && (
                  <Button
                    variant="ghost"
                    disabled={!!busy}
                    onClick={() => {
                      setForm(base);
                      setError(null);
                    }}
                  >
                    Discard
                  </Button>
                )}
                {isNew ? (
                  <Button
                    loading={busy === "create"}
                    disabled={!valid || !!busy}
                    onClick={create}
                  >
                    Create judge
                  </Button>
                ) : (
                  <Button
                    loading={busy === "new"}
                    disabled={!textDirty || !valid || !!busy}
                    onClick={saveNewVersion}
                  >
                    Save as new version
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>

        <div className="lg:sticky lg:top-6">
          <JudgePreview
            system={form.system}
            user={form.user}
            taskType={form.task_type}
          />
        </div>
      </div>
    </>
  );
}

function Area({
  label,
  hint,
  value,
  onChange,
  rows,
}: {
  label: string;
  hint: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  rows: number;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-stone-800">
        {label}
      </span>
      <textarea
        className="block w-full resize-y rounded-md border border-stone-300 bg-white px-3 py-2.5 font-mono text-[13px] leading-relaxed text-stone-900 placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
      />
      <span className="mt-1 block text-xs text-stone-500">{hint}</span>
    </label>
  );
}
