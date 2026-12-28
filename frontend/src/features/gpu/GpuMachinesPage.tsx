import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  HardDrive,
  LayoutGrid,
  MemoryStick,
  Plus,
  RefreshCw,
  Rows3,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { CheckRow, FilterPanel, FilterSection } from "@/components/ui/Filters";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { SortSelect } from "@/components/ui/SortSelect";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { VendorLogo } from "@/components/ui/VendorLogo";
import { IdCell } from "@/components/ui/IdCell";
import { gpuApi } from "@/lib/api/endpoints";
import type { GpuMachine, GpuSettings } from "@/lib/api/types";

import {
  acceleratorSummary,
  ago,
  bytes,
  familyVendor,
  machineVendor,
} from "./format";
import { StampCell } from "@/components/ui/StampCell";

type Sort = "name" | "memory" | "checked";
type View = "table" | "cards";
const STATUS_ORDER = [
  "ready",
  "warning",
  "checking",
  "new",
  "unusable",
  "unreachable",
];

const families = (m: GpuMachine) => m.facts.accelerators ?? [];
const isCpuOnly = (m: GpuMachine) =>
  families(m).length > 0 && families(m).every((f) => f.fallback);
const hostLine = (m: GpuMachine, port: number | undefined) =>
  `${m.username}@${m.host}${m.port !== port ? `:${m.port}` : ""}`;
const toggle = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

/** The machine's vendor logo (accelerator maker, or CPU maker when CPU-only). */
export function MachineTile({
  machine: m,
  size = "md",
}: {
  machine: GpuMachine;
  size?: "sm" | "md" | "lg";
}) {
  const settings = useQuery({
    queryKey: ["gpu", "settings"],
    queryFn: gpuApi.settings,
  });
  return (
    <VendorLogo
      vendor={machineVendor(m, settings.data)}
      size={size}
      title={acceleratorSummary(m)}
    />
  );
}

const TINTS = {
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  sky: "bg-sky-50 text-sky-700 ring-sky-200",
} as const;

