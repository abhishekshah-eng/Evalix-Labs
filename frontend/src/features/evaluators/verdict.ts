import type { JudgeVerdict, ScoreVerdict } from "@/lib/api/types";

export const DEFAULT_SCORE: ScoreVerdict = { type: "score", min: 0, max: 100 };

export const verdictLabel = (v: JudgeVerdict) =>
  v.type === "score" ? `Score ${v.min}–${v.max}` : "Pass / fail (old)";

/** The reply format a judge prompt should ask for. */
export const replyFormat = (v: ScoreVerdict) =>
  `{"reasoning": "<one or two sentences>", "score": <a number from ${v.min} to ${v.max}>}`;

export const DEFAULT_SYSTEM =
  "You are a strict, impartial grader. Judge only whether the model's answer is correct against the reference answer. Ignore style, length and formatting unless the task asks for them.";

export const defaultTemplate = (v: ScoreVerdict) => `## Task given to the model
{{ input | json }}

## Reference answer
{{ reference.answer }}

## Model's answer
{{ output }}

Compare the model's answer with the reference. Reply with only this JSON object:
${replyFormat(v)}`;

/** "POD field judge" for v1, "POD field judge [v2]" after that. */
export const versionName = (name: string, version: number) =>
  version > 1 ? `${name} [v${version}]` : name;
