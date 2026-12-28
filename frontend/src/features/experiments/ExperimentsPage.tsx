import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  GitCompare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import { Fragment, useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Button, buttonClass } from "@/components/ui/Button";
import { CheckRow, FilterPanel, FilterSection } from "@/components/ui/Filters";
import { flash } from "@/components/ui/Flash";
import { IdCell } from "@/components/ui/IdCell";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import {
  BulkBar,
  RowCheck,
  SelectAll,
  toggleIn,
  usePruneSelection,
} from "@/components/ui/Selection";
import { StampCell } from "@/components/ui/StampCell";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { MoveToTrashDialog } from "@/features/trash/TrashActions";
import { queryKeys, useRuns } from "@/hooks/queries";
import { runsApi } from "@/lib/api/endpoints";
import type { RunRow } from "@/lib/api/types";
import { fmtInt, matchesQuery } from "@/lib/format";

const iconButton =
  "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-40";

const ACTIVE = ["pending", "running", "evaluating"];
const CAN = {
  pause: (r: RunRow) => ACTIVE.includes(r.status),
  resume: (r: RunRow) => r.status === "paused",
  cancel: (r: RunRow) => [...ACTIVE, "paused"].includes(r.status),
};
const DONE_LABEL = { pause: "Paused", resume: "Resumed", cancel: "Stopped" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function tally(values: string[]): [string, number][] {
  const m = new Map<string, number>();
  values.forEach((v) => m.set(v, (m.get(v) ?? 0) + 1));
  return [...m.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
}

export function ExperimentsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const runs = useRuns();
  const [q, setQ] = useState("");
  const [experiment, setExperiment] = useState("");
  const [statuses, setStatuses] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [datasets, setDatasets] = useState<string[]>([]);
  const [grouped, setGrouped] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [acting, setActing] = useState<string | null>(null);

  const all = useMemo(() => runs.data ?? [], [runs.data]);
  const rows = all.filter(
    (r) =>
      (!experiment || r.experiment_id === experiment) &&
      (!statuses.length || statuses.includes(r.status)) &&
      (!models.length || models.includes(r.model)) &&
      (!datasets.length || datasets.includes(r.dataset_name)) &&
      matchesQuery(
        q,
        r.id,
        r.experiment_name,
        r.experiment_id,
        r.model,
        r.config_key,
        r.dataset_name,
        r.benchmark_name ?? "",
      ),
  );
  usePruneSelection(
    rows.map((r) => r.id),
    selected,
    setSelected,
  );
  const chosen = rows.filter((r) => selected.includes(r.id));
  const experiments = useMemo(
    () => [
      ...new Map(
        all.map((r) => [r.experiment_id, r.experiment_name]),
      ).entries(),
    ],
    [all],
  );
  const sameDataset = new Set(chosen.map((r) => r.dataset_slug)).size === 1;
  const reset = () => {
    setStatuses([]);
    setModels([]);
    setDatasets([]);
    setExperiment("");
  };

  const act = async (action: keyof typeof CAN) => {
    const ids = chosen.filter(CAN[action]).map((r) => r.id);
    if (!ids.length) return;
    setActing(action);
    try {
      await runsApi.act(action, ids);
      flash({
        title: `${DONE_LABEL[action]} ${ids.length} ${ids.length === 1 ? "run" : "runs"}`,
      });
    } catch (e) {
      flash({
        title: "That didn't work",
        body: (e as Error).message,
        tone: "error",
      });
    } finally {
      setActing(null);
      void qc.invalidateQueries({ queryKey: queryKeys.runs });
      void qc.invalidateQueries({ queryKey: queryKeys.experiments });
    }
  };

  // Runs arrive newest first, so groups keep that order.
  const groups: RunRow[][] = grouped
    ? [
        ...rows
          .reduce(
            (m, r) =>
              m.set(r.experiment_id, [...(m.get(r.experiment_id) ?? []), r]),
            new Map<string, RunRow[]>(),
          )
          .values(),
      ]
    : [rows];
  const cols = grouped ? 12 : 14;

  return (
    <>
      <PageHeader
        title="Experiments"
        meta={
          <MetaLine
            items={[
              [experiments.length, "experiments"],
              [all.length, "runs"],
              [all.filter((r) => ACTIVE.includes(r.status)).length, "running"],
            ]}
          />
        }
        description="Each row is one run: one model with one config on one dataset. An experiment groups the runs started together."
        actions={
          <Link to="/experiments/new" className={buttonClass("primary")}>
            <Plus className="h-4 w-4" /> Run experiment
          </Link>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-5">
        <FilterPanel onReset={reset}>
          <FilterSection title="Status">
            {tally(all.map((r) => r.status)).map(([s, n]) => (
              <CheckRow
                key={s}
                checked={statuses.includes(s)}
                onChange={() => setStatuses((l) => toggleIn(l, s))}
                label={cap(s)}
                count={n}
              />
            ))}
          </FilterSection>
          <FilterSection title="Model">
            {tally(all.map((r) => r.model)).map(([m, n]) => (
              <CheckRow
                key={m}
                checked={models.includes(m)}
                onChange={() => setModels((l) => toggleIn(l, m))}
                label={m}
                count={n}
              />
            ))}
          </FilterSection>
          <FilterSection title="Dataset">
            {tally(all.map((r) => r.dataset_name)).map(([d, n]) => (
              <CheckRow
                key={d}
                checked={datasets.includes(d)}
                onChange={() => setDatasets((l) => toggleIn(l, d))}
                label={d}
                count={n}
              />
            ))}
          </FilterSection>
        </FilterPanel>

        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <div className="flex flex-wrap items-center gap-3 p-5 pb-4">
            <SearchInput
              className="min-w-[16rem] flex-1"
              value={q}
              onChange={setQ}
              placeholder="Search run ids, experiments, models or configs"
            />
            <Select
              className="w-60"
              value={experiment}
              onChange={(e) => setExperiment(e.target.value)}
              options={[
                { value: "", label: "All experiments" },
                ...experiments.map(([id, name]) => ({
                  value: id,
                  label: name,
                })),
              ]}
            />
            <button
              className={iconButton}
              onClick={() => runs.refetch()}
              title="Reload"
              aria-label="Reload"
              disabled={runs.isFetching}
            >
              <RefreshCw
                className={clsx("h-4 w-4", runs.isFetching && "animate-spin")}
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
                  : "Select runs to delete"
              }
              aria-label="Delete selected"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <BulkBar
            count={chosen.length}
            onClear={() => setSelected([])}
            className="mx-5 mb-3"
          >
            <Button
              size="sm"
              variant="secondary"
              disabled={!chosen.some(CAN.pause)}
              loading={acting === "pause"}
              onClick={() => void act("pause")}
            >
              <Pause className="h-3.5 w-3.5" /> Pause
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!chosen.some(CAN.resume)}
              loading={acting === "resume"}
              onClick={() => void act("resume")}
            >
              <Play className="h-3.5 w-3.5" /> Resume
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!chosen.some(CAN.cancel)}
              loading={acting === "cancel"}
              onClick={() => void act("cancel")}
            >
              <Square className="h-3.5 w-3.5" /> Stop
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={chosen.length < 2 || !sameDataset}
              title={
                chosen.length < 2
                  ? "Pick 2 or more runs"
                  : !sameDataset
                    ? "Pick runs on the same dataset"
                    : undefined
              }
              onClick={() =>
                navigate(
                  `/compare?benchmark=${chosen[0].dataset_slug}&runs=${chosen.map((r) => r.id).join(",")}`,
                )
              }
            >
              <GitCompare className="h-3.5 w-3.5" /> Compare
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => setDeleting(true)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </BulkBar>
          <div className="flex items-center justify-between gap-3 px-5 pb-3 text-sm text-stone-600">
            <span>
              <span className="font-semibold text-stone-900">
                {rows.length}
              </span>{" "}
              of{" "}
              <span className="font-semibold text-stone-900">{all.length}</span>{" "}
              runs
            </span>
            <Toggle
              checked={grouped}
              onChange={setGrouped}
              label="Group by experiment"
            />
          </div>

          {runs.isLoading ? (
            <Spinner />
          ) : runs.error ? (
            <ErrorState error={runs.error} />
          ) : !all.length ? (
            <EmptyState
              title="No runs yet"
              action={
                <Link className="link" to="/experiments/new">
                  Run your first experiment →
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-10">
                      <SelectAll
                        ids={rows.map((r) => r.id)}
                        selected={selected}
                        onChange={setSelected}
                      />
                    </th>
                    <th>Run ID</th>
                    <th>Model</th>
                    <th>Status</th>
                    <th className="min-w-[15rem]">Progress</th>
                    <th className="text-right">Score</th>
                    {!grouped && <th>Experiment</th>}
                    {!grouped && <th>Experiment ID</th>}
                    <th>Config</th>
                    <th>Dataset</th>
                    <th>Prompt</th>
                    <th>Benchmark</th>
                    <th>Created</th>
                    <th>Finished</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <Fragment key={grouped ? g[0]?.experiment_id : "all"}>
                      {grouped && g[0] && (
                        <tr className="bg-stone-50">
                          <td className="w-10">
                            <SelectAll
                              ids={g.map((r) => r.id)}
                              selected={selected}
                              onChange={setSelected}
                            />
                          </td>
                          <td colSpan={cols - 1} className="py-2.5">
                            <span className="flex flex-wrap items-center gap-x-3">
                              <Link
                                to={`/experiments/${g[0].experiment_id}`}
                                className="font-semibold text-stone-900 hover:text-brand-700"
                              >
                                {g[0].experiment_name}
                              </Link>
                              <span className="text-xs text-stone-500">
                                {g.length} {g.length === 1 ? "run" : "runs"}
                              </span>
                              <IdCell
                                id={g[0].experiment_id}
                                className="text-xs"
                              />
                            </span>
                          </td>
                        </tr>
                      )}
                      {g.map((r) => (
                        <RunTableRow
                          key={r.id}
                          r={r}
                          grouped={grouped}
                          selected={selected}
                          setSelected={setSelected}
                        />
                      ))}
                    </Fragment>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td
                        colSpan={cols}
                        className="py-12 text-center text-sm text-stone-500"
                      >
                        No runs match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <MoveToTrashDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        kind="runs"
        items={chosen.map((r) => ({
          id: r.id,
          name: `${r.model} · ${r.experiment_name}`,
        }))}
        onDone={() => setSelected([])}
      />
    </>
  );
}

function RunTableRow({
  r,
  grouped,
  selected,
  setSelected,
}: {
  r: RunRow;
  grouped: boolean;
  selected: string[];
  setSelected: (s: string[]) => void;
}) {
  const navigate = useNavigate();
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <tr className="cursor-pointer" onClick={() => navigate(`/runs/${r.id}`)}>
      <td className="w-10" onClick={stop}>
        <RowCheck
          id={r.id}
          selected={selected}
          onChange={setSelected}
          label={`${r.model} run`}
        />
      </td>
      <td>
        <IdCell id={r.id} />
      </td>
      <td className="whitespace-nowrap">
        <Link
          to={`/runs/${r.id}`}
          className="font-medium text-stone-900 hover:text-brand-700"
          onClick={stop}
        >
          {r.model}
        </Link>
        <div className="text-xs text-stone-500">{r.deployment}</div>
      </td>
      <td>
        <span className="text-sm text-stone-800">{cap(r.status)}</span>
        {r.paused_reason && (
          <div
            className="mt-1 max-w-[12rem] truncate text-xs text-amber-700"
            title={r.paused_reason}
          >
            {r.paused_reason}
          </div>
        )}
      </td>
      <td>
        <HollowProgress total={r.total} done={r.done} failed={r.failed} />
        <div className="mt-1 text-xs tabular-nums text-stone-500">
          {fmtInt(r.done + r.failed)} / {fmtInt(r.total)}
          {r.failed > 0 && (
            <span className="text-rose-700"> · {fmtInt(r.failed)} failed</span>
          )}
        </div>
      </td>
      <td className="text-right font-semibold tabular-nums">
        {r.score === null ? (
          <span className="font-normal text-stone-400">—</span>
        ) : (
          r.score.toFixed(1)
        )}
      </td>
      {!grouped && (
        <td className="min-w-[12rem] max-w-[18rem] whitespace-normal">
          <Link
            to={`/experiments/${r.experiment_id}`}
            className="text-sm text-stone-800 hover:text-brand-700"
            onClick={stop}
          >
            {r.experiment_name}
          </Link>
        </td>
      )}
      {!grouped && (
        <td>
          <IdCell id={r.experiment_id} />
        </td>
      )}
      <td className="whitespace-nowrap text-sm">
        <Link
          to={`/configs/${encodeURIComponent(r.config_key)}`}
          className="text-stone-800 hover:text-brand-700"
          onClick={stop}
        >
          {r.config_name}
        </Link>{" "}
        <span className="text-stone-500">v{r.config_version}</span>
      </td>
      <td className="whitespace-nowrap text-sm">
        <Link
          to={`/datasets/${r.dataset_slug}`}
          className="text-stone-800 hover:text-brand-700"
          onClick={stop}
        >
          {r.dataset_name}
        </Link>{" "}
        <span className="text-stone-500">v{r.dataset_version}</span>
      </td>
      <td className="whitespace-nowrap text-sm text-stone-700">
        {r.prompt_slug}{" "}
        <span className="text-stone-500">v{r.prompt_version}</span>
      </td>
      <td className="whitespace-nowrap text-sm">
        {r.benchmark_key ? (
          <Link
            to={`/benchmarks/${r.benchmark_key}?v=${r.benchmark_version}`}
            className="text-stone-800 hover:text-brand-700"
            onClick={stop}
          >
            {r.benchmark_name ?? r.benchmark_key}{" "}
            <span className="text-stone-500">v{r.benchmark_version}</span>
          </Link>
        ) : (
          <span className="text-stone-400">—</span>
        )}
      </td>
      <StampCell iso={r.created_at} />
      <StampCell iso={r.finished_at} empty="—" />
    </tr>
  );
}

/** Thin light outline with a black fill and an upright tick where the fill ends; failed items in red. */
function HollowProgress({ total, done, failed }: { total: number; done: number; failed: number }) {
  const pct = (n: number) => (total ? Math.min(100, (n / total) * 100) : 0);
  const end = pct(done + failed);
  return (
    <div
      className="relative py-1"
      role="progressbar"
      aria-valuenow={done + failed}
      aria-valuemax={total}
    >
      <div className="flex h-2.5 w-full overflow-hidden rounded-full border-2 border-[#b6c2cc]">
        <div className="bg-black transition-all" style={{ width: `${pct(done)}%` }} />
        <div className="bg-rose-500 transition-all" style={{ width: `${pct(failed)}%` }} />
      </div>
      {end > 0 && (
        <span
          className="absolute top-0 h-[1.125rem] w-0.5 -translate-x-1/2 bg-stone-900 transition-all"
          style={{ left: `${end}%` }}
        />
      )}
    </div>
  );
}
