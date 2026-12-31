import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { CatalogLogo } from "@/components/ui/CatalogLogo";
import { Spinner } from "@/components/ui/States";
import { useDebounced } from "@/hooks/useDebounced";
import { ApiError } from "@/lib/api/client";
import { catalogApi, costApi } from "@/lib/api/endpoints";
import type {
  CatalogModel,
  CatalogProvider,
  CostBreakdown,
  CostCacheSettings,
  CostCompareRequest,
  CostCompareRow,
} from "@/lib/api/types";
import { providerLogo } from "@/lib/catalogLogos";

import type { UsageInputs } from "./CostCalculatorPage";
import { fmtCost, fmtTokens, num } from "./shared";
import { CacheSkipNote } from "./CacheSkipNote";
import { cacheRule, cacheStatus, minText, priceWithout } from "./cacheRules";
import { Banner } from "@/components/ui/Banner";

export const MAX_COMPARE = 10;
// Okabe–Ito sky blue and orange: colour-blind safe, fixed so they match in light and dark mode.
// Used as fills only; text stays neutral next to a dot of the colour.
const A = "#56B4E9";
const B = "#E69F00";

function Dot({ colour }: { colour: string }) {
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ background: colour }}
    />
  );
}

/** A model and the prices it was added with, from the calculator tab. */
export type CompareEntry = {
  key: string;
  name: string;
  provider: string | null;
  provider_name: string | null;
  model_id: string | null;
  input_price: number;
  output_price: number;
  cache_read_price: number | null;
  cache_write_price: number | null;
};

/** The calculator's current model and prices as a comparison entry, or null until both prices are set. */
export function currentEntry(
  p: { input: string; output: string; cache_read: string; cache_write: string },
  model: CatalogModel | null,
  customNumber: number,
): CompareEntry | null {
  const input = num(p.input);
  const output = num(p.output);
  if (
    input === null ||
    output === null ||
    !Number.isFinite(input) ||
    !Number.isFinite(output)
  )
    return null;
  return {
    key: model
      ? `${model.provider}/${model.model_id}`
      : `custom-${customNumber}`,
    name: model?.name ?? `Custom ${customNumber}`,
    provider: model?.provider ?? null,
    provider_name: model?.provider_name ?? null,
    model_id: model?.model_id ?? null,
    input_price: input,
    output_price: output,
    cache_read_price: num(p.cache_read),
    cache_write_price: num(p.cache_write),
  };
}

const samePrices = (a: CompareEntry, b: CompareEntry) =>
  a.input_price === b.input_price &&
  a.output_price === b.output_price &&
  a.cache_read_price === b.cache_read_price &&
  a.cache_write_price === b.cache_write_price;

