import { useQuery } from "@tanstack/react-query";
import { Shuffle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { inputClass } from "@/components/ui/Field";
import { Spinner } from "@/components/ui/States";
import { Select } from "@/components/ui/Select";
import { useDatasets, useDatasetSamples } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { promptsApi } from "@/lib/api/endpoints";
import type { Dataset } from "@/lib/api/types";

import { approxTokens, MINIMUMS, sharedPrefix } from "./promptCheck";

const latestReady = (d: Dataset) =>
  [...d.versions]
    .filter((v) => v.status === "ready")
    .sort((a, b) => b.version - a.version)[0];

/** Renders the editor's (unsaved) text against a real dataset record, so you see what the model gets. */
export function PromptPreview({
  system,
  user,
  shots,
  taskType,
  provider,
}: {
  system: string;
  user: string;
  shots: number;
  taskType: string;
  provider?: string;
}) {
  const datasets = useDatasets();
  const ready = useMemo(
    () => (datasets.data ?? []).filter((d) => latestReady(d)),
    [datasets.data],
  );
  const [slug, setSlug] = useState("");
  const [index, setIndex] = useState(0);

  // Default to a dataset of the prompt's task type.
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
  // Measured on the last two records: the first few are the few-shot pool, so their examples differ.
  const pair =
    items.length >= 2
      ? [items[items.length - 1].id, items[items.length - 2].id]
      : null;

  // Debounce a string: a fresh object every render would restart the timer forever.
  const key = useDebounced(
    JSON.stringify({
      system,
      user,
      shots,
      sample: sample?.id ?? null,
      pair,
    }),
    350,
  );
  const draft = useMemo(
    () =>
      JSON.parse(key) as {
        system: string;
        user: string;
        shots: number;
        sample: string | null;
        pair: string[] | null;
      },
    [key],
  );
  const render = useQuery({
    queryKey: ["prompt-render", { ...draft, pair: null }],
    queryFn: () =>
      promptsApi.render({
        system_prompt: draft.system || null,
        user_template: draft.user,
        sample_id: draft.sample ?? undefined,
        num_shots: draft.shots,
      }),
    enabled: !!draft.user.trim() && !!draft.sample,
    placeholderData: (prev) => prev,
  });
  const measure = useQuery({
    queryKey: ["prompt-prefix", draft],
    queryFn: () =>
      Promise.all(
        draft.pair!.map((id) =>
          promptsApi.render({
            system_prompt: draft.system || null,
            user_template: draft.user,
            sample_id: id,
            num_shots: draft.shots,
          }),
        ),
      ),
    enabled: !!draft.user.trim() && !!draft.pair,
    placeholderData: (prev) => prev,
  });
  const joined = (m: { content: string }[]) =>
    m.map((x) => x.content).join("\n");
  const prefix =
    measure.data && !measure.data.some((r) => r.error)
      ? (() => {
          const [a, b] = measure.data.map((r) => joined(r.messages));
          return { shared: sharedPrefix(a, b), total: a.length };
        })()
      : null;

  return (
    <Card>
      <CardHeader
        title="Preview"
        subtitle="What the model receives for one real record. Updates as you type."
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
      </div>
      {prefix && (
        <PrefixBar
          shared={prefix.shared}
          total={prefix.total}
          provider={provider}
        />
      )}
      <div className="space-y-3 p-5">
        {!user.trim() ? (
          <p className="text-sm text-stone-500">
            Write a user template to see the preview.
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

const A = "#56B4E9"; // cached part, the same sky blue as the cost compare view
const B = "#E69F00";

/** How much of the rendered prompt two records share from the start, against each provider's minimum. */
function PrefixBar({
  shared,
  total,
  provider,
}: {
  shared: number;
  total: number;
  provider?: string;
}) {
  const share = total ? shared / total : 0;
  const tokens = approxTokens(shared);
  return (
    <div className="space-y-2 border-b border-line p-5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-stone-900">Cacheable prefix</span>
        <span className="tabular-nums text-stone-600">
          ≈ {tokens.toLocaleString()} of {approxTokens(total).toLocaleString()}{" "}
          tokens ({Math.round(share * 100)}%)
        </span>
      </div>
      <div
        className="flex h-1.5 overflow-hidden rounded-full"
        style={{ background: B }}
        aria-hidden
      >
        <div style={{ width: `${share * 100}%`, background: A }} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: A }} />{" "}
          Same for every record
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: B }} />{" "}
          Changes per record
        </span>
      </div>
      <ul className="space-y-0.5 text-xs">
        {MINIMUMS.map((m) => {
          const ok = tokens >= m.tokens;
          return (
            <li
              key={m.provider}
              className={
                provider === m.provider
                  ? "font-medium text-stone-900"
                  : "text-stone-600"
              }
              title={m.note}
            >
              <span className={ok ? "text-emerald-700" : "text-stone-400"}>
                {ok ? "✓" : "✗"}
              </span>{" "}
              {m.label}: needs {m.tokens.toLocaleString()} tokens
              {ok ? "" : `, ${(m.tokens - tokens).toLocaleString()} short`}
              {provider === m.provider && " · this prompt's model"}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-stone-400">
        Compares two records of this dataset; about 4 characters a token.
      </p>
    </div>
  );
}
