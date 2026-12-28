import { useState } from "react";
import { createPortal } from "react-dom";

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
  if (params.top_p != null) chips.push(`top_p ${params.top_p}`);
  if (params.top_k != null) chips.push(`top_k ${params.top_k}`);
  if (params.seed != null) chips.push(`seed ${params.seed}`);
  if (params.stop_sequences?.length)
    chips.push(
      `${params.stop_sequences.length} stop sequence${params.stop_sequences.length === 1 ? "" : "s"}`,
    );
  return chips;
}

/** Compact chips describing a config. With ``max``, the rest fold into a "+N" chip that lists
 * them on hover, so table rows stay one line. */
export function ConfigSummary({
  params,
  options,
  max,
}: {
  params: GenerationParams;
  options?: ProviderOptions;
  max?: number;
}) {
  const chips = summarize(params, options);
  const shown = max && chips.length > max ? chips.slice(0, max) : chips;
  const rest = chips.slice(shown.length);
  return (
    <div className={max ? "flex flex-nowrap gap-1" : "flex flex-wrap gap-1"}>
      {shown.map((c) => (
        <Badge key={c} tone={c.startsWith("thinking") ? "violet" : "neutral"}>
          {c}
        </Badge>
      ))}
      {rest.length > 0 && <MoreChips chips={rest} />}
    </div>
  );
}

/** "+N" chip; the hidden chips open in a portal so scrolling tables don't clip them. */
function MoreChips({ chips }: { chips: string[] }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const show = (e: { currentTarget: HTMLElement }) =>
    setAt(e.currentTarget.getBoundingClientRect());
  return (
    <span
      tabIndex={0}
      className="inline-flex cursor-default"
      onMouseEnter={show}
      onFocus={show}
      onMouseLeave={() => setAt(null)}
      onBlur={() => setAt(null)}
      aria-label={chips.join(", ")}
    >
      <Badge tone="neutral">+{chips.length}</Badge>
      {at &&
        createPortal(
          <span
            role="tooltip"
            style={{
              position: "fixed",
              top: at.bottom + 4,
              right: Math.max(8, window.innerWidth - at.right),
            }}
            className="z-[70] flex w-max max-w-xs flex-wrap gap-1 rounded-md border border-line bg-white p-2 shadow-lg"
          >
            {chips.map((c) => (
              <Badge key={c} tone="neutral">
                {c}
              </Badge>
            ))}
          </span>,
          document.body,
        )}
    </span>
  );
}
