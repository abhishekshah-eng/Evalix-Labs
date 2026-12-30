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
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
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
  CatalogModel,
  CatalogProvider,
  CatalogStatus,
} from "@/lib/api/types";
import { fmtContext, fmtDate, fmtStamp, fmtUsd } from "@/lib/format";

type Tab = "all" | "new" | "deprecated";
type Output = "all" | "text" | "image" | "video" | "speech" | "embedding";
type Sort =
  | "released"
  | "name"
  | "context"
  | "input"
  | "output"
  | "cache_read"
  | "cache_write";

const LIMIT = 50;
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

const toggleIn = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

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
  const [tab, setTab] = useState<Tab>("all");
  const [output, setOutput] = useState<Output>("all");
  const [q, setQ] = useState("");
  const [providerQ, setProviderQ] = useState("");
  const [providers, setProviders] = useState<string[]>([]);
  const [inputs, setInputs] = useState<string[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>("released");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const search = useDebounced(q);

  const query = {
    q: search,
    tab,
    kind: OUTPUTS.find((o) => o.value === output)!.kinds,
    provider: providers,
    inputs,
    region: regions,
    sort,
    order,
    limit: LIMIT,
    offset,
  };
  useEffect(
    () => setOffset(0),
    [search, tab, output, providers, inputs, regions, sort, order],
  );

  const page = useQuery({
    queryKey: ["catalog", query],
    queryFn: () => catalogApi.models(query),
    placeholderData: keepPreviousData,
  });
  const providerList = useQuery({
    queryKey: ["catalog-providers"],
    queryFn: catalogApi.providers,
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
    const done =
      st.status !== "running" && (st.last_attempt_at ?? "") > st.requested_at;
    if (done) {
      setWaiting(false);
      void qc.invalidateQueries({ queryKey: ["catalog"] });
      void qc.invalidateQueries({ queryKey: ["catalog-providers"] });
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
      // cheapest and smallest first reads best for prices; newest and largest first otherwise
      setOrder(
        s === "name" || s.endsWith("put") || s.startsWith("cache")
          ? "asc"
          : "desc",
      );
    }
  };
  const reset = () => {
    setProviders([]);
    setInputs([]);
    setRegions([]);
    setProviderQ("");
  };

  const shownProviders = (providerList.data ?? [])
    .filter(
      (p) =>
        p.name.toLowerCase().includes(providerQ.toLowerCase()) ||
        p.id.includes(providerQ.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(providers.includes(b.id)) - Number(providers.includes(a.id)) ||
        b.models - a.models,
    );
  const data = page.data;

  return (
    <>
      <PageHeader
        title="Model catalog"
        meta={
          <MetaLine
            items={[
              [(st.models ?? 0).toLocaleString(), "models"],
              [(st.providers ?? 0).toLocaleString(), "providers"],
              "from models.dev and LiteLLM, refreshed daily",
            ]}
          />
        }
        actions={
          <Link to="/models/new" className={buttonClass("secondary")}>
            <Plus className="h-4 w-4" /> Add model
          </Link>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs<Tab>
          tabs={[
            { value: "all", label: "All models" },
            { value: "new", label: "What's new" },
            { value: "deprecated", label: "Deprecated" },
          ]}
          value={tab}
          onChange={setTab}
        />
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
                icon={
                  <CatalogLogo
                    provider={p.id}
                    name={p.name}
                    hasLogo={p.has_logo}
                    mono={p.logo_mono}
                  />
                }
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
              placeholder="Search models, model IDs or providers"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3">
            <Tabs<Output>
              tabs={OUTPUTS.map((o) => ({
                value: o.value,
                label: o.label,
                count: o.kinds.length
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
              models · prices in USD per 1M tokens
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
              className={clsx(
                "overflow-x-auto",
                page.isPlaceholderData && "opacity-60",
              )}
            >
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-8" />
                    <SortTh
                      label="Model"
                      col="name"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                    />
                    <SortTh
                      label="Released"
                      col="released"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                    />
                    <SortTh
                      label="Context"
                      col="context"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      right
                    />
                    <SortTh
                      label="Input"
                      col="input"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      right
                    />
                    <SortTh
                      label="Output"
                      col="output"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      right
                    />
                    <SortTh
                      label="Cache read"
                      col="cache_read"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      right
                    />
                    <SortTh
                      label="Cache write"
                      col="cache_write"
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      right
                    />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((m) => {
                    const key = `${m.provider}/${m.model_id}`;
                    const expanded = open === key;
                    const p = byId.get(m.provider);
                    return (
                      <Fragment key={key}>
                        <tr
                          className="cursor-pointer"
                          onClick={() => setOpen(expanded ? null : key)}
                        >
                          <td className="w-8 text-stone-400">
                            <ChevronRight
                              className={clsx(
                                "h-4 w-4 transition-transform",
                                expanded && "rotate-90",
                              )}
                            />
                          </td>
                          <td>
                            <div className="flex min-w-[13rem] max-w-[22rem] items-center gap-3">
                              <CatalogLogo
                                provider={m.provider}
                                name={m.provider_name}
                                hasLogo={!!p?.has_logo}
                                mono={!!p?.logo_mono}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="truncate text-sm font-medium text-stone-900">
                                    {m.name}
                                  </span>
                                  {m.deprecated && (
                                    <Badge tone="amber">Deprecated</Badge>
                                  )}
                                </div>
                                <div className="truncate text-xs text-stone-500">
                                  {m.provider_name}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap text-sm text-stone-700">
                            {m.released ? fmtDate(m.released) : "—"}
                          </td>
                          <td className="text-right text-sm tabular-nums text-stone-700">
                            {fmtContext(m.context_window)}
                          </td>
                          <PriceTd v={m.prices.input} />
                          <PriceTd v={m.prices.output} />
                          <PriceTd v={m.prices.cache_read} />
                          <PriceTd v={m.prices.cache_write} />
                        </tr>
                        {expanded && (
                          <tr className="bg-stone-50 hover:bg-stone-50">
                            <td />
                            <td colSpan={7} className="py-4">
                              <Details m={m} provider={p} />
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

function SortTh({
  label,
  col,
  sort,
  order,
  onSort,
  right,
}: {
  label: string;
  col: Sort;
  sort: Sort;
  order: "asc" | "desc";
  onSort: (s: Sort) => void;
  right?: boolean;
}) {
  const active = sort === col;
  const Arrow = order === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={clsx(right && "text-right")}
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

function PriceTd({ v }: { v: number | undefined }) {
  return (
    <td className="whitespace-nowrap text-right text-sm tabular-nums text-stone-700">
      {v === undefined ? "—" : fmtUsd(v)}
    </td>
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
  const features = Object.entries(m.features)
    .filter(([, on]) => on)
    .map(([k]) => k.replace(/_/g, " "));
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
      <Item label="Context / max output">
        {fmtContext(m.context_window)} / {fmtContext(m.max_output)} tokens
      </Item>
      <Item label="Prices (USD per 1M tokens unless noted)">
        {prices.length ? (
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {prices.map(([k, v]) => (
              <span key={k}>
                <span className="text-stone-500">
                  {PRICE_LABELS[k] ?? k.replace(/_/g, " ")}
                </span>{" "}
                {fmtUsd(v, 2)}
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
      {features.length > 0 && (
        <Item label="Supports">{features.join(", ")}</Item>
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

function Item({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-xs font-medium text-stone-500">{label}</div>
      <div className="text-stone-800">{children}</div>
    </div>
  );
}
