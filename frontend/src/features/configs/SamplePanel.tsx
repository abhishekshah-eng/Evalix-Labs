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
  [/^(amazon|meta|mistral|deepseek)\./, "Amazon Bedrock"],
  [/^claude/, "Anthropic"],
  [/^(gemini|gemma)/, "Google"],
  [/^(gpt|o\d)/, "OpenAI"],
  [/^deepseek/, "DeepSeek"],
  [/^qwen/, "Alibaba Qwen"],
  [/^kimi/, "Moonshot"],
  [/^glm/, "Z.ai"],
  [/^minimax/, "MiniMax"],
  [/^grok/, "xAI"],
  [/^mistral/, "Mistral"],
  [/^command/, "Cohere"],
  [/^hy\d/, "Tencent"],
  [/^dola-seed/, "ByteDance"],
  [/^ernie/, "Baidu"],
  [/^llama/, "Meta"],
  [/^nemotron/, "NVIDIA"],
];
// Marks with no background; black ones flip to white in dark mode.
const LOGO: [RegExp, string, boolean?][] = [
  [/^claude/, "/assets/logos/claude.svg"],
  [/^gemini/, "/logos/labs/gemini.svg"],
  [/^gemma/, "/logos/labs/google.svg"],
  [/^(gpt|o\d)/, "/logos/labs/openai.svg", true],
  [/^deepseek/, "/logos/labs/deepseek.png"],
  [/^qwen/, "/logos/labs/qwen.png"],
  [/^kimi/, "/logos/labs/moonshot.png", true],
  [/^glm/, "/logos/labs/zai.svg"],
  [/^minimax/, "/logos/labs/minimax.png"],
  [/^grok/, "/logos/labs/xai-mark.svg", true],
  [/^(mistral|mistral\.)/, "/logos/labs/mistral.svg"],
  [/^command/, "/logos/labs/cohere.png"],
  [/^hy\d/, "/assets/logos/tencent.svg"],
  [/^dola-seed/, "/assets/logos/lobehub/bytedance-color.svg"],
  [/^ernie/, "/assets/logos/lobehub/baidu-color.svg"],
  [/^(llama|meta\.)/, "/logos/labs/meta.svg"],
  [/^nemotron/, "/logos/labs/nvidia.svg"],
  [/^amazon\./, "/logos/labs/aws.svg"],
];

function SampleLogo({ model }: { model: string }) {
  const hit = LOGO.find(([re]) => re.test(model));
  if (!hit) return <span className="h-4 w-4" />;
  // Amazon's "a" is dark grey: a white copy stands in on dark backgrounds.
  if (hit[1] === "/logos/labs/aws.svg")
    return (
      <>
        <img
          src={hit[1]}
          alt=""
          draggable={false}
          className="h-4 w-4 object-contain dark:hidden"
        />
        <img
          src="/logos/labs/aws-dark.svg"
          alt=""
          draggable={false}
          className="hidden h-4 w-4 object-contain dark:block"
        />
      </>
    );
  return (
    <img
      src={hit[1]}
      alt=""
      draggable={false}
      className={`h-4 w-4 object-contain ${hit[2] ? "dark:invert" : ""}`}
    />
  );
}

const labOf = (model: string) =>
  LAB.find(([re]) => re.test(model))?.[1] ?? "Other";

/** The editor's model, read from its ``model:`` line. */
export function modelOf(yaml: string): string | null {
  return /^model:\s*([^\s#]+)/m.exec(yaml)?.[1] ?? null;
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
              options={groups.flatMap(([lab, items]) =>
                items.map((s) => ({
                  value: s.file,
                  label: s.model,
                  group: lab,
                  hint: s === match ? "this config's model" : undefined,
                  icon: <SampleLogo model={s.model} />,
                })),
              )}
            />
            <CodeEditor
              value={sample.yaml}
              readOnly
              height="26rem"
              palette="synthwave"
            />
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
              <Button variant="secondary" onClick={() => onUse(sample.yaml)}>
                Use this sample
              </Button>
            </div>
            {model && sample.model !== model && (
              <p className="text-xs text-stone-500">
                Using it replaces the editor with this sample, so the config
                switches from {model} to {sample.model}.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
