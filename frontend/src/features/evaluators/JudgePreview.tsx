import { useQuery } from "@tanstack/react-query";
import { Shuffle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { inputClass } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/States";
import { useDatasets, useDatasetSamples } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { judgesApi } from "@/lib/api/endpoints";
import type { Dataset } from "@/lib/api/types";

const latestReady = (d: Dataset) =>
  [...d.versions]
    .filter((v) => v.status === "ready")
    .sort((a, b) => b.version - a.version)[0];

const answerOf = (reference: Record<string, unknown> | undefined) => {
  const a = reference?.answer ?? reference?.label;
  return a == null ? "" : String(a);
};

/** The judge prompt rendered for one real record and an answer you type, as the judge model gets it. */
export function JudgePreview({
  system,
  user,
  taskType,
}: {
  system: string;
  user: string;
  taskType: string;
}) {
  const datasets = useDatasets();
  const ready = useMemo(
    () => (datasets.data ?? []).filter((d) => latestReady(d)),
    [datasets.data],
  );
  const [slug, setSlug] = useState("");
  const [index, setIndex] = useState(0);
  const [output, setOutput] = useState("");
  const [edited, setEdited] = useState(false);

  useEffect(() => {
    if (!ready.length) return;
    if (!slug || !ready.some((d) => d.slug === slug)) {
      setSlug((ready.find((d) => d.task_type === taskType) ?? ready[0]).slug);
      setIndex(0);
    }
  }, [ready, taskType]); // eslint-disable-line react-hooks/exhaustive-deps

  const dataset = ready.find((d) => d.slug === slug);
  const samples = useDatasetSamples(
    slug,
    dataset ? latestReady(dataset)?.version : undefined,
    { limit: 25 },
  );
  const items = samples.data?.items ?? [];
  const sample = items[index % Math.max(items.length, 1)];

  // Start from the reference answer, so the preview shows a passing case until you change it.
  useEffect(() => {
    if (!edited) setOutput(answerOf(sample?.reference));
  }, [sample?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const key = useDebounced(
    JSON.stringify({ system, user, output, sample: sample?.id ?? null }),
    350,
  );
  const draft = useMemo(
    () =>
      JSON.parse(key) as {
        system: string;
        user: string;
        output: string;
        sample: string | null;
      },
    [key],
  );
  const render = useQuery({
    queryKey: ["judge-render", draft],
    queryFn: () =>
      judgesApi.render({
        system_prompt: draft.system || null,
        user_template: draft.user,
        sample_id: draft.sample ?? undefined,
        output: draft.output,
      }),
    enabled: !!draft.user.trim() && !!draft.sample,
    placeholderData: (prev) => prev,
  });

  return (
    <Card>
      <CardHeader
        title="Preview"
        subtitle="What the judge model receives for one real record. Updates as you type."
      />
      <div className="space-y-3 border-b border-line p-5">
        <Select
          aria-label="Dataset"
          className={`${inputClass} w-full`}
          value={slug}
          onChange={(e) => {
            setSlug(e.target.value);
            setIndex(0);
          }}
        >
          {!ready.length && <option value="">No datasets yet</option>}
          {ready.map((d) => (
            <option key={d.slug} value={d.slug}>
              {d.name}
            </option>
          ))}
        </Select>
        <div className="flex gap-2">
          <Select
            aria-label="Record"
            className={`${inputClass} min-w-0 flex-1 font-mono`}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {items.map((s, i) => (
              <option key={s.id} value={i}>
                {s.split}:{s.external_id}
              </option>
            ))}
          </Select>
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 text-sm text-stone-700 hover:border-stone-400"
            onClick={() =>
              setIndex(Math.floor(Math.random() * Math.max(items.length, 1)))
            }
            disabled={!items.length}
            title="Another record"
          >
            <Shuffle className="h-4 w-4" />
          </button>
        </div>
        <label className="block">
          <span className="mb-1 flex items-center justify-between text-xs font-medium text-stone-600">
            Model answer to grade{" "}
            <code className="font-normal">{"{{ output }}"}</code>
            {edited && (
              <button
                type="button"
                className="font-normal text-brand-700 hover:text-brand-800"
                onClick={() => {
                  setEdited(false);
                  setOutput(answerOf(sample?.reference));
                }}
              >
                Use the reference
              </button>
            )}
          </span>
          <textarea
            className="block w-full resize-y rounded-md border border-stone-300 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-stone-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            rows={4}
            value={output}
            onChange={(e) => {
              setOutput(e.target.value);
              setEdited(true);
            }}
            placeholder="Type an answer the judge should grade"
            spellCheck={false}
          />
        </label>
      </div>
      <div className="space-y-3 p-5">
        {!user.trim() ? (
          <p className="text-sm text-stone-500">
            Write the judge prompt to see the preview.
          </p>
        ) : render.isLoading || samples.isLoading ? (
          <Spinner label="Rendering…" />
        ) : render.data?.error ? (
          <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {render.data.error}
          </p>
        ) : !sample ? (
          <p className="text-sm text-stone-500">
            Pick a dataset to render the prompt with one of its records.
          </p>
        ) : (
          render.data?.messages.map((m, i) => (
            <div key={i}>
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-stone-500">
                {m.role}
              </div>
              <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-subtle p-3 font-mono text-xs leading-relaxed text-stone-800">
                {m.content}
              </pre>
            </div>
          ))
        )}
        {render.error && (
          <p className="text-sm text-rose-700">
            {(render.error as Error).message}
          </p>
        )}
      </div>
    </Card>
  );
}
