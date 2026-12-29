import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";

import { Badge } from "@/components/ui/Badge";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { HollowProgress } from "@/components/ui/HollowProgress";
import { PageHeader } from "@/components/ui/PageHeader";
import { ScoreBar } from "@/components/ui/ScoreBar";
import { StatTile } from "@/components/ui/StatTile";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfigSummary } from "@/features/configs/ConfigSummary";
import { useMutation } from "@tanstack/react-query";

import { ManifestCard } from "@/features/experiments/ManifestCard";
import { RunProgressCard } from "@/features/experiments/RunProgressCard";
import { DeleteButton } from "@/features/trash/TrashActions";
import { useDatasets, useEvaluations, useExperiment, useExperimentAction, useExperimentProgress, useRun } from "@/hooks/queries";
import { runsApi } from "@/lib/api/endpoints";
import type { EvaluationMetrics, EvaluationRun } from "@/lib/api/types";
import { fmtCompact, fmtMs, fmtPct, fmtScore, fmtUsd } from "@/lib/format";

import { SampleInspector } from "./SampleInspector";
import { JudgeProgressCard } from "./JudgeProgressCard";
import { RunDetailsCard } from "./RunDetailsCard";
import { ScoreDialog } from "./ScoreDialog";
import { SubjectBreakdown } from "./SubjectBreakdown";

const pct = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);

