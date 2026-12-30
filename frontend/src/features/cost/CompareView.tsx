import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { CatalogLogo } from "@/components/ui/CatalogLogo";
import { inputClass } from "@/components/ui/Field";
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
  CostModelPrices,
} from "@/lib/api/types";
import { providerLogo } from "@/lib/catalogLogos";

import type { UsageInputs } from "./CostCalculatorPage";
import { decimal, fmtCost, fmtTokens, ModelPicker, num } from "./shared";

const MAX_MODELS = 10;
// fixed colours so Model A and B look the same in light and dark mode
const A = "#3f9a77";
const B = "#c2649a";

type Prices = {
  input: string;
  output: string;
  cache_read: string;
  cache_write: string;
};
type Entry = {
  key: string;
  name: string;
  provider: string | null;
  provider_name: string | null;
  model_id: string | null;
  prices: Prices;
  original: Partial<Record<keyof Prices, number>>; // catalogue prices, for reset
};

const str = (v: number | undefined | null) => (v == null ? "" : String(v));

function entryOf(m: CatalogModel): Entry {
  const p = m.prices;
  return {
    key: `${m.provider}/${m.model_id}`,
    name: m.name,
    provider: m.provider,
    provider_name: m.provider_name,
    model_id: m.model_id,
    prices: {
      input: str(p.input),
      output: str(p.output),
      cache_read: str(p.cache_read),
      cache_write: str(p.cache_write),
    },
    original: {
      input: p.input,
      output: p.output,
      cache_read: p.cache_read,
      cache_write: p.cache_write,
    },
  };
}

type SortKey = "name" | "input" | "output" | "per_request" | "total";

