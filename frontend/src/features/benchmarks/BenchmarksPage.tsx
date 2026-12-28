import clsx from "clsx";
import {
  FlaskConical,
  GitCompareArrows,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IdCell } from "@/components/ui/IdCell";
import { PageHeader } from "@/components/ui/PageHeader";
import { ScoreBar } from "@/components/ui/ScoreBar";
import { SearchInput } from "@/components/ui/SearchInput";
import {
  BulkBar,
  RowCheck,
  SelectAll,
  usePruneSelection,
} from "@/components/ui/Selection";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { ViewToggle, type ListView } from "@/components/ui/ViewToggle";
import { useBenchmarks } from "@/hooks/queries";
import type { BenchmarkInfo } from "@/lib/api/types";
import { humanize, matchesQuery } from "@/lib/format";
import { MoveToTrashDialog } from "@/features/trash/TrashActions";

type Selection = { selected: string[]; setSelected: (s: string[]) => void };

const iconButton =
  "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-40";

export function BenchmarksPage() {
  const benchmarks = useBenchmarks();
  const { data, isLoading, error } = benchmarks;
  const navigate = useNavigate();
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [q, setQ] = useState("");
  const [params, setParams] = useSearchParams();
  const view: ListView = params.get("view") === "table" ? "table" : "grid";
  const shown = (data ?? []).filter((b) =>
    matchesQuery(q, b.name, b.slug, b.category, b.task_type, b.top_model),
  );
  usePruneSelection(
    shown.map((b) => b.slug),
    selected,
    setSelected,
  );
  const chosen = shown
    .filter((b) => selected.includes(b.slug))
    .map((b) => ({ id: b.slug, name: b.name }));
  const one = chosen.length === 1 ? chosen[0].id : null;
  const sel = { selected, setSelected };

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
            <button
              className={iconButton}
              onClick={() => benchmarks.refetch()}
              title="Reload"
              aria-label="Reload"
              disabled={benchmarks.isFetching}
            >
              <RefreshCw
                className={clsx(
                  "h-4 w-4",
                  benchmarks.isFetching && "animate-spin",
                )}
              />
            </button>
            <button
              className={clsx(
                iconButton,
                chosen.length &&
                  "border-rose-300 text-rose-700 hover:border-rose-400 hover:text-rose-800",
              )}
              onClick={() => setDeleting(true)}
              disabled={!chosen.length}
              title={
                chosen.length
                  ? `Delete ${chosen.length} selected`
                  : "Select benchmarks to delete"
              }
              aria-label="Delete selected"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <ViewToggle
              value={view}
              onChange={(v) =>
                setParams(v === "table" ? { view: v } : {}, { replace: true })
              }
            />
          </div>
          <BulkBar
            count={chosen.length}
            onClear={() => setSelected([])}
            className="mb-4"
          >
            <Button
              size="sm"
              variant="secondary"
              disabled={!one}
              title={one ? undefined : "Pick one benchmark"}
              onClick={() => one && navigate(`/experiments/new?dataset=${one}`)}
            >
              <FlaskConical className="h-3.5 w-3.5" /> Run benchmark
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!one}
              title={one ? undefined : "Pick one benchmark"}
              onClick={() => one && navigate(`/compare?benchmark=${one}`)}
            >
              <GitCompareArrows className="h-3.5 w-3.5" /> Compare models
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => setDeleting(true)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </BulkBar>
          {!shown.length ? (
            <p className="py-10 text-center text-sm text-stone-500">
              No benchmarks match.
            </p>
          ) : view === "table" ? (
            <BenchmarkTable rows={shown} {...sel} />
          ) : (
            <BenchmarkGrid rows={shown} {...sel} />
          )}
        </>
      )}
      <MoveToTrashDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        kind="datasets"
        items={chosen}
        onDone={() => {
          setSelected([]);
          void benchmarks.refetch();
        }}
      />
    </>
  );
}

function BenchmarkGrid({
  rows,
  selected,
  setSelected,
}: { rows: BenchmarkInfo[] } & Selection) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((b) => (
        <div key={b.slug} className="relative flex">
          <span className="absolute left-5 top-[1.6rem] z-10 flex">
            <RowCheck
              id={b.slug}
              selected={selected}
              onChange={setSelected}
              label={b.name}
            />
          </span>
          <Link
            to={`/benchmarks/${b.slug}`}
            className={clsx(
              "group flex flex-1 flex-col rounded-lg border bg-white p-5 transition hover:border-stone-400",
              selected.includes(b.slug)
                ? "border-brand-500 ring-1 ring-brand-500"
                : "border-line",
            )}
          >
            <div className="flex items-center gap-3">
              <span className="w-4 shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-bold text-stone-900 group-hover:text-brand-700">
                {b.name}
              </h2>
              <Badge tone="brand" className="ml-auto">
                {humanize(b.category)}
              </Badge>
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
        </div>
      ))}
    </div>
  );
}

function BenchmarkTable({
  rows,
  selected,
  setSelected,
}: { rows: BenchmarkInfo[] } & Selection) {
  const navigate = useNavigate();
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-white">
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th className="w-10">
                <SelectAll
                  ids={rows.map((b) => b.slug)}
                  selected={selected}
                  onChange={setSelected}
                />
              </th>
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
                <td className="w-10" onClick={(e) => e.stopPropagation()}>
                  <RowCheck
                    id={b.slug}
                    selected={selected}
                    onChange={setSelected}
                    label={b.name}
                  />
                </td>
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
