import clsx from "clsx";
import { ChevronDown, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { CheckRow, FilterPanel, FilterSection } from "@/components/ui/Filters";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { PageHeader } from "@/components/ui/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import {
  RowCheck,
  SelectAll,
  toggleIn,
  usePruneSelection,
} from "@/components/ui/Selection";
import { SortSelect } from "@/components/ui/SortSelect";
import { ErrorState, Spinner } from "@/components/ui/States";
import { MoveToTrashDialog } from "@/features/trash/TrashActions";
import { useInferenceConfig, useInferenceConfigs } from "@/hooks/queries";
import type { InferenceConfig } from "@/lib/api/types";
import { fmtAgo, fmtDateTime, matchesQuery } from "@/lib/format";

type Sort = "updated" | "name" | "model" | "tokens";

/** "Dec 23", with the year only when it isn't this year. */
const shortDate = (iso: string) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
};

const configPath = (key: string, v?: number) =>
  `/configs/${encodeURIComponent(key)}${v ? `?v=${v}` : ""}`;

/** The config's reasoning setting, whichever provider option sets it. */
function thinking(c: InferenceConfig): {
  label: string;
  kind: "off" | "on" | "dynamic" | "unset";
} {
  for (const o of Object.values(c.provider_options ?? {}) as Record<
    string,
    unknown
  >[]) {
    const budget = o.thinking_budget;
    if (budget === 0) return { label: "Off", kind: "off" };
    if (budget === -1) return { label: "Dynamic", kind: "dynamic" };
    if (typeof budget === "number")
      return { label: `${budget.toLocaleString()} tok`, kind: "on" };
    const level = o.thinking_level ?? o.reasoning_effort;
    if (typeof level === "string")
      return { label: level[0]!.toUpperCase() + level.slice(1), kind: "on" };
  }
  return { label: "Model default", kind: "unset" };
}

const THINKING_FILTERS = [
  ["off", "Off"],
  ["on", "Budget or level"],
  ["dynamic", "Dynamic"],
  ["unset", "Model default"],
] as const;

