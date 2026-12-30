/**
 * Static checks of a prompt for prompt caching. Providers cache an exact prefix, so anything that
 * changes per record should come after everything that doesn't.
 */

export type Kind = "static" | "record" | "examples" | "images";
export type Tag = {
  start: number;
  end: number;
  text: string;
  kind: Kind;
  names: string[];
};
export type Finding = {
  id: string;
  tone: "warning" | "info" | "success";
  title: string;
  body: string;
};

// Caching minimums from the providers' docs (checked December 2026).
export const MINIMUMS: {
  provider: string;
  label: string;
  tokens: number;
  note: string;
}[] = [
  {
    provider: "anthropic",
    label: "Anthropic",
    tokens: 512,
    note: "512 on current Claude models, 1,024 to 4,096 on older ones",
  },
  {
    provider: "openai",
    label: "OpenAI",
    tokens: 1024,
    note: "GPT-5.6 and later",
  },
  {
    provider: "google",
    label: "Google",
    tokens: 4096,
    note: "Gemini 3 and 4; 2,048 on Gemini 2.5",
  },
];

const TAG = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/g;
const KEYWORDS = new Set(
  "for in if elif else endif endfor not and or is set endset with endwith true false none True False None loop range raw endraw macro endmacro call endcall filter endfilter include import from as recursive".split(
    " ",
  ),
);
const STATIC_NAMES = new Set(["letters", "loop", "range"]);
const VOLATILE_NAMES =
  /^(now|today|date|time|timestamp|datetime|uuid|request_id|random|nonce|seed)$/i;
