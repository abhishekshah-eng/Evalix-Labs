import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { RotateCcw, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { CatalogLogo } from "@/components/ui/CatalogLogo";
import { Field, inputClass } from "@/components/ui/Field";
import { SearchInput } from "@/components/ui/SearchInput";
import { useDebounced } from "@/hooks/useDebounced";
import { catalogApi } from "@/lib/api/endpoints";
import type { CatalogModel, CatalogProvider } from "@/lib/api/types";
import { providerLogo } from "@/lib/catalogLogos";
import { fmtContext } from "@/lib/format";

export type Unit = "minutes" | "hours" | "days";
export const MINUTES: Record<Unit, number> = {
  minutes: 1,
  hours: 60,
  days: 1440,
};

export const decimal = (v: string) =>
  v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
export const digits = (v: string) => v.replace(/\D/g, "");
export const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Dollars with enough digits that tiny per-request costs stay visible. */
export function fmtCost(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n === 0) return "$0";
  if (n < 0.0001) return `$${n.toPrecision(2)}`;
  if (n < 1) return `$${n.toFixed(4)}`;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const fmtTokens = (n: number) => n.toLocaleString("en-US");

export function ModelPicker({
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

export function Logo({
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

export function PriceField({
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

export function Suffix({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-400">
        {text}
      </span>
    </div>
  );
}

export const fmtMinutes = (m: number) =>
  m >= 1440 && m % 1440 === 0
    ? `${m / 1440} day${m === 1440 ? "" : "s"}`
    : m >= 60 && m % 60 === 0
      ? `${m / 60} hour${m === 60 ? "" : "s"}`
      : `${+m.toFixed(2)} minutes`;

export function Dollar({ children }: { children: ReactNode }) {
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

export const pct = (r: number) => `${+(r * 100).toFixed(1)}%`;

/** A percentage: a slider and a box to type the exact value. */
export function Percent({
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

export function TokenField({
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

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className="tabular-nums text-stone-900">{value}</dd>
    </div>
  );
}
