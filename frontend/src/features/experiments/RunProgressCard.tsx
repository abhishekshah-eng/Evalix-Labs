import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { ManifestRunEntry, Run, RunProgress } from "@/lib/api/types";
import { fmtCompact, fmtInt, fmtMs, fmtUsd } from "@/lib/format";

const fmtLeft = (s: number) =>
  s < 60
    ? "under a minute"
    : s < 3600
      ? `${Math.round(s / 60)} min`
      : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;

/** Time left at the pace so far; null until there's a pace to go on. */
function timeLeft(run: Run, done: number, total: number): string | null {
  if (!run.started_at || run.status !== "running" || done < 3 || done >= total)
    return null;
  const elapsed = (Date.now() - new Date(run.started_at).getTime()) / 1000;
  return elapsed > 0
    ? `~${fmtLeft(((total - done) * elapsed) / done)} left`
    : null;
}

export function RunProgressCard({
  run,
  progress,
  entry,
  className = "",
  hideLink = false,
}: {
  run: Run;
  progress?: RunProgress;
  entry?: ManifestRunEntry;
  className?: string;
  /** Already on the run's page. */
  hideLink?: boolean;
}) {
  const total = progress?.total || run.total_jobs;
  const succeeded = progress?.completed ?? 0;
  const failed = progress?.failed ?? 0;
  const running = progress?.by_status.running ?? 0;
  const done = succeeded + failed;
  const queued = Math.max(0, total - done - running);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const left = timeLeft(run, done, total);
  const errors = Object.entries(progress?.errors_by_code ?? {});
  const retries = Object.entries(progress?.failed_attempts_by_code ?? {});

  return (
    <Card className={`p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-base font-semibold text-stone-900">
              {run.model.display_name}
            </h3>
            <StatusBadge status={run.status} />
          </div>
          <div className="mt-0.5 truncate text-xs text-stone-500">
            {entry?.deployment.name} ·{" "}
            <span className="font-mono">
              {entry?.inference_config.config_key
                ? `${entry.inference_config.config_key}@v${entry.inference_config.version}`
                : entry?.inference_config.name}
            </span>
          </div>
        </div>
        {!hideLink && (run.status === "completed" || run.status === "evaluating") && (
          <Link to={`/runs/${run.id}`} className="link text-sm">
            View results →
          </Link>
        )}
      </div>

      {run.paused_reason && (
        <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="font-semibold">Paused: </span>
          {run.paused_reason}
        </div>
      )}
      {run.error && (
        <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {run.error}
        </div>
      )}

      <div className="mt-5 flex items-end justify-between gap-4">
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-bold tabular-nums tracking-tight text-stone-900">
            {pct}%
          </span>
          <span className="text-sm tabular-nums text-stone-500">
            {fmtInt(done)} of {fmtInt(total)} jobs
          </span>
        </div>
        {left && (
          <span className="text-xs font-medium text-stone-500">{left}</span>
        )}
      </div>

      <ProgressStack
        total={total}
        done={succeeded}
        failed={failed}
        pending={running}
      />

      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        <Legend color="bg-emerald-500" label="Done" n={succeeded} />
        {running > 0 && (
          <Legend color="bg-brand-400/60" label="In flight" n={running} />
        )}
        {failed > 0 && <Legend color="bg-rose-500" label="Failed" n={failed} />}
        <Legend color="bg-stone-300" label="Queued" n={queued} />
      </ul>

      <dl className="mt-5 grid grid-cols-2 divide-line rounded-lg border border-line sm:grid-cols-4 sm:divide-x">
        <Stat
          label="Tokens in / out"
          value={`${fmtCompact(progress?.input_tokens)} / ${fmtCompact((progress?.output_tokens ?? 0) + (progress?.reasoning_tokens ?? 0))}`}
        />
        <Stat label="Cost so far" value={fmtUsd(progress?.cost_usd ?? 0, 4)} />
        <Stat label="Avg latency" value={fmtMs(progress?.avg_latency_ms)} />
        <Stat label="p95 latency" value={fmtMs(progress?.p95_latency_ms)} />
      </dl>

      {(errors.length > 0 || retries.length > 0) && (
        <div className="mt-4 border-t border-stone-100 pt-3 text-xs">
          <div className="mb-1.5 font-semibold text-stone-700">
            Failure analysis
          </div>
          <div className="flex flex-wrap gap-1.5">
            {errors.map(([code, n]) => (
              <Badge key={`f-${code}`} tone="red">
                {code} · {n} failed
              </Badge>
            ))}
            {retries.map(([code, n]) => (
              <Badge key={`r-${code}`} tone="amber">
                {code} · {n} attempts
              </Badge>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export function Legend({
  color,
  label,
  n,
}: {
  color: string;
  label: string;
  n: number;
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${color}`} />
      {label}{" "}
      <span className="font-medium tabular-nums text-stone-900">
        {fmtInt(n)}
      </span>
    </li>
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
    <div className="px-3.5 py-2.5">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-stone-900">
        {value}
      </dd>
      {hint && <dd className="text-[11px] text-stone-400">{hint}</dd>}
    </div>
  );
}

/** Stacked bar with round ends: done (green), failed (red), in flight (fading). */
export function ProgressStack({
  total,
  done,
  failed = 0,
  pending = 0,
}: {
  total: number;
  done: number;
  failed?: number;
  pending?: number;
}) {
  const w = (n: number) => `${total ? Math.min(100, (n / total) * 100) : 0}%`;
  const layer =
    "absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out";
  return (
    <div
      className="relative mt-2.5 h-2 w-full overflow-hidden rounded-full bg-stone-100"
      role="progressbar"
      aria-valuenow={done + failed}
      aria-valuemax={total}
    >
      <div
        className={`${layer} animate-pulse bg-brand-400/40`}
        style={{ width: w(done + failed + pending) }}
      />
      <div
        className={`${layer} bg-rose-500`}
        style={{ width: w(done + failed) }}
      />
      <div
        className={`${layer} bg-gradient-to-r from-emerald-600 to-emerald-400`}
        style={{ width: w(done) }}
      />
    </div>
  );
}