export function RunPage() {
  const { id = "" } = useParams();
  const run = useRun(id);
  const datasets = useDatasets();
  const evaluations = useEvaluations(id);
  const active = !!run.data && LIVE_RUN.includes(run.data.run.status);
  const experimentId = run.data?.run.experiment_id ?? "";
  const progress = useExperimentProgress(experimentId, active);
  const experiment = useExperiment(experimentId);
  const action = useExperimentAction(experimentId);
  const [scoring, setScoring] = useState(false);
  const [params, setParams] = useSearchParams();
  const raw = params.get("subset") ?? "";
  const subset = raw === "all" ? "" : raw; // samples with no subject are grouped as "all"
  const setSubset = (s: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (s) next.set("subset", s);
        else next.delete("subset");
        next.delete("offset");
        return next;
      },
      { replace: true },
    );
  useCrumb(run.data && `${run.data.run.model.display_name} on ${run.data.dataset.name}`);
  const inspectorRef = useRef<HTMLDivElement>(null);
  const latest = evaluations.data?.[0];
  // Inference and LLM-judge grading side by side.
  const judgeEval = latest?.evaluator.startsWith("judge:") ? latest : undefined;
  const judgeCard = !!judgeEval || !!run.data?.protocol.evaluator?.startsWith("judge:");
  const { refetch } = run;
  // A re-score doesn't change the run's status, so reload the scores when it finishes.
  useEffect(() => {
    if (latest?.status === "completed" && run.data && latest.id !== run.data.evaluation?.id) void refetch();
  }, [latest?.status, latest?.id, run.data, refetch]);

  if (run.isLoading) return <Spinner />;
  if (run.error) return <ErrorState error={run.error} />;
  const d = run.data!;
  const metrics = d.evaluation?.metrics;
  const scored = metrics?.primary_metric === "mean_score";
  const version = datasets.data?.find((x) => x.slug === d.dataset.slug)?.versions.find((v) => v.version === d.dataset.version);
  const subsetCategory = Object.fromEntries(Object.entries(version?.subsets ?? {}).map(([k, v]) => [k, v.category]));
  const cfg = d.manifest_entry.inference_config;

  const control = (a: "pause" | "resume" | "cancel") =>
    action.mutate(a, { onSuccess: () => { void run.refetch(); void progress.refetch(); void experiment.refetch(); } });

  const selectSubset = (s: string) => {
    setSubset(s);
    inspectorRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <>
      <PageHeader
        back={{ to: "/experiments", label: "Back to experiment runs" }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Link to={`/models/${d.manifest_entry.model.slug}`} className="hover:text-brand-700">{d.run.model.display_name}</Link>
            <span className="text-stone-300">on</span>
            <Link to={`/leaderboard/${d.dataset.slug}`} className="hover:text-brand-700">{d.dataset.name}</Link>
          </span>
        }
        actions={
          <>
            {["running", "pending"].includes(d.run.status) && (
              <Button variant="secondary" onClick={() => control("pause")} loading={action.isPending}>Pause</Button>
            )}
            {d.run.status === "paused" && <Button onClick={() => control("resume")} loading={action.isPending}>Resume</Button>}
            {LIVE_RUN.includes(d.run.status) && (
              <Button variant="danger" onClick={() => control("cancel")} loading={action.isPending}>Cancel</Button>
            )}
            {d.run.status === "completed" && (
              <Button
                variant="secondary"
                disabled={latest?.status === "pending" || latest?.status === "running"}
                onClick={() => setScoring(true)}
                title="Score the stored outputs with a built-in evaluator or an LLM judge"
              >
                Score with…
              </Button>
            )}
            {experiment.data && (
              <DeleteButton kind="experiments" id={experiment.data.id} name={experiment.data.name} back="/experiments" />
            )}
          </>
        }
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <StatusBadge status={d.run.status} />
          <Link to={`/prompts/${d.prompt.slug}`}>
            <Badge tone="neutral"><Tag>Prompt</Tag>{d.prompt.slug} v{d.prompt.version}</Badge>
          </Link>
          <Badge tone="neutral"><Tag>Shots</Tag>{d.protocol.num_shots}</Badge>
          <Link to={cfg.config_key ? `/configs?model=${d.manifest_entry.model.slug}` : "#"}>
            <Badge tone="brand"><Tag>Config</Tag>{cfg.config_key ? `${cfg.config_key} v${cfg.version}` : cfg.name}</Badge>
          </Link>
          <ConfigSummary params={cfg.params} options={cfg.provider_options ? { [d.manifest_entry.deployment.adapter]: cfg.provider_options[d.manifest_entry.deployment.adapter] ?? {} } : undefined} />
          {(d.evaluation || d.protocol.evaluator) && (
            <Badge tone="violet">
              <Tag>{judgeCard ? "Judge" : "Evaluator"}</Tag>
              {d.evaluation ? `${d.evaluation.evaluator.replace(/^judge:/, "")} ${d.evaluation.evaluator_version}` : String(d.protocol.evaluator).replace(/^judge:/, "")}
            </Badge>
          )}
        </div>
      </PageHeader>

      <ScoreDialog
        runId={id}
        current={d.evaluation?.evaluator ?? latest?.evaluator ?? "exact_match"}
        open={scoring}
        onClose={() => setScoring(false)}
        onStarted={() => void evaluations.refetch()}
      />
      {action.error && <ErrorState error={action.error} />}
      <div className="mb-6 grid items-stretch gap-6 lg:grid-cols-2">
        <RunProgressCard
          run={d.run}
          progress={progress.data?.runs.find((p) => p.run_id === d.run.id)}
          entry={d.manifest_entry}
          className="h-full"
          hideLink
        />
        {judgeCard && (
          <JudgeProgressCard
            evaluation={judgeEval}
            evaluator={judgeEval?.evaluator ?? d.protocol.evaluator}
            onChange={() => void evaluations.refetch()}
          />
        )}
      </div>
      {latest && !judgeEval && <EvaluationStatusPanel evaluation={latest} onChange={() => void evaluations.refetch()} />}

      {!metrics ? (
        !LIVE_RUN.includes(d.run.status) && <Card>
          <EmptyState title={d.run.status === "evaluating" ? "Scoring in progress…" : "No evaluation yet"} description="Scores appear when all inference jobs have finished and the evaluator has run." />
        </Card>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-6">
            <div className="col-span-2 rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
              <div className="text-xs font-medium text-stone-500">{scored ? "Mean score" : "Accuracy"}</div>
              <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
                {fmtScore(pct(metrics.accuracy))}
                {scored && <span className="ml-1 text-base font-medium text-stone-400">/ 100</span>}
              </div>
              <div className="text-xs text-stone-500">
                95% CI {fmtScore(pct(metrics.ci95?.[0]))}–{fmtScore(pct(metrics.ci95?.[1]))} ·{" "}
                {scored && metrics.score_bands
                  ? `${metrics.score_bands.full} full marks · ${metrics.score_bands.half_up} half or more · ${metrics.score_bands.below_half} below half`
                  : `${metrics.correct}/${metrics.answered} correct`}
              </div>
            </div>
            {metrics.judge ? (
              <StatTile
                label="Judge cost"
                value={fmtUsd(metrics.judge.cost_usd, 4)}
                hint={`${fmtCompact(metrics.judge.calls)} calls · ${fmtCompact(metrics.judge.input_tokens)} in · ${fmtCompact(metrics.judge.output_tokens)} out`}
              />
            ) : (
              <StatTile label="Macro (subject mean)" value={fmtScore(pct(metrics.macro_accuracy))} />
            )}
            <StatTile label="Coverage" value={fmtPct(metrics.coverage, 1)} hint={metrics.inference_failed ? `${metrics.inference_failed} without output` : "all answered"} />
            {metrics.judge ? (
              <StatTile label="Judge failed" value={fmtCompact(metrics.judge.failed)} hint="rows left out of the mean" />
            ) : (
              <StatTile label="Unparsable" value={fmtPct(metrics.invalid_rate, 1)} hint={`${metrics.invalid} outputs`} />
            )}
            <StatTile label="Cost" value={fmtUsd(metrics.usage?.cost_usd, 4)} hint={`${fmtCompact(metrics.usage?.input_tokens)} in · ${fmtCompact((metrics.usage?.output_tokens ?? 0) + (metrics.usage?.reasoning_tokens ?? 0))} out`} />
          </div>

          {!!Object.keys(metrics.by_field ?? {}).length && <FieldBreakdown byField={metrics.by_field!} />}

          <div className="mb-6 grid gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader title="By category" />
              <ul className="space-y-3 p-5">
                {Object.entries(metrics.by_category).map(([c, g]) => (
                  <li key={c}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="font-medium text-stone-700">{c}</span>
                      <span className="text-xs text-stone-500">n={g.answered}</span>
                    </div>
                    <ScoreBar score={pct(g.accuracy)} ci={g.ci95 ? [g.ci95[0] * 100, g.ci95[1] * 100] : null} width="w-full" />
                  </li>
                ))}
              </ul>
              <div className="border-t border-stone-100 px-5 py-3 text-xs text-stone-500">
                Latency p50 {fmtMs(metrics.usage?.p50_latency_ms)} · p95 {fmtMs(metrics.usage?.p95_latency_ms)}
              </div>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader title="By subject" subtitle="Click a subject to inspect its samples" />
              <SubjectBreakdown
                bySubset={metrics.by_subset}
                subsetCategory={subsetCategory}
                onSelect={selectSubset}
                onReload={() => run.refetch()}
                reloading={run.isFetching}
                metricLabel={scored ? "Mean score" : "Accuracy"}
              />
            </Card>
          </div>
        </>
      )}

      <div ref={inspectorRef}>
        <Card>
          <CardHeader title="Sample inspector" subtitle="Every question, the exact prompt, the raw output and how it was scored" />
          <SampleInspector runId={id} subset={subset} onSubsetChange={setSubset} subsets={Object.keys(metrics?.by_subset ?? {}).filter((k) => k !== "all").sort()} scored={scored} />
        </Card>
      </div>

      {experiment.data && (
        <>
          <ManifestCard experiment={experiment.data} className="mt-6" />
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <RunDetailsCard run={d.run} entry={d.manifest_entry} experiment={experiment.data} />
          </div>
        </>
      )}
    </>
  );
}

