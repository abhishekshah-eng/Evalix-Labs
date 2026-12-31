import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { CodeEditor } from "@/components/ui/CodeEditor";
import { inputClass } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/States";
import { configsApi } from "@/lib/api/endpoints";
import type { ConfigSample } from "@/lib/api/types";

const LAB: [RegExp, string][] = [
  [/^(amazon|meta|mistral)\./, "Amazon Bedrock"],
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
  [/^(llama|meta\.)/, "/logos/labs/meta.svg"],
  [/^nemotron/, "/logos/labs/nvidia.svg"],
  [/^amazon\./, "/logos/labs/amazon.svg"],
];

function SampleLogo({ model }: { model: string }) {
  const hit = LOGO.find(([re]) => re.test(model));
  if (!hit) return <span className="h-4 w-4" />;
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
    // Synthwave look so the sample never reads as a second editor: a neon gradient frame.
    <div className="rounded-xl bg-gradient-to-br from-[#ff7edb] via-[#a855f7] to-[#36f9f6] p-[2px] shadow-[0_8px_30px_-12px_#a855f7]">
      <div className="rounded-[10px] bg-[#fdf6ff] dark:bg-[#150d26]">
        <div className="border-b border-[#ecd5fb] px-5 py-4 dark:border-[#3b2466]">
          <h2 className="inline-flex items-center gap-2 bg-gradient-to-r from-[#d946ef] via-[#8b5cf6] to-[#06b6d4] bg-clip-text font-semibold text-transparent dark:from-[#ff7edb] dark:via-[#c084fc] dark:to-[#36f9f6]">
            <Sparkles className="h-4 w-4 text-[#d946ef] dark:text-[#ff7edb]" />
            Sample config
          </h2>
          <p className="mt-0.5 text-xs text-[#6b5b95] dark:text-[#b9a9e8]">
            {match
              ? `Written for ${match.model}: what it accepts and what it rejects.`
              : model
                ? `No sample for ${model} yet. Pick a similar model's below.`
                : "Pick a model's sample to see the settings it takes."}
          </p>
        </div>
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
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#c026d3] hover:text-[#86198f] dark:text-[#ff7edb] dark:hover:text-[#ffb3ec]"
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
                <button
                  type="button"
                  onClick={() => onUse(sample.yaml)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#ec4899] via-[#a855f7] to-[#06b6d4] px-4 py-2 text-sm font-semibold text-[#ffffff] shadow-[0_4px_14px_-4px_#a855f7] transition hover:brightness-110"
                >
                  Use this sample
                </button>
              </div>
              {model && sample.model !== model && (
                <p className="text-xs text-[#6b5b95] dark:text-[#b9a9e8]">
                  Using it replaces the editor with this sample, so the config
                  switches from {model} to {sample.model}.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