export function ConfigsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const configs = useInferenceConfigs();
  const all = useMemo(() => configs.data ?? [], [configs.data]);

  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const [providers, setProviders] = useState<string[]>([]);
  const [models, setModelsF] = useState<string[]>(() =>
    params.get("model") ? [params.get("model")!] : [],
  );
  const [thinkingF, setThinkingF] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);

  const setModels = (fn: (l: string[]) => string[]) => {
    setModelsF(fn);
    if (params.has("model")) setParams({}, { replace: true }); // the link's filter becomes a normal one
  };
  const reset = () => {
    setProviders([]);
    setModelsF([]);
    setThinkingF([]);
    setTags([]);
    setSources([]);
    setQ("");
    if (params.has("model")) setParams({}, { replace: true });
  };

  const count = <K extends string>(key: (c: InferenceConfig) => K[]) => {
    const m = new Map<K, number>();
    all.forEach((c) => key(c).forEach((k) => m.set(k, (m.get(k) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) =>
      String(a[0]).localeCompare(String(b[0])),
    );
  };
  const providerCounts = useMemo(
    () => count((c) => (c.model ? [c.model.provider] : [])),
    [all],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const modelCounts = useMemo(
    () => count((c) => (c.model ? [c.model.slug] : [])),
    [all],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const tagCounts = useMemo(() => count((c) => c.tags), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const modelName = (slug: string) =>
    all.find((c) => c.model?.slug === slug)?.model;
  const isRepo = (c: InferenceConfig) => c.source.startsWith("repo:");

  const rows = useMemo(() => {
    const list = all.filter(
      (c) =>
        (!providers.length || providers.includes(c.model?.provider ?? "")) &&
        (!models.length || models.includes(c.model?.slug ?? "")) &&
        (!thinkingF.length || thinkingF.includes(thinking(c).kind)) &&
        (!tags.length || tags.some((t) => c.tags.includes(t))) &&
        (!sources.length || sources.includes(isRepo(c) ? "repo" : "app")) &&
        matchesQuery(
          q,
          c.config_key,
          c.name,
          c.description,
          c.tags.join(" "),
          c.model?.slug,
          c.model?.display_name,
        ),
    );
    const by: Record<Sort, (a: InferenceConfig, b: InferenceConfig) => number> =
      {
        updated: (a, b) => b.created_at.localeCompare(a.created_at),
        name: (a, b) => a.name.localeCompare(b.name),
        model: (a, b) =>
          (a.model?.display_name ?? "").localeCompare(
            b.model?.display_name ?? "",
          ) || a.name.localeCompare(b.name),
        tokens: (a, b) =>
          (b.params.max_output_tokens ?? 0) - (a.params.max_output_tokens ?? 0),
      };
    return [...list].sort(by[sort]);
  }, [all, providers, models, thinkingF, tags, sources, q, sort]);

  usePruneSelection(
    rows.map((c) => c.config_key),
    selected,
    setSelected,
  );
  const chosen = rows
    .filter((c) => selected.includes(c.config_key))
    .map((c) => ({ id: c.config_key, name: c.name }));
  const iconButton =
    "inline-flex h-12 w-12 items-center justify-center rounded-md border border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <>
      <PageHeader
        title="Inference configs"
        description={
          <>
            Versioned generation settings for a model: max tokens, temperature,
            thinking and provider options. Files in{" "}
            <code className="rounded bg-stone-100 px-1 font-mono">
              configs/inference/
            </code>{" "}
            are synced on startup.
          </>
        }
        actions={
          <Link
            className={buttonClass("primary", "md")}
            to={`/configs/new${models.length === 1 ? `?model=${models[0]}` : ""}`}
          >
            <Plus className="h-4 w-4" /> New config
          </Link>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-5">
        <FilterPanel onReset={reset}>
          <FilterSection title="Provider">
            {providerCounts.map(([p, n]) => (
              <CheckRow
                key={p}
                checked={providers.includes(p)}
                onChange={() => setProviders((l) => toggleIn(l, p))}
                label={p}
                count={n}
                icon={<ModelLogo provider={p} size="sm" />}
              />
            ))}
          </FilterSection>
          <FilterSection title="Model">
            {modelCounts.map(([slug, n]) => {
              const m = modelName(slug);
              return (
                <CheckRow
                  key={slug}
                  checked={models.includes(slug)}
                  onChange={() => setModels((l) => toggleIn(l, slug))}
                  label={m?.display_name ?? slug}
                  count={n}
                  icon={
                    <ModelLogo
                      provider={m?.provider ?? ""}
                      model={slug}
                      size="sm"
                    />
                  }
                />
              );
            })}
          </FilterSection>
          <FilterSection title="Thinking">
            {THINKING_FILTERS.map(([k, label]) => (
              <CheckRow
                key={k}
                checked={thinkingF.includes(k)}
                onChange={() => setThinkingF((l) => toggleIn(l, k))}
                label={label}
                count={all.filter((c) => thinking(c).kind === k).length}
              />
            ))}
          </FilterSection>
          {tagCounts.length > 0 && (
            <FilterSection title="Tags">
              {tagCounts.map(([t, n]) => (
                <CheckRow
                  key={t}
                  checked={tags.includes(t)}
                  onChange={() => setTags((l) => toggleIn(l, t))}
                  label={t}
                  count={n}
                />
              ))}
            </FilterSection>
          )}
          <FilterSection title="Source">
            {(
              [
                ["app", "Created in the app"],
                ["repo", "Repo file"],
              ] as const
            ).map(([k, label]) => (
              <CheckRow
                key={k}
                checked={sources.includes(k)}
                onChange={() => setSources((l) => toggleIn(l, k))}
                label={label}
                count={
                  all.filter((c) => (isRepo(c) ? "repo" : "app") === k).length
                }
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
              placeholder="Search configs, models or tags"
            />
            <SortSelect<Sort>
              value={sort}
              onChange={setSort}
              options={[
                { value: "updated", label: "Last updated" },
                { value: "name", label: "Name" },
                { value: "model", label: "Model" },
                { value: "tokens", label: "Max tokens" },
              ]}
            />
            <button
              className={iconButton}
              onClick={() => configs.refetch()}
              title="Reload"
              aria-label="Reload"
              disabled={configs.isFetching}
            >
              <RefreshCw
                className={clsx(
                  "h-4 w-4",
                  configs.isFetching && "animate-spin",
                )}
              />
            </button>
            <button
              className={clsx(
                iconButton,
                selected.length &&
                  "border-rose-300 text-rose-700 hover:border-rose-400 hover:text-rose-800",
              )}
              onClick={() => setDeleting(true)}
              disabled={!selected.length}
              title={
                selected.length
                  ? `Delete ${selected.length} selected`
                  : "Select configs to delete"
              }
              aria-label="Delete selected"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="px-5 pb-3 text-sm text-stone-600">
            <span className="font-semibold text-stone-900">{rows.length}</span>{" "}
            of{" "}
            <span className="font-semibold text-stone-900">{all.length}</span>{" "}
            configs
            {selected.length > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-stone-900">
                  {selected.length}
                </span>{" "}
                selected{" "}
                <button className="link" onClick={() => setSelected([])}>
                  Clear
                </button>
              </>
            )}
          </div>

          {configs.isLoading ? (
            <Spinner />
          ) : configs.error ? (
            <ErrorState error={configs.error} />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-10">
                      <SelectAll
                        ids={rows.map((c) => c.config_key)}
                        selected={selected}
                        onChange={setSelected}
                      />
                    </th>
                    <th>Config</th>
                    <th>Model</th>
                    <th>Description</th>
                    <th>Version</th>
                    <th className="w-16 whitespace-normal text-right leading-tight">Max tokens</th>
                    <th>Thinking</th>
                    <th>Tags</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr
                      key={c.id}
                      className="cursor-pointer"
                      onClick={() => navigate(configPath(c.config_key))}
                    >
                      <td className="w-10" onClick={(e) => e.stopPropagation()}>
                        <RowCheck
                          id={c.config_key}
                          selected={selected}
                          onChange={setSelected}
                          label={c.name}
                        />
                      </td>
                      <td className="min-w-[9.5rem] whitespace-normal">
                        <Link
                          to={configPath(c.config_key)}
                          className="font-medium text-stone-900 hover:text-brand-700"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {c.name}
                        </Link>
                        <div className="text-xs text-stone-500">
                          {c.config_key}
                        </div>
                      </td>
                      <td className="min-w-[7.5rem] whitespace-normal">
                        {c.model ? (
                          <span className="flex items-center gap-2.5">
                            <ModelLogo
                              provider={c.model.provider}
                              model={c.model.slug}
                              size="sm"
                            />
                            <span className="text-sm text-stone-900">
                              {c.model.display_name}
                            </span>
                          </span>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="w-[9rem] min-w-[8rem] whitespace-normal">
                        <span
                          className="line-clamp-2 text-sm text-stone-600"
                          title={c.description}
                        >
                          {c.description || "—"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        <VersionsCell config={c} />
                      </td>
                      <td className="text-right tabular-nums">
                        {c.params.max_output_tokens?.toLocaleString() ?? "—"}
                      </td>
                      <td className="whitespace-nowrap text-sm text-stone-700">
                        {thinking(c).label}
                      </td>
                      <td>
                        <span className="flex w-[5.5rem] flex-wrap gap-1">
                          {c.tags.length ? (
                            c.tags.map((t) => <Badge key={t}>{t}</Badge>)
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        <div
                          className="text-sm text-stone-700"
                          title={fmtDateTime(c.created_at)}
                        >
                          {fmtAgo(c.created_at)}
                        </div>
                        <div
                          className="text-xs text-stone-500"
                          title={fmtDateTime(
                            c.first_created_at ?? c.created_at,
                          )}
                        >
                          Created{" "}
                          {shortDate(c.first_created_at ?? c.created_at)}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td
                        colSpan={9}
                        className="py-12 text-center text-sm text-stone-500"
                      >
                        {all.length ? (
                          <>
                            No configs match these filters.{" "}
                            <button className="link" onClick={reset}>
                              Reset filters
                            </button>
                          </>
                        ) : (
                          "No configs yet. Add a YAML file to configs/inference/ or create one here."
                        )}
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
        kind="configs"
        items={chosen}
        onDone={() => setSelected([])}
      />
    </>
  );
}

/** "v3" plus the other versions, listed in a dialog like a model's SKUs. */
function VersionsCell({ config: c }: { config: InferenceConfig }) {
  const [open, setOpen] = useState(false);
  const detail = useInferenceConfig(open ? c.config_key : null);
  const others = c.num_versions - 1;
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="text-sm font-medium text-stone-900">v{c.version}</div>
      {others > 0 && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
          onClick={() => setOpen(true)}
        >
          {others} older
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`${c.name} · Versions`}
      >
        <p className="pb-4 text-sm text-stone-600">
          A version used by an experiment is frozen, so results keep the exact
          settings they ran with.
        </p>
        {detail.isLoading ? (
          <Spinner />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {detail.data?.versions.map((v) => (
              <li key={v.id}>
                <Link
                  to={configPath(c.config_key, v.version)}
                  className="flex items-center justify-between gap-4 py-3 hover:bg-stone-50"
                >
                  <span>
                    <span className="flex items-center gap-2 text-sm font-medium text-stone-900">
                      v{v.version}
                      {v.version === c.version && (
                        <Badge tone="green">latest</Badge>
                      )}
                    </span>
                    <span className="text-xs text-stone-500">
                      {fmtDateTime(v.created_at)}
                      {` · max tokens ${v.params.max_output_tokens?.toLocaleString() ?? "—"} · thinking ${thinking(v).label.toLowerCase()}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-stone-500">
                    {v.experiments
                      ? `Used by ${v.experiments} experiment${v.experiments === 1 ? "" : "s"}`
                      : "Unused"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </div>
  );
}