/** Several models priced on the same usage: a sortable table, and a head-to-head of two of them. */
export function CompareView({
  usage,
  settings,
  problem,
  initial,
  children,
}: {
  usage: UsageInputs | null;
  settings: CostCacheSettings | null;
  problem: string | null;
  initial: CatalogModel | null;
  children: ReactNode;
}) {
  const [entries, setEntries] = useState<Entry[]>(() =>
    initial ? [entryOf(initial)] : [],
  );
  const [customs, setCustoms] = useState(0);
  const [picked, setPicked] = useState<{ a: string | null; b: string | null }>({
    a: null,
    b: null,
  });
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

  const full = entries.length >= MAX_MODELS;
  const add = (m: CatalogModel) =>
    setEntries((es) =>
      es.some((e) => e.key === `${m.provider}/${m.model_id}`) ||
      es.length >= MAX_MODELS
        ? es
        : [...es, entryOf(m)],
    );
  const addCustom = () => {
    const n = customs + 1;
    setCustoms(n);
    setEntries((es) => [
      ...es,
      {
        key: `custom-${n}`,
        name: `Custom ${n}`,
        provider: null,
        provider_name: null,
        model_id: null,
        prices: { input: "", output: "", cache_read: "", cache_write: "" },
        original: {},
      },
    ]);
  };
  const remove = (key: string) =>
    setEntries((es) => es.filter((e) => e.key !== key));
  const update = (
    key: string,
    patch: Partial<Entry> | ((e: Entry) => Partial<Entry>),
  ) =>
    setEntries((es) =>
      es.map((e) =>
        e.key === key
          ? { ...e, ...(typeof patch === "function" ? patch(e) : patch) }
          : e,
      ),
    );
  const setPrice = (key: string, k: keyof Prices, v: string) =>
    update(key, (e) => ({ prices: { ...e.prices, [k]: v } }));

  const priced = entries.filter(
    (e) => num(e.prices.input) !== null && num(e.prices.output) !== null,
  );
  const body: CostCompareRequest | null =
    usage && priced.length
      ? {
          ...usage,
          caching: settings,
          models: priced.map((e): CostModelPrices => ({
            key: e.key,
            name: e.name,
            provider: e.provider,
            model_id: e.model_id,
            input_price: num(e.prices.input)!,
            output_price: num(e.prices.output)!,
            cache_read_price: num(e.prices.cache_read),
            cache_write_price: num(e.prices.cache_write),
          })),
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
  const cheapest = data?.rows[0];
  const error =
    result.error instanceof ApiError
      ? result.error.message
      : result.error
        ? "Couldn't compare the costs."
        : null;

  // A and B default to the two cheapest models
  const order = data?.rows.map((r) => r.key) ?? [];
  const aKey = picked.a && rows.has(picked.a) ? picked.a : order[0];
  const bKey =
    picked.b && rows.has(picked.b) && picked.b !== aKey
      ? picked.b
      : order.find((k) => k !== aKey);
  const pick = (side: "a" | "b", key: string) =>
    setPicked(() => {
      const other = side === "a" ? bKey : aKey;
      return side === "a"
        ? { a: key, b: other === key ? (aKey ?? null) : (other ?? null) }
        : { a: other === key ? (bKey ?? null) : (other ?? null), b: key };
    });

  const sorted = useMemo(() => {
    const val = (e: Entry): number | string | null => {
      const r = rows.get(e.key);
      if (sort.key === "name") return e.name.toLowerCase();
      if (sort.key === "input") return num(e.prices.input);
      if (sort.key === "output") return num(e.prices.output);
      return r ? r.estimate[sort.key] : null;
    };
    return [...entries].sort((x, y) => {
      const a = val(x);
      const b = val(y);
      if (a === null || b === null)
        return a === null ? (b === null ? 0 : 1) : -1; // unpriced last
      const c = a < b ? -1 : a > b ? 1 : 0;
      return sort.asc ? c : -c;
    });
  }, [entries, rows, sort]);

  const showCache = !!settings;
  const showWrite = !!settings?.ttl_minutes;
  const showDay = !!usage?.duration_minutes;
  const head = (key: SortKey, label: string, right = true) => (
    <th className={clsx("px-3 py-2.5 font-medium", right && "text-right")}>
      <button
        type="button"
        onClick={() =>
          setSort((s) => ({
            key,
            asc: s.key === key ? !s.asc : key === "name",
          }))
        }
        className={clsx(
          "inline-flex items-center gap-1 hover:text-stone-900",
          sort.key === key && "text-stone-900",
        )}
      >
        {label}
        {sort.key === key &&
          (sort.asc ? (
            <ArrowUp className="h-3 w-3" />
          ) : (
            <ArrowDown className="h-3 w-3" />
          ))}
      </button>
    </th>
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Models"
              subtitle={`Add up to ${MAX_MODELS} models from the catalogue, or your own prices. ${entries.length}/${MAX_MODELS} added.`}
              actions={
                <button
                  type="button"
                  onClick={addCustom}
                  disabled={full}
                  className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Custom prices
                </button>
              }
            />
            <div className="p-5">
              {full ? (
                <p className="text-sm text-stone-500">
                  That's the most models one comparison takes. Remove one to add
                  another.
                </p>
              ) : (
                <ModelPicker
                  model={null}
                  onPick={add}
                  onClear={() => undefined}
                />
              )}
            </div>
          </Card>
          {children}
        </div>
        <div className="lg:sticky lg:top-6 lg:self-start">
          <HeadToHead
            a={aKey ? rows.get(aKey) : undefined}
            b={bKey ? rows.get(bKey) : undefined}
            entries={entries}
            requests={data?.requests}
            showDay={showDay}
            loading={result.isFetching && !!body}
            onSwap={() => aKey && bKey && setPicked({ a: bKey, b: aKey })}
          />
        </div>
      </div>

      <Card>
        <CardHeader
          title="Comparison"
          subtitle="Same usage for every model, cheapest first. Edit a price in the table to try your own rate."
          actions={result.isFetching && body ? <Spinner /> : undefined}
        />
        {problem || error ? (
          <p className="m-5 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {problem ?? error}
          </p>
        ) : entries.length === 0 ? (
          <p className="px-5 py-6 text-sm text-stone-500">
            Search above to add models to compare.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-head text-left text-xs text-stone-500">
                <tr>
                  {head("name", "Model", false)}
                  {head("input", "Input $/M")}
                  {head("output", "Output $/M")}
                  {showCache && (
                    <th className="px-3 py-2.5 text-right font-medium">
                      Cache read $/M
                    </th>
                  )}
                  {showWrite && (
                    <th className="px-3 py-2.5 text-right font-medium">
                      Cache write $/M
                    </th>
                  )}
                  {head("per_request", "Per request")}
                  {head("total", "Total")}
                  {showDay && (
                    <th className="px-3 py-2.5 text-right font-medium">
                      Per day
                    </th>
                  )}
                  <th className="px-3 py-2.5 text-right font-medium">
                    vs cheapest
                  </th>
                  <th className="px-3 py-2.5 text-center font-medium">
                    Head to head
                  </th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {sorted.map((e) => {
                  const r = rows.get(e.key);
                  const isA = e.key === aKey;
                  const isB = e.key === bKey;
                  return (
                    <tr
                      key={e.key}
                      className="border-b border-line last:border-b-0"
                      style={
                        isA || isB
                          ? { boxShadow: `inset 3px 0 0 ${isA ? A : B}` }
                          : undefined
                      }
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          {e.provider ? (
                            <CatalogLogo
                              provider={e.provider}
                              name={e.provider_name ?? e.provider}
                              hasLogo={!!byId.get(e.provider)?.has_logo}
                              mono={!!byId.get(e.provider)?.logo_mono}
                              color={providerLogo(e.provider)}
                              size="xs"
                            />
                          ) : null}
                          <div className="min-w-0">
                            {e.provider ? (
                              <div className="truncate font-medium text-stone-900">
                                {e.name}
                              </div>
                            ) : (
                              <input
                                className={clsx(inputClass, "h-8 w-40")}
                                value={e.name}
                                onChange={(ev) =>
                                  update(e.key, { name: ev.target.value })
                                }
                                aria-label="Name"
                              />
                            )}
                            <div className="flex items-center gap-1.5 text-xs text-stone-500">
                              {e.provider_name ?? "Your prices"}
                              {r && e.key === cheapest?.key && (
                                <Badge tone="green">Cheapest</Badge>
                              )}
                              {r && showCache && !r.cached && (
                                <span title="No cache read price: billed without caching">
                                  · no caching
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <PriceCell e={e} k="input" onChange={setPrice} />
                      <PriceCell e={e} k="output" onChange={setPrice} />
                      {showCache && (
                        <PriceCell e={e} k="cache_read" onChange={setPrice} />
                      )}
                      {showWrite && (
                        <PriceCell e={e} k="cache_write" onChange={setPrice} />
                      )}
                      <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                        {r ? fmtCost(r.estimate.per_request) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-stone-900">
                        {r ? (
                          fmtCost(r.estimate.total)
                        ) : (
                          <span className="text-xs font-normal text-stone-500">
                            Enter prices
                          </span>
                        )}
                      </td>
                      {showDay && (
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                          {r ? fmtCost(r.estimate.per_day) : "—"}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right tabular-nums text-xs text-stone-600">
                        {r && cheapest ? (
                          <VsCheapest row={r} cheapest={cheapest} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex justify-center gap-1">
                          <SideButton
                            side="A"
                            active={isA}
                            disabled={!r}
                            onClick={() => pick("a", e.key)}
                          />
                          <SideButton
                            side="B"
                            active={isB}
                            disabled={!r}
                            onClick={() => pick("b", e.key)}
                          />
                        </div>
                      </td>
                      <td className="pr-3 text-right">
                        <button
                          type="button"
                          onClick={() => remove(e.key)}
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
        )}
        {data && (
          <p className="border-t border-line px-5 py-3 text-xs text-stone-500">
            {fmtTokens(data.requests)} request{data.requests === 1 ? "" : "s"}{" "}
            of {fmtTokens(usage?.average.input_tokens ?? 0)} input and{" "}
            {fmtTokens(usage?.average.output_tokens ?? 0)} output tokens. Prices
            in USD per 1M tokens.
          </p>
        )}
      </Card>
    </div>
  );
}

function PriceCell({
  e,
  k,
  onChange,
}: {
  e: Entry;
  k: keyof Prices;
  onChange: (key: string, k: keyof Prices, v: string) => void;
}) {
  const original = e.original[k];
  const edited = original !== undefined && e.prices[k] !== String(original);
  return (
    <td className="px-3 py-2.5 text-right">
      <div className="inline-flex items-center gap-1">
        {edited && (
          <button
            type="button"
            onClick={() => onChange(e.key, k, String(original))}
            className="text-brand-700"
            title={`Reset to the catalogue price, ${fmtCost(original)}/M`}
            aria-label="Reset price"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
        <input
          className={clsx(
            inputClass,
            "h-8 w-20 px-2 text-right tabular-nums",
            edited && "border-brand-500",
          )}
          inputMode="decimal"
          placeholder="—"
          value={e.prices[k]}
          onChange={(ev) => onChange(e.key, k, decimal(ev.target.value))}
          aria-label={`${e.name} ${k.replace("_", " ")} price`}
        />
      </div>
    </td>
  );
}

function VsCheapest({
  row,
  cheapest,
}: {
  row: CostCompareRow;
  cheapest: CostCompareRow;
}) {
  const diff = row.estimate.total - cheapest.estimate.total;
  if (row.key === cheapest.key || diff <= 0)
    return <span className="text-emerald-700">Cheapest</span>;
  const times =
    cheapest.estimate.total > 0
      ? row.estimate.total / cheapest.estimate.total
      : null;
  return (
    <span>
      +{fmtCost(diff)}
      {times && (
        <span className="text-stone-400">
          {" "}
          ({+times.toFixed(times < 10 ? 1 : 0)}×)
        </span>
      )}
    </span>
  );
}

function SideButton({
  side,
  active,
  disabled,
  onClick,
}: {
  side: "A" | "B";
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const colour = side === "A" ? A : B;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className="h-7 w-7 rounded-md border text-xs font-semibold transition-colors disabled:opacity-40"
      style={
        active
          ? { background: colour, borderColor: colour, color: "#ffffff" }
          : { borderColor: colour, color: colour }
      }
      title={`Model ${side}`}
    >
      {side}
    </button>
  );
}

function HeadToHead({
  a,
  b,
  entries,
  requests,
  showDay,
  loading,
  onSwap,
}: {
  a: CostCompareRow | undefined;
  b: CostCompareRow | undefined;
  entries: Entry[];
  requests: number | undefined;
  showDay: boolean;
  loading: boolean;
  onSwap: () => void;
}) {
  const name = (r: CostCompareRow) =>
    entries.find((e) => e.key === r.key)?.name ?? r.name ?? r.key;
  const provider = (r: CostCompareRow) =>
    entries.find((e) => e.key === r.key)?.provider_name ?? "Your prices";
  return (
    <Card>
      <CardHeader
        title="Head to head"
        subtitle="Pick A and B in the table."
        actions={
          <div className="flex items-center gap-2">
            {loading && <Spinner />}
            <button
              type="button"
              onClick={onSwap}
              disabled={!a || !b}
              className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" /> Swap A / B
            </button>
          </div>
        }
      />
      {!a || !b ? (
        <p className="px-5 py-6 text-sm text-stone-500">
          Add at least two models with prices to compare them head to head.
        </p>
      ) : (
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <SideCard side="A" row={a} name={name(a)} provider={provider(a)} />
            <SideCard side="B" row={b} name={name(b)} provider={provider(b)} />
          </div>
          <Bars a={a.estimate} b={b.estimate} />
          <Verdict
            a={a}
            b={b}
            nameA={name(a)}
            nameB={name(b)}
            requests={requests}
            showDay={showDay}
          />
        </div>
      )}
    </Card>
  );
}

function SideCard({
  side,
  row,
  name,
  provider,
}: {
  side: "A" | "B";
  row: CostCompareRow;
  name: string;
  provider: string;
}) {
  const colour = side === "A" ? A : B;
  return (
    <div
      className="min-w-0 rounded-lg border border-line px-3 py-3"
      style={{ borderTop: `3px solid ${colour}` }}
    >
      <div className="text-xs font-medium" style={{ color: colour }}>
        Model {side} · {provider}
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
      <div className="text-xs text-stone-500">
        {fmtCost(row.estimate.per_request)} per request
      </div>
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
            {[
              [A, of(a)],
              [B, of(b)],
            ].map(([colour, v], i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(1, ((v as number) / max) * 100)}%`,
                      background: colour as string,
                    }}
                  />
                </div>
                <span className="w-20 text-right text-xs tabular-nums text-stone-700">
                  {fmtCost(v as number)}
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
  const [cheaper, colour, other] = diff > 0 ? [nameB, B, a] : [nameA, A, b];
  const saving = Math.abs(diff);
  const pctLess =
    other.estimate.total > 0 ? (saving / other.estimate.total) * 100 : 0;
  const perDay = Math.abs(
    (a.estimate.per_day ?? 0) - (b.estimate.per_day ?? 0),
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
            costs {fmtCost(saving)} less ({+pctLess.toFixed(1)}% cheaper)
            {requests
              ? ` for ${fmtTokens(requests)} request${requests === 1 ? "" : "s"}`
              : ""}
            .
          </span>
          {showDay && perDay > 0 && (
            <div className="mt-0.5 text-xs text-stone-500">
              That's {fmtCost(perDay)} a day less at this pace.
            </div>
          )}
        </>
      )}
    </div>
  );
}
