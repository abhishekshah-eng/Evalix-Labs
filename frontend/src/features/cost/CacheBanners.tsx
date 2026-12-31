import { useCallback, useState, type ReactNode } from "react";

import { Banner } from "@/components/ui/Banner";
import type { CatalogModel } from "@/lib/api/types";

import { CacheSkipNote } from "./CacheSkipNote";
import {
  cacheRule,
  minText,
  offers,
  otherHost,
  type CacheRule,
  type CacheStatus,
} from "./cacheRules";
import { fmtTokens } from "./shared";

/** Banners the user closed, by key; a closed banner stays closed for that model. */
export function useDismissed() {
  const [closed, setClosed] = useState<string[]>([]);
  const shown = useCallback((key: string) => !closed.includes(key), [closed]);
  const hide = useCallback(
    (key: string) => () => setClosed((c) => [...c, key]),
    [],
  );
  return { shown, hide };
}
export type Dismissed = ReturnType<typeof useDismissed>;

/** The minimums, merged when both kinds share one. */
function thresholds(rule: CacheRule): string {
  const { implicit: i, explicit: e } = rule;
  if (i && e && i.min === e.min)
    return i.min === null
      ? "Neither has a published minimum."
      : `Both need at least ${fmtTokens(i.min)} cached tokens.`;
  const parts = (
    [
      ["Implicit", i],
      ["Explicit", e],
    ] as const
  )
    .filter(([, s]) => s)
    .map(([k, s]) =>
      s && s.min === null
        ? `${k} has no published minimum`
        : `${k} needs at least ${minText(s, fmtTokens)}`,
    );
  return parts.length ? `${parts.join("; ")}.` : "";
}

/**
 * Caching off: what the model offers, with its minimums (implicit caching runs on its own).
 * Caching on: whether explicit caching applies to this estimate. Each banner can be closed.
 */
export function CacheBanners({
  model,
  caching,
  status,
  prefixTokens,
  inputTokens,
  dismissed,
}: {
  model: CatalogModel;
  caching: boolean;
  status: CacheStatus | null;
  prefixTokens: number | null;
  inputTokens: number | null; // per request; null for token totals
  dismissed: Dismissed;
}) {
  const rule = cacheRule(model);
  const key = (id: string) => `${model.provider}/${model.model_id}|${id}`;
  const { shown, hide } = dismissed;
  const wrap = (b: ReactNode) => <div className="space-y-3">{b}</div>;

  if (!rule)
    return shown(key("rule"))
      ? wrap(
          <Banner tone="info" compact onDismiss={hide(key("rule"))}>
            No caching rules are on file for {model.name}. Check{" "}
            {model.provider_name}'s docs for whether and how it caches.
          </Banner>,
        )
      : null;

  const host = otherHost(rule, model.provider) && (
    <p>
      These are {rule.lab}'s own rules: {model.provider_name} may cache
      differently.
    </p>
  );

  if (!caching) {
    const { implicit: i, explicit: e } = rule;
    const out: ReactNode[] = [];
    if (shown(key("rule")))
      out.push(
        <Banner
          key="rule"
          tone="info"
          compact
          title={`${model.name} ${i || e ? "offers" : "gives"} ${offers(rule)}`}
          onDismiss={hide(key("rule"))}
        >
          {thresholds(rule)}
          {i === null && " Implicit caching isn't documented."}
          {e === null && " Explicit caching isn't documented."}
          {e && " Turn on explicit caching to include cache hits."}
        </Banner>,
      );
    // implicit caching reuses the start of the whole prompt, so the input size decides it
    const ik = key(
      `implicit:${inputTokens === null ? "-" : i && i.min !== null && inputTokens < i.min ? "short" : "ok"}`,
    );
    if (i && inputTokens !== null && shown(ik))
      out.push(
        i.min !== null && inputTokens < i.min ? (
          <CacheSkipNote key="implicit" onDismiss={hide(ik)}>
            No implicit caching: prompts of {fmtTokens(inputTokens)} tokens are
            under the {fmtTokens(i.min)}-token minimum.
          </CacheSkipNote>
        ) : (
          <Banner
            key="implicit"
            tone="success"
            compact
            title="Implicit caching can apply"
            onDismiss={hide(ik)}
          >
            {i.min !== null
              ? `Prompts of ${fmtTokens(inputTokens)} tokens meet the ${fmtTokens(i.min)}-token minimum. `
              : "No minimum is published. "}
            Hits aren't guaranteed, so the estimate leaves them out.
          </Banner>
        ),
      );
    if (shown(key("note")))
      out.push(
        <Banner
          key="note"
          tone="info"
          compact
          icon={false}
          onDismiss={hide(key("note"))}
        >
          <p>{rule.note}</p>
          {host}
        </Banner>,
      );
    return out.length ? wrap(out) : null;
  }

  const sk = key(`explicit:${status}`);
  if (!status || !shown(sk)) return null;
  const e = rule.explicit;
  const im = rule.implicit;
  const implicitNote = im
    ? ` It caches implicitly instead (${im.min === null ? "no published minimum" : `from ${fmtTokens(im.min)} tokens`}), which the estimate leaves out.`
    : "";
  if (status === "applies")
    return wrap(
      <Banner
        tone="success"
        compact
        title="Explicit caching applies"
        onDismiss={hide(sk)}
      >
        <p>
          {prefixTokens !== null
            ? `About ${fmtTokens(Math.round(prefixTokens))} tokens per request are read from the cache. `
            : ""}
          {e && e.min !== null
            ? `${model.name} needs at least ${fmtTokens(e.min)} cached tokens.`
            : "No minimum is published to check against."}
        </p>
        {host}
      </Banner>,
    );
  return wrap(
    <CacheSkipNote onDismiss={hide(sk)}>
      {status === "short"
        ? `No caching: explicit caching on ${model.name} needs at least ${minText(e, fmtTokens)} cached per request, so the estimate is priced without caching.`
        : status === "unsupported"
          ? `${model.name} doesn't offer explicit caching, so the estimate is priced without caching.${implicitNote}`
          : `${rule.lab} doesn't document explicit caching for this model. The estimate includes it, but check before relying on it.`}
    </CacheSkipNote>,
  );
}
