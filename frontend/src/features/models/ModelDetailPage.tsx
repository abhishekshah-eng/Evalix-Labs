import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";

import { useCrumb } from "@/components/layout/crumbs";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { IdCell } from "@/components/ui/IdCell";
import { OutlinedScoreBar } from "@/components/ui/OutlinedScoreBar";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatTile } from "@/components/ui/StatTile";
import { TableToolbar } from "@/components/ui/TableToolbar";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { ProviderLogo } from "@/components/ui/ProviderLogo";
import { BenchmarkLedger } from "@/features/external/BenchmarkLedger";
import { ConfigSummary } from "@/features/configs/ConfigSummary";
import { taskLabel } from "@/features/datasets/taskTypes";
import { useInferenceConfigs, useModel, useModels, useModelScores, usePrompts, useProviders } from "@/hooks/queries";
import type { PromptTemplate } from "@/lib/api/types";
import { developerName, providerOf } from "@/lib/models";
import { fmtContext, fmtPct, fmtStamp, fmtUsd, matchesQuery } from "@/lib/format";
import { DeleteButton, InTrashBanner } from "@/features/trash/TrashActions";

import { ConnectionDetails } from "./ConnectionDetails";
import { PricesDialog } from "./PricesDialog";
import { VersionsTable } from "./VersionsTable";

