import clsx from "clsx";
import { Check, X } from "lucide-react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";

import { SelectControl, TableToolbar } from "@/components/ui/TableToolbar";

import { Badge, type Tone } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { ErrorState, Spinner } from "@/components/ui/States";
import { useRun, useRunSample, useRunSamples } from "@/hooks/queries";
import { assetThumbUrl, assetUrl } from "@/lib/api/endpoints";
import type { ScoreBand, ScoreOutcome } from "@/lib/api/types";
import { fmtCompact, fmtMs, fmtUsd, humanize } from "@/lib/format";

const OUTCOME: Record<ScoreOutcome, { tone: Tone; label: string }> = {
  correct: { tone: "green", label: "Correct" },
  incorrect: { tone: "red", label: "Incorrect" },
  invalid: { tone: "amber", label: "Unparsable" },
  inference_failed: { tone: "neutral", label: "No output" },
};

export function OutcomeBadge({ outcome }: { outcome: ScoreOutcome | null }) {
  if (!outcome) return <Badge>pending</Badge>;
  return <Badge tone={OUTCOME[outcome].tone}>{OUTCOME[outcome].label}</Badge>;
}

/** LLM-judge rows show the judge's score instead of right/wrong. */
export function JudgeScoreBadge({ outcome, score }: { outcome: ScoreOutcome | null; score: number | null | undefined }) {
  if (!outcome) return <Badge>pending</Badge>;
  if (outcome === "invalid") return <Badge tone="amber">Judge failed</Badge>;
  if (outcome === "inference_failed" || score === null || score === undefined) return <OutcomeBadge outcome={outcome} />;
  return <Badge tone={outcome === "correct" ? "green" : "neutral"} className="tabular-nums">{fmtNum(score)}</Badge>;
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Score filter for judged runs: a band of scores, or a row the judge or model failed on.
const SCORE_FILTER = [
  { value: "", label: "All scores" },
  { value: "full", label: "Full marks" },
  { value: "half_up", label: "Half or more" },
  { value: "below_half", label: "Below half" },
  { value: "invalid", label: "Judge failed" },
  { value: "inference_failed", label: "No output" },
];
const BANDS = ["full", "half_up", "below_half"];

// "1.2K / 845", or a dash before there's a result.
const tokens = (inp: number | null | undefined, out: number, known: number | null | undefined) =>
  inp === null || inp === undefined ? "—" : `${fmtCompact(inp)} / ${known === null || known === undefined ? "—" : fmtCompact(out)}`;

// Letters stay centred and bold; long answers (e.g. JSON) are cut to one line.
const answerCell = (v: string | null) =>
  (v?.length ?? 0) > 12
    ? "max-w-[16rem] truncate !whitespace-nowrap font-mono text-xs text-stone-600"
    : "text-center font-semibold";

/** One sample of a run at /runs/:id/samples/:jobId. */
export function SamplePage() {
  const { id: runId = "", jobId = "" } = useParams();
  const run = useRun(runId);
  const { data, isLoading, error } = useRunSample(runId, jobId);
  const listQuery = (useLocation().state as { from?: string } | null)?.from ?? "";
  const runName = run.data && `${run.data.run.model.display_name} on ${run.data.dataset.name}`;
  useCrumb(runName, `/runs/${runId}`);
  useCrumb(data && `Sample ${data.external_id}`);
  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} />;
  const s = data!;
  const choices = s.input.choices ?? [];
  return (
    <>
    <PageHeader
        back={{ to: `/runs/${runId}${listQuery}`, label: `Back to ${runName ?? "run"}` }}
      title={`Sample ${s.external_id}`}
    />
    <div className="space-y-6 rounded-lg border border-line bg-white p-6 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {s.score_details && isJudged(s.score_details) ? (
          <JudgeScoreBadge outcome={s.outcome} score={s.judge_score} />
        ) : (
          <OutcomeBadge outcome={s.outcome} />
        )}
        {s.subset && <Badge>{humanize(s.subset)}</Badge>}
        <Badge tone="neutral" className="font-mono">{s.external_id}</Badge>
        {s.finish_reason && <Badge tone="neutral">finish: {s.finish_reason}</Badge>}
        {s.latency_ms !== null && <Badge tone="neutral">{fmtMs(s.latency_ms)}</Badge>}
      </div>

      <section>
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Question</h3>
        <p className="whitespace-pre-wrap text-stone-900">{s.question}</p>
        <ol className="mt-3 space-y-1.5">
          {choices.map((c, i) => {
            const letter = "ABCDEFGHIJ"[i];
            const expected = letter === s.expected_answer;
            const picked = letter === s.extracted_answer;
            return (
              <li
                key={letter}
                className={clsx(
                  "flex gap-2 rounded-lg border px-3 py-2",
                  expected ? "border-emerald-300 bg-emerald-50" : picked ? "border-rose-300 bg-rose-50" : "border-stone-200",
                )}
              >
                <span className="font-semibold">{letter}.</span>
                <span className="flex-1">{c}</span>
                {expected && <span className="text-xs font-semibold text-emerald-700">reference</span>}
                {picked && <span className="text-xs font-semibold text-stone-700">model</span>}
              </li>
            );
          })}
        </ol>
      </section>

      <section>
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Model output</h3>
        <pre className="code-block">{s.output_text ?? "— no output —"}</pre>
        {s.score_details && !isJudged(s.score_details) && (
          <p className="mt-1 text-xs text-stone-500">Extraction method: {String(s.score_details.method ?? "—")}</p>
        )}
      </section>

      {!choices.length && s.reference?.answer !== undefined && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Reference</h3>
          <pre className="code-block max-h-64 overflow-auto">{String(s.reference.answer)}</pre>
        </section>
      )}

      {s.score_details && isJudged(s.score_details) && <JudgeVerdict details={s.score_details} />}

      {s.request && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Exact prompt sent</h3>
          <div className="space-y-2">
            {s.request.messages.map((m, i) => (
              <div key={i}>
                <div className="mb-0.5 text-[11px] font-semibold uppercase text-stone-400">{m.role}</div>
                {!!m.attachments?.length && (
                  <div className="mb-1.5 flex flex-wrap gap-2">
                    {m.attachments.map((a) =>
                      a.asset_id ? (
                        <a key={a.sha256} href={assetUrl(a.asset_id)} target="_blank" rel="noreferrer" title={`${a.mime} · ${a.sha256.slice(0, 12)}`}>
                          <img src={assetThumbUrl(a.asset_id, 240)} alt="Attached image" className="h-28 rounded-md border border-line object-cover" />
                        </a>
                      ) : (
                        <span key={a.sha256} className="font-mono text-xs text-stone-500">{a.sha256.slice(0, 12)}</span>
                      ),
                    )}
                  </div>
                )}
                <pre className="code-block max-h-64 overflow-auto">{m.content}</pre>
              </div>
            ))}
          </div>
          <p className="mt-1 font-mono text-xs text-stone-500">{JSON.stringify(s.request.params)}</p>
        </section>
      )}

      {s.attempts.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Failed attempts</h3>
          <ul className="space-y-1.5">
            {s.attempts.map((a) => (
              <li key={a.attempt} className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-900">
                <span className="font-semibold">#{a.attempt} {a.error_code}</span>
                {a.status_code && ` (HTTP ${a.status_code})`} — {a.error_message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
    </>
  );
}

export function SampleInspector({ runId, subset, onSubsetChange, subsets, scored = false }: {
  runId: string;
  subset: string;
  onSubsetChange: (s: string) => void;
  subsets: string[];
  /** Scored by an LLM judge: show scores and filter by score. */
  scored?: boolean;
}) {
  // Filters live in the URL so coming back from a sample restores the same list.
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const scoreFilter = params.get("score") ?? "";
  const band = (scored && BANDS.includes(scoreFilter) ? scoreFilter : "") as ScoreBand | "";
  const outcome = (
    scored ? (BANDS.includes(scoreFilter) ? "" : scoreFilter) : (params.get("outcome") ?? "")
  ) as ScoreOutcome | "";
  const search = params.get("q") ?? "";
  const offset = Number(params.get("offset") ?? 0) || 0;
  const setParam = (key: string, value: string | number) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value) next.set(key, String(value));
        else next.delete(key);
        if (key !== "offset") next.delete("offset");
        return next;
      },
      { replace: true },
    );
  const limit = 25;
  const { data, isLoading, error, isFetching, refetch } = useRunSamples(runId, { subset, outcome, band, search, limit, offset });

  return (
    <div>
      <TableToolbar
        q={search}
        onQ={(v) => {
          setParam("q", v);
        }}
        placeholder="Search question text or sample ID"
        summary={isFetching ? "updating…" : undefined}
        onReload={() => refetch()}
        reloading={isFetching}
      >
        {subsets.length > 0 && (
          <SelectControl
            label="Subject"
            className="max-w-[14rem]"
            value={subset}
            onChange={(v) => {
              onSubsetChange(v);
            }}
            options={[{ value: "", label: "All subjects" }, ...subsets.map((x) => ({ value: x, label: humanize(x) }))]}
          />
        )}
        {scored ? (
          <SelectControl label="Score" value={scoreFilter} onChange={(v) => setParam("score", v)} options={SCORE_FILTER} />
        ) : (
          <SelectControl<ScoreOutcome | "">
            label="Outcome"
            value={outcome}
            onChange={(v) => {
              setParam("outcome", v);
            }}
            options={[{ value: "", label: "All outcomes" }, ...Object.entries(OUTCOME).map(([k, v]) => ({ value: k as ScoreOutcome, label: v.label }))]}
          />
        )}
      </TableToolbar>
      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Question</th>
                  {subsets.length > 0 && <th>Subject</th>}
                  <th className="text-center">Ref</th>
                  <th className="text-center">Model</th>
                  <th>{scored ? "Score" : "Outcome"}</th>
                  <th className="text-right" title="The evaluated model's input / output tokens (output includes thinking)">Model tokens</th>
                  <th className="text-right">{scored ? "Model latency" : "Latency"}</th>
                  {scored && (
                    <>
                      <th className="text-right" title="The judge model's input / output tokens">Judge tokens</th>
                      <th className="text-right">Judge latency</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {data!.items.map((r) => (
                  <tr key={r.job_id} className="cursor-pointer" onClick={() => navigate(`/runs/${runId}/samples/${r.job_id}`, { state: { from: window.location.search } })}>
                    <td className="max-w-md truncate !whitespace-nowrap" title={r.question ?? ""}>{r.question}</td>
                    {subsets.length > 0 && <td className="text-xs text-stone-500">{humanize(r.subset ?? "")}</td>}
                    <td className={answerCell(r.expected_answer)} title={r.expected_answer ?? ""}>{r.expected_answer}</td>
                    <td className={answerCell(r.extracted_answer)} title={r.extracted_answer ?? ""}>{r.extracted_answer ?? "—"}</td>
                    <td>{scored ? <JudgeScoreBadge outcome={r.outcome} score={r.judge_score} /> : <OutcomeBadge outcome={r.outcome} />}{r.error_code && <span className="ml-1 text-xs text-rose-600">{r.error_code}</span>}</td>
                    <td className="text-right tabular-nums text-xs">{tokens(r.input_tokens, (r.output_tokens ?? 0) + (r.reasoning_tokens ?? 0), r.output_tokens)}</td>
                    <td className="text-right tabular-nums text-xs">{fmtMs(r.latency_ms)}</td>
                    {scored && (
                      <>
                        <td className="text-right tabular-nums text-xs">{tokens(r.judge_input_tokens, r.judge_output_tokens ?? 0, r.judge_output_tokens)}</td>
                        <td className="text-right tabular-nums text-xs">{fmtMs(r.judge_latency_ms)}</td>
                      </>
                    )}
                  </tr>
                ))}
                {!data!.items.length && (
                  <tr><td colSpan={(scored ? 9 : 7) - (subsets.length ? 0 : 1)} className="py-8 text-center text-stone-500">No samples match these filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination total={data!.total} limit={limit} offset={offset} onChange={(o) => setParam("offset", o)} />
        </>
      )}
    </div>
  );
}

const isJudged = (d: Record<string, unknown>) => "judge_reply" in d || "judge_error" in d;

/** What the LLM judge decided for this row, and its raw reply. */
function JudgeVerdict({ details: d }: { details: Record<string, unknown> }) {
  const fields = (d.fields ?? null) as Record<string, boolean> | null;
  const error = d.judge_error as string | undefined;
  const meta = [
    d.verdict !== undefined && d.verdict !== null && `verdict ${JSON.stringify(d.verdict)}`,
    d.judge_input_tokens !== undefined && `${fmtCompact(Number(d.judge_input_tokens))} in · ${fmtCompact(Number(d.judge_output_tokens ?? 0))} out`,
    typeof d.judge_cost_usd === "number" && fmtUsd(d.judge_cost_usd, 4),
    typeof d.judge_latency_ms === "number" && fmtMs(d.judge_latency_ms),
    Number(d.judge_attempts ?? 1) > 1 && `${d.judge_attempts} attempts`,
  ].filter(Boolean);
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Judge</h3>
      {error ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">The judge couldn't grade this row: {error}</p>
      ) : (
        d.reasoning ? <p className="whitespace-pre-wrap text-stone-800">{String(d.reasoning)}</p> : null
      )}
      {fields && Object.keys(fields).length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {Object.entries(fields).map(([k, ok]) => (
            <li
              key={k}
              className={clsx(
                "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs",
                ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800",
              )}
            >
              {ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
              {k}
            </li>
          ))}
        </ul>
      )}
      {meta.length > 0 && <p className="mt-2 text-xs text-stone-500">{meta.join(" · ")}</p>}
      {typeof d.judge_reply === "string" && d.judge_reply && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-stone-600 hover:text-stone-900">Raw judge reply</summary>
          <pre className="code-block mt-1.5 max-h-64 overflow-auto">{d.judge_reply}</pre>
        </details>
      )}
    </section>
  );
}
