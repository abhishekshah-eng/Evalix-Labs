import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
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
import { matchesQuery } from "@/lib/format";

import { verdictLabel } from "./verdict";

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
  const rows = useMemo(
    () =>
      all.filter((j) =>
        matchesQuery(
          q,
          j.name,
          j.slug,
          j.description,
          j.versions[0]?.user_template,
          j.versions[0]?.system_prompt,
        ),
      ),
    [all, q],
  );
  const builtInRows = (builtIn.data ?? []).filter((e) =>
    matchesQuery(builtInQ, e.name, e.description, ...e.task_types),
  );

  const [selected, setSelected] = useState<string[]>([]);
  usePruneSelection(
    rows.map((j) => j.slug),
    selected,
    setSelected,
  );
  const chosen = rows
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
                      ids={rows.map((j) => j.slug)}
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
                  <th className="text-right">Version</th>
                  <th>Updated</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((j, i) => {
                  const latest = j.versions[0];
                  const model = latest?.deployment_id
                    ? depModel.get(latest.deployment_id)
                    : undefined;
                  return (
                    <tr
                      key={j.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/evaluators/judges/${j.slug}`)}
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
                        <IdCell id={j.id} />
                      </td>
                      <td className="max-w-[20rem]">
                        <Link
                          to={`/evaluators/judges/${j.slug}`}
                          className="block truncate font-medium text-stone-900 hover:text-brand-700"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {j.name}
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
                      <td>{latest ? verdictLabel(latest.verdict) : "—"}</td>
                      <td>
                        {j.task_type ? (
                          <Badge tone="brand">{taskLabel(j.task_type)}</Badge>
                        ) : (
                          <span className="text-stone-500">Any</span>
                        )}
                      </td>
                      <td className="text-right tabular-nums">
                        v{latest?.version ?? 0}
                        {j.versions.length > 1 && (
                          <span className="ml-1 text-xs text-stone-500">
                            of {j.versions.length}
                          </span>
                        )}
                      </td>
                      <StampCell iso={j.updated_at ?? j.created_at} />
                      <StampCell iso={j.created_at} />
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
                      <div className="whitespace-normal text-sm text-stone-600">{e.description}</div>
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
