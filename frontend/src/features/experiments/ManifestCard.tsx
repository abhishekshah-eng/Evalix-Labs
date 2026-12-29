import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import type { Experiment } from "@/lib/api/types";

/** The frozen setup an experiment ran with: checksums plus the full manifest JSON. */
export function ManifestCard({
  experiment: e,
  className = "",
}: {
  experiment: Experiment;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const m = e.manifest;
  const p = e.protocol;
  return (
    <Card className={className}>
      <CardHeader
        title="Reproducibility manifest"
        subtitle={
          <span className="font-mono">
            sha256 {e.manifest_checksum.slice(0, 16)}…
          </span>
        }
        actions={
          <Button variant="ghost" size="sm" onClick={() => setOpen((s) => !s)}>
            {open ? "Hide" : "Show"} JSON
          </Button>
        }
      />
      <dl className="grid gap-4 p-5 text-sm sm:grid-cols-3">
        <Item label="Dataset checksum" mono value={m.dataset.checksum} />
        <Item label="Source revision" mono value={m.dataset.source_revision} />
        <Item label="Prompt checksum" mono value={m.prompt.checksum} />
        <Item
          label="Split · samples"
          value={`${p.split} · ${
            p.max_samples_per_subset
              ? `≤${p.max_samples_per_subset}/subject, seed ${p.sample_seed}`
              : p.max_samples
                ? `${p.max_samples} samples, seed ${p.sample_seed}`
                : "full set"
          }`}
        />
        <Item label="Max attempts" value={String(p.max_attempts)} />
        <Item
          label="Platform"
          value={`v${m.platform_version} · manifest schema ${m.schema_version}`}
        />
      </dl>
      {open && (
        <pre className="code-block mx-5 mb-5 max-h-[32rem] overflow-auto">
          {JSON.stringify(m, null, 2)}
        </pre>
      )}
    </Card>
  );
}

function Item({
  label,
  value,
  mono,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd
        className={`truncate text-xs ${mono ? "font-mono" : ""}`}
        title={value ?? undefined}
      >
        {value ?? "—"}
      </dd>
    </div>
  );
}
