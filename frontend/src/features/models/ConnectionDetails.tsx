import type { ReactNode } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { IdCell } from "@/components/ui/IdCell";
import { ProviderLogo } from "@/components/ui/ProviderLogo";
import type { Deployment, ProviderInfo } from "@/lib/api/types";
import { fmtStamp, humanize } from "@/lib/format";
import { providerOf, type ProviderRef } from "@/lib/models";

// Settings shown in their own rows, or never shown.
const KNOWN = new Set(["integration", "key_hint", "project_id", "location"]);
const SECRET = /key|secret|token|password|credential/i;

/** How this model is reached, per connection: read-only, with the credential masked. */
export function ConnectionDetails({
  deployments,
  providers,
  selected,
}: {
  deployments: Deployment[];
  providers: ProviderInfo[];
  selected: string | null;
}) {
  if (!deployments.length) return null;
  const shown = selected
    ? deployments.filter((d) => d.id === selected)
    : deployments;
  return (
    <Card>
      <CardHeader
        title="Connection details"
        subtitle="How runs reach this model"
      />
      <div className="divide-y divide-line">
        {shown.map((d) => (
          <Connection key={d.id} d={d} provider={providerOf(d, providers)} />
        ))}
      </div>
    </Card>
  );
}

function Connection({
  d,
  provider,
}: {
  d: Deployment;
  provider: ProviderRef | null;
}) {
  const st = d.settings ?? {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const extra = Object.entries(st).filter(
    ([k, v]) =>
      !KNOWN.has(k) &&
      !SECRET.test(k) &&
      v !== null &&
      v !== "" &&
      typeof v !== "object",
  );
  return (
    <div className="px-5 py-4">
      <div className="mb-3 flex items-center gap-2.5">
        {provider && <ProviderLogo provider={provider.id} size="sm" />}
        <span className="font-medium text-stone-900">
          {provider?.name ?? d.adapter}
        </span>
        <span className="font-mono text-xs text-stone-500">{d.name}</span>
        {!d.is_active && (
          <span className="text-xs text-amber-700">inactive</span>
        )}
      </div>
      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
        <Item label="Connection ID">
          <IdCell id={d.id} className="text-xs" />
        </Item>
        <Item label="Model ID">
          <span className="font-mono text-xs">{d.provider_model_id}</span>
        </Item>
        {str(st.project_id) && (
          <Item label="Project">{str(st.project_id)}</Item>
        )}
        {str(st.location) && <Item label="Region">{str(st.location)}</Item>}
        {d.endpoint_url && (
          <Item label="Endpoint">
            <span className="break-all font-mono text-xs">
              {d.endpoint_url}
            </span>
          </Item>
        )}
        <Item label="Credential">
          {!d.credential_ref ? (
            <span className="text-stone-500">Not required</span>
          ) : d.credential_configured ? (
            <span className="font-mono text-xs">
              {masked(d.credential_hint)}
            </span>
          ) : (
            <span className="text-amber-700">Missing ({d.credential_ref})</span>
          )}
        </Item>
        <Item label="Rate limit">
          {d.rate_limit_rpm ? `${d.rate_limit_rpm} requests / min` : "None"}
        </Item>
        <Item label="Max concurrency">{d.max_concurrency}</Item>
        {extra.map(([k, v]) => (
          <Item key={k} label={humanize(k)}>
            {String(v)}
          </Item>
        ))}
        <Item label="Added">{fmtStamp(d.created_at)}</Item>
      </dl>
    </div>
  );
}

// The visible part of the hint, then dots for the rest.
function masked(hint: string | null) {
  if (!hint) return "••••••••";
  const shown = hint.replace(/[…•]+/g, "");
  return hint.startsWith("•") ? `••••••••${shown}` : `${shown}••••••••`;
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 truncate text-stone-900">{children}</dd>
    </div>
  );
}