/** The calculator tab's button: add the current model, or update its prices if they changed. */
export function AddToCompare({
  current,
  entries,
  onAdd,
  onView,
}: {
  current: CompareEntry | null;
  entries: CompareEntry[];
  onAdd: (e: CompareEntry) => void;
  onView: () => void;
}) {
  const existing = current
    ? entries.find((e) => e.key === current.key && current.provider)
    : undefined;
  const full = entries.length >= MAX_COMPARE && !existing;
  const added = existing && current && samePrices(existing, current);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
      {added ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
          <Check className="h-4 w-4" /> In the comparison
        </span>
      ) : (
        <button
          type="button"
          disabled={!current || full}
          onClick={() => current && onAdd(current)}
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
          title={
            full ? `A comparison takes up to ${MAX_COMPARE} models` : undefined
          }
        >
          <Plus className="h-4 w-4" />{" "}
          {existing ? "Update prices in comparison" : "Add to compare"}
        </button>
      )}
      {entries.length > 0 && (
        <button
          type="button"
          onClick={onView}
          className="inline-flex items-center text-sm font-medium text-brand-700 hover:underline"
        >
          View comparison ({entries.length}){" "}
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

type SortKey = "name" | "input" | "output" | "per_request" | "total";

/** The models added from the calculator, priced on its usage: summary cards, a head to head and a table. */
export function CompareView({
  entries,
  onRemove,
  usage,
  summary,
  perRequest,
  settings,
  problem,
  onEditUsage,
}: {
  entries: CompareEntry[];
  onRemove: (key: string) => void;
  usage: UsageInputs | null;
  summary: string;
  perRequest: boolean;
  settings: CostCacheSettings | null;
  problem: string | null;
  onEditUsage: () => void;
}) {
  const [picks, setPicks] = useState<string[] | null>(null); // null: the two cheapest
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({
    key: "total",
    asc: true,
  });

  const providers = useQuery({
    queryKey: ["catalog-providers"],
    queryFn: catalogApi.providers,
    staleTime: 3_600_000,
  });
  const byId = useMemo(
    () =>
      new Map(
        (providers.data ?? []).map(
          (p) => [p.id, p] as [string, CatalogProvider],
        ),
      ),
    [providers.data],
  );

  // a model whose minimum the cached prefix misses is priced without caching
  const prefixTokens =
    settings && perRequest
      ? settings.prefix_share * usage!.average.input_tokens
      : null;
  const ruleOf = (e: CompareEntry) =>
    e.model_id ? cacheRule({ model_id: e.model_id }) : null;
  const skipped = settings
    ? entries.filter((e) =>
        priceWithout(cacheStatus(ruleOf(e), "explicit", prefixTokens)),
      )
    : [];
  const [noteClosed, setNoteClosed] = useState("");
  const noteKey = `${skipped.map((e) => e.key).join(",")}`;
  const body: CostCompareRequest | null =
    usage && entries.length
      ? {
          ...usage,
          caching: settings,
          models: entries.map((e) =>
            skipped.includes(e) ? { ...e, cache_read_price: null } : e,
          ),
        }
      : null;
  const debounced = useDebounced(body, 300);
  const result = useQuery({
    queryKey: ["cost-compare", debounced],
    queryFn: () => costApi.compare(debounced!),
    enabled: !!debounced,
    placeholderData: keepPreviousData,
  });
  const data = body ? result.data : undefined;
  const rows = useMemo(
    () => new Map((data?.rows ?? []).map((r) => [r.key, r])),
    [data],
  );
  const error =
    result.error instanceof ApiError
      ? result.error.message
      : result.error
        ? "Couldn't compare the costs."
        : null;

  const order = data?.rows.map((r) => r.key) ?? [];
  const chosen = (picks ?? order.slice(0, 2)).filter((k) => rows.has(k));
  const [aKey, bKey] = chosen;
  const toggle = (key: string) =>
    setPicks(() => {
      if (chosen.includes(key)) return chosen.filter((k) => k !== key);
      return chosen.length < 2 ? [...chosen, key] : [chosen[0], key];
    });

  const sorted = useMemo(() => {
    const val = (e: CompareEntry): number | string => {
      if (sort.key === "name") return e.name.toLowerCase();
      if (sort.key === "input") return e.input_price;
      if (sort.key === "output") return e.output_price;
      return rows.get(e.key)?.estimate[sort.key] ?? Infinity;
    };
    return [...entries].sort((x, y) => {
      const a = val(x);
      const b = val(y);
      const c = a < b ? -1 : a > b ? 1 : 0;
      return sort.asc ? c : -c;
    });
  }, [entries, rows, sort]);

  const name = (k: string) => entries.find((e) => e.key === k)?.name ?? k;
  const providerName = (k: string) =>
    entries.find((e) => e.key === k)?.provider_name ?? "Your prices";
  const showCache = !!settings;
  const showWrite = !!settings?.ttl_minutes;
  const showDay = !!usage?.duration_minutes;

  if (entries.length === 0)
    return (
      <Card>
        <div className="px-5 py-10 text-center">
          <p className="text-sm font-medium text-stone-900">
            Nothing to compare yet
          </p>
          <p className="mt-1 text-sm text-stone-500">
            Pick a model on the Cost calculator tab and press{" "}
            <span className="font-medium">Add to compare</span>.
          </p>
          <button
            type="button"
            onClick={onEditUsage}
            className="link mt-3 text-sm"
          >
            Go to the calculator
          </button>
        </div>
      </Card>
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-stone-600">
        <span>
          {usage ? summary : "Usage needs fixing on the calculator tab."}
        </span>
        <button type="button" onClick={onEditUsage} className="link">
          Edit usage
        </button>
      </div>

      {skipped.length > 0 && !problem && noteClosed !== noteKey && (
        <CacheSkipNote onDismiss={() => setNoteClosed(noteKey)}>
          Priced without caching:{" "}
          {skipped
            .map((e) => {
              const s = ruleOf(e)?.explicit ?? false;
              return s === false
                ? `${e.name} (no explicit caching)`
                : `${e.name} (explicit caching needs at least ${minText(s, fmtTokens)} cached per request)`;
            })
            .join("; ")}
          .
        </CacheSkipNote>
      )}
      {problem || error ? (
        <Banner tone="warning" compact>
          {problem ?? error}
        </Banner>
      ) : (
        data && (
          <Summary
            rows={data.rows}
            name={name}
            showCache={showCache}
            showDay={showDay}
          />
        )
      )}

      {aKey && bKey && !problem && (
        <HeadToHead
          a={rows.get(aKey)!}
          b={rows.get(bKey)!}
          nameA={name(aKey)}
          nameB={name(bKey)}
          providerA={providerName(aKey)}
          providerB={providerName(bKey)}
          requests={perRequest ? data?.requests : undefined}
          perRequest={perRequest}
          showDay={showDay}
          showCache={showCache}
          loading={result.isFetching}
          onSwap={() => setPicks([bKey, aKey])}
        />
      )}

      <Card>
        <CardHeader
          title="Models"
          subtitle={`${entries.length} of ${MAX_COMPARE}. Press Compare on two rows to see them head to head.`}
          actions={result.isFetching && body ? <Spinner /> : undefined}
        />
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <SortTh label="Model" col="name" sort={sort} onSort={setSort} />
                <SortTh
                  label="Input $/M"
                  col="input"
                  sort={sort}
                  onSort={setSort}
                  right
                />
                <SortTh
                  label="Output $/M"
                  col="output"
                  sort={sort}
                  onSort={setSort}
                  right
                />
                {showCache && <th className="text-right">Cache read $/M</th>}
                {showWrite && <th className="text-right">Cache write $/M</th>}
                {perRequest && (
                  <SortTh
                    label="Per request"
                    col="per_request"
                    sort={sort}
                    onSort={setSort}
                    right
                  />
                )}
                <SortTh
                  label="Total"
                  col="total"
                  sort={sort}
                  onSort={setSort}
                  right
                />
                {showDay && <th className="text-right">Per month</th>}
                {showDay && <th className="text-right">Per year</th>}
                <th className="text-right">Compare</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((e) => {
                const r = rows.get(e.key);
                const side = e.key === aKey ? "A" : e.key === bKey ? "B" : null;
                const p = e.provider ? byId.get(e.provider) : undefined;
                return (
                  <tr key={e.key}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        {e.provider && (
                          <CatalogLogo
                            provider={e.provider}
                            name={e.provider_name ?? e.provider}
                            hasLogo={!!p?.has_logo}
                            mono={!!p?.logo_mono}
                            color={providerLogo(e.provider)}
                            size="xs"
                          />
                        )}
                        <div>
                          <div className="font-medium text-stone-900">
                            {e.name}
                          </div>
                          <div className="text-xs text-stone-500">
                            {e.provider_name ?? "Your prices"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="text-right tabular-nums">
                      {fmtCost(e.input_price)}
                    </td>
                    <td className="text-right tabular-nums">
                      {fmtCost(e.output_price)}
                    </td>
                    {showCache && (
                      <td className="text-right tabular-nums">
                        {fmtCost(e.cache_read_price)}
                      </td>
                    )}
                    {showWrite && (
                      <td className="text-right tabular-nums">
                        {fmtCost(e.cache_write_price)}
                      </td>
                    )}
                    {perRequest && (
                      <td className="text-right tabular-nums">
                        {r ? fmtCost(r.estimate.per_request) : "—"}
                      </td>
                    )}
                    <td className="text-right font-medium tabular-nums text-stone-900">
                      {r ? fmtCost(r.estimate.total) : "—"}
                    </td>
                    {showDay && (
                      <td className="text-right tabular-nums">
                        {r ? fmtCost(r.estimate.per_month) : "—"}
                      </td>
                    )}
                    {showDay && (
                      <td className="text-right tabular-nums">
                        {r ? fmtCost(r.estimate.per_year) : "—"}
                      </td>
                    )}
                    <td className="text-right">
                      <CompareButton
                        side={side}
                        disabled={!r}
                        onClick={() => toggle(e.key)}
                      />
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => onRemove(e.key)}
                        className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900"
                        aria-label={`Remove ${e.name}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-xs text-stone-500">
          Prices in USD per 1M tokens.
        </p>
      </Card>
    </div>
  );
}

function SortTh({
  label,
  col,
  sort,
  onSort,
  right,
}: {
  label: string;
  col: SortKey;
  sort: { key: SortKey; asc: boolean };
  onSort: (s: { key: SortKey; asc: boolean }) => void;
  right?: boolean;
}) {
  const active = sort.key === col;
  const Arrow = sort.asc ? ArrowUp : ArrowDown;
  return (
    <th className={clsx(right && "text-right")}>
      <button
        type="button"
        onClick={() => onSort({ key: col, asc: active ? !sort.asc : true })}
        className={clsx(
          "inline-flex items-center gap-1 hover:text-stone-900",
          active && "text-stone-900",
        )}
      >
        {label}
        {active && <Arrow className="h-3 w-3" />}
      </button>
    </th>
  );
}

function CompareButton({
  side,
  disabled,
  onClick,
}: {
  side: "A" | "B" | null;
  disabled: boolean;
  onClick: () => void;
}) {
  const colour = side === "A" ? A : side === "B" ? B : null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={!!side}
      className={clsx(
        "inline-flex h-8 min-w-[5.5rem] items-center justify-center rounded-md border px-3 text-xs font-medium transition-colors disabled:opacity-40",
        !colour && "border-line text-stone-700 hover:bg-stone-50",
      )}
      style={
        colour
          ? { background: colour, borderColor: colour, color: "#000000" }
          : undefined
      }
    >
      {side ? `Model ${side}` : "Compare"}
    </button>
  );
}

/** Cards across the top: cheapest, most expensive, the saving from switching, and caching. */
function Summary({
  rows,
  name,
  showCache,
  showDay,
}: {
  rows: CostCompareRow[];
  name: (k: string) => string;
  showCache: boolean;
  showDay: boolean;
}) {
  const cheap = rows[0];
  const dear = rows[rows.length - 1];
  const gap = dear.estimate.total - cheap.estimate.total;
  const yearGap =
    (dear.estimate.per_year ?? 0) - (cheap.estimate.per_year ?? 0);
  const more =
    cheap.estimate.total > 0 ? (gap / cheap.estimate.total) * 100 : null;
  const cached = rows.filter((r) => r.cached && r.estimate.cache_savings > 0);
  const bestCache = cached.reduce<CostCompareRow | null>(
    (best, r) =>
      !best || r.estimate.cache_savings > best.estimate.cache_savings
        ? r
        : best,
    null,
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <SummaryCard
        label="Cheapest"
        value={fmtCost(cheap.estimate.total)}
        hint={name(cheap.key)}
        accent={A}
      />
      <SummaryCard
        label="Most expensive"
        value={rows.length > 1 ? fmtCost(dear.estimate.total) : "—"}
        hint={
          rows.length > 1
            ? `${name(dear.key)}${more !== null ? ` · ${fmtPct(more)} more` : ""}`
            : "Add another model"
        }
      />
      <SummaryCard
        label="Switching saves"
        value={rows.length > 1 ? fmtCost(gap) : "—"}
        hint={
          rows.length > 1
            ? `${showDay ? `${fmtCost(yearGap)} a year · ` : ""}from ${name(dear.key)} to ${name(cheap.key)}`
            : "Add another model"
        }
      />
      <SummaryCard
        label="Caching saves"
        value={bestCache ? fmtCost(bestCache.estimate.cache_savings) : "—"}
        hint={
          !showCache
            ? "Caching is off"
            : bestCache
              ? `most with ${name(bestCache.key)}${cached.length > 1 ? ` · ${cached.length} models save` : ""}`
              : "No model saves at this usage"
        }
      />
    </div>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint: string;
  accent?: string;
}) {
  return (
    <div
      className="rounded-lg border border-line bg-white px-4 py-3"
      style={accent ? { borderTop: `3px solid ${accent}` } : undefined}
    >
      <div className="text-xs text-stone-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
        {value}
      </div>
      <div className="mt-0.5 truncate text-xs text-stone-500" title={hint}>
        {hint}
      </div>
    </div>
  );
}

const fmtPct = (p: number) => `${+p.toFixed(p < 10 ? 1 : 0)}%`;

function HeadToHead({
  a,
  b,
  nameA,
  nameB,
  providerA,
  providerB,
  requests,
  perRequest,
  showDay,
  showCache,
  loading,
  onSwap,
}: {
  a: CostCompareRow;
  b: CostCompareRow;
  nameA: string;
  nameB: string;
  providerA: string;
  providerB: string;
  requests: number | undefined;
  perRequest: boolean;
  showDay: boolean;
  showCache: boolean;
  loading: boolean;
  onSwap: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader
        title="Head to head"
        subtitle="Press Compare in the table to change Model A or B."
        actions={
          <div className="flex items-center gap-2">
            {loading && <Spinner />}
            <button
              type="button"
              onClick={onSwap}
              className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" /> Swap A / B
            </button>
          </div>
        }
      />
      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 items-start gap-3">
          <SideCard
            side="A"
            row={a}
            name={nameA}
            provider={providerA}
            perRequest={perRequest}
          />
          <SideCard
            side="B"
            row={b}
            name={nameB}
            provider={providerB}
            perRequest={perRequest}
          />
        </div>
        <div className="space-y-4">
          <Bars a={a.estimate} b={b.estimate} />
          <Verdict
            a={a}
            b={b}
            nameA={nameA}
            nameB={nameB}
            requests={requests}
            showDay={showDay}
          />
        </div>
      </div>
      <div className="border-t border-line">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 px-5 py-3 text-left text-sm font-medium text-stone-800 hover:bg-subtle"
        >
          <ChevronRight
            className={clsx(
              "h-4 w-4 transition-transform",
              open && "rotate-90",
            )}
          />{" "}
          Detailed breakdown
        </button>
        {open && (
          <Details
            a={a}
            b={b}
            nameA={nameA}
            nameB={nameB}
            perRequest={perRequest}
            showDay={showDay}
            showCache={showCache}
          />
        )}
      </div>
    </Card>
  );
}

function SideCard({
  side,
  row,
  name,
  provider,
  perRequest,
}: {
  side: "A" | "B";
  row: CostCompareRow;
  name: string;
  provider: string;
  perRequest: boolean;
}) {
  const colour = side === "A" ? A : B;
  return (
    <div
      className="min-w-0 rounded-lg border border-line px-3 py-3"
      style={{ borderTop: `3px solid ${colour}` }}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-stone-600">
        <Dot colour={colour} /> Model {side} · {provider}
      </div>
      <div
        className="mt-0.5 truncate text-sm font-semibold text-stone-900"
        title={name}
      >
        {name}
      </div>
      <div className="text-xs text-stone-500">
        {fmtCost(row.input_price)} / {fmtCost(row.output_price)} per 1M
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
        {fmtCost(row.estimate.total)}
      </div>
      {perRequest && (
        <div className="text-xs text-stone-500">
          {fmtCost(row.estimate.per_request)} per request
        </div>
      )}
      {row.estimate.per_month !== null && (
        <div className="text-xs text-stone-500">
          {fmtCost(row.estimate.per_month)} a month ·{" "}
          {fmtCost(row.estimate.per_year)} a year
        </div>
      )}
    </div>
  );
}

/** Each part of the cost for A and B, as bars against the larger of the two. */
function Bars({ a, b }: { a: CostBreakdown; b: CostBreakdown }) {
  const parts: [string, (c: CostBreakdown) => number][] = [
    ["Total", (c) => c.total],
    ["Input", (c) => c.input_cost + c.cache_read_cost + c.cache_write_cost],
    ["Output", (c) => c.output_cost],
  ];
  return (
    <div className="space-y-3">
      {parts.map(([label, of]) => {
        const max = Math.max(of(a), of(b)) || 1;
        return (
          <div key={label}>
            <div className="mb-1 text-xs font-medium text-stone-600">
              {label}
            </div>
            {(
              [
                [A, of(a)],
                [B, of(b)],
              ] as const
            ).map(([colour, v]) => (
              <div key={colour} className="flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(1, (v / max) * 100)}%`,
                      background: colour,
                    }}
                  />
                </div>
                <span className="w-20 text-right text-xs tabular-nums text-stone-700">
                  {fmtCost(v)}
                </span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Verdict({
  a,
  b,
  nameA,
  nameB,
  requests,
  showDay,
}: {
  a: CostCompareRow;
  b: CostCompareRow;
  nameA: string;
  nameB: string;
  requests: number | undefined;
  showDay: boolean;
}) {
  const diff = a.estimate.total - b.estimate.total;
  const [cheaper, dearer, colour, low, high] =
    diff > 0 ? [nameB, nameA, B, b, a] : [nameA, nameB, A, a, b];
  const saving = Math.abs(diff);
  const more =
    low.estimate.total > 0 ? (saving / low.estimate.total) * 100 : null;
  const perMonth = Math.abs(
    (a.estimate.per_month ?? 0) - (b.estimate.per_month ?? 0),
  );
  const perYear = Math.abs(
    (a.estimate.per_year ?? 0) - (b.estimate.per_year ?? 0),
  );
  return (
    <div
      className="rounded-md border border-line bg-subtle px-3 py-2.5 text-sm"
      style={{ borderLeft: `3px solid ${colour}` }}
    >
      {saving < 1e-12 ? (
        <span className="text-stone-700">
          Both cost the same for this usage.
        </span>
      ) : (
        <>
          <span className="font-semibold text-stone-900">{cheaper}</span>
          <span className="text-stone-700">
            {" "}
            costs {fmtCost(saving)} less
            {requests
              ? ` for ${fmtTokens(requests)} request${requests === 1 ? "" : "s"}`
              : ""}
            .
          </span>
          <div className="mt-0.5 text-xs text-stone-500">
            {dearer} is{" "}
            {more !== null
              ? `${fmtPct(more)} more expensive`
              : "more expensive"}{" "}
            ({fmtCost(high.estimate.total)} vs {fmtCost(low.estimate.total)}).
            {showDay &&
              perMonth > 0 &&
              ` At this pace that's ${fmtCost(perMonth)} a month, ${fmtCost(perYear)} a year.`}
          </div>
        </>
      )}
    </div>
  );
}

/** Every part of the cost, side by side. */
function Details({
  a,
  b,
  nameA,
  nameB,
  perRequest,
  showDay,
  showCache,
}: {
  a: CostCompareRow;
  b: CostCompareRow;
  nameA: string;
  nameB: string;
  perRequest: boolean;
  showDay: boolean;
  showCache: boolean;
}) {
  const lines: [string, (r: CostCompareRow) => string][] = [
    ["Input, not cached", (r) => fmtCost(r.estimate.input_cost)],
    ...(showCache
      ? ([
          [
            "Cache reads",
            (r) =>
              r.cached
                ? `${fmtCost(r.estimate.cache_read_cost)} · ${fmtTokens(r.estimate.cache_hits)} hits`
                : "no cache price",
          ],
          [
            "Cache writes",
            (r) =>
              r.cached
                ? `${fmtCost(r.estimate.cache_write_cost)} · ${fmtTokens(r.estimate.cache_writes)} writes`
                : "—",
          ],
          [
            "Caching saves",
            (r) => (r.cached ? fmtCost(r.estimate.cache_savings) : "—"),
          ],
        ] as [string, (r: CostCompareRow) => string][])
      : []),
    ["Output", (r) => fmtCost(r.estimate.output_cost)],
    ...(perRequest
      ? ([["Per request", (r) => fmtCost(r.estimate.per_request)]] as [
          string,
          (r: CostCompareRow) => string,
        ][])
      : []),
    ["Total tokens", (r) => fmtTokens(r.estimate.total_tokens)],
    ...(showDay
      ? ([
          ["Per hour", (r) => fmtCost(r.estimate.per_hour)],
          ["Per day", (r) => fmtCost(r.estimate.per_day)],
          ["Per month", (r) => fmtCost(r.estimate.per_month)],
          ["Per year", (r) => fmtCost(r.estimate.per_year)],
        ] as [string, (r: CostCompareRow) => string][])
      : []),
    [
      "Worst case total",
      (r) => (r.worst_case ? fmtCost(r.worst_case.total) : "—"),
    ],
    ["Total", (r) => fmtCost(r.estimate.total)],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th>Cost</th>
            <th className="text-right">
              <span className="inline-flex items-center gap-1.5">
                <Dot colour={A} /> A · {nameA}
              </span>
            </th>
            <th className="text-right">
              <span className="inline-flex items-center gap-1.5">
                <Dot colour={B} /> B · {nameB}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map(([label, of]) => (
            <tr key={label}>
              <td
                className={clsx(
                  label === "Total" && "font-medium text-stone-900",
                )}
              >
                {label}
              </td>
              <td className="text-right tabular-nums">{of(a)}</td>
              <td className="text-right tabular-nums">{of(b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
