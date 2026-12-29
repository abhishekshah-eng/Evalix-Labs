import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Card, CardHeader } from "@/components/ui/Card";
import { IdCell } from "@/components/ui/IdCell";
import type { Experiment, ManifestRunEntry, Run } from "@/lib/api/types";
import { fmtDateTime } from "@/lib/format";

/** What this run used, by name and ID: everything needed to find or reproduce it. */
export function RunDetailsCard({
  run,
  entry,
  experiment: e,
  className = "",
}: {
  run: Run;
  entry: ManifestRunEntry;
  experiment: Experiment;
  className?: string;
}) {
  const m = e.manifest;
  const cfg = entry.inference_config;
  const judge = m.evaluator.config?.judge;
  return (
    <Card className={`h-full ${className}`}>
      <CardHeader title="Details" subtitle="What this run used. Copy any ID." />
      <dl className="divide-y divide-stone-100 text-sm">
        <Row label="Run" id={run.id} />
        <Row label="Experiment" id={e.id}>
          {e.name}
        </Row>
        <Row label="Benchmark" id={e.benchmark_id} />
        <Row label="Model" id={entry.model.id}>
          <Link
            to={`/models/${entry.model.slug}`}
            className="hover:text-brand-700"
          >
            {entry.model.display_name}
          </Link>{" "}
          <span className="text-stone-500">via {entry.deployment.name}</span>
        </Row>
        <Row label="Dataset" id={m.dataset.version_id}>
          <Link
            to={`/datasets/${m.dataset.slug}`}
            className="hover:text-brand-700"
          >
            {m.dataset.name}
          </Link>{" "}
          <span className="text-stone-500">v{m.dataset.version}</span>
        </Row>
        <Row label="Prompt" id={m.prompt.version_id}>
          <Link
            to={`/prompts/${m.prompt.slug}`}
            className="font-mono text-xs hover:text-brand-700"
          >
            {m.prompt.slug}
          </Link>{" "}
          <span className="text-stone-500">v{m.prompt.version}</span>
        </Row>
        <Row label="Config" id={cfg.id}>
          <span className="font-mono text-xs">
            {cfg.config_key ?? cfg.name}
          </span>
          {cfg.version && (
            <span className="text-stone-500"> v{cfg.version}</span>
          )}
        </Row>
        <Row label={judge ? "Judge" : "Evaluator"} id={judge?.version_id}>
          {judge ? (
            <Link
              to={`/evaluators/judges/${judge.slug}`}
              className="hover:text-brand-700"
            >
              {judge.name}{" "}
              <span className="text-stone-500">v{judge.version}</span>
            </Link>
          ) : (
            <span className="font-mono text-xs">
              {m.evaluator.name}@{m.evaluator.version}
            </span>
          )}
        </Row>
        <Row label="Started">{fmtDateTime(run.started_at)}</Row>
        <Row label="Finished">
          {run.finished_at ? fmtDateTime(run.finished_at) : "—"}
        </Row>
      </dl>
    </Card>
  );
}

function Row({
  label,
  id,
  children,
}: {
  label: string;
  id?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-start gap-3 px-5 py-2.5">
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className="min-w-0 text-stone-900">
        {children && <div className="truncate">{children}</div>}
        {(id !== undefined || !children) && (
          <IdCell id={id} className="text-xs" />
        )}
      </dd>
    </div>
  );
}
