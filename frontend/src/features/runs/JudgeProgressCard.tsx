import { useMutation } from "@tanstack/react-query";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { HollowProgress } from "@/components/ui/HollowProgress";
import { Legend, Stat } from "@/features/experiments/RunProgressCard";
import { versionName } from "@/features/evaluators/verdict";
import { runsApi } from "@/lib/api/endpoints";
import type { EvaluationRun } from "@/lib/api/types";
import { fmtCompact, fmtInt, fmtMs, fmtUsd } from "@/lib/format";

type Snapshot = {
  judge?: { name?: string };
  model?: { display_name?: string };
};

const STATUS: Record<
  EvaluationRun["status"],
  { tone: "brand" | "green" | "red" | "neutral"; label: string }
> = {
  pending: { tone: "neutral", label: "queued" },
  running: { tone: "brand", label: "grading" },
  completed: { tone: "green", label: "done" },
  failed: { tone: "red", label: "stopped" },
};

/** The LLM judge grading a run's outputs: waiting for inference, grading, or stopped. */
export function JudgeProgressCard({
  evaluation: e,
  evaluator,
  onChange,
}: {
  /** The judge's evaluation, once inference has finished. */
  evaluation?: EvaluationRun;
  /** `judge:<slug>`, for the waiting state. */
  evaluator: string;
  onChange: () => void;
}) {
  const resume = useMutation({
    mutationFn: () => runsApi.resumeEvaluation(e!.id),
    onSuccess: onChange,
  });
  const snap = (e?.config ?? {}) as Snapshot;
  const version = Number((e?.evaluator_version ?? "").replace(/^v/, "")) || 1;
  const title = snap.judge?.name
    ? versionName(snap.judge.name, version)
    : evaluator.replace(/^judge:/, "");
  const p = e?.metrics?.progress;
  const u = e?.metrics?.judge;
  const finished = e?.status === "completed" ? (u?.calls ?? 0) : 0;
  const total = p?.total ?? finished;
  const done = p?.done ?? finished;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const status = e
    ? STATUS[e.status]
    : { tone: "neutral" as const, label: "waiting" };

  return (
    <Card className="h-full p-5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="truncate text-base font-semibold text-stone-900">
            {title}
          </h3>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <div className="mt-0.5 truncate text-xs text-stone-500">
          LLM judge
          {snap.model?.display_name ? ` · ${snap.model.display_name}` : ""}
        </div>
      </div>

      {!e ? (
        <p className="mt-5 text-sm text-stone-500">
          Grading starts on its own when inference finishes.
        </p>
      ) : (
        <>
          <div className="mt-5 flex items-baseline gap-2">
            <span className="text-3xl font-bold tabular-nums tracking-tight text-stone-900">
              {pct}%
            </span>
            <span className="text-sm tabular-nums text-stone-500">
              {total
                ? `${fmtInt(done)} of ${fmtInt(total)} rows graded`
                : "Starting…"}
            </span>
          </div>
          <div className="mt-2.5">
            <HollowProgress
              total={total || 1}
              done={done}
              failed={0}
              tone="blue"
            />
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
            <Legend color="bg-blue-500" label="Graded" n={done} />
            <Legend
              color="bg-stone-300"
              label="Left"
              n={Math.max(0, total - done)}
            />
          </ul>
          <dl className="mt-5 grid grid-cols-2 divide-line rounded-lg border border-line sm:grid-cols-4 sm:divide-x">
            <Stat
              label="Tokens in / out"
              value={`${fmtCompact(u?.input_tokens ?? 0)} / ${fmtCompact(u?.output_tokens ?? 0)}`}
            />
            <Stat
              label={e.status === "completed" ? "Cost" : "Cost so far"}
              value={fmtUsd(u?.cost_usd ?? 0, 4)}
            />
            <Stat label="Avg latency" value={fmtMs(u?.avg_latency_ms)} />
            <Stat label="p95 latency" value={fmtMs(u?.p95_latency_ms)} />
          </dl>
          {e.status === "failed" ? (
            <div className="mt-4 rounded-lg bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <div className="line-clamp-3 break-words" title={e.error ?? ""}>
                {e.error}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="text-rose-700">
                  Graded rows are kept. Resume grades only the rest.
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={resume.isPending}
                  onClick={() => resume.mutate()}
                >
                  Resume
                </Button>
              </div>
            </div>
          ) : e.status === "completed" ? null : (
            <p className="mt-4 text-xs text-stone-500">
              Rows are saved as they're graded. Scores appear below when it
              finishes.
            </p>
          )}
        </>
      )}
    </Card>
  );
}
