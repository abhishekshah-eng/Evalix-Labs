import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo, useState } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { Field, inputClass } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Spinner } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { useDebounced } from "@/hooks/useDebounced";
import { ApiError } from "@/lib/api/client";
import { costApi } from "@/lib/api/endpoints";
import type {
  CatalogModel,
  CostBreakdown,
  CostCacheSettings,
  CostCaching,
  CostEstimateRequest,
} from "@/lib/api/types";
import {
  Unit,
  MINUTES,
  decimal,
  num,
  fmtCost,
  fmtTokens,
  ModelPicker,
  PriceField,
  Suffix,
  fmtMinutes,
  pct,
  Percent,
  TokenField,
  Row,
} from "./shared";
import {
  AddToCompare,
  CompareView,
  currentEntry,
  type CompareEntry,
} from "./CompareView";

type Form = {
  input_price: string;
  output_price: string;
  cache_price: string;
  write_price: string;
  prefix: string; // percent of each prompt that is cached
  ttl: string; // minutes
  duration: string;
  duration_unit: Unit;
  avg_in: string;
  avg_out: string;
  max_in: string;
  max_out: string;
  requests: string;
};

const EMPTY: Form = {
  input_price: "",
  output_price: "",
  cache_price: "",
  write_price: "",
  prefix: "50",
  ttl: "",
  duration: "",
  duration_unit: "hours",
  avg_in: "1000",
  avg_out: "500",
  max_in: "",
  max_out: "",
  requests: "1000",
};

type Mode = "single" | "compare";

