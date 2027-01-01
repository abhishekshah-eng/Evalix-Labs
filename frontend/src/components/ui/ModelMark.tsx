// Marks with no background; black ones flip to white in dark mode.
const A = "/assets/logos";
const LOGO: [RegExp, string, boolean?][] = [
  [/^(claude|anthropic\.)/, `${A}/claude.svg`],
  [/^gemini/, "/logos/labs/gemini.svg"],
  [/^(gemma|google\.gemma)/, "/logos/labs/google.svg"],
  [/^(gpt|o\d|text-embedding|tts-|whisper)/, "/logos/labs/openai.svg", true],
  [/^deepseek/, "/logos/labs/deepseek.png"],
  [/^qwen/, "/logos/labs/qwen.png"],
  [/^(kimi|moonshot\.|moonshotai\.)/, "/logos/labs/moonshot.png", true],
  [/^glm/, "/logos/labs/zai.svg"],
  [/^minimax/, "/logos/labs/minimax.png"],
  [/^grok/, "/logos/labs/xai-mark.svg", true],
  [/^(mistral|ministral|voxtral)/, "/logos/labs/mistral.svg"],
  [/^(command|embed-|rerank-|north-)/, "/logos/labs/cohere.png"],
  [/^hy[\d-]/, `${A}/tencent.svg`],
  [
    /^(dola-seed|doubao|seed-|coze-|ui-tars)/,
    `${A}/lobehub/bytedance-color.svg`,
  ],
  [/^ernie/, `${A}/lobehub/baidu-color.svg`],
  [/^(llama|meta\.|muse-)/, "/logos/labs/meta.svg"],
  [/^(nemotron|nvidia-)/, "/logos/labs/nvidia.svg"],
  [/^amazon\./, "/logos/labs/aws.svg"],
  [/^phi-/, "/logos/labs/microsoft.svg"],
  [/^bge-/, `${A}/lobehub/baai.svg`, true],
  [/^flux/, `${A}/lobehub/bfl.svg`, true],
  [/^granite/, `${A}/lobehub/ibm.svg`, true],
  [/^perceptron/, `${A}/lobehub/perceptron.svg`, true],
  [/^reka/, `${A}/lobehub/reka.svg`, true],
  [/^kolibri/, `${A}/lobehub/alephalpha.svg`, true],
  [/^hermes/, `${A}/lobehub/nousresearch.svg`, true],
  [/^mimo/, `${A}/lobehub/xiaomimimo.svg`, true],
  [/^dolphin/, `${A}/lobehub/dolphin.svg`, true],
  [/^lfm/, `${A}/lobehub/liquid.svg`, true],
  [/^ling/, `${A}/lobehub/ling-color.svg`],
  [/^laguna/, `${A}/lobehub/poolside-color.svg`],
  [/^beam-/, `${A}/lobehub/reflection-color.svg`],
  [/^step/, `${A}/lobehub/stepfun-color.svg`],
  [/^aion/, `${A}/lobehub/aionlabs-color.svg`],
  [/^longcat/, `${A}/lobehub/longcat-color.svg`],
  [/^(sakana|fugu)/, `${A}/lobehub/sakana-color.svg`],
  [/^solar/, `${A}/lobehub/upstage-color.svg`],
  [/^voyage/, `${A}/voyage.webp`],
  [/^jina-/, `${A}/jina.png`],
  [/^ember-/, `${A}/fireworks.svg`],
  [/^intellect/, `${A}/hf/primeintellect.webp`],
  [/^ripple/, `${A}/hf/ricursiveai.webp`],
  [/^apertus/, `${A}/hf/swiss-ai.webp`],
  [/^affine/, `${A}/hf/affine-sn120.webp`, true],
  [/^lightonocr/, `${A}/hf/lightonai.webp`],
  [/^macaron/, `${A}/hf/mindlab-research.webp`],
  [/^minicpm/, `${A}/hf/openbmb.webp`],
  [/^phonellm/, `${A}/hf/pipecat-ai.webp`],
  [/^daisyrose/, `${A}/hf/radixark.webp`],
  [/^particle-/, `${A}/sites/particle.png`],
  [/^inkling/, `${A}/sites/thinkingmachines.png`],
  [/^ultramarine/, `${A}/sites/paperinstruments.svg`],
  [/^sarvam/, `${A}/sites/sarvam.svg`],
  [/^subq/, `${A}/sites/subq.svg`],
  [/^glimpse/, `${A}/sites/elorian.svg`],
  [/^(palmyra|writer\.)/, `${A}/sites/writer.png`, true],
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
      className={`h-4 w-4 rounded-sm object-contain ${hit[2] ? "dark:invert" : ""}`}
    />
  );
}
