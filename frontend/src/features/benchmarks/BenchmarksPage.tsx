import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Copy, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Button, buttonClass } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { CheckRow, FilterPanel, FilterSection } from "@/components/ui/Filters";
import { flash } from "@/components/ui/Flash";
import { IdCell } from "@/components/ui/IdCell";
import { PageHeader } from "@/components/ui/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import {
  BulkBar,
  RowCheck,
  SelectAll,
  toggleIn,
  usePruneSelection,
} from "@/components/ui/Selection";
import { StampCell } from "@/components/ui/StampCell";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ViewToggle, type ListView } from "@/components/ui/ViewToggle";
import { MoveToTrashDialog } from "@/features/trash/TrashActions";
import { queryKeys, useSavedBenchmarks } from "@/hooks/queries";
import { benchmarksApi } from "@/lib/api/endpoints";
import type { SavedBenchmark } from "@/lib/api/types";
import { fmtStamp, matchesQuery } from "@/lib/format";
import { Banner } from "@/components/ui/Banner";

type Selection = { selected: string[]; setSelected: (s: string[]) => void };

const iconButton =
  "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-40";

const lastStatus = (b: SavedBenchmark) => b.last_experiment?.status ?? "never";

/** Count each value across the rows, most common first. */
function tally(values: string[]): [string, number][] {
  const m = new Map<string, number>();
  values.forEach((v) => m.set(v, (m.get(v) ?? 0) + 1));
  return [...m.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
}

export function BenchmarksPage() {
  const benchmarks = useSavedBenchmarks();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view: ListView = params.get("view") === "grid" ? "grid" : "table";
  const [q, setQ] = useState("");
  const [datasets, setDatasets] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [running, setRunning] = useState(false);

  const all = benchmarks.data ?? [];
  const rows = all.filter(
    (b) =>
      matchesQuery(
        q,
        b.name,
        b.benchmark_key,
        b.description,
        b.dataset_name ?? "",
        b.id,
        ...b.models,
      ) &&
      (!datasets.length ||
        datasets.includes(b.dataset_name ?? "Deleted dataset")) &&
      (!models.length || b.models.some((m) => models.includes(m))) &&
      (!statuses.length || statuses.includes(lastStatus(b))),
  );
  usePruneSelection(
    rows.map((b) => b.benchmark_key),
    selected,
    setSelected,
  );
  const chosen = rows.filter((b) => selected.includes(b.benchmark_key));
  const one = chosen.length === 1 ? chosen[0] : null;
  const datasetCounts = useMemo(
    () => tally(all.map((b) => b.dataset_name ?? "Deleted dataset")),
    [all],
  );
  const modelCounts = useMemo(
    () => tally(all.flatMap((b) => [...new Set(b.models)])),
    [all],
  );
  const statusCounts = useMemo(() => tally(all.map(lastStatus)), [all]);
  const reset = () => {
    setDatasets([]);
    setModels([]);
    setStatuses([]);
  };
  const sel = { selected, setSelected };

  return (
    <>
      <PageHeader
        title="Benchmarks"
        description="Saved experiment setups: a dataset, prompt, sample scope and models with their configs. Run one any time with the same settings; each run shows up under Experiments."
        actions={
          <Link className={buttonClass("primary", "md")} to="/experiments/new">
            <Plus className="h-4 w-4" /> New benchmark
          </Link>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-5">
        <FilterPanel onReset={reset}>
          <FilterSection title="Last run">
            {statusCounts.map(([s, n]) => (
              <CheckRow
                key={s}
                checked={statuses.includes(s)}
                onChange={() => setStatuses((l) => toggleIn(l, s))}
                label={
                  s === "never" ? "Never run" : s[0].toUpperCase() + s.slice(1)
                }
                count={n}
              />
            ))}
          </FilterSection>
          <FilterSection title="Dataset">
            {datasetCounts.map(([d, n]) => (
              <CheckRow
                key={d}
                checked={datasets.includes(d)}
                onChange={() => setDatasets((l) => toggleIn(l, d))}
                label={d}
                count={n}
              />
            ))}
          </FilterSection>
          <FilterSection title="Model">
            {modelCounts.map(([m, n]) => (
              <CheckRow
                key={m}
                checked={models.includes(m)}
                onChange={() => setModels((l) => toggleIn(l, m))}
                label={m}
                count={n}
              />
            ))}
          </FilterSection>
        </FilterPanel>

        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <div className="flex flex-wrap gap-3 p-5 pb-4">
            <SearchInput
              className="min-w-[16rem] flex-1"
              value={q}
              onChange={setQ}
              placeholder="Search benchmarks, ids, datasets or models"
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
            <div className="flex items-center">
              <ViewToggle
                value={view}
                onChange={(v) =>
                  setParams(v === "grid" ? { view: v } : {}, { replace: true })
                }
              />
            </div>
          </div>
          <BulkBar
            count={chosen.length}
            onClear={() => setSelected([])}
            className="mx-5 mb-3"
          >
            <Button size="sm" onClick={() => setRunning(true)}>
              <Play className="h-3.5 w-3.5" /> Run{" "}
              {chosen.length > 1 ? `${chosen.length} benchmarks` : ""}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!one}
              title={one ? undefined : "Pick one benchmark"}
              onClick={() =>
                one &&
                navigate(
                  `/experiments/new?benchmark=${one.benchmark_key}&v=${one.version}`,
                )
              }
            >
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!one}
              title={one ? undefined : "Pick one benchmark"}
              onClick={() =>
                one &&
                navigate(
                  `/experiments/new?benchmark=${one.benchmark_key}&v=${one.version}&copy=1`,
                )
              }
            >
              <Copy className="h-3.5 w-3.5" /> Duplicate
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => setDeleting(true)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </BulkBar>
          <div className="px-5 pb-3 text-sm text-stone-600">
            <span className="font-semibold text-stone-900">{rows.length}</span>{" "}
            of{" "}
            <span className="font-semibold text-stone-900">{all.length}</span>{" "}
            benchmarks
          </div>

          {benchmarks.isLoading ? (
            <Spinner />
          ) : benchmarks.error ? (
            <ErrorState error={benchmarks.error} />
          ) : !all.length ? (
            <EmptyState
              title="No saved benchmarks yet"
              description="Set up an experiment, then press Save as benchmark to keep it ready to run."
              action={
                <Link className="link" to="/experiments/new">
                  Set one up →
                </Link>
              }
            />
          ) : !rows.length ? (
            <p className="py-10 text-center text-sm text-stone-500">
              No benchmarks match.
            </p>
          ) : view === "table" ? (
            <BenchmarkTable rows={rows} {...sel} />
          ) : (
            <BenchmarkGrid rows={rows} {...sel} />
          )}
        </div>
      </div>

      <RunDialog
        open={running}
        onClose={() => setRunning(false)}
        items={chosen}
        onDone={() => setSelected([])}
      />
      <MoveToTrashDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        kind="benchmarks"
        items={chosen.map((b) => ({ id: b.benchmark_key, name: b.name }))}
        onDone={() => setSelected([])}
      />
    </>
  );
}

