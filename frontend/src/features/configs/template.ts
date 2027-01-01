import type {
  CompletionContext,
  CompletionResult,
  CompletionSource,
} from "@codemirror/autocomplete";

import type {
  ConfigEditorSchema,
  ConfigKind,
  Model,
  ObjectSchema,
  JsonSchemaField,
} from "@/lib/api/types";

const TOP_LEVEL: Record<string, string> = {
  id: "<model-id>--<variant>",
  model: "Model id in the registry",
  name: "Shown in pickers and results",
  description: "What this configuration is for",
  tags: "Labels for filtering",
  kind: "chat (default), transcription, speech, image, video, embedding or rerank",
  generation: "Chat settings every provider understands",
  transcription: "Speech-to-text settings (kind: transcription)",
  speech: "Text-to-speech settings (kind: speech)",
  image: "Image generation settings (kind: image)",
  video: "Video generation settings (kind: video)",
  embedding: "Embedding settings (kind: embedding)",
  rerank: "Rerank settings (kind: rerank)",
  provider_options: "Settings for one provider's API",
};

/** The non-null branch of an Optional field. */
function base(f: JsonSchemaField): JsonSchemaField {
  const inner = f.anyOf?.find((x) => x.type !== "null");
  return inner
    ? { ...inner, description: f.description, default: f.default }
    : f;
}

function hint(f: JsonSchemaField): string {
  const b = base(f);
  const parts = [f.description?.replace(/\s*\(.*?\)\s*$/, "")].filter(
    Boolean,
  ) as string[];
  if (b.enum) parts.push(b.enum.join(" | "));
  else if (b.minimum !== undefined && b.maximum !== undefined)
    parts.push(`${b.minimum}–${b.maximum}`);
  return parts.join(" · ");
}

