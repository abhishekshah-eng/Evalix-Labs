/** How each lab's own API caches prompts. Checked against the providers' docs on 2026-12-31. */

export type CacheMode = "implicit" | "explicit";

/** Offered with a minimum (null: none published), not offered (false), or not documented (null). */
export type Support = { min: number | null } | false | null;

export type CacheRule = {
  models: string; // the rows' models, for the rules table
  lab: string;
  labId: string; // catalogue lab id, for the logo
  docs: string;
  implicit: Support;
  explicit: Support;
  note: string;
  key: string; // the note in a few words, for one table line
  hosts: string[]; // provider ids these rules are documented for
};

const ANTHROPIC = ["anthropic", "amazon-bedrock", "google-vertex-anthropic"];
const OPENAI = ["openai", "amazon-bedrock"];
const GOOGLE = ["google", "google-vertex"];

const CLAUDE_NOTE =
  "Only a prefix you mark with cache_control is cached (a top-level cache_control marks it for you). Writes cost 1.25× input for 5 minutes or 2× for 1 hour.";
const claude = (min: number | null, models: string): CacheRule => ({
  models,
  lab: "Anthropic",
  labId: "anthropic",
  docs: "https://platform.claude.com/docs/en/build-with-claude/prompt-caching",
  implicit: false,
  explicit: { min },
  note: CLAUDE_NOTE,
  key: "Writes 1.25× (5 min) · 2× (1 h)",
  hosts: ANTHROPIC,
});
// a Claude version: family-major-minor, where the minor is one digit (not a date)
const cv = (family: string, major: number, minor: number) =>
  new RegExp(`claude-${family}-${major}[-.]${minor}(?!\\d)`);

