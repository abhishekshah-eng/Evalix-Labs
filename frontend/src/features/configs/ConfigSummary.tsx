import { Badge } from "@/components/ui/Badge";
import type { GenerationParams, ProviderOptions } from "@/lib/api/types";

const tokens = (n: number) =>
  n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n);

/** The settings that tell configs apart, once each even when several providers set them. */
export function summarize(
  params: GenerationParams,
  options?: ProviderOptions,
): string[] {
  const chips: string[] = [];
  if (params.temperature != null) chips.push(`temp ${params.temperature}`);
  if (params.max_output_tokens != null)
    chips.push(`max tokens ${tokens(params.max_output_tokens)}`);
  const opts = Object.values(options ?? {}) as Record<string, unknown>[];
  const first = (k: string) =>
    opts.map((o) => o[k]).find((v) => v !== undefined && v !== null);
  const budget = first("thinking_budget");
  const level = first("thinking_level") ?? first("reasoning_effort");
  if (typeof budget === "number")
    chips.push(
      `thinking ${budget === 0 ? "off" : budget === -1 ? "dynamic" : tokens(budget)}`,
    );
  else if (typeof level === "string") chips.push(`thinking ${level}`);
  if (first("response_mime_type") === "application/json")
    chips.push("JSON output");
  return chips;
}

/** Compact chips describing a config. */
export function ConfigSummary({
  params,
  options,
}: {
  params: GenerationParams;
  options?: ProviderOptions;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {summarize(params, options).map((c) => (
        <Badge key={c} tone={c.startsWith("thinking") ? "violet" : "neutral"}>
          {c}
        </Badge>
      ))}
    </div>
  );
}
