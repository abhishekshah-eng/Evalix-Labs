/** How each lab's own API caches prompts. Checked against the providers' docs on 2026-12-31. */

/** implicit: automatic and best effort; explicit: only what the request marks; none: no cache discount. */
export type CacheKind = "implicit" | "explicit" | "both" | "none";

export type CacheRule = {
  lab: string;
  kind: CacheKind;
  min: number | null; // tokens the cached prefix needs; null when none is published
  minFor?: string; // which caching the minimum is for, when not every kind the rule names
  note: string;
  hosts: string[]; // provider ids these rules are documented for
};

const ANTHROPIC = ["anthropic", "amazon-bedrock", "google-vertex-anthropic"];
const OPENAI = ["openai", "amazon-bedrock"];

function claude(id: string): CacheRule | null {
  const m =
    /claude-(fable|mythos|opus|sonnet|haiku)-(\d)(?:[-.](\d)(?!\d))?/.exec(id);
  const base = {
    lab: "Anthropic",
    kind: "explicit" as const,
    hosts: ANTHROPIC,
    note: "Only a prefix you mark with cache_control is cached (a top-level cache_control marks it for you). Writes cost 1.25× input for 5 minutes or 2× for 1 hour.",
  };
  if (/claude-mythos-preview/.test(id)) return { ...base, min: 2048 };
  if (!m) return { ...base, min: null };
  const [, family, major, minor = "0"] = m;
  const v = `${family} ${major}.${minor}`;
  const MIN: Record<string, number> = {
    "sonnet 5.0": 1024,
    "opus 4.8": 1024,
    "opus 4.1": 1024,
    "sonnet 4.6": 1024,
    "opus 4.7": 2048,
    "opus 4.6": 4096,
    "opus 4.5": 4096,
    "haiku 4.5": 4096,
  };
  const min = MIN[v] ?? (Number(major) >= 5 ? 512 : null);
  return { ...base, min };
}

function gpt(id: string): CacheRule | null {
  const m = /(?:^|[./-])gpt-(\d+)(?:\.(\d+))?/.exec(id);
  if (!m || /gpt-oss/.test(id)) return null;
  const v = Number(m[1]) + Number(m[2] ?? 0) / 10;
  if (v >= 5.6)
    return {
      lab: "OpenAI",
      kind: "both",
      min: 1024,
      hosts: OPENAI,
      note: "Caching is on by default. Implicit mode reuses a prompt only when it starts with a whole earlier request, so for one-off prompts mark the shared part with a prompt_cache_breakpoint (explicit). Writes cost 1.25× input (30 min) or 2.5× (12 h).",
    };
  return {
    lab: "OpenAI",
    kind: "implicit",
    min: 1024,
    hosts: OPENAI,
    note: "Caching is automatic for repeated prefixes; writes are free. On these models the minimum can shift with tools, images and other settings.",
  };
}

function gemini(id: string): CacheRule | null {
  const m = /gemini-(\d+)(?:\.(\d+))?/.exec(id);
  if (!m) return null;
  const major = Number(m[1]);
  const base = {
    lab: "Google",
    hosts: ["google", "google-vertex"],
  };
  if (major >= 4)
    return {
      ...base,
      kind: "implicit",
      min: 4096,
      note: "Repeated prefixes are cached automatically with no storage fee, but savings aren't guaranteed. Gemini 4 has no explicit caching.",
    };
  if (major === 3 || (major === 2 && m[2] === "5"))
    return {
      ...base,
      kind: "both",
      min: major === 3 ? 4096 : 2048,
      minFor: "implicit caching", // explicit minimums vary by model
      note: "Repeated prefixes are cached automatically, but savings aren't guaranteed. Explicit caches (cachedContents) also bill storage per hour, which this calculator leaves out.",
    };
  return null;
}

