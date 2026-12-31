export const NAV = [
  { to: "/", label: "Leaderboard", end: true },
  { to: "/models", label: "Models" },
  { to: "/benchmarks", label: "Benchmarks" },
  { to: "/compare", label: "Compare" },
  { to: "/configs", label: "Configs" },
  { to: "/prompts", label: "Prompts" },
  { to: "/experiments", label: "Experiment runs" },
];

/** Secondary pages, under "More". */
export const MORE_NAV = [
  { to: "/catalog", label: "Model catalog", hint: "Every provider's models, prices and context windows" },
  { to: "/cost", label: "Cost calculator", hint: "Estimate what a model costs for your token usage" },
  { to: "/datasets", label: "Datasets", hint: "Import and browse benchmark data" },
  { to: "/evaluators", label: "Evaluators", hint: "How outputs are scored: built-in checks and LLM judges" },
  { to: "/sources", label: "Benchmark sources", hint: "Published results from other leaderboards and labs" },
  { to: "/gpu", label: "Machines", hint: "GPU, TPU and CPU machines you connect over SSH" },
  { to: "/methodology", label: "Methodology", hint: "How scores are produced" },
  { to: "/trash", label: "Trash", hint: "Deleted items, restorable for 14 days" },
];

/** Breadcrumb label for the first path segment. */
export const SECTION_LABELS: Record<string, string> = {
  models: "Models",
  catalog: "Model catalog",
  cost: "Cost calculator",
  benchmarks: "Benchmarks",
  leaderboard: "Leaderboard",
  compare: "Compare",
  configs: "Configs",
  prompts: "Prompts",
  evaluators: "Evaluators",
  experiments: "Experiment runs",
  datasets: "Datasets",
  collections: "Collections",
  gpu: "Machines",
  methodology: "Methodology",
  sources: "Benchmark sources",
  runs: "Runs",
  imports: "Imports",
  trash: "Trash",
  settings: "Settings",
};
