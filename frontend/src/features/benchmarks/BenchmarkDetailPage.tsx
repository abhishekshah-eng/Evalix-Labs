import { Copy, Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { IdCell } from "@/components/ui/IdCell";
import { PageHeader } from "@/components/ui/PageHeader";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { StampCell } from "@/components/ui/StampCell";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RunDialog } from "@/features/benchmarks/BenchmarksPage";
import { MoveToTrashDialog } from "@/features/trash/TrashActions";
import { useSavedBenchmark } from "@/hooks/queries";
import { fmtInt, fmtStamp } from "@/lib/format";

export function BenchmarkDetailPage() {
  const { key = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const v = Number(params.get("v")) || undefined;
  const navigate = useNavigate();
  const detail = useSavedBenchmark(key, v);
  const [running, setRunning] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (detail.isLoading) return <Spinner />;
  if (detail.error) return <ErrorState error={detail.error} />;
  const { latest, versions, experiments } = detail.data!;
  const b = versions.find((x) => x.version === v) ?? latest;
  const isLatest = b.version === latest.version;
  const proto = b.spec.protocol;
  const scope = proto.max_samples_per_subset
    ? `${proto.max_samples_per_subset} per subject`
    : proto.max_samples
      ? `${fmtInt(proto.max_samples)} samples`
      : `Full ${proto.split ?? "test"} split`;
  const edit = `/experiments/new?benchmark=${b.benchmark_key}&v=${b.version}`;

  const facts: [string, React.ReactNode][] = [
    [
      "Dataset",
      <>
        {b.dataset_name ?? (
          <span className="text-stone-500">Deleted dataset</span>
        )}{" "}
        v{b.spec.dataset_version}
        {b.newer_dataset_version && (
          <span className="ml-2 text-xs text-amber-700">
            v{b.newer_dataset_version} available: save a new version to use it
          </span>
        )}
        <div>
          <IdCell id={b.dataset_id} className="text-xs" />
        </div>
      </>,
    ],
    ["Prompt", b.prompt ?? "—"],
    ["Split", proto.split ?? "test"],
    ["Sample scope", `${scope} · seed ${proto.sample_seed ?? 0}`],
    ["Shots", proto.num_shots ?? 0],
    ["Scoring", proto.evaluator ?? "—"],
    ["Models", b.models.join(", ")],
  ];

  return (
    <>
      <PageHeader
        back={{ to: "/benchmarks", label: "Back to benchmarks" }}
        title={b.name}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-500">
            <span>
              v{b.version}
              {!isLatest && " (older version)"}
            </span>
            <IdCell id={b.benchmark_uid ?? b.id} />
            <span>Created {fmtStamp(b.first_created_at ?? b.created_at)}</span>
          </span>
        }
        description={b.description || undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setRunning(true)}>
              <Play className="h-4 w-4" /> Run
            </Button>
            <Button variant="secondary" onClick={() => navigate(edit)}>
              <Pencil className="h-4 w-4" /> Edit and run
            </Button>
            <Button
              variant="secondary"
              onClick={() => navigate(`${edit}&copy=1`)}
            >
              <Copy className="h-4 w-4" /> Duplicate
            </Button>
            <Button variant="danger" onClick={() => setDeleting(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Setup"
            subtitle="Exactly what Run starts. Edit and run lets you change it first."
          />
          <dl className="divide-y divide-stone-100 px-5 pb-2 text-sm">
            {facts.map(([k, val]) => (
              <div key={k} className="flex gap-4 py-2.5">
                <dt className="w-32 shrink-0 text-stone-500">{k}</dt>
                <dd className="min-w-0 text-stone-800">{val}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Versions"
            subtitle="A version that has run is never changed; saving makes the next one."
          />
          <ul className="divide-y divide-stone-100 px-5 pb-3 text-sm">
            {versions.map((x) => (
              <li key={x.id}>
                <button
                  className={`flex w-full items-center justify-between gap-3 py-2.5 text-left ${x.version === b.version ? "font-semibold text-stone-900" : "text-stone-700 hover:text-brand-700"}`}
                  onClick={() =>
                    setParams(
                      x.version === latest.version
                        ? {}
                        : { v: String(x.version) },
                    )
                  }
                >
                  <span>
                    v{x.version}
                    {x.version === latest.version && (
                      <span className="ml-2 text-xs font-normal text-stone-500">
                        latest
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-normal text-stone-500">
                    {x.experiments} run{x.experiments === 1 ? "" : "s"} ·{" "}
                    {fmtStamp(x.updated_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Experiments"
          subtitle="Every time this benchmark was run, newest first."
          actions={<ReloadButton size="sm" onReload={() => detail.refetch()} busy={detail.isFetching} />}
        />
        {experiments.length ? (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Experiment</th>
                  <th>Experiment ID</th>
                  <th>Status</th>
                  <th>Version</th>
                  <th className="text-right">Runs</th>
                  <th>Created</th>
                  <th>Finished</th>
                </tr>
              </thead>
              <tbody>
                {experiments.map((e) => (
                  <tr
                    key={e.id}
                    className="cursor-pointer"
                    onClick={() => navigate(`/experiments/${e.id}`)}
                  >
                    <td>
                      <Link
                        to={`/experiments/${e.id}`}
                        className="font-medium text-stone-900 hover:text-brand-700"
                      >
                        {e.name}
                      </Link>
                    </td>
                    <td>
                      <IdCell id={e.id} />
                    </td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                    <td>v{e.version}</td>
                    <td className="text-right tabular-nums">{e.runs}</td>
                    <StampCell iso={e.created_at} />
                    <StampCell iso={e.finished_at} empty="—" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Not run yet"
            description="Press Run to start the first experiment from this benchmark."
          />
        )}
      </Card>

      <RunDialog open={running} onClose={() => setRunning(false)} items={[b]} />
      <MoveToTrashDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        kind="benchmarks"
        items={[{ id: b.benchmark_key, name: b.name }]}
        onDone={() => navigate("/benchmarks")}
      />
    </>
  );
}
