import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  CircleDollarSign,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { CatalogLogo } from "@/components/ui/CatalogLogo";
import { CheckRow, FilterPanel, FilterSection } from "@/components/ui/Filters";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { SearchInput } from "@/components/ui/SearchInput";
import { ErrorState, Spinner } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { catalogApi } from "@/lib/api/endpoints";
import type {
  CatalogFeature,
  CatalogGroup,
  CatalogModel,
  CatalogPage as Page,
  CatalogProvider,
  CatalogStatus,
} from "@/lib/api/types";
import { labLogo, providerLogo } from "@/lib/catalogLogos";
import { fmtContext, fmtDate, fmtStamp, fmtUsd } from "@/lib/format";

type Tab = "all" | "new" | "deprecated";
type View = "listings" | "models";
type Output = "all" | "text" | "image" | "video" | "speech" | "embedding";
type Sort =
  | "released"
  | "name"
  | "lab"
  | "providers"
  | "context"
  | "max_output"
  | "input"
  | "output"
  | "cache_read"
  | "cache_write";
type Row = CatalogModel | CatalogGroup;

const LIMIT = 25;
const OUTPUTS: { value: Output; label: string; kinds: string[] }[] = [
  { value: "all", label: "All", kinds: [] },
  { value: "text", label: "Text", kinds: ["chat"] },
  { value: "image", label: "Image", kinds: ["image"] },
  { value: "video", label: "Video", kinds: ["video"] },
  { value: "speech", label: "Speech", kinds: ["speech", "transcription"] },
  { value: "embedding", label: "Embeddings", kinds: ["embedding"] },
];
const INPUTS = [
  ["text", "Text"],
  ["image", "Image"],
  ["audio", "Audio"],
  ["video", "Video"],
  ["pdf", "PDF"],
] as const;
const FEATURES: [CatalogFeature, string][] = [
  ["reasoning", "Reasoning"],
  ["tool_call", "Tool call"],
  ["structured_output", "Structured output"],
  ["temperature", "Temperature"],
  ["open_weights", "Open weights"],
];
const REGIONS = [
  "US",
  "US GovCloud",
  "Canada",
  "Europe",
  "Asia Pacific",
  "South America",
  "Middle East",
  "Global",
];
const PRICE_LABELS: Record<string, string> = {
  input: "Input",
  output: "Output",
  cache_read: "Cache read",
  cache_write: "Cache write",
  reasoning: "Reasoning",
  input_audio: "Audio input",
  output_audio: "Audio output",
  input_above_200k: "Input above 200K",
  output_above_200k: "Output above 200K",
  per_image: "Per image",
  per_second: "Per second",
  per_character: "Per 1M characters",
};
// cheapest and smallest first reads best for prices; newest, largest and most-served first otherwise
const ASC_FIRST: Sort[] = [
  "name",
  "lab",
  "input",
  "output",
  "cache_read",
  "cache_write",
];

/** A per-token price as "$0.30/M" (USD per 1M tokens). */
const perM = (v: number | undefined) =>
  v === undefined ? "—" : `${fmtUsd(v)}/M`;
