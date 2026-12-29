import { useMemo, useState } from "react";

import { TableToolbar } from "@/components/ui/TableToolbar";

import { Tabs } from "@/components/ui/Tabs";
import type { GroupMetrics } from "@/lib/api/types";
import { fmtScore, humanize, matchesQuery } from "@/lib/format";

type Sort = "score" | "name";

export function SubjectBreakdown({
  bySubset,
  onSelect,
  onReload,
  reloading,
  metricLabel = "Accuracy",
}: {
  bySubset: Record<string, GroupMetrics>;
  onSelect: (subset: string) => void;
  onReload?: () => unknown;
  reloading?: boolean;
  metricLabel?: string;
}) {
  const scored = metricLabel !== "Accuracy";
  const [sort, setSort] = useState<Sort>("score");
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const list = Object.entries(bySubset)
      .filter(([k]) => matchesQuery(q, k, humanize(k)))
      .map(([k, v]) => ({ k, ...v, score: v.accuracy === null ? null : v.accuracy * 100 }));
    return sort === "name" ? list.sort((a, b) => a.k.localeCompare(b.k)) : list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [bySubset, sort, q]);

  return (
    <div>
      <TableToolbar q={q} onQ={setQ} placeholder="Search subjects or categories" onReload={onReload} reloading={reloading}>
        <Tabs<Sort> tabs={[{ value: "score", label: "By score" }, { value: "name", label: "A–Z" }]} value={sort} onChange={setSort} />
      </TableToolbar>
      <div className="max-h-[30rem] overflow-y-auto">
        <table className="table-base">
          <thead className="sticky top-0">
            <tr>
              <th>Subject</th>
              <th>{metricLabel}</th>
              <th className="text-right">{scored ? "Full marks" : "Correct"}</th>
              {!scored && <th className="text-right">Invalid</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((r) => (
              <tr key={r.k} className="cursor-pointer" onClick={() => onSelect(r.k)} title="Show these samples">
                <td className="font-medium text-stone-800">{humanize(r.k)}</td>
                <td><OutlinedScoreBar score={r.score} ci={r.ci95 ? [r.ci95[0] * 100, r.ci95[1] * 100] : null} /></td>
                <td className="text-right tabular-nums">{r.correct}/{r.answered}</td>
                {!scored && <td className="text-right tabular-nums text-xs">{r.invalid ? <span className="text-amber-700">{r.invalid}</span> : "0"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-2 text-xs text-stone-400">Small per-subject samples have wide intervals — compare with care. Mean over subjects: {fmtScore(rows.reduce((s, r) => s + (r.score ?? 0), 0) / (rows.length || 1))}</p>
    </div>
  );
}

/** Score as an outlined pill on a plain track (white inside in light mode, black in dark); ticks mark the 95% CI. */
function OutlinedScoreBar({ score, ci }: { score: number | null; ci: [number, number] | null }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-12 text-right text-xs font-semibold tabular-nums">{fmtScore(score)}</span>
      <div className="relative h-2.5 w-40 rounded-full bg-[#e7e5e4] dark:bg-[#2c2c2c]">
        {score !== null && (
          <div
            className="absolute inset-y-0 left-0 rounded-full border-2 border-[#728A94] bg-[#ffffff] dark:bg-[#000000]"
            style={{ width: `${Math.max(score, 3)}%` }}
          />
        )}
        {ci &&
          ci.map((v, i) => (
            <div
              key={i}
              className="absolute -inset-y-0.5 w-0.5 rounded bg-[#1c1917] dark:bg-[#ffffff]"
              style={{ left: `calc(${v}% - 1px)` }}
              title={`95% CI ${ci[0].toFixed(1)}–${ci[1].toFixed(1)}`}
            />
          ))}
      </div>
    </div>
  );
}
