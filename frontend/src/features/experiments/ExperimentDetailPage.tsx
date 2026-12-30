import { Navigate, useParams } from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useExperiment, useExperimentAction, useExperimentProgress } from "@/hooks/queries";
import { fmtDateTime } from "@/lib/format";
import { DeleteButton, InTrashBanner } from "@/features/trash/TrashActions";

import { ManifestCard } from "./ManifestCard";
import { RunProgressCard } from "./RunProgressCard";

export function ExperimentDetailPage() {
  const { id = "" } = useParams();
  const experiment = useExperiment(id);
  useCrumb(experiment.data?.name);
  const live = !!experiment.data?.runs.some((r) => ["pending", "running", "evaluating"].includes(r.status));
  const progress = useExperimentProgress(id, live);
  const action = useExperimentAction(id);

  if (experiment.isLoading) return <Spinner />;
  if (experiment.error) return <ErrorState error={experiment.error} />;
  const e = experiment.data!;
  if (e.runs.length === 1) return <Navigate to={`/runs/${e.runs[0].id}`} replace />;
  const m = e.manifest;
  const hasPaused = e.runs.some((r) => r.status === "paused");
  const canPause = e.runs.some((r) => r.status === "running" || r.status === "pending");
  const terminal = ["completed", "failed", "cancelled"].includes(e.status);

  const run = (a: "start" | "pause" | "resume" | "cancel") =>
    action.mutate(a, { onSuccess: () => { experiment.refetch(); progress.refetch(); } });

  return (
    <>
      <InTrashBanner kind="experiments" id={e.id} deletedAt={e.deleted_at} />
      <PageHeader
        back={{ to: "/experiments", label: "Back to experiments" }}
        title={e.name}
        actions={
          <>
            {e.status === "draft" && <Button onClick={() => run("start")} loading={action.isPending}>Start</Button>}
            {canPause && <Button variant="secondary" onClick={() => run("pause")} loading={action.isPending}>Pause</Button>}
            {hasPaused && <Button onClick={() => run("resume")} loading={action.isPending}>Resume</Button>}
            {!terminal && <Button variant="danger" onClick={() => run("cancel")} loading={action.isPending}>Cancel</Button>}
            <DeleteButton kind="experiments" id={e.id} name={e.name} back="/experiments" />
          </>
        }
      >
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-stone-600">
          <StatusBadge status={e.status} />
          <span>{m.dataset.name} v{m.dataset.version}</span>
          <span>·</span>
          <span>{m.prompt.slug}@v{m.prompt.version} ({e.protocol.num_shots}-shot)</span>
          <span>·</span>
          <span>{m.evaluator.name}@{m.evaluator.version}</span>
          <span>·</span>
          <span>started {fmtDateTime(e.started_at)}</span>
        </div>
      </PageHeader>
      {action.error && <ErrorState error={action.error} />}

      <div className="grid gap-4 lg:grid-cols-2">
        {e.runs.map((r) => (
          <RunProgressCard key={r.id} run={r} progress={progress.data?.runs.find((p) => p.run_id === r.id)} entry={m.runs[r.id]} />
        ))}
      </div>

      <ManifestCard experiment={e} className="mt-6" />
    </>
  );
}