const ACTIVE = ["pending", "running"];

/** The small label inside a header tag: what the value is. */
function Tag({ children }: { children: string }) {
  return <span className="mr-1.5 font-sans font-normal opacity-60">{children}</span>;
}
// Inference still going (or waiting): show the live progress card, as the experiment page does.
const LIVE_RUN = ["pending", "running", "paused"];

/** Judge progress while scoring, and what went wrong when it didn't finish. */
function EvaluationStatusPanel({ evaluation: e, onChange }: { evaluation: EvaluationRun; onChange: () => void }) {
  const resume = useMutation({ mutationFn: () => runsApi.resumeEvaluation(e.id), onSuccess: onChange });
  const judge = e.evaluator.startsWith("judge:");
  const name = `${e.evaluator}@${e.evaluator_version}`;
  if (ACTIVE.includes(e.status)) {
    const p = e.metrics?.progress;
    return (
      <Card className="mb-6">
        <div className="px-5 py-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium text-stone-900">
              Scoring with <span className="font-mono">{name}</span>
            </span>
            <span className="tabular-nums text-stone-500">
              {p ? `${fmtCompact(p.done)} / ${fmtCompact(p.total)}` : "Starting…"}
            </span>
          </div>
          <HollowProgress total={p?.total ?? 1} done={p?.done ?? 0} failed={0} />
          {judge && <p className="mt-2 text-xs text-stone-500">Rows are saved as they're graded. The scores below update when it finishes.</p>}
        </div>
      </Card>
    );
  }
  const retry = judge && (
    <Button size="sm" variant="secondary" loading={resume.isPending} onClick={() => resume.mutate()}>
      {e.status === "failed" ? "Resume" : "Retry these rows"}
    </Button>
  );
  if (e.status === "failed")
    return (
      <Banner tone="error" className="mb-6" title={`Scoring with ${name} failed`} action={retry}>
        {e.error}
      </Banner>
    );
  const failed = e.metrics?.judge?.failed ?? 0;
  if (failed > 0)
    return (
      <Banner tone="warning" className="mb-6" title={`The judge couldn't grade ${fmtCompact(failed)} rows`} action={retry}>
        They're left out of the mean score. Filter the sample inspector by Judge failed to see why.
      </Banner>
    );
  return null;
}

/** Per-field accuracy from judges that report which fields matched. */
function FieldBreakdown({ byField }: { byField: NonNullable<EvaluationMetrics["by_field"]> }) {
  const rows = Object.entries(byField).sort(([, a], [, b]) => (a.accuracy ?? 0) - (b.accuracy ?? 0));
  return (
    <Card className="mb-6">
      <CardHeader title="By field" subtitle="How often each field matched the reference, as judged. Weakest first." />
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-stone-500">
            <th className="px-5 py-2">Field</th>
            <th className="px-2 py-2">Match rate</th>
            <th className="px-5 py-2 text-right">Matched</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, f]) => (
            <tr key={k} className="border-b border-stone-100 last:border-0">
              <td className="px-5 py-2.5 font-mono text-xs text-stone-800">{k}</td>
              <td className="px-2 py-2.5">
                <ScoreBar score={pct(f.accuracy)} width="w-full max-w-md" />
              </td>
              <td className="px-5 py-2.5 text-right tabular-nums text-stone-600">
                {fmtCompact(f.correct)} / {fmtCompact(f.total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
