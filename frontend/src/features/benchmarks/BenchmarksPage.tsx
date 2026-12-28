import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { IdCell } from "@/components/ui/IdCell";
import { PageHeader } from "@/components/ui/PageHeader";
import { ScoreBar } from "@/components/ui/ScoreBar";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { ViewToggle, type ListView } from "@/components/ui/ViewToggle";
import { useBenchmarks } from "@/hooks/queries";
import type { BenchmarkInfo } from "@/lib/api/types";
import { humanize, matchesQuery } from "@/lib/format";

export function BenchmarksPage() {
  const { data, isLoading, error } = useBenchmarks();
  const [q, setQ] = useState("");
  const [params, setParams] = useSearchParams();
  const view: ListView = params.get("view") === "table" ? "table" : "grid";
  const shown = (data ?? []).filter((b) =>
    matchesQuery(q, b.name, b.slug, b.category, b.task_type, b.top_model),
  );

  return (
    <>
      <PageHeader
        title="Benchmarks"
        description="Every benchmark we run, with its task type, category and current leader. More public benchmarks (GSM8K, GPQA, HumanEval…) plug in as new dataset loaders."
      />
      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} />
      ) : !data?.length ? (
        <EmptyState
          title="No benchmarks yet"
          description="Import a dataset to create a benchmark."
          action={
            <Link className="link" to="/datasets">
              Go to datasets →
            </Link>
          }
        />
      ) : (
        <>
          <div className="mb-5 flex items-center gap-3">
            <SearchInput
              className="flex-1"
              value={q}
              onChange={setQ}
              placeholder="Search benchmarks, categories or task types"
            />
            <ViewToggle
              value={view}
              onChange={(v) =>
                setParams(v === "table" ? { view: v } : {}, { replace: true })
              }
            />
          </div>
          {!shown.length ? (
            <p className="py-10 text-center text-sm text-stone-500">
              No benchmarks match.
            </p>
          ) : view === "table" ? (
            <BenchmarkTable rows={shown} />
          ) : (
            <BenchmarkGrid rows={shown} />
          )}
        </>
      )}
    </>
  );
}

function BenchmarkGrid({ rows }: { rows: BenchmarkInfo[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((b) => (
        <Link
          key={b.slug}
          to={`/benchmarks/${b.slug}`}
          className="group flex flex-col rounded-lg border border-line bg-white p-5 transition hover:border-stone-400"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-stone-900 group-hover:text-brand-700">
              {b.name}
            </h2>
            <Badge tone="brand">{humanize(b.category)}</Badge>
          </div>
          <p className="mt-2 line-clamp-3 flex-1 text-sm text-stone-600">
            {b.description}
          </p>
          <div className="mt-4 border-t border-stone-100 pt-3">
            <div className="text-xs text-stone-500">
              {b.num_models} model{b.num_models === 1 ? "" : "s"} evaluated ·{" "}
              {humanize(b.task_type)}
            </div>
            <IdCell id={b.id} className="mt-1 text-xs" />
            {b.top_model && (
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-stone-800">
                  🏆 {b.top_model}
                </span>
                <ScoreBar score={b.top_score} width="w-20" size="sm" />
              </div>
            )}
          </div>
        </Link>
      ))}
    </div>
  );
}

function BenchmarkTable({ rows }: { rows: BenchmarkInfo[] }) {
  const navigate = useNavigate();
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-white">
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th className="w-10">#</th>
              <th>ID</th>
              <th>Benchmark</th>
              <th>Description</th>
              <th>Category</th>
              <th>Task</th>
              <th className="text-right">Models</th>
              <th>Leader</th>
              <th>Top score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b, i) => (
              <tr
                key={b.slug}
                className="cursor-pointer"
                onClick={() => navigate(`/benchmarks/${b.slug}`)}
              >
                <td className="tabular-nums text-stone-500">{i + 1}</td>
                <td>
                  <IdCell id={b.id} />
                </td>
                <td>
                  <Link
                    to={`/benchmarks/${b.slug}`}
                    className="font-medium text-stone-900 hover:text-brand-700"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {b.name}
                  </Link>
                </td>
                <td className="min-w-[18rem] max-w-[26rem] whitespace-normal text-sm text-stone-600">
                  <span className="line-clamp-2">{b.description || "—"}</span>
                </td>
                <td>
                  <Badge tone="brand">{humanize(b.category)}</Badge>
                </td>
                <td className="text-sm text-stone-700">
                  {humanize(b.task_type)}
                </td>
                <td className="text-right tabular-nums">{b.num_models}</td>
                <td className="text-sm text-stone-800">{b.top_model ?? "—"}</td>
                <td>
                  {b.top_model ? (
                    <ScoreBar score={b.top_score} width="w-20" size="sm" />
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
