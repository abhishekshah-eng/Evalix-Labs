import clsx from "clsx";
import {
  Database,
  FlaskConical,
  FolderArchive,
  Gauge,
  Inbox,
  MessageSquareText,
  Play,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { SearchInput } from "@/components/ui/SearchInput";
import {
  BulkBar,
  RowCheck,
  SelectAll,
  usePruneSelection,
} from "@/components/ui/Selection";
import { ErrorState, Spinner } from "@/components/ui/States";
import { flash } from "@/components/ui/Flash";
import { fmtAgo, fmtDate, matchesQuery } from "@/lib/format";

import {
  KINDS,
  kindInfo,
  useEmptyTrash,
  usePurge,
  useRestore,
  useTrash,
  type PurgeResult,
  type TrashItem,
  type TrashKind,
} from "./api";

const ICON: Record<TrashKind, LucideIcon> = {
  models: Sparkles,
  datasets: Database,
  collections: FolderArchive,
  prompts: MessageSquareText,
  judges: Scale,
  configs: SlidersHorizontal,
  benchmarks: Gauge,
  experiments: FlaskConical,
  runs: Play,
};

const keyOf = (i: TrashItem) => `${i.kind}:${i.ident}`;
const daysLeft = (iso: string) =>
  Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

/** Group selected keys by kind, since the API acts on one kind at a time. */
function byKind(keys: string[]): [TrashKind, string[]][] {
  const out = new Map<TrashKind, string[]>();
  keys.forEach((k) => {
    const i = k.indexOf(":");
    const kind = k.slice(0, i) as TrashKind;
    out.set(kind, [...(out.get(kind) ?? []), k.slice(i + 1)]);
  });
  return [...out.entries()];
}

export function TrashPage() {
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") as TrashKind | null) ?? null;
  const trash = useTrash();
  const restore = useRestore();
  const purge = usePurge();
  const empty = useEmptyTrash();
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<"purge" | "empty" | null>(null);
  const [kept, setKept] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(
    () =>
      (trash.data?.items ?? []).filter(
        (i) => (!kind || i.kind === kind) && matchesQuery(q, i.name, i.ident),
      ),
    [trash.data, kind, q],
  );
  const ids = rows.map(keyOf);
  usePruneSelection(ids, selected, setSelected);

  if (trash.isLoading) return <Spinner />;
  if (trash.error) return <ErrorState error={trash.error} />;
  const data = trash.data!;
  const total = Object.values(data.counts).reduce((a, b) => a + b, 0);

  const show = (k: TrashKind | null) => {
    setSelected([]);
    setParams(k ? { kind: k } : {});
  };

  const run = async (
    fn: (
      k: TrashKind,
      ids: string[],
    ) => Promise<PurgeResult | { count: number }>,
  ) => {
    setBusy(true);
    const held: Record<string, string> = {};
    try {
      for (const [k, list] of byKind(selected)) {
        const r = await fn(k, list);
        if ("kept" in r)
          Object.entries(r.kept).forEach(
            ([id, why]) => (held[`${k}:${id}`] = why),
          );
      }
    } finally {
      setBusy(false);
    }
    setSelected([]);
    setKept(Object.keys(held).length ? held : null);
  };

  return (
    <>
      <PageHeader
        title="Trash"
        description={`Deleted items stay here for ${data.retention_days} days, then are deleted for good. Items a past experiment still uses are kept until that experiment is deleted.`}
        actions={
          <Button
            variant="danger"
            disabled={!total}
            onClick={() => setConfirm("empty")}
          >
            <Trash2 className="h-4 w-4" /> Empty Trash
          </Button>
        }
      />

      <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
        <nav className="space-y-0.5 text-sm" aria-label="Trash folders">
          {[
            { kind: null, label: "All items", count: total, Icon: Inbox },
            ...KINDS.map((k) => ({
              ...k,
              count: data.counts[k.kind],
              Icon: ICON[k.kind],
            })),
          ].map((f) => (
            <button
              key={f.kind ?? "all"}
              onClick={() => show(f.kind)}
              className={clsx(
                "flex w-full items-center gap-2.5 rounded-r-full px-3 py-2 text-left transition-colors",
                kind === f.kind
                  ? "bg-brand-50 font-semibold text-brand-800"
                  : "text-stone-600 hover:bg-stone-100 hover:text-stone-900",
              )}
            >
              <f.Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{f.label}</span>
              {f.count > 0 && (
                <span className="text-xs tabular-nums">{f.count}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-3">
          {kept && (
            <Banner
              tone="warning"
              title={`${Object.keys(kept).length} item${Object.keys(kept).length === 1 ? " was" : "s were"} kept`}
              onDismiss={() => setKept(null)}
            >
              Past experiments still use{" "}
              {Object.keys(kept).length === 1 ? "it" : "them"}: delete those
              experiments first. {Object.values(kept)[0]}.
            </Banner>
          )}
          <Card>
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
              <SelectAll ids={ids} selected={selected} onChange={setSelected} />
              <Button
                size="sm"
                variant="secondary"
                disabled={!selected.length}
                loading={busy && restore.isPending}
                onClick={async () => {
                  const n = selected.length;
                  await run((k, l) => restore.mutateAsync({ kind: k, ids: l }));
                  flash({ title: `Restored ${n} item${n === 1 ? "" : "s"}` });
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restore
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={!selected.length}
                onClick={() => setConfirm("purge")}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete forever
              </Button>
              <div className="ml-auto flex items-center gap-3">
                <div className="w-64">
                  <SearchInput
                    value={q}
                    onChange={setQ}
                    placeholder="Search the Trash"
                  />
                </div>
                <ReloadButton size="lg" onReload={() => trash.refetch()} busy={trash.isFetching} />
              </div>
            </div>
            <BulkBar
              count={selected.length}
              onClear={() => setSelected([])}
              className="mx-4 mt-3"
            >
              <span className="text-stone-600">
                Restore puts them back where they were.
              </span>
            </BulkBar>

            {!rows.length ? (
              <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-stone-500">
                <Trash2 className="h-8 w-8 text-stone-300" />
                {q
                  ? "Nothing in the Trash matches your search."
                  : `No ${kind ? kindInfo(kind).label.toLowerCase() : "items"} in the Trash.`}
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((i) => {
                  const Icon = ICON[i.kind];
                  const info = kindInfo(i.kind);
                  const left = daysLeft(i.purge_at);
                  return (
                    <li
                      key={keyOf(i)}
                      className={clsx(
                        "group flex items-center gap-3 px-4 py-3 hover:bg-stone-50",
                        selected.includes(keyOf(i)) && "bg-brand-50/50",
                      )}
                    >
                      <RowCheck
                        id={keyOf(i)}
                        selected={selected}
                        onChange={setSelected}
                        label={i.name}
                      />
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-tile text-stone-500">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          to={info.path(i.ident)}
                          className="block truncate font-medium text-stone-900 hover:text-brand-700"
                        >
                          {i.name}
                        </Link>
                        <div className="text-xs text-stone-500">
                          {info.label.slice(0, -1)} · deleted{" "}
                          {fmtAgo(i.deleted_at)}
                        </div>
                      </div>
                      <div className="hidden text-right text-xs sm:block">
                        {i.kept_because && left === 0 ? (
                          <span
                            className="text-amber-700"
                            title="Delete the experiments that use it first"
                          >
                            Kept · {i.kept_because}
                          </span>
                        ) : (
                          <span
                            className={
                              left <= 2 ? "text-rose-700" : "text-stone-500"
                            }
                            title={fmtDate(i.purge_at)}
                          >
                            Deletes in {left} day{left === 1 ? "" : "s"}
                          </span>
                        )}
                        {i.kept_because && left > 0 && (
                          <div className="text-stone-400">{i.kept_because}</div>
                        )}
                      </div>
                      <button
                        className="rounded-md p-1.5 text-stone-400 opacity-0 hover:bg-stone-100 hover:text-stone-900 group-hover:opacity-100"
                        title="Restore"
                        aria-label={`Restore ${i.name}`}
                        onClick={() =>
                          restore.mutate(
                            { kind: i.kind, ids: [i.ident] },
                            {
                              onSuccess: () =>
                                flash({
                                  title: `Restored “${i.name}”`,
                                  action: (
                                    <Link to={kindInfo(i.kind).path(i.ident)} className="underline underline-offset-2 hover:no-underline">
                                      Open
                                    </Link>
                                  ),
                                }),
                            },
                          )
                        }
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm === "empty"
            ? "Empty the Trash?"
            : `Delete ${selected.length} item${selected.length === 1 ? "" : "s"} forever?`
        }
      >
        <div className="space-y-4 text-sm text-stone-600">
          <p>
            {confirm === "empty" ? `All ${total} items` : "They"} will be
            deleted for good and can't be restored. Anything a past experiment
            still uses is kept.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy || empty.isPending}
              onClick={async () => {
                if (confirm === "empty") {
                  const r = await empty.mutateAsync();
                  setKept(Object.keys(r.kept).length ? r.kept : null);
                  flash({ title: "Trash emptied" });
                } else {
                  await run((k, l) => purge.mutateAsync({ kind: k, ids: l }));
                  flash({ title: "Deleted forever" });
                }
                setConfirm(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete forever
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
