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

/** A model's own full-colour mark, picked from its id; an empty slot when unknown. */
export function ModelMark({ model }: { model: string }) {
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