const VOLATILE_TEXT =
  /\b(today'?s date|today is|current (date|time)|timestamp|request id|session id)\b/i;

/** Names a tag reads, without strings, filters, attributes or keywords. */
function namesIn(tag: string): string[] {
  const body = tag
    .slice(2, -2)
    .replace(/(["'])(?:\\.|(?!\1).)*\1/g, " ")
    .replace(/\|\s*\w+/g, " ")
    .replace(/\.\s*\w+/g, " ");
  return [...new Set(body.match(/[A-Za-z_]\w*/g) ?? [])].filter(
    (n) => !KEYWORDS.has(n),
  );
}

/** Every Jinja tag in order, marked by what it depends on; loop variables inherit their loop's kind. */
export function tagsOf(template: string): Tag[] {
  const loops = new Map<string, Kind>();
  const out: Tag[] = [];
  for (const m of template.matchAll(TAG)) {
    const text = m[0];
    if (text.startsWith("{#")) continue;
    const names = namesIn(text);
    const kindOf = (n: string): Kind =>
      loops.get(n) ??
      (n === "examples"
        ? "examples"
        : n === "images"
          ? "images"
          : STATIC_NAMES.has(n)
            ? "static"
            : "record");
    // a for tag depends only on what it loops over, not on the names it declares
    const loop = /^\{%-?\s*for\s+([\w\s,]+?)\s+in\s([\s\S]*)/.exec(text);
    const declared = loop ? loop[1].split(",").map((v) => v.trim()) : [];
    const kinds = names.filter((n) => !declared.includes(n)).map(kindOf);
    const kind: Kind = kinds.includes("record")
      ? "record"
      : kinds.includes("images")
        ? "images"
        : kinds.includes("examples")
          ? "examples"
          : "static";
    for (const v of declared) loops.set(v, kind);
    out.push({
      start: m.index!,
      end: m.index! + text.length,
      text,
      kind,
      names,
    });
  }
  return out;
}

/** The literal text between tags, from ``from`` on. */
function literalAfter(template: string, tags: Tag[], from: number): string[] {
  const parts: string[] = [];
  let at = from;
  for (const t of tags) {
    if (t.end <= from) continue;
    if (t.start > at) parts.push(template.slice(at, t.start));
    at = Math.max(at, t.end);
  }
  parts.push(template.slice(at));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const shown = (t: Tag) => t.text.replace(/\s+/g, " ").slice(0, 40);

export function checkPrompt(
  system: string,
  user: string,
  shots: number,
): Finding[] {
  const out: Finding[] = [];
  const sys = tagsOf(system);
  const tags = tagsOf(user);

  const sysDynamic = sys.filter(
    (t) => t.kind === "record" || t.kind === "images",
  );
  if (sysDynamic.length)
    out.push({
      id: "system-dynamic",
      tone: "warning",
      title: "The system prompt changes with every record",
      body: `It uses ${sysDynamic.map(shown).join(", ")}. The system prompt is the start of the cached prefix, so nothing after it can be cached. Move record fields into the user template.`,
    });

  const first = tags.find((t) => t.kind === "record" || t.kind === "images");
  if (first) {
    const after = literalAfter(user, tags, first.end);
    const chars = after.reduce((n, p) => n + p.length, 0);
    if (chars > 200) {
      const longest = after.reduce((a, b) => (b.length > a.length ? b : a), "");
      out.push({
        id: "static-after-dynamic",
        tone: "warning",
        title: "Fixed instructions come after the record's fields",
        body: `About ${chars.toLocaleString()} characters of fixed text follow ${shown(first)}, e.g. “${longest.slice(0, 70)}${longest.length > 70 ? "…" : ""}”. Text after a record field is never cached: move instructions and the answer format above it, or into the system prompt.`,
      });
    }
    const examples = tags.find((t) => t.kind === "examples");
    if (examples && examples.start > first.start)
      out.push({
        id: "examples-late",
        tone: "warning",
        title: "Few-shot examples come after the record",
        body: `The examples are the same for almost every record, so they belong in the cached part. Put ${shown(examples)} before ${shown(first)}.`,
      });
  }

  const images = tags.filter((t) => t.kind === "images");
  if (images.length) {
    const later = tags.some(
      (t) => t.kind === "record" && t.start > images[0].start,
    );
    out.push({
      id: "images",
      tone: later ? "warning" : "info",
      title: later
        ? "Inline images come before other record fields"
        : "Inline images are in the prompt text",
      body: `{{ images }} puts each record's images in the text as base64: large, and different every time. ${later ? "Move it to the end of the template." : "Keep it last, or leave it out: images are sent with the request anyway."}`,
    });
  }

  const volatile = [...sys, ...tags].filter((t) =>
    t.names.some((n) => VOLATILE_NAMES.test(n)),
  );
  const fixedText = [system, first ? user.slice(0, first.start) : user].join(
    "\n",
  );
  const phrase = VOLATILE_TEXT.exec(fixedText);
  if (volatile.length || phrase)
    out.push({
      id: "volatile",
      tone: "warning",
      title: "Something in the fixed part changes on every request",
      body: `${volatile.length ? `${volatile.map(shown).join(", ")} ` : `“${phrase![0]}” `}looks like a date, time or ID. Any difference breaks the cache from that point on: drop it, or move it to the end.`,
    });

  if (
    shots > 0 &&
    !tags.some((t) => t.kind === "examples") &&
    !sys.some((t) => t.kind === "examples")
  )
    out.push({
      id: "shots-unused",
      tone: "info",
      title: `${shots} few-shot example${shots === 1 ? " is" : "s are"} set but not used`,
      body: "The template never reads {{ examples }}. Add it before the record's fields, or set the few-shot count to 0.",
    });

  if (!out.some((f) => f.tone === "warning") && user.trim())
    out.push({
      id: "ok",
      tone: "success",
      title: "Cache-friendly order",
      body: first
        ? `Fixed text comes first and the record starts at ${shown(first)}, so everything before it can be cached.`
        : "The template has no record fields, so the whole prompt is the same every time.",
    });
  return out;
}

/** Characters two rendered prompts share from the start: what a provider can serve from cache. */
export function sharedPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

// Rough count for English text; good enough to compare against the minimums.
export const approxTokens = (chars: number) => Math.round(chars / 4);

export type CheckItem = {
  id: string;
  title: string;
  status: "done" | "review" | "skip";
  summary: string; // one line on what the item means for this prompt
  detail?: string; // what to change, when it needs a review
};

const FORMAT =
  /\b(answer with|respond with|reply with|return only|output only|only (the|a|one) (letter|number|word)|single (letter|word|number)|in json|as json|json object|format:)|\bAnswer:\s*$/im;

/** The checks as a checklist: each one done, to review, or not relevant to this prompt. */
export function checklist(
  system: string,
  user: string,
  shots: number,
): CheckItem[] {
  const f = new Map(checkPrompt(system, user, shots).map((x) => [x.id, x]));
  const usesExamples = [...tagsOf(system), ...tagsOf(user)].some(
    (t) => t.kind === "examples",
  );
  const item = (
    id: string,
    title: string,
    bad: Finding | undefined,
    ok: string,
    review: string,
  ): CheckItem =>
    bad
      ? { id, title, status: "review", summary: review, detail: bad.body }
      : { id, title, status: "done", summary: ok };

  const imagesLate =
    f.get("images")?.tone === "warning" ? f.get("images") : undefined;
  return [
    item(
      "fixed-first",
      "Fixed instructions first",
      f.get("static-after-dynamic"),
      "Instructions come before the record's fields.",
      "Some fixed text comes after the record's fields.",
    ),
    item(
      "dynamic-last",
      "Dynamic variables last",
      f.get("system-dynamic") ?? imagesLate,
      "Record-specific fields are at the end.",
      "A record field sits where the fixed part should be.",
    ),
    item(
      "consistent",
      "Keep instructions consistent",
      f.get("volatile"),
      "No dates, times or IDs in the fixed part.",
      "Something in the fixed part changes on every request.",
    ),
    FORMAT.test(`${system}\n${user}`)
      ? {
          id: "format",
          title: "Clear output format",
          status: "done",
          summary: "The expected answer format is defined.",
        }
      : {
          id: "format",
          title: "Clear output format",
          status: "review",
          summary: "No answer format found.",
          detail:
            "Say exactly what to return, e.g. “Answer with a single letter, A to D.”, and end the template with a cue such as “Answer:”. A fixed format is easier to score.",
        },
    shots === 0 && !usesExamples
      ? {
          id: "examples",
          title: "Examples included",
          status: "skip",
          summary: "No few-shot examples set for this prompt.",
        }
      : item(
          "examples",
          "Examples included",
          f.get("examples-late") ?? f.get("shots-unused"),
          "Examples come before the record's fields.",
          f.get("shots-unused")
            ? "Examples are set but not used."
            : "Examples come after the record's fields.",
        ),
  ];
}