type Simple = [RegExp, CacheRule];
const SIMPLE: Simple[] = [
  [
    /amazon\.nova-(2-lite|pro|lite|micro)-v/,
    {
      lab: "Amazon",
      kind: "explicit",
      min: 1000,
      hosts: ["amazon-bedrock"],
      note: "Only prefixes before a cachePoint are cached, up to 20K tokens. Nova's implicit reuse isn't billed as cache reads.",
    },
  ],
  [
    /amazon\.ergo-1\.0/,
    {
      lab: "Amazon",
      kind: "explicit",
      min: 1024,
      hosts: ["amazon-bedrock"],
      note: "Only the system prompt and tools can be marked for caching.",
    },
  ],
  [
    /amazon\.nova/,
    {
      lab: "Amazon",
      kind: "none",
      min: null,
      hosts: ["amazon-bedrock"],
      note: "This Nova model reuses prefixes implicitly for speed, but that isn't billed as cache reads, so there is no cache discount.",
    },
  ],
  [
    /deepseek/,
    {
      lab: "DeepSeek",
      kind: "implicit",
      min: null,
      hosts: ["deepseek"],
      note: "Caching is on for everyone and best effort; there is no write or storage fee.",
    },
  ],
  [
    /qwen/,
    {
      lab: "Alibaba",
      kind: "both",
      min: 1024,
      hosts: ["alibaba", "alibaba-cn"],
      note: "Implicit caching can't be turned off and hits aren't guaranteed. Explicit breakpoints last 5 minutes and bill writes separately.",
    },
  ],
  [
    /glm/,
    {
      lab: "Z.ai",
      kind: "implicit",
      min: null,
      hosts: ["zai", "zhipuai"],
      note: "Repeated context is cached automatically; there is no write fee. On Alibaba's Model Studio the minimum is 512 tokens.",
    },
  ],
  [
    /kimi/,
    {
      lab: "Moonshot",
      kind: "implicit",
      min: null,
      hosts: ["moonshotai", "moonshotai-cn"],
      note: "Prefixes are cached automatically in blocks. Unlike most implicit caches, the first write is billed (5-minute or 1-hour TTL).",
    },
  ],
  [
    /minimax/,
    {
      lab: "MiniMax",
      kind: "implicit",
      min: null,
      hosts: ["minimax", "minimax-cn"],
      note: "Repeated context is cached automatically; only cache hits are priced differently.",
    },
  ],
  [
    /grok/,
    {
      lab: "xAI",
      kind: "implicit",
      min: null,
      hosts: ["xai"],
      note: "Requests that start with the same messages as an earlier one read the cache. A prompt_cache_key or x-grok-conv-id header raises the hit rate.",
    },
  ],
  [
    /mistral|magistral|devstral|codestral|ministral|pixtral/,
    {
      lab: "Mistral",
      kind: "implicit",
      min: 64,
      hosts: ["mistral"],
      note: "Cached in 64-token blocks and billed at 10% of input. A prompt_cache_key raises the hit rate but doesn't guarantee hits.",
    },
  ],
];

/** The caching rules for a model, or null when they aren't known. */
export function cacheRule(
  model: { model_id: string } | null,
): CacheRule | null {
  if (!model) return null;
  const id = model.model_id.toLowerCase();
  if (id.includes("claude")) return claude(id);
  const r = gpt(id) ?? gemini(id);
  if (r) return r;
  const hit = SIMPLE.find(([re]) => re.test(id));
  return hit ? hit[1] : null;
}

export const KIND_LABEL: Record<CacheKind, string> = {
  implicit: "implicit caching",
  explicit: "explicit caching",
  both: "implicit and explicit caching",
  none: "no cache discount",
};

/** Why caching doesn't apply to this prompt: no discount, or a prefix under the minimum. */
export function skipReason(
  rule: CacheRule | null,
  prefixTokens: number | null,
): "none" | "short" | null {
  if (!rule) return null;
  if (rule.kind === "none") return "none";
  return rule.min !== null && prefixTokens !== null && prefixTokens < rule.min
    ? "short"
    : null;
}

/** A host other than the lab's own API may cache differently. */
export function otherHost(
  rule: CacheRule,
  provider: string | null | undefined,
): boolean {
  return !!provider && !rule.hosts.includes(provider);
}

/** "implicit caching", "explicit caching" or both: what the minimum applies to. */
export function minLabel(rule: CacheRule): string {
  return rule.minFor ?? KIND_LABEL[rule.kind];
}