export function CostCalculatorPage() {
  const [model, setModel] = useState<CatalogModel | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [caching, setCaching] = useState(false);
  const [refresh, setRefresh] = useState(true);
  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const pick = (m: CatalogModel) => {
    setModel(m);
    setForm((f) => ({
      ...f,
      input_price: m.prices.input == null ? "" : String(m.prices.input),
      output_price: m.prices.output == null ? "" : String(m.prices.output),
      cache_price:
        m.prices.cache_read == null ? "" : String(m.prices.cache_read),
      write_price:
        m.prices.cache_write == null ? "" : String(m.prices.cache_write),
    }));
  };

  const [mode, setMode] = useState<Mode>("single");
  const [entries, setEntries] = useState<CompareEntry[]>([]);
  const [customs, setCustoms] = useState(0);
  const shared = useMemo(
    () => usageOf(form, caching, refresh),
    [form, caching, refresh],
  );
  const { body, problem } = useMemo(
    () => toRequest(form, model, shared),
    [form, model, shared],
  );
  const debounced = useDebounced(body, 300);
  const estimate = useQuery({
    queryKey: ["cost-estimate", debounced],
    queryFn: () => costApi.estimate(debounced!),
    enabled: !!debounced,
    placeholderData: keepPreviousData,
  });
  const serverProblem =
    estimate.error instanceof ApiError
      ? estimate.error.message
      : estimate.error
        ? "Couldn't estimate the cost."
        : null;
  const result = body ? estimate.data : undefined;

  const cachingCard = (
    <Card>
      <CardHeader
        title="Prompt caching (optional)"
        subtitle="Input tokens read from the provider's cache, or written to it, are billed at their own prices."
        actions={
          <Toggle checked={caching} onChange={setCaching} label="Use caching" />
        }
      />
      {!caching ? (
        <p className="px-5 py-4 text-sm text-stone-500">
          Off: every input token is billed at the input price.
        </p>
      ) : (
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <PriceField
            label="Cache read price"
            value={form.cache_price}
            original={model?.prices.cache_read}
            onChange={(v) => set("cache_price", v)}
          />
          <PriceField
            label="Cache write price (optional)"
            value={form.write_price}
            original={model?.prices.cache_write}
            onChange={(v) => set("write_price", v)}
            hint="Empty: a write costs the normal input price."
          />
          <Percent
            label="Cached prefix"
            hint="Share of each prompt that is the same every time and gets cached, e.g. the system prompt and few-shot examples."
            value={form.prefix}
            onChange={(v) => set("prefix", v)}
          />
          <Field
            label="Cache TTL (optional)"
            hint="How long the cache lives. Empty: the one-off write cost is ignored and every request reads the prefix."
          >
            <Suffix text="min">
              <input
                className={clsx(inputClass, "w-full pr-12 tabular-nums")}
                inputMode="decimal"
                placeholder="5"
                value={form.ttl}
                onChange={(e) => set("ttl", decimal(e.target.value))}
              />
            </Suffix>
          </Field>
          {form.ttl !== "" && (
            <div className="sm:col-span-2">
              <Toggle
                checked={refresh}
                onChange={setRefresh}
                label="Each hit resets the TTL (Anthropic and OpenAI work this way). Off: the cache is rewritten every TTL."
              />
            </div>
          )}
        </div>
      )}
    </Card>
  );
  const usageCard = (
    <Card>
      <CardHeader
        title="Usage"
        subtitle="Tokens per request. The maximum is optional and gives a worst case."
      />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <TokenField
          label="Average input tokens"
          value={form.avg_in}
          onChange={(v) => set("avg_in", v)}
        />
        <TokenField
          label="Average output tokens"
          value={form.avg_out}
          onChange={(v) => set("avg_out", v)}
        />
        <TokenField
          label="Maximum input tokens (optional)"
          value={form.max_in}
          placeholder={form.avg_in || "0"}
          onChange={(v) => set("max_in", v)}
        />
        <TokenField
          label="Maximum output tokens (optional)"
          value={form.max_out}
          placeholder={form.avg_out || "0"}
          onChange={(v) => set("max_out", v)}
        />
        <TokenField
          label="Number of requests"
          value={form.requests}
          onChange={(v) => set("requests", v)}
          hint="For example, the number of samples in a benchmark run."
        />
        <Field
          label="Run duration (optional)"
          hint="How long the requests are spread over. Gives the cost per hour and day, and is needed with a cache TTL."
        >
          <div className="flex gap-2">
            <input
              className={clsx(inputClass, "w-full min-w-0 tabular-nums")}
              inputMode="decimal"
              placeholder="1"
              value={form.duration}
              onChange={(e) => set("duration", decimal(e.target.value))}
            />
            <select
              className={clsx(inputClass, "w-28 shrink-0")}
              value={form.duration_unit}
              onChange={(e) => set("duration_unit", e.target.value)}
              aria-label="Duration unit"
            >
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
          </div>
        </Field>
      </div>
    </Card>
  );

  return (
    <div>
      <PageHeader
        title="Cost calculator"
        description="Pick a model to load its prices, or type your own, then enter the tokens per request to estimate what a run costs."
      />
      <div className="mb-6 flex gap-6 border-b border-line">
        {(
          [
            ["single", "Cost calculator"],
            ["compare", "Compare"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            aria-selected={mode === value}
            role="tab"
            className={clsx(
              "-mb-px border-b-2 pb-2.5 text-sm transition-colors",
              mode === value
                ? "border-stone-900 font-medium text-stone-900"
                : "border-transparent text-stone-500 hover:text-stone-900",
            )}
          >
            {label}
            {value === "compare" && entries.length > 0 && (
              <span className="ml-1.5 text-xs text-stone-400">
                {entries.length}
              </span>
            )}
          </button>
        ))}
      </div>
      {mode === "compare" ? (
        <CompareView
          entries={entries}
          onRemove={(key) =>
            setEntries((es) => es.filter((e) => e.key !== key))
          }
          usage={shared.usage}
          settings={shared.settings}
          problem={shared.problem}
          onEditUsage={() => setMode("single")}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            <Card>
              <CardHeader
                title="Model"
                subtitle="Optional. Prices come from the model catalogue."
              />
              <div className="p-5">
                <ModelPicker
                  model={model}
                  onPick={pick}
                  onClear={() => setModel(null)}
                />
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Prices"
                subtitle="USD per 1M tokens. Edit them to match your own rate."
              />
              <div className="grid gap-4 p-5 sm:grid-cols-2">
                <PriceField
                  label="Input price"
                  value={form.input_price}
                  original={model?.prices.input}
                  onChange={(v) => set("input_price", v)}
                />
                <PriceField
                  label="Output price"
                  value={form.output_price}
                  original={model?.prices.output}
                  onChange={(v) => set("output_price", v)}
                />
              </div>
            </Card>

            {cachingCard}
            {usageCard}
          </div>

          <div className="lg:sticky lg:top-6 lg:self-start">
            <Card>
              <CardHeader
                title="Cost"
                actions={estimate.isFetching && body ? <Spinner /> : undefined}
              />
              <div className="space-y-4 p-5">
                {problem || serverProblem ? (
                  <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    {problem ?? serverProblem}
                  </p>
                ) : !result ? (
                  <p className="text-sm text-stone-500">
                    Enter prices and tokens to see the cost.
                  </p>
                ) : (
                  <>
                    <Breakdown
                      title="Estimate"
                      subtitle="from the average tokens"
                      cost={result.estimate}
                    />
                    {result.worst_case && (
                      <Breakdown
                        title="Worst case"
                        subtitle="from the maximum tokens"
                        cost={result.worst_case}
                      />
                    )}
                    <p className="text-xs text-stone-500">
                      {fmtTokens(result.requests)} request
                      {result.requests === 1 ? "" : "s"} at{" "}
                      {fmtCost(result.input_price)}/M input and{" "}
                      {fmtCost(result.output_price)}/M output
                      {result.duration_minutes &&
                        ` over ${fmtMinutes(result.duration_minutes)}`}
                      {result.caching &&
                        `; ${pct(Number(result.caching.prefix_share))} of each prompt cached`}
                      .
                    </p>
                    <AddToCompare
                      current={currentEntry(
                        {
                          input: form.input_price,
                          output: form.output_price,
                          cache_read: form.cache_price,
                          cache_write: form.write_price,
                        },
                        model,
                        customs + 1,
                      )}
                      entries={entries}
                      onAdd={(e) => {
                        if (!model) setCustoms((n) => n + 1);
                        setEntries((es) =>
                          es.some((x) => x.key === e.key)
                            ? es.map((x) => (x.key === e.key ? e : x))
                            : [...es, e],
                        );
                      }}
                      onView={() => setMode("compare")}
                    />
                  </>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

export type UsageInputs = Pick<
  CostEstimateRequest,
  "average" | "maximum" | "requests" | "duration_minutes"
>;

/** The usage and caching settings both views share; ``problem`` when they can't be priced yet. */
function usageOf(
  f: Form,
  caching: boolean,
  refresh: boolean,
): {
  usage: UsageInputs | null;
  settings: CostCacheSettings | null;
  problem: string | null;
} {
  const fail = (problem: string) => ({ usage: null, settings: null, problem });
  const average = {
    input_tokens: num(f.avg_in) ?? 0,
    output_tokens: num(f.avg_out) ?? 0,
  };
  const hasMax = f.max_in !== "" || f.max_out !== "";
  const maximum = hasMax
    ? {
        input_tokens: num(f.max_in) ?? average.input_tokens,
        output_tokens: num(f.max_out) ?? average.output_tokens,
      }
    : null;
  if (
    maximum &&
    (maximum.input_tokens < average.input_tokens ||
      maximum.output_tokens < average.output_tokens)
  )
    return fail("The maximum tokens can't be lower than the average.");
  const duration = num(f.duration);
  const duration_minutes =
    duration && duration > 0 ? duration * MINUTES[f.duration_unit] : null;
  let settings: CostCacheSettings | null = null;
  if (caching) {
    const ttl = num(f.ttl);
    if (ttl !== null && ttl <= 0)
      return fail("The cache TTL must be more than 0.");
    if (ttl !== null && duration_minutes === null)
      return fail(
        "Enter the run duration: with a cache TTL it sets how often the cache is rewritten.",
      );
    settings = {
      prefix_share: Math.min(100, num(f.prefix) ?? 0) / 100,
      ttl_minutes: ttl,
      refresh_on_hit: refresh,
    };
  }
  const requests = num(f.requests) ?? 0;
  if (requests < 1) return fail("Enter at least 1 request.");
  return {
    usage: { average, maximum, requests, duration_minutes },
    settings,
    problem: null,
  };
}

function toRequest(
  f: Form,
  model: CatalogModel | null,
  shared: ReturnType<typeof usageOf>,
): { body: CostEstimateRequest | null; problem: string | null } {
  if (shared.problem || !shared.usage)
    return { body: null, problem: shared.problem };
  const inPrice = num(f.input_price);
  const outPrice = num(f.output_price);
  if (inPrice === null || outPrice === null)
    return { body: null, problem: null };
  if (!Number.isFinite(inPrice) || !Number.isFinite(outPrice))
    return { body: null, problem: "Prices must be numbers." };
  let cache: CostCaching | null = null;
  if (shared.settings) {
    const read = num(f.cache_price);
    if (read === null)
      return {
        body: null,
        problem: "Enter a cache read price to use caching.",
      };
    cache = {
      ...shared.settings,
      read_price: read,
      write_price: num(f.write_price),
    };
  }
  return {
    body: {
      ...shared.usage,
      input_price: inPrice,
      output_price: outPrice,
      caching: cache,
      provider: model?.provider ?? null,
      model_id: model?.model_id ?? null,
    },
    problem: null,
  };
}

function Breakdown({
  title,
  subtitle,
  cost,
}: {
  title: string;
  subtitle: string;
  cost: CostBreakdown;
}) {
  return (
    <div className="rounded-lg border border-line px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-stone-900">{title}</div>
        <div className="text-xs text-stone-500">{subtitle}</div>
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
        {fmtCost(cost.total)}
      </div>
      <dl className="mt-2 space-y-1 text-xs text-stone-600">
        <Row label="Per request" value={fmtCost(cost.per_request)} />
        {cost.cached_prefix_tokens > 0 ? (
          <>
            <Row
              label={`Input, not cached (${fmtTokens(Math.round(cost.input_tokens - cost.cached_prefix_tokens))} tokens/request)`}
              value={fmtCost(cost.input_cost)}
            />
            <Row
              label={`Cache reads (${fmtTokens(cost.cache_hits)} request${cost.cache_hits === 1 ? "" : "s"} × ${fmtTokens(Math.round(cost.cached_prefix_tokens))} tokens)`}
              value={fmtCost(cost.cache_read_cost)}
            />
            {cost.cache_writes > 0 && (
              <Row
                label={`Cache writes (${fmtTokens(cost.cache_writes)} × ${fmtTokens(Math.round(cost.cached_prefix_tokens))} tokens)`}
                value={fmtCost(cost.cache_write_cost)}
              />
            )}
          </>
        ) : (
          <Row
            label={`Input (${fmtTokens(cost.input_tokens)} tokens/request)`}
            value={fmtCost(cost.input_cost)}
          />
        )}
        <Row
          label={`Output (${fmtTokens(cost.output_tokens)} tokens/request)`}
          value={fmtCost(cost.output_cost)}
        />
        <Row label="Total tokens" value={fmtTokens(cost.total_tokens)} />
        {cost.per_hour !== null && (
          <>
            <Row
              label="Per hour, at this pace"
              value={fmtCost(cost.per_hour)}
            />
            <Row label="Per day, at this pace" value={fmtCost(cost.per_day)} />
          </>
        )}
      </dl>
      {Math.abs(cost.cache_savings) > 1e-12 && (
        <div
          className={clsx(
            "mt-2 flex justify-between gap-3 border-t border-line pt-2 text-xs font-medium",
            cost.cache_savings > 0 ? "text-emerald-700" : "text-amber-700",
          )}
        >
          <span>
            {cost.cache_savings > 0
              ? "Saved by caching"
              : "Extra cost from cache writes"}
          </span>
          <span className="tabular-nums">
            {fmtCost(Math.abs(cost.cache_savings))}
          </span>
        </div>
      )}
    </div>
  );
}