const toggleIn = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
const isGroup = (r: Row): r is CatalogGroup => "providers" in r;

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function CatalogPage() {
  const qc = useQueryClient();
  const [view, setView] = useState<View>("listings");
  const [tab, setTab] = useState<Tab>("all");
  const [output, setOutput] = useState<Output>("all");
  const [q, setQ] = useState("");
  const [providerQ, setProviderQ] = useState("");
  const [labQ, setLabQ] = useState("");
  const [providers, setProviders] = useState<string[]>([]);
  const [labs, setLabs] = useState<string[]>([]);
  const [features, setFeatures] = useState<string[]>([]);
  const [inputs, setInputs] = useState<string[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>("released");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const search = useDebounced(q);
  // an expanded row's panel is as wide as the visible table, so it stays in view while the table scrolls sideways
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [viewWidth, setViewWidth] = useState(0);
  useEffect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(() => setViewWidth(scroller.clientWidth));
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  const query = {
    q: search,
    tab,
    kind: OUTPUTS.find((o) => o.value === output)!.kinds,
    provider: providers,
    lab: labs,
    features,
    inputs,
    region: regions,
    sort: view === "listings" && sort === "providers" ? "released" : sort,
    order,
    limit: LIMIT,
    offset,
  };
  useEffect(
    () => setOffset(0),
    [
      search,
      tab,
      output,
      providers,
      labs,
      features,
      inputs,
      regions,
      sort,
      order,
      view,
    ],
  );

  const page = useQuery<Page<Row>>({
    queryKey: ["catalog", view, query],
    queryFn: () =>
      view === "models" ? catalogApi.grouped(query) : catalogApi.models(query),
    placeholderData: keepPreviousData,
  });
  const providerList = useQuery({
    queryKey: ["catalog-providers"],
    queryFn: catalogApi.providers,
    staleTime: 5 * 60_000,
  });
  const labList = useQuery({
    queryKey: ["catalog-labs"],
    queryFn: catalogApi.labs,
    staleTime: 5 * 60_000,
  });
  const byId = useMemo(
    () => new Map((providerList.data ?? []).map((p) => [p.id, p])),
    [providerList.data],
  );

  // after "Refresh catalog", poll until the worker has synced, then reload the table
  const [waiting, setWaiting] = useState(false);
  const status = useQuery({
    queryKey: ["catalog-status"],
    queryFn: catalogApi.status,
    refetchInterval: waiting ? 3000 : false,
  });
  const st: CatalogStatus = status.data ?? page.data?.status ?? {};
  useEffect(() => {
    if (!waiting || !st.requested_at) return;
    if (
      st.status !== "running" &&
      (st.last_attempt_at ?? "") > st.requested_at
    ) {
      setWaiting(false);
      ["catalog", "catalog-providers", "catalog-labs"].forEach(
        (k) => void qc.invalidateQueries({ queryKey: [k] }),
      );
    }
  }, [st, waiting, qc]);
  const refresh = useMutation({
    mutationFn: catalogApi.refresh,
    onSuccess: (s) => {
      qc.setQueryData(["catalog-status"], s);
      setWaiting(true);
    },
  });
  const syncing = waiting || st.status === "running";

  const sortBy = (s: Sort) => {
    if (s === sort) setOrder((o) => (o === "asc" ? "desc" : "asc"));
    else {
      setSort(s);
      setOrder(ASC_FIRST.includes(s) ? "asc" : "desc");
    }
  };
  const reset = () => {
    setProviders([]);
    setLabs([]);
    setFeatures([]);
    setInputs([]);
    setRegions([]);
    setProviderQ("");
    setLabQ("");
  };

  const match = (name: string, id: string, needle: string) =>
    name.toLowerCase().includes(needle.toLowerCase()) ||
    id.includes(needle.toLowerCase());
  const shownProviders = (providerList.data ?? [])
    .filter((p) => match(p.name, p.id, providerQ))
    .sort(
      (a, b) =>
        Number(providers.includes(b.id)) - Number(providers.includes(a.id)) ||
        b.models - a.models,
    );
  const shownLabs = (labList.data ?? [])
    .filter((l) => match(l.name, l.id, labQ))
    .sort(
      (a, b) =>
        Number(labs.includes(b.id)) - Number(labs.includes(a.id)) ||
        b.models - a.models,
    );
  const data = page.data;
  const grouped = view === "models";
  const th = { sort, order, onSort: sortBy };

  return (
    <>
      <PageHeader
        title="Model catalog"
        meta={
          <MetaLine
            items={[
              [(st.models ?? 0).toLocaleString(), "listings"],
              [(st.providers ?? 0).toLocaleString(), "providers"],
              [(labList.data?.length ?? 0).toLocaleString(), "labs"],
              "from models.dev and LiteLLM, refreshed daily",
            ]}
          />
        }
        actions={
          <>
            <Link to="/cost" className={buttonClass("secondary")}>
              <CircleDollarSign className="h-4 w-4" /> Cost calculator
            </Link>
            <Link to="/models/new" className={buttonClass("secondary")}>
              <Plus className="h-4 w-4" /> Add model
            </Link>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs<Tab>
            tabs={[
              { value: "all", label: "All models" },
              { value: "new", label: "What's new" },
              { value: "deprecated", label: "Deprecated" },
            ]}
            value={tab}
            onChange={setTab}
          />
          <Tabs<View>
            tabs={[
              { value: "listings", label: "By provider" },
              { value: "models", label: "By model" },
            ]}
            value={view}
            onChange={(v) => {
              setView(v);
              setOpen(null);
            }}
          />
        </div>
        <div className="flex items-center gap-3 text-xs text-stone-500">
          <span>
            {st.status === "failed" && st.last_sync_at
              ? `Last refresh failed · showing the copy from ${fmtStamp(st.last_sync_at)}`
              : st.last_sync_at
                ? `Catalog fetched at ${fmtStamp(st.last_sync_at)}`
                : "Not fetched yet"}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => refresh.mutate()}
            disabled={syncing}
            loading={refresh.isPending}
          >
            <RefreshCw
              className={clsx("h-3.5 w-3.5", syncing && "animate-spin")}
            />
            {syncing ? "Refreshing…" : "Refresh catalog"}
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-5">
        <FilterPanel onReset={reset}>
          <FilterSection title="Lab" limit={8}>
            <SearchInput
              value={labQ}
              onChange={setLabQ}
              placeholder={`Search ${labList.data?.length ?? ""} labs`}
              size="md"
              shortcut={false}
            />
            {shownLabs.map((l) => (
              <CheckRow
                key={l.id}
                checked={labs.includes(l.id)}
                onChange={() => setLabs((x) => toggleIn(x, l.id))}
                label={l.name}
                count={l.models}
                icon={<LabLogo id={l.id} name={l.name} providers={byId} />}
              />
            ))}
          </FilterSection>
          <FilterSection
            title="Capabilities"
            hint="Models that have every one ticked"
          >
            {FEATURES.map(([v, l]) => (
              <CheckRow
                key={v}
                checked={features.includes(v)}
                onChange={() => setFeatures((x) => toggleIn(x, v))}
                label={l}
              />
            ))}
          </FilterSection>
          <FilterSection
            title="Input modalities"
            hint="Models that accept every one ticked"
          >
            {INPUTS.map(([v, l]) => (
              <CheckRow
                key={v}
                checked={inputs.includes(v)}
                onChange={() => setInputs((x) => toggleIn(x, v))}
                label={l}
              />
            ))}
          </FilterSection>
          <FilterSection title="Provider" limit={8}>
            <SearchInput
              value={providerQ}
              onChange={setProviderQ}
              placeholder={`Search ${providerList.data?.length ?? ""} providers`}
              size="md"
              shortcut={false}
            />
            {shownProviders.map((p) => (
              <CheckRow
                key={p.id}
                checked={providers.includes(p.id)}
                onChange={() => setProviders((x) => toggleIn(x, p.id))}
                label={p.name}
                count={p.models}
                icon={<ProviderMark provider={p} />}
              />
            ))}
          </FilterSection>
          <FilterSection title="Hosting region" limit={8}>
            {REGIONS.map((r) => (
              <CheckRow
                key={r}
                checked={regions.includes(r)}
                onChange={() => setRegions((x) => toggleIn(x, r))}
                label={r}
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
              placeholder="Search models, model IDs, labs or providers"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3">
            <Tabs<Output>
              tabs={OUTPUTS.map((o) => ({
                value: o.value,
                label: o.label,
                count:
                  !grouped && o.kinds.length
                    ? o.kinds.reduce(
                        (n, k) =>
                          n + (data?.kinds[k as keyof typeof data.kinds] ?? 0),
                        0,
                      )
                    : undefined,
              }))}
              value={output}
              onChange={setOutput}
            />
            <span className="text-sm text-stone-600">
              <span className="font-semibold text-stone-900">
                {(data?.total ?? 0).toLocaleString()}
              </span>{" "}
              {grouped ? "models" : "listings"} · prices in USD per 1M tokens
              {grouped && ", lowest offered"}
            </span>
          </div>

          {page.isLoading ? (
            <Spinner />
          ) : page.error ? (
            <ErrorState error={page.error} />
          ) : !data?.items.length ? (
            <p className="border-t border-line px-5 py-10 text-center text-sm text-stone-500">
              {st.last_sync_at
                ? "No models match these filters."
                : "The catalog hasn't been fetched yet. Refresh it to load the models."}
            </p>
          ) : (
            <div
              ref={setScroller}
              className={clsx(
                "overflow-x-auto",
                page.isPlaceholderData && "opacity-60",
              )}
            >
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-20 w-12 bg-head" />
                    <SortTh label="Model" col="name" {...th} sticky />
                    <SortTh label="Lab" col="lab" {...th} />
                    {grouped && (
                      <SortTh label="Providers" col="providers" {...th} right />
                    )}
                    <SortTh label="Context" col="context" {...th} right />
                    <SortTh label="Max output" col="max_output" {...th} right />
                    <th>Reasoning</th>
                    <th>Tool call</th>
                    <th>Structured</th>
                    <th>Temperature</th>
                    <th>Weights</th>
                    <SortTh label="Input $" col="input" {...th} right />
                    <SortTh label="Output $" col="output" {...th} right />
                    <SortTh
                      label="Cache read $"
                      col="cache_read"
                      {...th}
                      right
                    />
                    <SortTh
                      label="Cache write $"
                      col="cache_write"
                      {...th}
                      right
                    />
                    <SortTh label="Released" col="released" {...th} />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r) => {
                    const key = isGroup(r)
                      ? r.canonical_id
                      : `${r.provider}/${r.model_id}`;
                    const expanded = open === key;
                    return (
                      <Fragment key={key}>
                        <tr
                          className="group cursor-pointer"
                          onClick={() => setOpen(expanded ? null : key)}
                        >
                          <td className="sticky left-0 z-10 w-12 bg-white text-stone-400 group-hover:bg-subtle">
                            <ChevronRight
                              className={clsx(
                                "h-4 w-4 transition-transform",
                                expanded && "rotate-90",
                              )}
                            />
                          </td>
                          <td className="sticky left-12 z-10 bg-white group-hover:bg-subtle">
                            <ModelCell r={r} providers={byId} />
                          </td>
                          <td>
                            {r.lab ? (
                              <span className="flex items-center gap-2 text-sm text-stone-800">
                                <LabLogo
                                  id={r.lab}
                                  name={r.lab_name ?? r.lab}
                                  providers={byId}
                                  size="xs"
                                />
                                {r.lab_name}
                              </span>
                            ) : (
                              <span className="text-stone-400">—</span>
                            )}
                          </td>
                          {isGroup(r) && (
                            <td className="text-right text-sm tabular-nums">
                              {r.providers}
                            </td>
                          )}
                          <td className="text-right text-sm tabular-nums text-stone-700">
                            {fmtContext(r.context_window)}
                          </td>
                          <td className="text-right text-sm tabular-nums text-stone-700">
                            {fmtContext(r.max_output)}
                          </td>
                          <Flag v={r.features.reasoning} />
                          <Flag v={r.features.tool_call} />
                          <Flag v={r.features.structured_output} />
                          <Flag v={r.features.temperature} />
                          <Flag
                            v={r.features.open_weights}
                            yes="Open"
                            no="Closed"
                          />
                          <PriceTd v={r.prices.input} />
                          <PriceTd v={r.prices.output} />
                          <PriceTd v={r.prices.cache_read} />
                          <PriceTd v={r.prices.cache_write} />
                          <td className="whitespace-nowrap text-sm text-stone-700">
                            {r.released ? fmtDate(r.released) : "—"}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-stone-50 hover:bg-stone-50">
                            <td colSpan={16} className="whitespace-normal py-4">
                              <div
                                className="sticky left-5"
                                style={{
                                  width: viewWidth ? viewWidth - 40 : undefined,
                                }}
                              >
                                {isGroup(r) ? (
                                  <Listings group={r} providers={byId} />
                                ) : (
                                  <Details
                                    m={r}
                                    provider={byId.get(r.provider)}
                                  />
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data && (
            <Pagination
              total={data.total}
              limit={LIMIT}
              offset={offset}
              onChange={setOffset}
            />
          )}
        </div>
      </div>
    </>
  );
}

function ProviderMark({
  provider: p,
  size = "sm",
}: {
  provider: CatalogProvider;
  size?: "xs" | "sm";
}) {
  return (
    <CatalogLogo
      provider={p.id}
      name={p.name}
      hasLogo={p.has_logo}
      mono={p.logo_mono}
      color={providerLogo(p.id)}
      size={size}
    />
  );
}

/** A lab's colour logo, else the logo of the provider with the same id (models.dev), else initials. */
function LabLogo({
  id,
  name,
  providers,
  size = "sm",
}: {
  id: string;
  name: string;
  providers: Map<string, CatalogProvider>;
  size?: "xs" | "sm";
}) {
  const p = providers.get(id);
  return (
    <CatalogLogo
      provider={id}
      name={name}
      hasLogo={!!p?.has_logo}
      mono={!!p?.logo_mono}
      color={labLogo(id)}
      size={size}
    />
  );
}

function ModelCell({
  r,
  providers,
}: {
  r: Row;
  providers: Map<string, CatalogProvider>;
}) {
  const group = isGroup(r);
  const p = group ? undefined : providers.get(r.provider);
  return (
    <div className="flex min-w-[13rem] max-w-[20rem] items-center gap-3">
      {group ? (
        r.lab ? (
          <LabLogo
            id={r.lab}
            name={r.lab_name ?? r.lab}
            providers={providers}
          />
        ) : null
      ) : p ? (
        <ProviderMark provider={p} />
      ) : (
        <CatalogLogo
          provider={r.provider}
          name={r.provider_name}
          hasLogo={false}
          mono={false}
          color={providerLogo(r.provider)}
        />
      )}
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-stone-900">
            {r.name}
          </span>
          {r.deprecated && <Badge tone="amber">Deprecated</Badge>}
        </div>
        <div
          className={clsx(
            "truncate text-xs text-stone-500",
            group && "font-mono",
          )}
        >
          {group ? r.canonical_id : r.provider_name}
        </div>
      </div>
    </div>
  );
}

function SortTh({
  label,
  col,
  sort,
  order,
  onSort,
  right,
  sticky,
}: {
  label: string;
  col: Sort;
  sort: Sort;
  order: "asc" | "desc";
  onSort: (s: Sort) => void;
  right?: boolean;
  sticky?: boolean;
}) {
  const active = sort === col;
  const Arrow = order === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={clsx(
        right && "text-right",
        sticky && "sticky left-12 z-20 bg-head",
      )}
      aria-sort={
        active ? (order === "asc" ? "ascending" : "descending") : "none"
      }
    >
      <button
        type="button"
        onClick={() => onSort(col)}
        className={clsx(
          "inline-flex items-center gap-1 whitespace-nowrap hover:text-stone-900",
          active && "text-stone-900",
        )}
      >
        {label}
        {active && <Arrow className="h-3 w-3" />}
      </button>
    </th>
  );
}

/** Yes / No as models.dev shows it; "—" when not published. */
function Flag({
  v,
  yes = "Yes",
  no = "No",
}: {
  v: boolean | undefined;
  yes?: string;
  no?: string;
}) {
  return (
    <td
      className={clsx(
        "text-sm",
        v === undefined
          ? "text-stone-400"
          : v
            ? "text-stone-900"
            : "text-stone-500",
      )}
    >
      {v === undefined ? "—" : v ? yes : no}
    </td>
  );
}

function PriceTd({ v }: { v: number | undefined }) {
  return (
    <td className="whitespace-nowrap text-right text-sm tabular-nums text-stone-700">
      {perM(v)}
    </td>
  );
}

/** Every provider that lists one model, cheapest first. */
function Listings({
  group,
  providers,
}: {
  group: CatalogGroup;
  providers: Map<string, CatalogProvider>;
}) {
  const listings = useQuery({
    queryKey: ["catalog-listings", group.canonical_id],
    queryFn: () => catalogApi.listingsOf(group.canonical_id),
  });
  if (listings.isLoading) return <Spinner />;
  if (listings.error) return <ErrorState error={listings.error} />;
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="mb-2 text-xs font-medium text-stone-500">
        {group.providers} provider{group.providers === 1 ? "" : "s"} list{" "}
        {group.name}
      </div>
      <div className="max-h-96 divide-y divide-line overflow-y-auto rounded-md border border-line bg-white">
        {listings.data!.map((m) => {
          const p = providers.get(m.provider);
          return (
            <div
              key={`${m.provider}/${m.model_id}`}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 text-sm"
            >
              <span className="flex w-56 items-center gap-2.5">
                {p && <ProviderMark provider={p} size="xs" />}
                <span className="truncate font-medium text-stone-900">
                  {m.provider_name}
                </span>
              </span>
              <code className="w-72 truncate font-mono text-xs text-stone-600">
                {m.model_id}
              </code>
              <span className="w-20 text-right tabular-nums text-stone-700">
                {fmtContext(m.context_window)}
              </span>
              <span className="w-36 text-right tabular-nums text-stone-700">
                {m.prices.input === undefined
                  ? "—"
                  : `${perM(m.prices.input)} · ${perM(m.prices.output)}`}
              </span>
              <span className="w-32 truncate text-xs text-stone-500">
                {m.region_groups.join(", ")}
              </span>
              {m.addable_as && (
                <Link
                  to={`/models/new?provider=${m.addable_as}&model=${encodeURIComponent(m.model_id)}`}
                  className={clsx(buttonClass("primary", "sm"), "ml-auto")}
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Details({
  m,
  provider,
}: {
  m: CatalogModel;
  provider: CatalogProvider | undefined;
}) {
  const [copied, setCopied] = useState(false);
  const prices = Object.entries(m.prices).sort(
    ([a], [b]) =>
      (Object.keys(PRICE_LABELS).indexOf(a) + 1 || 99) -
      (Object.keys(PRICE_LABELS).indexOf(b) + 1 || 99),
  );
  return (
    <div
      className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-3"
      onClick={(e) => e.stopPropagation()}
    >
      <Item label="Model ID">
        <span className="inline-flex items-center gap-2">
          <code className="break-all font-mono text-xs text-stone-800">
            {m.model_id}
          </code>
          <button
            type="button"
            title="Copy model ID"
            className="text-stone-400 hover:text-stone-700"
            onClick={() => {
              void navigator.clipboard?.writeText(m.model_id);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </span>
      </Item>
      <Item label="Type">
        {m.kind === "chat"
          ? "Text"
          : m.kind.charAt(0).toUpperCase() + m.kind.slice(1)}
      </Item>
      <Item label="Input → output">
        {(m.input_modalities.join(", ") || "—") +
          " → " +
          (m.output_modalities.join(", ") || "—")}
      </Item>
      <Item label="Prices (USD per 1M tokens unless noted)">
        {prices.length ? (
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {prices.map(([k, v]) => (
              <span key={k}>
                <span className="text-stone-500">
                  {PRICE_LABELS[k] ?? k.replace(/_/g, " ")}
                </span>{" "}
                {k.startsWith("per_") ? fmtUsd(v, 2) : perM(v)}
              </span>
            ))}
          </span>
        ) : (
          "Not published"
        )}
      </Item>
      <Item label="Regions">
        {m.regions.length
          ? m.regions.join(", ")
          : m.region_groups.length
            ? m.region_groups.join(", ")
            : "Not listed"}
      </Item>
      <Item label="Knowledge cut-off">{m.knowledge ?? "—"}</Item>
      {m.canonical_id && (
        <Item label="Same model elsewhere">{m.canonical_id}</Item>
      )}
      {m.deprecation_date && (
        <Item label="Deprecation date">{fmtDate(m.deprecation_date)}</Item>
      )}
      <Item label="Listed by">{m.sources.join(" and ")}</Item>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 xl:col-span-3">
        {m.addable_as ? (
          <Link
            to={`/models/new?provider=${m.addable_as}&model=${encodeURIComponent(m.model_id)}`}
            className={buttonClass("primary", "sm")}
          >
            <Plus className="h-3.5 w-3.5" /> Add this model
          </Link>
        ) : (
          <span className="text-xs text-stone-500">
            This provider can't be connected here yet.
          </span>
        )}
        {provider?.doc_url && (
          <a
            href={provider.doc_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
          >
            {provider.name} docs <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    </div>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-xs font-medium text-stone-500">{label}</div>
      <div className="text-stone-800">{children}</div>
    </div>
  );
}