function DatasetCell({ b }: { b: SavedBenchmark }) {
  return (
    <div className="min-w-[12rem]">
      <div className="text-sm text-stone-800">
        {b.dataset_name ?? (
          <span className="text-stone-500">Deleted dataset</span>
        )}{" "}
        <span className="text-stone-500">v{b.spec.dataset_version}</span>
      </div>
      <IdCell id={b.dataset_id} className="text-xs" />
      {b.newer_dataset_version && (
        <div className="text-xs text-amber-700">
          v{b.newer_dataset_version} available
        </div>
      )}
    </div>
  );
}

function LastRun({ b }: { b: SavedBenchmark }) {
  if (!b.last_experiment)
    return <span className="text-sm text-stone-500">Never run</span>;
  return (
    <Link
      to={`/experiments/${b.last_experiment.id}`}
      className="flex flex-col items-start gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <StatusBadge status={b.last_experiment.status} />
      <span className="whitespace-nowrap text-xs text-stone-500">
        {fmtStamp(b.last_experiment.created_at)}
      </span>
    </Link>
  );
}

function BenchmarkTable({
  rows,
  selected,
  setSelected,
}: { rows: SavedBenchmark[] } & Selection) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th className="w-10">
              <SelectAll
                ids={rows.map((b) => b.benchmark_key)}
                selected={selected}
                onChange={setSelected}
              />
            </th>
            <th>ID</th>
            <th>Benchmark</th>
            <th>Dataset</th>
            <th>Models</th>
            <th>Prompt</th>
            <th>Version</th>
            <th className="text-right">Experiments</th>
            <th>Last run</th>
            <th>Updated</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr
              key={b.benchmark_key}
              className="cursor-pointer"
              onClick={() => navigate(`/benchmarks/${b.benchmark_key}`)}
            >
              <td className="w-10" onClick={(e) => e.stopPropagation()}>
                <RowCheck
                  id={b.benchmark_key}
                  selected={selected}
                  onChange={setSelected}
                  label={b.name}
                />
              </td>
              <td>
                <IdCell id={b.benchmark_uid ?? b.id} />
              </td>
              <td className="min-w-[14rem] max-w-[22rem] whitespace-normal">
                <Link
                  to={`/benchmarks/${b.benchmark_key}`}
                  className="font-medium text-stone-900 hover:text-brand-700"
                  onClick={(e) => e.stopPropagation()}
                >
                  {b.name}
                </Link>
                {b.description && (
                  <div className="line-clamp-2 text-xs text-stone-500">
                    {b.description}
                  </div>
                )}
              </td>
              <td>
                <DatasetCell b={b} />
              </td>
              <td className="min-w-[10rem] max-w-[16rem] whitespace-normal text-sm text-stone-700">
                {b.models.join(", ")}
              </td>
              <td className="text-sm text-stone-700">{b.prompt ?? "—"}</td>
              <td className="whitespace-nowrap text-sm text-stone-700">
                v{b.version}
                {b.versions > 1 && (
                  <span className="text-stone-500">
                    {" "}
                    · {b.versions} versions
                  </span>
                )}
              </td>
              <td className="text-right tabular-nums">{b.all_experiments}</td>
              <td>
                <LastRun b={b} />
              </td>
              <StampCell iso={b.updated_at} />
              <StampCell iso={b.first_created_at ?? b.created_at} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BenchmarkGrid({
  rows,
  selected,
  setSelected,
}: { rows: SavedBenchmark[] } & Selection) {
  return (
    <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((b) => (
        <div key={b.benchmark_key} className="relative flex">
          <span className="absolute left-5 top-[1.45rem] z-10 flex">
            <RowCheck
              id={b.benchmark_key}
              selected={selected}
              onChange={setSelected}
              label={b.name}
            />
          </span>
          <Link
            to={`/benchmarks/${b.benchmark_key}`}
            className={clsx(
              "group flex flex-1 flex-col gap-3 rounded-lg border bg-white p-5 transition hover:border-stone-400",
              selected.includes(b.benchmark_key)
                ? "border-brand-500 ring-1 ring-brand-500"
                : "border-line",
            )}
          >
            <div className="flex items-start gap-3">
              <span className="w-4 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-stone-900 group-hover:text-brand-700">
                {b.name}
              </h2>
              <span className="ml-auto text-xs text-stone-500">
                v{b.version}
              </span>
            </div>
            {b.description && (
              <p className="line-clamp-2 text-sm text-stone-600">
                {b.description}
              </p>
            )}
            <dl className="space-y-1 text-sm">
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-stone-500">Dataset</dt>
                <dd className="text-stone-800">
                  {b.dataset_name ?? "Deleted dataset"} v
                  {b.spec.dataset_version}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-stone-500">Models</dt>
                <dd className="line-clamp-2 text-stone-800">
                  {b.models.join(", ")}
                </dd>
              </div>
            </dl>
            <div className="mt-auto flex items-end justify-between gap-3 border-t border-stone-100 pt-3">
              <LastRun b={b} />
              <span className="text-xs text-stone-500">
                {b.all_experiments} experiment
                {b.all_experiments === 1 ? "" : "s"}
              </span>
            </div>
            <IdCell id={b.benchmark_uid ?? b.id} className="text-xs" />
          </Link>
        </div>
      ))}
    </div>
  );
}