/** First match wins, so specific rows come before general ones. */
const RULES: [RegExp, CacheRule][] = [
  [/claude-mythos-preview/, claude(2048, "Claude Mythos Preview")],
  [cv("opus", 4, 8), claude(1024, "Claude Opus 4.8")],
  [cv("opus", 4, 1), claude(1024, "Claude Opus 4.1")],
  [cv("sonnet", 4, 6), claude(1024, "Claude Sonnet 4.6")],
  [cv("opus", 4, 7), claude(2048, "Claude Opus 4.7")],
  [cv("opus", 4, 6), claude(4096, "Claude Opus 4.6")],
  [cv("opus", 4, 5), claude(4096, "Claude Opus 4.5")],
  [cv("haiku", 4, 5), claude(4096, "Claude Haiku 4.5")],
  [/claude-sonnet-5(?![-.]\d(?!\d))/, claude(1024, "Claude Sonnet 5")], // not 5.x
  [
    /claude-(fable|mythos|opus|sonnet|haiku)-[5-9]/,
    claude(512, "Other Claude 5.x models"),
  ],
  [/claude/, claude(null, "Older Claude models")],

  [
    /(?:^|[./-])gpt-(?:5\.[6-9]|[6-9])/,
    {
      models: "GPT-5.6 and later",
      key: "Writes 1.25× (30 min) · 2.5× (12 h)",
      lab: "OpenAI",
      labId: "openai",
      docs: "https://developers.openai.com/api/docs/guides/prompt-caching",
      implicit: { min: 1024 },
      explicit: { min: 1024 },
      hosts: OPENAI,
      note: "Implicit caching is on by default but reuses a prompt only when it starts with a whole earlier request, so one-off prompts need a prompt_cache_breakpoint (explicit) after the shared part. Writes cost 1.25× input (30 min) or 2.5× (12 h).",
    },
  ],
  [
    /(?:^|[./-])gpt-(?!oss)\d/,
    {
      models: "GPT-5.5 and earlier",
      key: "No write fee",
      lab: "OpenAI",
      labId: "openai",
      docs: "https://developers.openai.com/api/docs/guides/prompt-caching",
      implicit: { min: 1024 },
      explicit: false,
      hosts: OPENAI,
      note: "Caching is automatic for repeated prefixes and writes are free. The minimum can shift with tools, images and other settings.",
    },
  ],

  [
    /gemini-[4-9]/,
    {
      models: "Gemini 4",
      key: "No storage fee",
      lab: "Google",
      labId: "google",
      docs: "https://aistudio.google.com/docs/caching",
      implicit: { min: 4096 },
      explicit: false,
      hosts: GOOGLE,
      note: "Implicit caching has no storage fee.",
    },
  ],
  [
    /gemini-3/,
    {
      models: "Gemini 3.x",
      key: "Explicit storage billed hourly",
      lab: "Google",
      labId: "google",
      docs: "https://aistudio.google.com/docs/caching",
      implicit: { min: 4096 },
      explicit: { min: null },
      hosts: GOOGLE,
      note: "Explicit caches (cachedContents) have a minimum that varies by model and bill storage per hour, which this calculator leaves out.",
    },
  ],
  [
    /gemini-2\.5/,
    {
      models: "Gemini 2.5",
      key: "Explicit storage billed hourly",
      lab: "Google",
      labId: "google",
      docs: "https://aistudio.google.com/docs/caching",
      implicit: { min: 2048 },
      explicit: { min: null },
      hosts: GOOGLE,
      note: "Explicit caches (cachedContents) have a minimum that varies by model and bill storage per hour, which this calculator leaves out.",
    },
  ],

  [
    /amazon\.nova-(2-lite|pro|lite|micro)-v/,
    {
      models: "Nova 2 Lite, Nova Pro, Lite, Micro",
      key: "Caches up to 20K tokens",
      lab: "Amazon",
      labId: "amazon",
      docs: "https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html",
      implicit: false,
      explicit: { min: 1000 },
      hosts: ["amazon-bedrock"],
      note: "Only prefixes before a cachePoint are cached, up to 20K tokens. Nova's implicit reuse speeds requests up but isn't billed as cache reads.",
    },
  ],
  [
    /amazon\.ergo-1\.0/,
    {
      models: "Ergo 1.0",
      key: "System prompt and tools only",
      lab: "Amazon",
      labId: "amazon",
      docs: "https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html",
      implicit: null,
      explicit: { min: 1024 },
      hosts: ["amazon-bedrock"],
      note: "Only the system prompt and tools can be marked for caching.",
    },
  ],
  [
    /amazon\.nova/,
    {
      models: "Other Nova models",
      key: "No cache discount",
      lab: "Amazon",
      labId: "amazon",
      docs: "https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html",
      implicit: false,
      explicit: false,
      hosts: ["amazon-bedrock"],
      note: "This Nova model reuses prefixes for speed, but that isn't billed as cache reads, so there is no cache discount.",
    },
  ],
  [
    /deepseek/,
    {
      models: "DeepSeek",
      key: "No write or storage fee",
      lab: "DeepSeek",
      labId: "deepseek",
      docs: "https://api-docs.deepseek.com/guides/kv_cache",
      implicit: { min: null },
      explicit: false,
      hosts: ["deepseek"],
      note: "Caching is on for everyone and best effort; there is no write or storage fee.",
    },
  ],
  [
    /qwen/,
    {
      models: "Qwen",
      key: "Explicit writes billed",
      lab: "Alibaba",
      labId: "alibaba",
      docs: "https://www.alibabacloud.com/help/en/model-studio/context-cache",
      implicit: { min: 1024 },
      explicit: { min: 1024 },
      hosts: ["alibaba", "alibaba-cn"],
      note: "Implicit caching can't be turned off and hits aren't guaranteed. Explicit breakpoints last 5 minutes and bill writes separately.",
    },
  ],
  [
    /glm/,
    {
      models: "GLM",
      key: "No write fee",
      lab: "Z.ai",
      labId: "zhipuai",
      docs: "https://docs.z.ai/guides/capabilities/cache",
      implicit: { min: null },
      explicit: null,
      hosts: ["zai", "zhipuai"],
      note: "Repeated context is cached automatically with no write fee. On Alibaba's Model Studio the implicit minimum is 512 tokens.",
    },
  ],
  [
    /kimi/,
    {
      models: "Kimi",
      key: "First write billed",
      lab: "Moonshot",
      labId: "moonshotai",
      docs: "https://platform.kimi.ai/docs/guide/context-caching",
      implicit: { min: null },
      explicit: false,
      hosts: ["moonshotai", "moonshotai-cn"],
      note: "Prefixes are cached automatically in blocks. Unlike most implicit caches, the first write is billed (5-minute or 1-hour TTL).",
    },
  ],
  [
    /minimax/,
    {
      models: "MiniMax",
      key: "Only hits discounted",
      lab: "MiniMax",
      labId: "minimax",
      docs: "https://platform.minimax.io/docs/api-reference/text-prompt-caching",
      implicit: { min: null },
      explicit: null,
      hosts: ["minimax", "minimax-cn"],
      note: "Repeated context is cached automatically; only cache hits are priced differently.",
    },
  ],
  [
    /grok/,
    {
      models: "Grok",
      key: "Matches whole leading messages",
      lab: "xAI",
      labId: "xai",
      docs: "https://docs.grok.com/developers/advanced-api-usage/prompt-caching",
      implicit: { min: null },
      explicit: null,
      hosts: ["xai"],
      note: "Requests that start with the same messages as an earlier one read the cache. A prompt_cache_key or x-grok-conv-id header raises the hit rate.",
    },
  ],
  [
    /mistral|magistral|devstral|codestral|ministral|pixtral/,
    {
      models: "Mistral models",
      key: "Reads at 10% of input",
      lab: "Mistral",
      labId: "mistral",
      docs: "https://docs.mistral.ai/inference/conversations/advanced/prompt-caching",
      implicit: { min: 64 },
      explicit: null,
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
  return RULES.find(([re]) => re.test(id))?.[1] ?? null;
}

/** What the model offers, e.g. "implicit and explicit caching". */
export function offers(rule: CacheRule): string {
  const kinds = [rule.implicit && "implicit", rule.explicit && "explicit"];
  const on = kinds.filter(Boolean);
  return on.length ? `${on.join(" and ")} caching` : "no cache discount";
}

/**
 * Whether caching in this mode applies to a prompt with this cached prefix:
 * applies; short (under the minimum); unsupported (not offered); undocumented.
 */
export type CacheStatus = "applies" | "short" | "unsupported" | "undocumented";
export function cacheStatus(
  rule: CacheRule | null,
  mode: CacheMode,
  prefixTokens: number | null,
): CacheStatus | null {
  if (!rule) return null;
  const s = rule[mode];
  if (s === false) return "unsupported";
  if (s === null) return "undocumented";
  return s.min !== null && prefixTokens !== null && prefixTokens < s.min
    ? "short"
    : "applies";
}

/** Statuses that price the estimate without caching. */
export const priceWithout = (s: CacheStatus | null) =>
  s === "short" || s === "unsupported";

/** A host other than the lab's own API may cache differently. */
export function otherHost(
  rule: CacheRule,
  provider: string | null | undefined,
): boolean {
  return !!provider && !rule.hosts.includes(provider);
}

/** The minimum for a mode, as words: "4,096 tokens", or "not published". */
export function minText(s: Support, fmt: (n: number) => string): string {
  if (!s) return "";
  return s.min === null ? "no published minimum" : `${fmt(s.min)} tokens`;
}

/** Every row, in table order, for the rules table. */
export const CACHE_RULES: CacheRule[] = RULES.map(([, r]) => r);

/** When the rules were checked against the providers' docs. */
export const CHECKED = "2026-12-31";
