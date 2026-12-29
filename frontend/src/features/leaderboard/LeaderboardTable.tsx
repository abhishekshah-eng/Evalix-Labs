import { Link, useNavigate } from "react-router-dom";

import { StatusDot } from "@/components/ui/Badge";
import { ScoreValue } from "@/components/ui/ScoreValue";
import { EmptyState } from "@/components/ui/States";
import { CompareButton } from "@/features/compare/CompareButton";
import { ModelCell } from "@/features/models/ModelCell";
import type { BoardRow } from "@/lib/api/types";
import { fmtPct, fmtUsd } from "@/lib/format";
import { blendedPrice } from "@/lib/models";

import { conditionsSummary } from "./ConditionsBadge";

export function LeaderboardTable({ rows }: { rows: BoardRow[] }) {
  const navigate = useNavigate();
  if (!rows.length) {
    return (
      <EmptyState
        title="No evaluated models yet"
        description="Run a benchmark experiment — results appear here as soon as scoring finishes."
        action={
          <Link className="link" to="/experiments/new">
            Run a benchmark →
          </Link>
        }
      />
    );
  }
  // several benchmarks at once: name each row's benchmark
  const multi = new Set(rows.map((r) => r.benchmark?.slug)).size > 1;

  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th className="w-12">Rank ↓</th>
            <th>Model</th>
            {multi && <th>Benchmark</th>}
            <th>Score</th>
            <th title="3:1 input:output blend, USD per 1M tokens">Blended $ / 1M</th>
            <th>Evidence</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.run_id} className="cursor-pointer" onClick={() => navigate(`/runs/${r.run_id}`)}>
              <td className="text-stone-500">#{r.rank}</td>
              <td onClick={(e) => e.stopPropagation()}>
                <ModelCell
                  slug={r.model.slug}
                  name={r.model.display_name}
                  provider={r.model.provider}
                  detail={r.model.model_type === "open_weight" ? "Open weight" : "Proprietary"}
                />
              </td>
              {multi && (
                <td onClick={(e) => e.stopPropagation()}>
                  <Link to={`/leaderboard/${r.benchmark?.slug}`} className="text-sm text-stone-800 hover:text-brand-700 hover:underline">
                    {r.benchmark?.name}
                  </Link>
                </td>
              )}
              <td>
                <ScoreValue score={r.score} />
                <div className="text-[11px] tabular-nums text-stone-500">
                  {r.ci95 ? `±${((r.ci95[1] - r.ci95[0]) / 2).toFixed(1)} · n=${r.answered.toLocaleString()}` : `n=${r.answered}`}
                  {r.coverage < 1 && <span className="text-amber-700"> · {fmtPct(r.coverage, 0)} answered</span>}
                </div>
              </td>
              <td className="tabular-nums">{fmtUsd(blendedPrice(r.model))}</td>
              <td title={conditionsSummary(r.conditions)}>
                <StatusDot tone={r.comparable ? "green" : "amber"}>{r.comparable ? "Comparable" : "Different conditions"}</StatusDot>
                <div className="mt-0.5 text-[11px] text-stone-500">
                  {r.conditions.num_shots}-shot · {r.conditions.sample_scope === "full" ? "full set" : "subset"}
                </div>
              </td>
              <td className="text-right">
                <CompareButton runId={r.run_id} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