/** Confirm, then start one experiment per chosen benchmark with its saved settings. */
export function RunDialog({
  open,
  onClose,
  items,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  items: SavedBenchmark[];
  onDone?: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setPending(true);
    setError(null);
    const started: string[] = [];
    try {
      for (const b of items)
        started.push((await benchmarksApi.run(b.benchmark_key, b.version)).id);
      void qc.invalidateQueries({ queryKey: queryKeys.savedBenchmarks });
      void qc.invalidateQueries({ queryKey: queryKeys.runs });
      void qc.invalidateQueries({ queryKey: queryKeys.experiments });
      const path =
        started.length === 1 ? `/experiments/${started[0]}` : "/experiments";
      flash({
        title:
          started.length === 1
            ? `Started ${items[0].name}`
            : `Started ${started.length} experiments`,
        body: "Progress updates live.",
        path,
      });
      onDone?.();
      onClose();
      navigate(path);
    } catch (e) {
      setError(
        `${started.length ? `Started ${started.length} of ${items.length}. ` : ""}${(e as Error).message}`,
      );
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        items.length === 1
          ? `Run ${items[0]?.name}?`
          : `Run ${items.length} benchmarks?`
      }
    >
      <div className="space-y-4 text-sm text-stone-600">
        <p>
          Each starts a new experiment with its saved settings. The benchmark
          itself doesn't change.
        </p>
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {items.map((b) => (
            <li key={b.id} className="rounded-md border border-line px-3 py-2">
              <div className="font-medium text-stone-900">
                {b.name}{" "}
                <span className="font-normal text-stone-500">v{b.version}</span>
              </div>
              <div className="text-xs text-stone-500">
                {b.dataset_name ?? "Deleted dataset"} v{b.spec.dataset_version}{" "}
                · {b.models.length} {b.models.length === 1 ? "model" : "models"}
                : {b.models.join(", ")}
              </div>
            </li>
          ))}
        </ul>
        {error && (
          <Banner tone="error" compact>
            {error}
          </Banner>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} onClick={() => void start()}>
            <Play className="h-3.5 w-3.5" /> Start{" "}
            {items.length === 1 ? "experiment" : `${items.length} experiments`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
