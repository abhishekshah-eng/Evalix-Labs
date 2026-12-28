import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/States";
import { versionName } from "@/features/evaluators/verdict";
import { useEvaluators, useJudges, useRescore } from "@/hooks/queries";
import { runsApi } from "@/lib/api/endpoints";
import type { JudgeTrialRow, UUID } from "@/lib/api/types";
import { fmtCompact, fmtInt, fmtUsd } from "@/lib/format";

const isJudge = (name: string) => name.startsWith("judge:");

/** Choose an evaluator and score the run's stored outputs with it. */
export function ScoreDialog({
  runId,
  current,
  open,
  onClose,
  onStarted,
}: {
  runId: UUID;
  current: string;
  open: boolean;
  onClose: () => void;
  onStarted: () => void;
}) {
  const evaluators = useEvaluators();
  const judges = useJudges();
  const rescore = useRescore(runId);
  const [evaluator, setEvaluator] = useState(current);
  useEffect(() => {
    if (open) setEvaluator(current);
  }, [open, current]);

  const judged = isJudge(evaluator);
  const estimate = useQuery({
    queryKey: ["runs", runId, "estimate", evaluator],
    queryFn: () => runsApi.estimateJudge(runId, evaluator),
    enabled: open && judged,
    retry: false,
  });
  const trial = useMutation({
    mutationFn: () => runsApi.tryJudge(runId, evaluator, 5),
  });
  useEffect(() => trial.reset(), [evaluator]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () =>
    rescore.mutate(evaluator, {
      onSuccess: () => {
        onStarted();
        onClose();
      },
    });

  const e = estimate.data;
  return (
    <Dialog open={open} onClose={onClose} title="Score this run" wide>
      <div className="space-y-5">
        <Field
          label="Evaluator"
          hint="Scores the outputs already stored for this run. The model isn't called again."
        >
          <Select
            className={`${inputClass} w-full`}
            value={evaluator}
            onChange={(ev) => setEvaluator(ev.target.value)}
          >
            <optgroup label="Built-in">
              {evaluators.data?.map((ev) => (
                <option
                  key={ev.name}
                  value={ev.name}
                  data-hint={`v${ev.version}`}
                >
                  {ev.name}
                </option>
              ))}
            </optgroup>
            {!!judges.data?.length && (
              <optgroup label="LLM judges">
                {judges.data.map((j) => (
                  <option
                    key={j.id}
                    value={`judge:${j.slug}`}
                    data-hint={`v${j.versions[0]?.version ?? 1}`}
                  >
                    {versionName(j.name, j.versions[0]?.version ?? 1)}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        </Field>

        {!judged ? (
          <p className="text-sm text-stone-600">
            Built-in evaluators run in seconds and make no API calls.
          </p>
        ) : estimate.isLoading ? (
          <Spinner />
        ) : estimate.error ? (
          <Banner tone="error" title="This judge can't be used yet">
            {(estimate.error as Error).message}{" "}
            <Link
              className="font-medium underline"
              to={`/evaluators/judges/${evaluator.slice(6)}`}
            >
              Open the judge
            </Link>
          </Banner>
        ) : (
          e && (
            <>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat
                  label="Judge calls"
                  value={fmtInt(e.calls)}
                  hint="one per answered row"
                />
                <Stat label="Judge model" value={e.judge_model} />
                <Stat
                  label="Est. tokens"
                  value={`${fmtCompact(e.input_tokens)} in`}
                  hint={`~${fmtCompact(e.output_tokens)} out`}
                />
                <Stat
                  label="Est. cost"
                  value={
                    e.cost_usd === null ? "—" : `~${fmtUsd(e.cost_usd, 2)}`
                  }
                  hint="from list prices"
                />
              </dl>
              <div className="rounded-lg border border-line">
                <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-stone-900">
                      Try it on 5 rows first
                    </div>
                    <div className="text-xs text-stone-500">
                      Grades the first 5 answers now. Nothing is saved.
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={trial.isPending}
                    onClick={() => trial.mutate()}
                  >
                    {trial.data ? "Try again" : "Try on 5 rows"}
                  </Button>
                </div>
                {trial.error && (
                  <div className="p-4">
                    <Banner tone="error" compact>
                      {(trial.error as Error).message}
                    </Banner>
                  </div>
                )}
                {trial.data && <TrialTable rows={trial.data.rows} />}
              </div>
            </>
          )
        )}

        {rescore.error && (
          <Banner tone="error" compact>
            {(rescore.error as Error).message}
          </Banner>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={rescore.isPending}
            disabled={judged && !e}
            onClick={start}
          >
            {judged && e ? `Score ${fmtInt(e.calls)} rows` : "Score"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-line px-3 py-2.5">
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd
        className="mt-0.5 truncate text-sm font-semibold tabular-nums text-stone-900"
        title={value}
      >
        {value}
      </dd>
      {hint && <dd className="text-xs text-stone-500">{hint}</dd>}
    </div>
  );
}

function TrialTable({ rows }: { rows: JudgeTrialRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length)
    return (
      <p className="p-4 text-sm text-stone-500">
        This run has no answers to grade.
      </p>
    );
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs font-medium text-stone-500">
          <th className="px-4 py-2">Record</th>
          <th className="px-2 py-2">Verdict</th>
          <th className="px-2 py-2">Reasoning</th>
          <th className="px-4 py-2 text-right">Cost</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <Fragment key={r.sample_id}>
            <tr
              className="cursor-pointer border-b border-stone-100 align-top hover:bg-stone-50"
              onClick={() => setOpen(open === r.sample_id ? null : r.sample_id)}
            >
              <td className="px-4 py-2.5 font-mono text-xs text-stone-600">
                {r.external_id}
              </td>
              <td className="px-2 py-2.5">
                <Verdict row={r} />
              </td>
              <td className="px-2 py-2.5 text-stone-700">
                <div className="line-clamp-2">
                  {r.error ?? r.reasoning ?? "—"}
                </div>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-stone-600">
                {fmtUsd(r.cost_usd, 4)}
              </td>
            </tr>
            {open === r.sample_id && (
              <tr className="border-b border-stone-100 bg-stone-50">
                <td colSpan={4} className="px-4 py-3">
                  <div className="mb-1 text-xs font-medium text-stone-500">
                    Judge reply
                  </div>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-white p-3 font-mono text-xs text-stone-800">
                    {r.reply ?? "—"}
                  </pre>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function Verdict({ row }: { row: JudgeTrialRow }) {
  if (row.correct === null)
    return (
      <span className="whitespace-nowrap text-xs font-medium text-amber-700">
        Judge failed
      </span>
    );
  const failed = row.fields
    ? Object.values(row.fields).filter((v) => !v).length
    : 0;
  const extra = [
    typeof row.verdict === "number" && `score ${row.verdict}`,
    failed > 0 && `${failed} field${failed > 1 ? "s" : ""} off`,
  ].filter(Boolean);
  return (
    <div className="whitespace-nowrap text-xs">
      <span
        className={`inline-flex items-center gap-1 font-medium ${row.correct ? "text-emerald-700" : "text-rose-700"}`}
      >
        {row.correct ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <X className="h-3.5 w-3.5" />
        )}
        {row.correct ? "Pass" : "Fail"}
      </span>
      {extra.length > 0 && (
        <div className="mt-0.5 text-stone-500">{extra.join(" · ")}</div>
      )}
    </div>
  );
}
