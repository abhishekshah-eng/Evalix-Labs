import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { CodeEditor } from "@/components/ui/CodeEditor";
import { inputClass } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/States";
import { configsApi } from "@/lib/api/endpoints";
import type { ConfigSample } from "@/lib/api/types";

const LAB: [RegExp, string][] = [
  [/^claude/, "Anthropic"],
  [/^gemini/, "Google"],
  [/^gpt|^o\d/, "OpenAI"],
  [/^deepseek/, "DeepSeek"],
];
const labOf = (model: string) =>
  LAB.find(([re]) => re.test(model))?.[1] ?? "Other";

/** The editor's model, read from its ``model:`` line. */
export function modelOf(yaml: string): string | null {
  return /^model:\s*([^\s#]+)/m.exec(yaml)?.[1] ?? null;
}

/** A sample rewritten for another model: its ``model`` and the model part of its ``id``. */
function retarget(sample: ConfigSample, model: string | null): string {
  if (!model || model === sample.model) return sample.yaml;
  return sample.yaml
    .replace(/^model:.*$/m, `model: ${model}`)
    .replace(
      new RegExp(
        `^id:\\s*${sample.model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}--`,
        "m",
      ),
      `id: ${model}--`,
    );
}

/** Reference configs written for each model, to copy from or start with. */
export function SamplePanel({
  model,
  onUse,
}: {
  model: string | null;
  onUse: (yaml: string) => void;
}) {
  const samples = useQuery({
    queryKey: ["configs", "samples"],
    queryFn: configsApi.samples,
    staleTime: Infinity,
  });
  const list = useMemo(() => samples.data ?? [], [samples.data]);
  const match = useMemo(
    () =>
      model
        ? (list.find((s) => s.model === model) ??
          list.find(
            (s) => model.startsWith(s.model) || s.model.startsWith(model),
          ))
        : undefined,
    [list, model],
  );
  const [picked, setPicked] = useState<string | null>(null);
  // Follow the editor's model until someone picks a sample themselves.
  useEffect(() => setPicked(null), [model]);
  const sample = list.find((s) => s.file === picked) ?? match ?? list[0];
  const [copied, setCopied] = useState(false);

  const groups = useMemo(() => {
    const by = new Map<string, ConfigSample[]>();
    for (const s of list)
      by.set(labOf(s.model), [...(by.get(labOf(s.model)) ?? []), s]);
    return [...by];
  }, [list]);

  return (
    <Card>
      <CardHeader
        title="Sample config"
        subtitle={
          match
            ? `Written for ${match.model}: what it accepts and what it rejects.`
            : model
              ? `No sample for ${model} yet. Pick a similar model's below.`
              : "Pick a model's sample to see the settings it takes."
        }
      />
      <div className="space-y-3 p-5">
        {samples.isLoading ? (
          <Spinner label="Loading samples…" />
        ) : !sample ? (
          <p className="text-sm text-stone-500">No samples yet.</p>
        ) : (
          <>
            <Select
              aria-label="Sample"
              className={`${inputClass} w-full`}
              value={sample.file}
              onChange={(e) => setPicked(e.target.value)}
            >
              {groups.map(([lab, items]) => (
                <optgroup key={lab} label={lab}>
                  {items.map((s) => (
                    <option key={s.file} value={s.file}>
                      {s.model}
                      {s === match ? " (this config's model)" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
            <CodeEditor value={sample.yaml} readOnly height="26rem" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900"
                onClick={() => {
                  void navigator.clipboard.writeText(sample.yaml);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? "Copied" : "Copy"}
              </button>
              <Button
                variant="secondary"
                onClick={() => onUse(retarget(sample, model))}
              >
                Use this sample
              </Button>
            </div>
            {model && sample.model !== model && (
              <p className="text-xs text-stone-500">
                Using it sets <code className="font-mono">model</code> to{" "}
                {model}. Check the values: they were written for {sample.model}.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