function Highlights({
  machines,
  settings,
}: {
  machines: GpuMachine[];
  settings: GpuSettings | undefined;
}) {
  const ready = machines.filter(
    (m) => m.status === "ready" || m.status === "warning",
  ).length;
  const devices = machines.reduce(
    (n, m) => n + (isCpuOnly(m) ? 0 : (m.facts.device_count ?? 0)),
    0,
  );
  const memory = machines.reduce(
    (n, m) => n + (isCpuOnly(m) ? 0 : (m.facts.accelerator_memory_total ?? 0)),
    0,
  );
  const disk = machines.reduce((n, m) => n + (m.facts.disk_free ?? 0), 0);
  const fams = machines.flatMap((m) => families(m).filter((f) => !f.fallback));
  const kinds = [...new Set(fams.map((f) => f.label.split(" (")[0]))];
  const top = fams.length ? familyVendor(fams[0].id, settings) : "cpu";
  const tile = (Icon: typeof ShieldCheck, tint: keyof typeof TINTS) => (
    <span
      className={clsx(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-md ring-1 ring-inset",
        TINTS[tint],
      )}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
  const cards = [
    {
      icon: tile(ShieldCheck, "emerald"),
      label: "Ready",
      value: `${ready} of ${machines.length}`,
      hint: "passed their last check",
    },
    {
      icon: <VendorLogo vendor={top} />,
      label: "Accelerators",
      value: devices,
      hint: kinds.join(", ") || "CPU only",
    },
    {
      icon: tile(MemoryStick, "violet"),
      label: "Accelerator memory",
      value: bytes(memory || null),
      hint: "across all machines",
    },
    {
      icon: tile(HardDrive, "sky"),
      label: "Disk free",
      value: bytes(disk || null),
      hint: "in the workspaces",
    },
  ];
  return (
    <div className="-mt-2 mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => (
        <div
          key={c.label}
          className="flex items-center gap-3 rounded-lg border border-line bg-white px-4 py-3.5"
        >
          {c.icon}
          <div className="min-w-0">
            <div className="text-xs text-stone-500">{c.label}</div>
            <div className="text-base font-semibold tabular-nums text-stone-900">
              {c.value}
            </div>
            <div className="truncate text-xs text-stone-500">{c.hint}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function GpuMachinesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "cards" ? "cards" : "table";
  const machines = useQuery({
    queryKey: ["gpu", "machines"],
    queryFn: gpuApi.machines,
    refetchInterval: (q) =>
      q.state.data?.some((m) => m.status === "checking") ? 2000 : false,
  });
  const settings = useQuery({
    queryKey: ["gpu", "settings"],
    queryFn: gpuApi.settings,
  });

  const [q, setQ] = useState("");
  const [statuses, setStatuses] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>("name");
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const all = useMemo(() => machines.data ?? [], [machines.data]);
  const statusCounts = useMemo(() => {
    const c = new Map<string, number>();
    all.forEach((m) => c.set(m.status, (c.get(m.status) ?? 0) + 1));
    return [...c].sort(
      (a, b) => STATUS_ORDER.indexOf(a[0]) - STATUS_ORDER.indexOf(b[0]),
    );
  }, [all]);
  const kindCounts = useMemo(() => {
    const c = new Map<string, { id: string; n: number }>();
    all.forEach((m) => {
      const seen = new Set<string>();
      families(m).forEach((f) => {
        if (seen.has(f.label)) return;
        seen.add(f.label);
        const e = c.get(f.label) ?? { id: f.id, n: 0 };
        c.set(f.label, { id: e.id, n: e.n + 1 });
      });
    });
    return [...c].sort((a, b) => b[1].n - a[1].n);
  }, [all]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = all.filter(
      (m) =>
        (!statuses.length || statuses.includes(m.status)) &&
        (!kinds.length || families(m).some((f) => kinds.includes(f.label))) &&
        (!needle ||
          `${m.name} ${m.host} ${m.username} ${acceleratorSummary(m)}`
            .toLowerCase()
            .includes(needle)),
    );
    const by: Record<Sort, (a: GpuMachine, b: GpuMachine) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      memory: (a, b) =>
        (b.facts.accelerator_memory_total ?? 0) -
        (a.facts.accelerator_memory_total ?? 0),
      checked: (a, b) =>
        (b.last_checked_at ?? "").localeCompare(a.last_checked_at ?? ""),
    };
    return list.sort(by[sort]);
  }, [all, q, statuses, kinds, sort]);

  // Only visible machines stay selected, so actions never touch rows hidden by a filter.
  useEffect(
    () => setSelected((s) => s.filter((id) => rows.some((m) => m.id === id))),
    [rows],
  );

  const refresh = () => qc.invalidateQueries({ queryKey: ["gpu", "machines"] });
  const recheck = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => gpuApi.recheck(id))),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => gpuApi.remove(id))),
    onSuccess: () => {
      setSelected([]);
      setConfirmRemove(false);
      refresh();
    },
  });

  const reset = () => {
    setStatuses([]);
    setKinds([]);
    setQ("");
  };
  const add = (
    <Link to="/gpu/new" className={buttonClass("primary")}>
      <Plus className="h-4 w-4" /> Add machine
    </Link>
  );
  const chosen = all.filter((m) => selected.includes(m.id));
  const port = settings.data?.ssh_port;

  return (
    <>
      <PageHeader
        title="Machines"
        meta={
          all.length ? (
            <MetaLine
              items={[
                [all.length, all.length === 1 ? "machine" : "machines"],
                [
                  all.filter(
                    (m) => m.status === "ready" || m.status === "warning",
                  ).length,
                  "ready",
                ],
                [
                  kindCounts.length,
                  kindCounts.length === 1
                    ? "accelerator type"
                    : "accelerator types",
                ],
              ]}
            />
          ) : undefined
        }
        description="GPU, TPU, Gaudi, Neuron or CPU machines you connect over SSH. Evalix Labs checks what each one has, so you can serve models on it from the Models page."
        actions={add}
      />
      {all.length > 0 && <Highlights machines={all} settings={settings.data} />}

      {machines.isLoading ? (
        <Spinner />
      ) : machines.error ? (
        <ErrorState error={machines.error} />
      ) : !all.length ? (
        <Card>
          <EmptyState
            title="No machines yet"
            description={
              settings.data
                ? `Connect a machine with ${settings.data.accelerators
                    .filter((a) => !a.fallback)
                    .map((a) => a.label.split(" (")[0])
                    .join(
                      ", ",
                    )} accelerators, or a CPU-only one for small models.`
                : "Connect a machine over SSH to get started."
            }
            action={add}
          />
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-5">
          <FilterPanel onReset={reset}>
            <FilterSection title="Status">
              {statusCounts.map(([s, n]) => (
                <CheckRow
                  key={s}
                  checked={statuses.includes(s)}
                  onChange={() => setStatuses((l) => toggle(l, s))}
                  label={<span className="capitalize">{s}</span>}
                  count={n}
                />
              ))}
            </FilterSection>
            {kindCounts.length > 0 && (
              <FilterSection title="Accelerator">
                {kindCounts.map(([k, { id, n }]) => (
                  <CheckRow
                    key={k}
                    checked={kinds.includes(k)}
                    onChange={() => setKinds((l) => toggle(l, k))}
                    label={k}
                    count={n}
                    icon={
                      <VendorLogo
                        vendor={familyVendor(id, settings.data)}
                        size="sm"
                      />
                    }
                  />
                ))}
              </FilterSection>
            )}
          </FilterPanel>

          <div className="overflow-hidden rounded-lg border border-line bg-white">
            <div className="flex flex-wrap gap-3 p-5 pb-4">
              <SearchInput
                className="min-w-[16rem] flex-1"
                value={q}
                onChange={setQ}
                placeholder="Search machines, hosts or accelerators"
              />
              <ReloadButton size="lg" onReload={() => machines.refetch()} busy={machines.isFetching} />
              <SortSelect<Sort>
                value={sort}
                onChange={setSort}
                options={[
                  { value: "name", label: "Name" },
                  { value: "memory", label: "Accelerator memory" },
                  { value: "checked", label: "Last checked" },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3">
              <span className="text-sm text-stone-600">
                {selected.length ? (
                  <>
                    <span className="font-semibold text-stone-900">
                      {selected.length}
                    </span>{" "}
                    selected
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-stone-900">
                      {rows.length}
                    </span>{" "}
                    of{" "}
                    <span className="font-semibold text-stone-900">
                      {all.length}
                    </span>{" "}
                    machines
                  </>
                )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!selected.length || recheck.isPending}
                  onClick={() => recheck.mutate(selected)}
                >
                  <RefreshCw
                    className={clsx(
                      "h-3.5 w-3.5",
                      recheck.isPending && "animate-spin",
                    )}
                  />{" "}
                  Check again
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!selected.length}
                  onClick={() => setConfirmRemove(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </Button>
                {selected.length > 0 && (
                  <button
                    className="px-1 text-xs text-stone-500 hover:text-stone-900"
                    onClick={() => setSelected([])}
                  >
                    Clear
                  </button>
                )}
                <span className="mx-1 h-5 w-px bg-line" />
                <div className="inline-flex rounded-md bg-stone-100 p-0.5">
                  {(
                    [
                      ["table", Rows3, "Table"],
                      ["cards", LayoutGrid, "Cards"],
                    ] as const
                  ).map(([v, Icon, label]) => (
                    <button
                      key={v}
                      title={label}
                      aria-label={`${label} view`}
                      onClick={() =>
                        setParams(v === "cards" ? { view: v } : {}, {
                          replace: true,
                        })
                      }
                      className={clsx(
                        "rounded p-1.5",
                        view === v
                          ? "bg-white text-stone-900 shadow-sm ring-1 ring-line"
                          : "text-stone-500 hover:text-stone-900",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {recheck.error && (
              <Banner tone="error" compact className="mx-5 mb-3">{String((recheck.error as Error).message)}</Banner>
            )}

            {!rows.length ? (
              <p className="border-t border-line py-12 text-center text-sm text-stone-500">
                No machines match these filters.{" "}
                <button className="link" onClick={reset}>
                  Reset filters
                </button>
              </p>
            ) : view === "table" ? (
              <MachineTable
                rows={rows}
                port={port}
                selected={selected}
                onSelected={setSelected}
                onOpen={(m) => navigate(`/gpu/${m.id}`)}
              />
            ) : (
              <MachineCards
                rows={rows}
                port={port}
                selected={selected}
                onSelected={setSelected}
              />
            )}
          </div>
        </div>
      )}

      <Dialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title={
          chosen.length === 1
            ? `Remove ${chosen[0].name}?`
            : `Remove ${chosen.length} machines?`
        }
      >
        <p className="text-sm text-stone-600">
          Evalix Labs forgets{" "}
          {chosen.length === 1 ? "this machine" : "these machines"} and the
          stored SSH secrets. Nothing on the machines is changed or deleted.
        </p>
        {chosen.length > 1 && (
          <ul className="mt-3 space-y-1 text-sm text-stone-800">
            {chosen.map((m) => (
              <li key={m.id}>
                {m.name}{" "}
                <span className="text-stone-500">· {hostLine(m, port)}</span>
              </li>
            ))}
          </ul>
        )}
        {remove.error && (
          <Banner tone="error" compact className="mt-3">{String((remove.error as Error).message)}</Banner>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(selected)}
          >
            Remove
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function SelectAll({
  rows,
  selected,
  onSelected,
}: {
  rows: GpuMachine[];
  selected: string[];
  onSelected: (s: string[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const all = rows.length > 0 && rows.every((m) => selected.includes(m.id));
  const some = rows.some((m) => selected.includes(m.id));
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !all;
  }, [some, all]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Select all machines"
      className="h-4 w-4 rounded border-stone-300 accent-brand-700"
      checked={all}
      onChange={() => onSelected(all ? [] : rows.map((m) => m.id))}
    />
  );
}

function MachineTable({
  rows,
  port,
  selected,
  onSelected,
  onOpen,
}: {
  rows: GpuMachine[];
  port: number | undefined;
  selected: string[];
  onSelected: (s: string[]) => void;
  onOpen: (m: GpuMachine) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th className="w-10">
              <SelectAll
                rows={rows}
                selected={selected}
                onSelected={onSelected}
              />
            </th>
            <th>ID</th>
            <th>Machine</th>
            <th>Accelerators</th>
            <th className="text-right">Memory</th>
            <th className="text-right">Disk free</th>
            <th>Runtime</th>
            <th>Status</th>
            <th>Last checked</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => {
            const on = selected.includes(m.id);
            return (
              <tr
                key={m.id}
                className={clsx("cursor-pointer", on && "bg-brand-50/50")}
                onClick={() => onOpen(m)}
              >
                <td onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${m.name}`}
                    className="h-4 w-4 rounded border-stone-300 accent-brand-700"
                    checked={on}
                    onChange={() => onSelected(toggle(selected, m.id))}
                  />
                </td>
                <td>
                  <IdCell id={m.id} />
                </td>
                <td>
                  <div className="flex items-center gap-3">
                    <MachineTile machine={m} />
                    <div className="min-w-0">
                      <Link
                        to={`/gpu/${m.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-stone-900 hover:text-brand-700"
                      >
                        {m.name}
                      </Link>
                      <div className="text-xs text-stone-500">
                        {hostLine(m, port)}
                      </div>
                    </div>
                  </div>
                </td>
                <td>{acceleratorSummary(m)}</td>
                <td className="text-right tabular-nums">
                  {isCpuOnly(m) ? "—" : bytes(m.facts.accelerator_memory_total)}
                </td>
                <td className="text-right tabular-nums">
                  {bytes(m.facts.disk_free)}
                </td>
                <td>
                  {m.facts.runtimes?.map((r) => r.text).join(", ") || "—"}
                </td>
                <td>
                  <StatusBadge status={m.status} />
                </td>
                <StampCell iso={m.last_checked_at} empty="Never" />
                <StampCell iso={m.created_at} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MachineCards({
  rows,
  port,
  selected,
  onSelected,
}: {
  rows: GpuMachine[];
  port: number | undefined;
  selected: string[];
  onSelected: (s: string[]) => void;
}) {
  return (
    <div className="grid gap-3 border-t border-line bg-subtle/60 p-5 md:grid-cols-2 2xl:grid-cols-3">
      {rows.map((m) => {
        const on = selected.includes(m.id);
        const facts: [string, string][] = [
          ["Accelerators", acceleratorSummary(m)],
          [
            "Memory",
            isCpuOnly(m) ? "—" : bytes(m.facts.accelerator_memory_total),
          ],
          ["Runtime", m.facts.runtimes?.map((r) => r.text).join(", ") || "—"],
          ["Disk free", bytes(m.facts.disk_free)],
        ];
        return (
          <div
            key={m.id}
            className={clsx(
              "relative flex flex-col rounded-lg border bg-white p-5 transition-colors",
              on
                ? "border-brand-600 ring-1 ring-brand-600"
                : "border-line hover:border-stone-400",
            )}
          >
            <div className="flex items-start gap-3">
              <MachineTile machine={m} size="lg" />
              <div className="min-w-0 flex-1">
                <Link
                  to={`/gpu/${m.id}`}
                  className="block truncate text-lg font-semibold tracking-tight text-stone-900 hover:text-brand-700"
                >
                  {m.name}
                </Link>
                <div className="truncate text-xs text-stone-500">
                  {hostLine(m, port)}
                </div>
              </div>
              <input
                type="checkbox"
                aria-label={`Select ${m.name}`}
                className="mt-1 h-4 w-4 rounded border-stone-300 accent-brand-700"
                checked={on}
                onChange={() => onSelected(toggle(selected, m.id))}
              />
            </div>
            <dl className="mt-4 grid grid-cols-[6.5rem_1fr] gap-y-1.5 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-stone-500">{k}</dt>
                  <dd className="text-stone-900">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-stone-500">
              <StatusBadge status={m.status} />
              <span>Checked {ago(m.last_checked_at).toLowerCase()}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