export function ModelDetailPage() {
  const { slug = "" } = useParams();
  const model = useModel(slug);
  useCrumb(model.data?.display_name);
  const scores = useModelScores(slug);
  const configs = useInferenceConfigs({ model: slug });
  const prompts = usePrompts();
  const providers = useProviders();
  const allModels = useModels();
  const [editingPrices, setEditingPrices] = useState(false);
  const [params, setParams] = useSearchParams();
  const [scoreQ, setScoreQ] = useState("");

  if (model.isLoading) return <Spinner />;
  if (model.error) return <ErrorState error={model.error} />;
  const m = model.data!;
  const modelPrompts = (prompts.data ?? []).filter((p) => p.model?.slug === m.slug);
  const via = m.deployments.find((d) => d.id === params.get("via")) ?? null;
  const viaProvider = via ? providerOf(via, providers.data ?? []) : null;
  const family = m.family?.trim().toLowerCase();
  const siblings = family ? (allModels.data ?? []).filter((o) => o.id !== m.id && o.family?.trim().toLowerCase() === family) : [];
  const select = (id: string) => setParams(id === via?.id ? {} : { via: id }, { replace: true });

  return (
    <>
      <InTrashBanner kind="models" id={m.slug} deletedAt={m.deleted_at} />
      <PageHeader
        back={{ to: "/models", label: "Back to models" }}
        actions={<DeleteButton kind="models" id={m.slug} name={m.display_name} back="/models" />}
        title={
          <span className="flex items-center gap-3">
            <ModelLogo provider={m.provider} model={`${m.slug} ${m.display_name}`} />
            {m.display_name}
          </span>
        }
        description={m.description || undefined}>
        <div className="mt-3 flex flex-wrap gap-2">
          {viaProvider && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-brand-200 bg-brand-50/60 py-0.5 pl-1 pr-2 text-xs font-medium text-brand-700">
              <ProviderLogo provider={viaProvider.id} size="sm" />
              via {viaProvider.name}
            </span>
          )}
          <Badge>Provider: {developerName(m.provider)}</Badge>
          {m.model_type === "open_weight" ? <Badge tone="violet">Open weight</Badge> : <Badge tone="sky">Proprietary</Badge>}
          {m.family && <Badge tone="neutral">Family: {m.family}</Badge>}
          <Badge tone="neutral" className="font-mono">{m.slug}</Badge>
        </div>
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Context window" value={fmtContext(m.context_window)} />
        <StatTile label="Input price" value={fmtUsd(m.input_price_per_mtok)} hint={<PriceHint onEdit={() => setEditingPrices(true)} />} />
        <StatTile label="Output price" value={fmtUsd(m.output_price_per_mtok)} hint={<PriceHint onEdit={() => setEditingPrices(true)} />} />
        <StatTile label="Benchmarks run" value={scores.data?.length ?? "—"} />
      </div>

      <PricesDialog model={m} open={editingPrices} onClose={() => setEditingPrices(false)} />

      <VersionsTable model={m} siblings={siblings} providers={providers.data ?? []} selected={via?.id ?? null} onSelect={select} />

      <div className="mt-6">
        <Card>
          <CardHeader title="Benchmark scores" subtitle="Latest completed evaluation per run. Open a run for its full setup." />
          {!!scores.data?.length && <TableToolbar
              q={scoreQ}
              onQ={setScoreQ}
              placeholder="Search benchmarks or experiments"
              onReload={() => scores.refetch()}
              reloading={scores.isFetching}
            />}
          {scores.isLoading ? (
            <Spinner />
          ) : !scores.data?.length ? (
            <EmptyState title="Not evaluated yet" action={<Link className="link" to="/experiments/new">Run a benchmark →</Link>} />
          ) : (
            <div className="max-h-[32rem] overflow-auto">
              <table className="table-base whitespace-nowrap">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>Experiment run</th>
                    <th>Score</th>
                    <th className="text-right">Coverage</th>
                    <th>Dataset</th>
                    <th>Evaluated</th>
                    <th>Run ID</th>
                    <th>Experiment ID</th>
                    <th>Dataset ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {scores.data
                    .filter((s) => matchesQuery(scoreQ, s.benchmark_name, s.benchmark, s.category, s.experiment_name))
                    .map((s) => (
                    <tr key={s.run_id}>
                      <td>
                        <Link to={`/runs/${s.run_id}`} className="font-medium text-stone-900 hover:text-brand-700">
                          {s.experiment_name}
                        </Link>
                      </td>
                      <td title={s.scored ? "Mean judge score" : "Accuracy"}>
                        <OutlinedScoreBar score={s.score} ci={s.ci95} outline="green" />
                      </td>
                      <td className="text-right tabular-nums">{fmtPct(s.coverage, 0)}</td>
                      <td>
                        <Link to={`/datasets/${s.benchmark}`} className="text-stone-800 hover:text-brand-700">
                          {s.benchmark_name}
                        </Link>
                        {s.dataset_version !== null && <span className="text-stone-500"> v{s.dataset_version}</span>}
                      </td>
                      <td className="text-xs">{fmtStamp(s.evaluated_at)}</td>
                      <td><IdCell id={s.run_id} /></td>
                      <td><IdCell id={s.experiment_id} /></td>
                      <td><IdCell id={s.dataset_version_id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <BenchmarkLedger slug={m.slug} />

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Prompts"
            subtitle="Prompts written for this model"
            actions={
              <>
                <Link className={buttonClass("secondary", "sm")} to={`/prompts?model=${m.slug}`}>
                  Manage prompts
                </Link>
                <Link className={buttonClass("primary", "sm")} to={`/prompts/new?model=${m.slug}`}>
                  <Plus className="h-3.5 w-3.5" /> New prompt
                </Link>
                <ReloadButton size="sm" onReload={() => prompts.refetch()} busy={prompts.isFetching} />
              </>
            }
          />
          {!modelPrompts.length ? (
            <EmptyState
              title="No prompts for this model"
              description="Experiments use prompts that work with any model unless you add one here."
              action={
                <Link className="link" to={`/prompts/new?model=${m.slug}`}>
                  New prompt →
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base whitespace-nowrap">
                <thead>
                  <tr>
                    <th>Prompt</th>
                    <th>Prompt ID</th>
                    <th>Task</th>
                    <th className="text-right">Version</th>
                    <th>Used by</th>
                    <th>Created</th>
                    <th>Last updated</th>
                  </tr>
                </thead>
                <tbody>
                  {modelPrompts.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <Link
                          className="font-medium text-stone-900 hover:text-brand-700"
                          to={`/prompts/${p.slug}`}
                        >
                          {p.name}
                        </Link>
                      </td>
                      <td><IdCell id={p.id} /></td>
                      <td className="text-sm text-stone-700">{taskLabel(p.task_type)}</td>
                      <td className="text-right tabular-nums">
                        v{p.versions[0]?.version ?? 0}
                      </td>
                      <td className="text-sm">
                        {usedBy(p.versions.reduce((n, v) => n + v.experiments, 0))}
                      </td>
                      <td className="text-xs">{fmtStamp(p.created_at)}</td>
                      <td className="text-xs">{fmtStamp(lastUpdated(p))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Inference configs"
            subtitle={<code>{m.slug}--&lt;variant&gt;.yaml</code>}
            actions={
              <>
                <Link className={buttonClass("secondary", "sm")} to={`/configs?model=${m.slug}`}>
                  Manage configs
                </Link>
                <Link className={buttonClass("primary", "sm")} to={`/configs/new?model=${m.slug}`}>
                  <Plus className="h-3.5 w-3.5" /> New config
                </Link>
              </>
            }
          />
          {!configs.data?.length ? (
            <EmptyState
              title="No configs for this model"
              action={<Link className="link" to={`/configs/new?model=${m.slug}`}>New config →</Link>}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base whitespace-nowrap">
                <thead>
                  <tr>
                    <th>Config</th>
                    <th>Config ID</th>
                    <th className="text-right">Version</th>
                    <th className="text-right">Experiments</th>
                    <th className="text-right">Runs</th>
                    <th>Created</th>
                    <th>Last updated</th>
                    <th>Settings</th>
                  </tr>
                </thead>
                <tbody>
                  {configs.data.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link className="font-medium text-stone-900 hover:text-brand-700" to={`/configs/${encodeURIComponent(c.config_key)}`}>
                          {c.name}
                        </Link>
                        <div className="text-xs text-stone-500">{c.config_key}</div>
                      </td>
                      <td><IdCell id={c.config_uid ?? c.id} /></td>
                      <td className="text-right text-sm tabular-nums">v{c.version}</td>
                      <td className="text-right text-sm tabular-nums">{c.used_experiments || "—"}</td>
                      <td className="text-right text-sm tabular-nums">{c.used_runs || "—"}</td>
                      <td className="text-sm">{fmtStamp(c.first_created_at ?? c.created_at)}</td>
                      <td className="text-sm">{fmtStamp(c.created_at)}</td>
                      <td className="min-w-[20rem]"><ConfigSummary params={c.params} options={c.provider_options} max={3} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <ConnectionDetails deployments={m.deployments} providers={providers.data ?? []} selected={via?.id ?? null} />
      </div>
    </>
  );
}

const usedBy = (n: number) => (n ? `${n} experiment${n === 1 ? "" : "s"}` : "Not used yet");

// Latest of the prompt's own update, a new version or an in-place edit.
function lastUpdated(p: PromptTemplate): string {
  const times = [p.updated_at, p.created_at, ...p.versions.flatMap((v) => [v.created_at, v.edited_at])];
  return times.filter((t): t is string => !!t).sort().at(-1) ?? p.created_at;
}

function PriceHint({ onEdit }: { onEdit: () => void }) {
  return (
    <span>
      per 1M tokens ·{" "}
      <button type="button" className="font-medium text-brand-700 hover:underline" onClick={onEdit}>
        Edit
      </button>
    </span>
  );
}
