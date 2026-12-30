import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { RotateCcw, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { CatalogLogo } from "@/components/ui/CatalogLogo";
import { Field, inputClass } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import { Spinner } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { useDebounced } from "@/hooks/useDebounced";
import { ApiError } from "@/lib/api/client";
import { catalogApi, costApi } from "@/lib/api/endpoints";
import type {
  CatalogModel,
  CatalogProvider,
  CostBreakdown,
  CostCaching,
  CostEstimateRequest,
} from "@/lib/api/types";
import { providerLogo } from "@/lib/catalogLogos";
import { fmtContext } from "@/lib/format";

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

type Unit = "minutes" | "hours" | "days";
const MINUTES: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };

const decimal = (v: string) =>
  v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
const digits = (v: string) => v.replace(/\D/g, "");
const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Dollars with enough digits that tiny per-request costs stay visible. */
function fmtCost(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n === 0) return "$0";
  if (n < 0.0001) return `$${n.toPrecision(2)}`;
  if (n < 1) return `$${n.toFixed(4)}`;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const fmtTokens = (n: number) => n.toLocaleString("en-US");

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

  const { body, problem } = useMemo(
    () => toRequest(form, model, caching, refresh),
    [form, model, caching, refresh],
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

  return (
    <div>
      <PageHeader
        title="Cost calculator"
        description="Pick a model to load its prices, or type your own, then enter the tokens per request to estimate what a run costs."
      />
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

          <Card>
            <CardHeader
              title="Prompt caching (optional)"
              subtitle="Input tokens read from the provider's cache, or written to it, are billed at their own prices."
              actions={
                <Toggle
                  checked={caching}
                  onChange={setCaching}
                  label="Use caching"
                />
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
                </>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function toRequest(
  f: Form,
  model: CatalogModel | null,
  caching: boolean,
  refresh: boolean,
): { body: CostEstimateRequest | null; problem: string | null } {
  const inPrice = num(f.input_price);
  const outPrice = num(f.output_price);
  if (inPrice === null || outPrice === null)
    return { body: null, problem: null };
  if (!Number.isFinite(inPrice) || !Number.isFinite(outPrice))
    return { body: null, problem: "Prices must be numbers." };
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
    return {
      body: null,
      problem: "The maximum tokens can't be lower than the average.",
    };
  const duration = num(f.duration);
  const duration_minutes =
    duration && duration > 0 ? duration * MINUTES[f.duration_unit] : null;
  let cache: CostCaching | null = null;
  if (caching) {
    const read = num(f.cache_price);
    if (read === null)
      return {
        body: null,
        problem: "Enter a cache read price to use caching.",
      };
    const ttl = num(f.ttl);
    if (ttl !== null && ttl <= 0)
      return { body: null, problem: "The cache TTL must be more than 0." };
    if (ttl !== null && duration_minutes === null)
      return {
        body: null,
        problem:
          "Enter the run duration: with a cache TTL it sets how often the cache is rewritten.",
      };
    cache = {
      read_price: read,
      write_price: num(f.write_price),
      prefix_share: Math.min(100, num(f.prefix) ?? 0) / 100,
      ttl_minutes: ttl,
      refresh_on_hit: refresh,
    };
  }
  const requests = num(f.requests) ?? 0;
  if (requests < 1) return { body: null, problem: "Enter at least 1 request." };
  return {
    body: {
      input_price: inPrice,
      output_price: outPrice,
      duration_minutes,
      caching: cache,
      average,
      maximum,
      requests,
      provider: model?.provider ?? null,
      model_id: model?.model_id ?? null,
    },
    problem: null,
  };
}

function ModelPicker({
  model,
  onPick,
  onClear,
}: {
  model: CatalogModel | null;
  onPick: (m: CatalogModel) => void;
  onClear: () => void;
}) {
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim(), 250);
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
  const results = useQuery({
    queryKey: ["cost-model-search", query],
    queryFn: () =>
      catalogApi.models({
        q: query,
        kind: ["chat"],
        limit: 8,
        sort: "released",
        order: "desc",
      }),
    enabled: query.length >= 2,
  });

  if (model)
    return (
      <div className="flex items-center gap-3 rounded-md border border-line px-3 py-2.5">
        <Logo m={model} providers={byId} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-stone-900">
            {model.name}
          </div>
          <div className="truncate text-xs text-stone-500">
            {model.provider_name} ·{" "}
            <span className="font-mono">{model.model_id}</span>
            {model.context_window
              ? ` · ${fmtContext(model.context_window)} context`
              : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
          aria-label="Clear model"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );

  const items = results.data?.items ?? [];
  return (
    <div>
      <SearchInput
        size="md"
        shortcut={false}
        value={q}
        onChange={setQ}
        placeholder="Search models or providers, e.g. claude sonnet, gpt, gemini flash"
      />
      {query.length >= 2 && (
        <div className="mt-2 overflow-hidden rounded-md border border-line">
          {results.isLoading ? (
            <div className="px-3 py-3 text-sm text-stone-500">Searching…</div>
          ) : items.length === 0 ? (
            <div className="px-3 py-3 text-sm text-stone-500">
              No models match “{query}”.
            </div>
          ) : (
            items.map((m) => (
              <button
                key={`${m.provider}/${m.model_id}`}
                type="button"
                onClick={() => {
                  onPick(m);
                  setQ("");
                }}
                className="flex w-full items-center gap-3 border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-stone-50"
              >
                <Logo m={m} providers={byId} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-stone-900">
                    {m.name}
                  </div>
                  <div className="truncate text-xs text-stone-500">
                    {m.provider_name}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs tabular-nums text-stone-600">
                  {m.prices.input == null
                    ? "no price"
                    : `${fmtCost(m.prices.input)} / ${fmtCost(m.prices.output)}`}
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Logo({
  m,
  providers,
  size = "sm",
}: {
  m: CatalogModel;
  providers: Map<string, CatalogProvider>;
  size?: "xs" | "sm";
}) {
  const p = providers.get(m.provider);
  return (
    <CatalogLogo
      provider={m.provider}
      name={m.provider_name}
      hasLogo={!!p?.has_logo}
      mono={!!p?.logo_mono}
      color={providerLogo(m.provider)}
      size={size}
    />
  );
}

function PriceField({
  label,
  value,
  original,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  original: number | undefined;
  onChange: (v: string) => void;
  hint?: string;
}) {
  const edited = original !== undefined && value !== String(original);
  return (
    <Field
      label={label}
      hint={
        edited ? (
          <span className="inline-flex items-center gap-1.5">
            Edited (catalogue price {fmtCost(original)}/M)
            <button
              type="button"
              onClick={() => onChange(String(original))}
              className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </span>
        ) : original !== undefined ? (
          "From the catalogue."
        ) : (
          hint
        )
      }
    >
      <Dollar>
        <input
          className={clsx(inputClass, "w-full pl-7 pr-12 tabular-nums")}
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={(e) => onChange(decimal(e.target.value))}
        />
      </Dollar>
    </Field>
  );
}

function Suffix({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="relative">
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-400">
        {text}
      </span>
    </div>
  );
}

const fmtMinutes = (m: number) =>
  m >= 1440 && m % 1440 === 0
    ? `${m / 1440} day${m === 1440 ? "" : "s"}`
    : m >= 60 && m % 60 === 0
      ? `${m / 60} hour${m === 60 ? "" : "s"}`
      : `${+m.toFixed(2)} minutes`;

function Dollar({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-stone-400">
        $
      </span>
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-400">
        / 1M
      </span>
    </div>
  );
}

const pct = (r: number) => `${+(r * 100).toFixed(1)}%`;

/** A percentage: a slider and a box to type the exact value. */
function Percent({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const clamp = (v: string) => {
    const d = v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
    return d !== "" && Number(d) > 100 ? "100" : d;
  };
  return (
    <Field label={label} hint={hint}>
      <div className="flex h-10 items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Number(value) || 0}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className="min-w-0 flex-1 accent-brand-600"
        />
        <div className="relative w-20 shrink-0">
          <input
            className={clsx(inputClass, "w-full pr-7 tabular-nums")}
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(clamp(e.target.value))}
            aria-label={`${label}, percent`}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-stone-400">
            %
          </span>
        </div>
      </div>
    </Field>
  );
}

function TokenField({
  label,
  value,
  onChange,
  placeholder = "0",
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <input
        className={clsx(inputClass, "w-full tabular-nums")}
        inputMode="numeric"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(digits(e.target.value))}
      />
    </Field>
  );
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className="tabular-nums text-stone-900">{value}</dd>
    </div>
  );
}