/** A sensible value to show for a field nobody has set yet. */
function example(f: JsonSchemaField): string {
  const b = base(f);
  if (b.enum) return String(b.enum[0]);
  if (f.default !== undefined && f.default !== null)
    return JSON.stringify(f.default).replace(/"/g, "");
  const eg = f.description?.match(/e\.g\. (\S+)/)?.[1];
  if (eg && b.type === "string") return eg;
  switch (b.type) {
    case "integer":
    case "number":
      return String(b.minimum ?? b.exclusiveMinimum ?? 0);
    case "boolean":
      return "false";
    case "array":
      return "[]";
    case "object":
      return "{}";
    default:
      return '""';
  }
}

type Line = { key: string; value: string; on: boolean; comment: string };

function render(lines: Line[], indent: string): string {
  const width =
    Math.max(
      ...lines.map(
        (l) =>
          indent.length + (l.on ? 0 : 2) + l.key.length + l.value.length + 2,
      ),
    ) + 3;
  return lines
    .map((l) => {
      const text = `${indent}${l.on ? "" : "# "}${l.key}: ${l.value}`;
      return l.comment ? `${text.padEnd(width)}# ${l.comment}` : text;
    })
    .join("\n");
}

/** Thinking setting to turn on for this model, by adapter option name. */
function thinkingValue(model: Model, field: string): string | null {
  const caps = model.capabilities ?? {};
  if (!caps.thinking || caps.thinking === "none") return null;
  const level = caps.thinking_control === "level";
  if (field === "thinking_level" && level)
    return caps.thinking_levels?.includes("low")
      ? "low"
      : (caps.thinking_levels?.[0] ?? "low");
  if (field === "thinking_budget" && !level)
    return caps.thinking === "required" ? "1024" : "0";
  if (field === "reasoning_effort") return "low";
  return null;
}

/** A starter YAML for a model: every setting listed, the ones that matter for it switched on. */
export function configTemplate(
  model: Model | undefined,
  schema: ConfigEditorSchema | undefined,
  variant = "my-config",
): string {
  const slug = model?.slug ?? "<model-id>";
  const caps = model?.capabilities ?? {};
  const thinks = !!caps.thinking && caps.thinking !== "none";
  const cap = caps.max_output_tokens ?? undefined;
  const maxTokens = thinks
    ? Math.min(cap ?? 8192, 8192)
    : Math.min(cap ?? 1024, 1024);

  let out = `id: ${slug}--${variant}
model: ${slug}
name: My config
description: What this configuration is for
tags: []
`;
  if (!schema)
    return `${out}generation:\n  temperature: 0\n  max_output_tokens: ${maxTokens}\n`;

  const gen: Line[] = Object.entries(schema.generation.properties).map(
    ([key, f]) => {
      if (key === "temperature")
        return { key, value: "0", on: true, comment: hint(f) };
      if (key === "max_output_tokens")
        return {
          key,
          value: String(maxTokens),
          on: true,
          comment: `${hint(f).split(" · ")[0]}${cap ? ` · model max ${cap}` : ""}`,
        };
      return { key, value: example(f), on: false, comment: hint(f) };
    },
  );
  out += `\ngeneration:\n${render(gen, "  ")}\n`;

  const adapters = [
    ...new Set((model?.deployments ?? []).map((d) => d.adapter)),
  ].filter((a) => schema.provider_options[a]);
  const blocks = adapters
    .map((adapter) => {
      const props = schema.provider_options[adapter]!.properties;
      const lines: Line[] = [];
      for (const [key, f] of Object.entries(props)) {
        const isThinking =
          /thinking_budget|thinking_level|reasoning_effort/.test(key);
        // Show only the thinking control this model uses (a budget or a level).
        if (
          key === "thinking_level" &&
          caps.thinking_control !== "level" &&
          props.thinking_budget
        )
          continue;
        if (
          key === "thinking_budget" &&
          caps.thinking_control === "level" &&
          props.thinking_level
        )
          continue;
        const on = model ? thinkingValue(model, key) : null;
        let comment = hint(f);
        if (
          key === "thinking_budget" &&
          caps.thinking_budget_range &&
          adapter !== "anthropic"
        )
          comment = `0 = off · -1 = dynamic · ${caps.thinking_budget_range[0]}–${caps.thinking_budget_range[1]} tokens`;
        if (isThinking && !thinks)
          comment = `${comment} · registry says this model has no thinking`;
        // Anthropic needs temperature 1 with thinking, so its budget stays opt-in.
        const live = on !== null && adapter !== "anthropic";
        lines.push({ key, value: live ? on! : example(f), on: live, comment });
      }
      return lines.length ? `  ${adapter}:\n${render(lines, "    ")}` : "";
    })
    .filter(Boolean);
  if (blocks.length) out += `\nprovider_options:\n${blocks.join("\n")}\n`;
  return out;
}

/** The keys above the cursor's line, e.g. ["provider_options", "gemini"]. */
function pathAt(lines: string[], row: number, indent: number): string[] {
  const path: string[] = [];
  let want = indent;
  for (let i = row - 1; i >= 0 && want > 0; i--) {
    const m = lines[i]!.match(/^(\s*)([A-Za-z_][\w-]*):\s*(#.*)?$/);
    if (m && m[1]!.length < want) {
      path.unshift(m[2]!);
      want = m[1]!.length;
    }
  }
  return path;
}

/** Suggests keys for the block the cursor is in, and allowed values after `key: `. */
export function configCompletions(
  schema: ConfigEditorSchema | undefined,
): CompletionSource {
  return (ctx: CompletionContext): CompletionResult | null => {
    if (!schema) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const lines = ctx.state.doc.toString().split("\n");
    const indent = before.match(/^\s*/)![0].length;
    const path = pathAt(lines, line.number - 1, indent);
    const fieldsAt = (
      p: string[],
    ): ObjectSchema["properties"] | Record<string, string> | null => {
      if (p.length === 0) return TOP_LEVEL;
      if (p.length === 1 && p[0] === "generation")
        return schema.generation.properties;
      if (p.length === 1 && p[0] === "provider_options")
        return Object.fromEntries(
          Object.keys(schema.provider_options).map((a) => [
            a,
            "Provider options",
          ]),
        );
      if (p.length === 2 && p[0] === "provider_options")
        return schema.provider_options[p[1]!]?.properties ?? null;
      if (p.length === 1 && schema.kinds?.includes(p[0] as ConfigKind))
        return (schema[p[0]!] as ObjectSchema | undefined)?.properties ?? null;
      return null;
    };

    const value = before.match(/^\s*([\w-]+):\s*(\w*)$/);
    if (value && path.length === 0 && value[1] === "kind" && schema.kinds)
      return {
        from: ctx.pos - value[2]!.length,
        options: schema.kinds.map((k) => ({ label: k, type: "enum" })),
      };
    if (value) {
      const f = (
        fieldsAt(path) as Record<string, JsonSchemaField | string> | null
      )?.[value[1]!];
      const options =
        typeof f === "object"
          ? (base(f).enum ??
            (base(f).type === "boolean" ? ["true", "false"] : null))
          : null;
      if (!options) return null;
      return {
        from: ctx.pos - value[2]!.length,
        options: options.map((o) => ({ label: String(o), type: "enum" })),
      };
    }

    const word = before.match(/^\s*([\w-]*)$/);
    if (!word || (!ctx.explicit && !word[1])) return null;
    const fields = fieldsAt(path);
    if (!fields) return null;
    return {
      from: ctx.pos - word[1]!.length,
      options: Object.entries(fields).map(([k, f]) => ({
        label: k,
        type: "property",
        detail: typeof f === "string" ? f : hint(f),
        apply:
          typeof f === "object" && ["object"].includes(base(f).type ?? "")
            ? `${k}:\n${" ".repeat(indent + 2)}`
            : `${k}: `,
      })),
    };
  };
}
