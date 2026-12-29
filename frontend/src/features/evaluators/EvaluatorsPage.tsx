import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { IdCell } from "@/components/ui/IdCell";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import {
  RowCheck,
  SelectAll,
  usePruneSelection,
} from "@/components/ui/Selection";
import { StampCell } from "@/components/ui/StampCell";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { TableToolbar } from "@/components/ui/TableToolbar";
import { taskLabel } from "@/features/datasets/taskTypes";
import { TrashBulkBar } from "@/features/trash/TrashActions";
import { useEvaluators, useJudges, useModels } from "@/hooks/queries";
import type { Judge } from "@/lib/api/types";
import { fmtDateTime, matchesQuery } from "@/lib/format";

import { verdictLabel, versionName } from "./verdict";

/** How outputs are scored: built-in evaluators and the LLM judges people write. */
export function EvaluatorsPage() {
  const navigate = useNavigate();
  const judges = useJudges();
  const builtIn = useEvaluators();
  const models = useModels();
  const [q, setQ] = useState("");
  const [builtInQ, setBuiltInQ] = useState("");

  const depModel = useMemo(
    () =>
      new Map(
        (models.data ?? []).flatMap((m) =>
          m.deployments.map((d) => [d.id, m] as const),
        ),
      ),
    [models.data],
  );
  const all = judges.data ?? [];
  // One row per version, newest first within each judge.
  const rows = useMemo(
    () =>
      all
        .flatMap((j) => j.versions.map((v) => ({ j, v })))
        .filter(({ j, v }) =>
          matchesQuery(
            q,
            versionName(j.name, v.version),
            j.slug,
            j.description,
            v.user_template,
            v.system_prompt,
          ),
        ),
    [all, q],
  );
  const judgeSlugs = [...new Set(rows.map((r) => r.j.slug))];
  const builtInRows = (builtIn.data ?? []).filter((e) =>
    matchesQuery(builtInQ, e.name, e.description, ...e.task_types),
  );

  const [selected, setSelected] = useState<string[]>([]);
  usePruneSelection(judgeSlugs, selected, setSelected);
  const chosen = all
    .filter((j) => selected.includes(j.slug))
    .map((j) => ({ id: j.slug, name: j.name }));

  return (
    <>
      <PageHeader
        title="Evaluators"
        meta={
          <MetaLine
            items={[
              [all.length, all.length === 1 ? "LLM judge" : "LLM judges"],
              [builtIn.data?.length ?? 0, "built-in"],
            ]}
          />
        }
        description="How a run's outputs are scored. Built-in evaluators check answers with code; an LLM judge asks a model to grade each answer with your prompt."
        actions={
          <Link className={buttonClass("primary")} to="/evaluators/judges/new">
            New LLM judge
          </Link>
        }
      />

      <Card>
        <CardHeader
          title="LLM judges"
          subtitle="A judge model reads the task, the reference and the model's answer, then returns pass/fail or a score."
        />
        <TableToolbar
          q={q}
          onQ={setQ}
          placeholder="Search judges or their prompt text"
          onReload={() => judges.refetch()}
          reloading={judges.isFetching}
        />
        <TrashBulkBar
          kind="judges"
          items={chosen}
          onClear={() => setSelected([])}
          className="mx-5 mt-3"
        />
        {judges.isLoading ? (
          <Spinner />
        ) : judges.error ? (
          <ErrorState error={judges.error} />
        ) : !rows.length ? (
          <EmptyState
            title={all.length ? "No judges match" : "No LLM judges yet"}
            description={
              all.length
                ? "Try another search."
                : "Write a grading prompt, pick the model that grades, and choose pass/fail or a score."
            }
            action={
              <Link className="link" to="/evaluators/judges/new">
                New LLM judge →
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-10">
                    <SelectAll
                      ids={judgeSlugs}
                      selected={selected}
                      onChange={setSelected}
                    />
                  </th>
                  <th className="w-10">#</th>
                  <th>ID</th>
                  <th>Judge</th>
                  <th>Judge model</th>
                  <th>Verdict</th>
                  <th>Task</th>
                  <th>Version</th>
                  <th>Updated</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ j, v }, i) => {
                  const latest = v.version === j.versions[0]?.version;
                  const path = `/evaluators/judges/${j.slug}?v=${v.version}`;
                  const model = v.deployment_id
                    ? depModel.get(v.deployment_id)
                    : undefined;
                  return (
                    <tr
                      key={v.id}
                      className="cursor-pointer"
                      onClick={() => navigate(path)}
                    >
                      <td className="w-10" onClick={(e) => e.stopPropagation()}>
                        <RowCheck
                          id={j.slug}
                          selected={selected}
                          onChange={setSelected}
                          label={j.name}
                        />
                      </td>
                      <td className="tabular-nums text-stone-500">{i + 1}</td>
                      <td>
                        <IdCell id={v.id} />
                      </td>
                      <td className="max-w-[20rem]">
                        <Link
                          to={path}
                          className="block truncate font-medium text-stone-900 hover:text-brand-700"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {versionName(j.name, v.version)}
                        </Link>
                        <div className="truncate font-mono text-xs text-stone-500">
                          {j.slug}
                        </div>
                      </td>
                      <td>
                        {model ? (
                          <span className="flex items-center gap-2">
                            <ModelLogo
                              bare
                              size="sm"
                              provider={model.provider}
                              model={`${model.slug} ${model.display_name}`}
                            />
                            {model.display_name}
                          </span>
                        ) : (
                          <span className="text-stone-400">Not set</span>
                        )}
                      </td>
                      <td>{verdictLabel(v.verdict)}</td>
                      <td>
                        {j.task_type ? (
                          <Badge tone="brand">{taskLabel(j.task_type)}</Badge>
                        ) : (
                          <span className="text-stone-500">Any</span>
                        )}
                      </td>
                      <td>
                        <VersionsCell
                          judge={j}
                          version={v.version}
                          latest={latest}
                        />
                      </td>
                      <StampCell
                        iso={
                          latest ? (j.updated_at ?? v.created_at) : v.created_at
                        }
                      />
                      <StampCell iso={v.created_at} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="mt-6">
        <CardHeader
          title="Built-in"
          subtitle="Rule-based scoring in code. Pick one per experiment on the run page."
        />
        <TableToolbar
          q={builtInQ}
          onQ={setBuiltInQ}
          placeholder="Search built-in evaluators"
          onReload={() => builtIn.refetch()}
          reloading={builtIn.isFetching}
        />
        {builtIn.isLoading ? (
          <Spinner />
        ) : builtIn.error ? (
          <ErrorState error={builtIn.error} />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Evaluator</th>
                  <th>How it scores</th>
                  <th>Task types</th>
                  <th className="text-right">Version</th>
                </tr>
              </thead>
              <tbody>
                {builtInRows.map((e) => (
                  <tr key={e.name}>
                    <td className="whitespace-nowrap font-mono text-sm font-medium text-stone-900">
                      {e.name}
                    </td>
                    <td className="min-w-[24rem]">
                      <div className="whitespace-normal text-sm text-stone-600">
                        {e.description}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {e.task_types.map((t) => (
                          <Badge key={t}>{taskLabel(t)}</Badge>
                        ))}
                      </div>
                    </td>
                    <td className="text-right font-mono text-xs text-stone-500">
                      {e.version}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

/** "v2" plus the judge's other versions, listed in a dialog like a config's. */
function VersionsCell({
  judge: j,
  version,
  latest,
}: {
  judge: Judge;
  version: number;
  latest: boolean;
}) {
  const [open, setOpen] = useState(false);
  const others = j.versions.length - 1;
  return (
    <div className="whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
      <span className="text-sm font-medium text-stone-900">v{version}</span>
      {latest && others > 0 && (
        <Badge tone="green" className="ml-2">
          latest
        </Badge>
      )}
      {others > 0 && (
        <button
          type="button"
          className="ml-2 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
          onClick={() => setOpen(true)}
        >
          {others} other version{others === 1 ? "" : "s"}{" "}
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`${j.name} · Versions`}
      >
        <p className="pb-4 text-sm text-stone-600">
          Each saved change is a new version with its own ID. Scoring uses the
          latest; an evaluation keeps the exact version it ran with.
        </p>
        <ul className="divide-y divide-line border-t border-line">
          {j.versions.map((v, i) => (
            <li key={v.id}>
              <Link
                to={`/evaluators/judges/${j.slug}?v=${v.version}`}
                className="flex items-center justify-between gap-4 py-3 hover:bg-stone-50"
              >
                <span>
                  <span className="flex items-center gap-2 text-sm font-medium text-stone-900">
                    {versionName(j.name, v.version)}
                    {i === 0 && <Badge tone="green">latest</Badge>}
                  </span>
                  <span className="text-xs text-stone-500">
                    {fmtDateTime(v.created_at)} · {verdictLabel(v.verdict)}
                    {v.notes ? ` · ${v.notes}` : ""}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-xs text-stone-500">
                  {v.id.slice(0, 8)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
