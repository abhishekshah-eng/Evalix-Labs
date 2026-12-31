import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Fragment, useMemo, useState } from "react";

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
  digits,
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
import { Banner } from "@/components/ui/Banner";
import { CacheSkipNote } from "./CacheSkipNote";
import {
  cacheRule,
  KIND_LABEL,
  minLabel,
  otherHost,
  skipReason,
} from "./cacheRules";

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
  basis: Basis;
  period: Period;
  rate: string; // requests per period
  total_in: string; // tokens per period
  total_out: string;
};

/** How usage is given: one run, a request rate, or token totals per day or month. */
type Basis = "run" | "rate" | "total";
type Period = "day" | "month";
const PERIOD_MINUTES: Record<Period, number> = {
  day: 1440,
  month: (1440 * 365) / 12,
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
  basis: "run",
  period: "day",
  rate: "10000",
  total_in: "",
  total_out: "",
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
  const rule = cacheRule(model);
  // tokens of each prompt that would be cached; token totals have no per-request prompt
  const prefixTokens =
    shared.settings && shared.perRequest
      ? shared.settings.prefix_share * (num(form.avg_in) ?? 0)
      : null;
  const skip = shared.settings ? skipReason(rule, prefixTokens) : null;
  const { body, problem } = useMemo(
    () => toRequest(form, model, skip ? { ...shared, settings: null } : shared),
    [form, model, shared, skip],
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
      {model && (
        <div className="space-y-3 px-5 pt-4">
          <CacheRuleBanner model={model} caching={caching} />
          {skip && rule && (
            <CacheSkipNote>
              {skip === "none"
                ? `${model.name} gives no cache discount, so the estimate is priced without caching.`
                : `${rule.lab} needs at least ${fmtTokens(rule.min ?? 0)} cached tokens per request for ${minLabel(rule)}, so the estimate is priced without caching.`}
            </CacheSkipNote>
          )}
        </div>
      )}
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
            hint="Share of each prompt before its first part that changes, e.g. the system prompt and few-shot examples. Caching reuses only a matching start."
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
          {form.basis === "total" && (
            <p className="text-xs text-stone-500 sm:col-span-2">
              With token totals the TTL is not used: there are no gaps between
              requests to count rewrites from.
            </p>
          )}
          {form.ttl !== "" && form.basis !== "total" && (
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
  const periodSelect = (
    <select
      className={clsx(inputClass, "w-28 shrink-0")}
      value={form.period}
      onChange={(e) => set("period", e.target.value)}
      aria-label="Period"
    >
      <option value="day">per day</option>
      <option value="month">per month</option>
    </select>
  );
  const perRequestFields = (
    <>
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
    </>
  );
  const usageCard = (
    <Card>
      <CardHeader
        title="Usage"
        subtitle={
          form.basis === "total"
            ? "Tokens you send and get back over a day or a month."
            : "Tokens per request. The maximum is optional and gives a worst case."
        }
      />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <div
            role="radiogroup"
            aria-label="Usage is given as"
            className="inline-flex rounded-md border border-line p-0.5 text-sm"
          >
            {(
              [
                ["run", "One run"],
                ["rate", "Requests per day or month"],
                ["total", "Tokens per day or month"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={form.basis === value}
                onClick={() => set("basis", value)}
                className={clsx(
                  "rounded px-3 py-1",
                  form.basis === value
                    ? "bg-stone-900 font-medium text-white"
                    : "text-stone-600 hover:text-stone-900",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {form.basis !== "total" && perRequestFields}
        {form.basis === "run" && (
          <>
            <TokenField
              label="Number of requests"
              value={form.requests}
              onChange={(v) => set("requests", v)}
              hint="For example, the number of samples in a benchmark run."
            />
            <Field
              label="Run duration (optional)"
              hint="How long the requests are spread over. Gives daily, monthly and yearly projections, and is needed with a cache TTL."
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
          </>
        )}
        {form.basis === "rate" && (
          <Field
            label="Requests"
            hint="Spread evenly over the period. A month is 365 / 12 days."
          >
            <div className="flex gap-2">
              <input
                className={clsx(inputClass, "w-full min-w-0 tabular-nums")}
                inputMode="numeric"
                value={form.rate}
                onChange={(e) => set("rate", digits(e.target.value))}
              />
              {periodSelect}
            </div>
          </Field>
        )}
        {form.basis === "total" && (
          <>
            <Field label="Input tokens">
              <div className="flex gap-2">
                <input
                  className={clsx(inputClass, "w-full min-w-0 tabular-nums")}
                  inputMode="numeric"
                  placeholder="40,000,000"
                  value={form.total_in}
                  onChange={(e) => set("total_in", digits(e.target.value))}
                />
                {periodSelect}
              </div>
            </Field>
            <Field label="Output tokens" hint="Over the same period.">
              <input
                className={clsx(inputClass, "w-full min-w-0 tabular-nums")}
                inputMode="numeric"
                placeholder="10,000,000"
                value={form.total_out}
                onChange={(e) => set("total_out", digits(e.target.value))}
              />
            </Field>
          </>
        )}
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
          summary={shared.summary}
          perRequest={shared.perRequest}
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
                {skip && !problem && !serverProblem && (
                  <CacheSkipNote>
                    Priced without caching:{" "}
                    {skip === "none" || !rule
                      ? "this model gives no cache discount."
                      : `${minLabel(rule)} needs at least ${fmtTokens(rule.min ?? 0)} cached tokens per request.`}
                  </CacheSkipNote>
                )}
                {problem || serverProblem ? (
                  <Banner tone="warning" compact>
                    {problem ?? serverProblem}
                  </Banner>
                ) : !result ? (
                  <p className="text-sm text-stone-500">
                    Enter prices and tokens to see the cost.
                  </p>
                ) : (
                  <>
                    <Breakdown
                      title="Estimate"
                      subtitle={
                        shared.perRequest
                          ? "from the average tokens"
                          : "from the token totals"
                      }
                      cost={result.estimate}
                      perRequest={shared.perRequest}
                    />
                    {result.worst_case && (
                      <Breakdown
                        title="Worst case"
                        subtitle="from the maximum tokens"
                        cost={result.worst_case}
                        perRequest={shared.perRequest}
                      />
                    )}
                    {result.estimate.per_day !== null && (
                      <Projection
                        cost={result.estimate}
                        worst={result.worst_case}
                      />
                    )}
                    <p className="text-xs text-stone-500">
                      {shared.summary} {fmtCost(result.input_price)}/M input and{" "}
                      {fmtCost(result.output_price)}/M output.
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

/** What both views need: the usage, caching, a line describing them, and ``problem`` when they can't be priced yet. */
export type SharedUsage = {
  usage: UsageInputs | null;
  settings: CostCacheSettings | null;
  problem: string | null;
  summary: string;
  perRequest: boolean; // false for token totals, where a request has no meaning
};

function usageOf(f: Form, caching: boolean, refresh: boolean): SharedUsage {
  const perRequest = f.basis !== "total";
  const period = f.period === "day" ? "a day" : "a month";
  const fail = (problem: string): SharedUsage => ({
    usage: null,
    settings: null,
    problem,
    summary: "",
    perRequest,
  });

  let average = {
    input_tokens: num(f.avg_in) ?? 0,
    output_tokens: num(f.avg_out) ?? 0,
  };
  let maximum: UsageInputs["maximum"] = null;
  let requests: number;
  let duration_minutes: number | null;
  let summary: string;
  if (f.basis === "total") {
    average = {
      input_tokens: num(f.total_in) ?? 0,
      output_tokens: num(f.total_out) ?? 0,
    };
    if (!average.input_tokens && !average.output_tokens)
      return fail("Enter the input or output tokens.");
    // the totals are priced as one request over the period
    requests = 1;
    duration_minutes = PERIOD_MINUTES[f.period];
    summary = `${fmtTokens(average.input_tokens)} input and ${fmtTokens(average.output_tokens)} output tokens ${period}`;
  } else {
    if (f.max_in !== "" || f.max_out !== "") {
      maximum = {
        input_tokens: num(f.max_in) ?? average.input_tokens,
        output_tokens: num(f.max_out) ?? average.output_tokens,
      };
      if (
        maximum.input_tokens < average.input_tokens ||
        maximum.output_tokens < average.output_tokens
      )
        return fail("The maximum tokens can't be lower than the average.");
    }
    if (f.basis === "rate") {
      requests = num(f.rate) ?? 0;
      duration_minutes = PERIOD_MINUTES[f.period];
    } else {
      requests = num(f.requests) ?? 0;
      const d = num(f.duration);
      duration_minutes = d && d > 0 ? d * MINUTES[f.duration_unit] : null;
    }
    if (requests < 1) return fail("Enter at least 1 request.");
    summary = `${fmtTokens(requests)} request${requests === 1 ? "" : "s"}${f.basis === "rate" ? ` ${period}` : ""} of ${fmtTokens(average.input_tokens)} input and ${fmtTokens(average.output_tokens)} output tokens${duration_minutes && f.basis === "run" ? ` over ${fmtMinutes(duration_minutes)}` : ""}`;
  }

  let settings: CostCacheSettings | null = null;
  if (caching) {
    // a TTL needs the gaps between requests, which token totals don't have
    const ttl = perRequest ? num(f.ttl) : null;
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
    summary += `, ${pct(settings.prefix_share)} of ${perRequest ? "each prompt" : "the input"} cached`;
  }
  return {
    usage: { average, maximum, requests, duration_minutes },
    settings,
    problem: null,
    summary: summary + ".",
    perRequest,
  };
}

function toRequest(
  f: Form,
  model: CatalogModel | null,
  shared: SharedUsage,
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
  perRequest,
}: {
  title: string;
  subtitle: string;
  cost: CostBreakdown;
  perRequest: boolean;
}) {
  const per = perRequest ? " tokens/request" : " tokens";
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
        {perRequest && (
          <Row label="Per request" value={fmtCost(cost.per_request)} />
        )}
        {cost.cached_prefix_tokens > 0 ? (
          <>
            <Row
              label={`Input, not cached (${fmtTokens(Math.round(cost.input_tokens - cost.cached_prefix_tokens))}${per})`}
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
            label={`Input (${fmtTokens(cost.input_tokens)}${per})`}
            value={fmtCost(cost.input_cost)}
          />
        )}
        <Row
          label={`Output (${fmtTokens(cost.output_tokens)}${per})`}
          value={fmtCost(cost.output_cost)}
        />
        <Row label="Total tokens" value={fmtTokens(cost.total_tokens)} />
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

/** The estimate's pace carried over a day, an average month and a year. */
function Projection({
  cost,
  worst,
}: {
  cost: CostBreakdown;
  worst: CostBreakdown | null;
}) {
  const cells: [string, number | null, number | null | undefined][] = [
    ["Per day", cost.per_day, worst?.per_day],
    ["Per month", cost.per_month, worst?.per_month],
    ["Per year", cost.per_year, worst?.per_year],
  ];
  return (
    <div className="rounded-lg border border-line px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-stone-900">Projection</div>
        <div className="text-xs text-stone-500">at the same pace</div>
      </div>
      <dl
        className={clsx(
          "mt-2 grid items-baseline gap-x-3 gap-y-1.5 whitespace-nowrap",
          worst ? "grid-cols-[1fr_auto_auto]" : "grid-cols-[1fr_auto]",
        )}
      >
        {cells.map(([label, v, w]) => (
          <Fragment key={label}>
            <dt className="text-xs text-stone-500">{label}</dt>
            <dd className="text-right text-base font-semibold tabular-nums text-stone-900">
              {fmtCost(v)}
            </dd>
            {worst && (
              <dd className="text-right text-xs tabular-nums text-stone-500">
                up to {fmtCost(w)}
              </dd>
            )}
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

/** What the chosen model's provider does with caching, shown above the caching settings. */
function CacheRuleBanner({
  model,
  caching,
}: {
  model: CatalogModel;
  caching: boolean;
}) {
  const rule = cacheRule(model);
  if (!rule)
    return (
      <Banner tone="info" compact>
        No caching rules are on file for {model.name}. Check{" "}
        {model.provider_name}'s docs for whether and how it caches.
      </Banner>
    );
  const implicit = rule.kind === "implicit" || rule.kind === "both";
  return (
    <Banner
      tone="info"
      compact
      title={`${rule.lab} uses ${KIND_LABEL[rule.kind]}`}
    >
      <p>
        {rule.note}
        {rule.min !== null &&
          ` A prefix needs at least ${fmtTokens(rule.min)} tokens to be cached.`}
        {rule.min === null &&
          rule.kind !== "none" &&
          " No minimum is listed for this model."}
      </p>
      {!caching && implicit && (
        <p>
          Turn on caching to estimate with cache hits; until then every input
          token is billed in full.
        </p>
      )}
      {otherHost(rule, model.provider) && (
        <p>
          These are {rule.lab}'s own rules: {model.provider_name} may cache
          differently.
        </p>
      )}
    </Banner>
  );
}
