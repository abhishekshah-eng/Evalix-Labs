import { ArrowUpRight, CircleDollarSign, FileCode2, Info, Link2, Plug, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Button, buttonClass } from "@/components/ui/Button";
import { CheckRow, FilterPanel, FilterSection } from "@/components/ui/Filters";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { ProviderLogo } from "@/components/ui/ProviderLogo";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { SortSelect } from "@/components/ui/SortSelect";
import { ErrorState, Spinner } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { useInferenceConfigs, useModels, useProviders } from "@/hooks/queries";
import type { Model } from "@/lib/api/types";
import { fmtContext, fmtUsd } from "@/lib/format";
import { blendedPrice, developerName, listingsOf, modeLabel, modeOf, type Listing } from "@/lib/models";

import { SelfHostPanel } from "@/features/gpu/SelfHostPanel";
import { RowCheck, SelectAll, usePruneSelection } from "@/components/ui/Selection";
import { IdCell } from "@/components/ui/IdCell";
import { TrashBulkBar } from "@/features/trash/TrashActions";

import { FamilyCell } from "./FamilyCell";
import { ModelCell } from "./ModelCell";
import { StampCell } from "@/components/ui/StampCell";

type License = "proprietary" | "open_weight";
type ModeFilter = "all" | "reasoning" | "standard";
type Sort = "price" | "context" | "name";

const DEFAULTS = { providers: [] as string[], developers: [] as string[], license: [] as License[], mode: "all" as ModeFilter, pathways: [] as string[] };

export function ModelsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "gpu" ? "gpu" : "directory";
  const models = useModels();
  const providerInfo = useProviders();
  const configs = useInferenceConfigs();

  const [q, setQ] = useState("");
  const [providerQ, setProviderQ] = useState("");
  const [providers, setProviders] = useState<string[]>(DEFAULTS.providers);
  const [developers, setDevelopers] = useState<string[]>(DEFAULTS.developers);
  const [license, setLicense] = useState<License[]>(DEFAULTS.license);
  const [mode, setMode] = useState<ModeFilter>(DEFAULTS.mode);
  const [pathways, setPathways] = useState<string[]>(DEFAULTS.pathways);
  const [sort, setSort] = useState<Sort>("name");
  const [copied, setCopied] = useState(false);

  const all = useMemo(() => models.data ?? [], [models.data]);
  const listings = useMemo(() => listingsOf(all, providerInfo.data ?? []), [all, providerInfo.data]);
  const configCount = useMemo(() => {
    const counts: Record<string, number> = {};
    (configs.data ?? []).forEach((c) => c.model && (counts[c.model.slug] = (counts[c.model.slug] ?? 0) + 1));
    return counts;
  }, [configs.data]);

  /** Where models are served (Gemini API, Vertex AI, …): id → [name, rows]. */
  const providerCounts = useMemo(() => {
    const counts = new Map<string, [string, number]>();
    listings.forEach((l) => {
      if (!l.provider) return;
      const [, n] = counts.get(l.provider.id) ?? [l.provider.name, 0];
      counts.set(l.provider.id, [l.provider.name, n + 1]);
    });
    return [...counts.entries()].sort((a, b) => b[1][1] - a[1][1] || a[1][0].localeCompare(b[1][0]));
  }, [listings]);

  /** Who made the models (Google, OpenAI, …). */
  const developerCounts = useMemo(() => {
    const counts = new Map<string, number>();
    listings.forEach((l) => counts.set(l.model.provider, (counts.get(l.model.provider) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [listings]);

  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const reset = () => {
    setProviders(DEFAULTS.providers);
    setDevelopers(DEFAULTS.developers);
    setLicense(DEFAULTS.license);
    setMode(DEFAULTS.mode);
    setPathways(DEFAULTS.pathways);
    setQ("");
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return listings.filter(
      ({ model: m, deployment: d, provider: p }) =>
        (!providers.length || (!!p && providers.includes(p.id))) &&
        (!developers.length || developers.includes(m.provider)) &&
        (!license.length || license.includes(m.model_type as License)) &&
        (mode === "all" || modeOf(m.capabilities) === mode) &&
        (!pathways.length || (!!d && pathways.includes(d.pathway))) &&
        (!needle ||
          `${m.display_name} ${m.provider} ${m.slug} ${m.family} ${p?.name ?? ""} ${d?.provider_model_id ?? ""}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [listings, providers, developers, license, mode, pathways, q]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    const by: Record<Sort, (a: Listing, b: Listing) => number> = {
      price: (a, b) => (blendedPrice(a.model) ?? 1e9) - (blendedPrice(b.model) ?? 1e9),
      context: (a, b) => (b.model.context_window ?? 0) - (a.model.context_window ?? 0),
      name: (a, b) =>
        a.model.display_name.localeCompare(b.model.display_name) ||
        (a.provider?.name ?? "").localeCompare(b.provider?.name ?? ""),
    };
    return list.sort(by[sort]);
  }, [filtered, sort]);

  const familyKey = (m: Model) => m.family?.trim().toLowerCase() || null;
  const byFamily = useMemo(() => {
    const groups = new Map<string, Model[]>();
    all.forEach((m) => {
      const k = familyKey(m);
      if (k) groups.set(k, [...(groups.get(k) ?? []), m]);
    });
    return groups;
  }, [all]);
  const families = byFamily.size;
  const month = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" });

  const [selected, setSelected] = useState<string[]>([]);
  usePruneSelection(sorted.map((x) => x.model.slug), selected, setSelected);
  const chosen = [...new Map(sorted.filter((x) => selected.includes(x.model.slug)).map((x) => [x.model.slug, { id: x.model.slug, name: x.model.display_name }])).values()];

  return (
    <>
      <PageHeader
        title="AI model directory"
        meta={<MetaLine items={[[all.length, "models"], [listings.length, "listings"], [providerCounts.length, "providers"], [families, "families"], month]} />}
        actions={
          <>
            <Link to="/models/new" className={buttonClass("primary")}>
              <Plus className="h-4 w-4" /> Add model
            </Link>
            <Link to="/configs" className={buttonClass("secondary")}>
              <FileCode2 className="h-4 w-4" /> Inference configs <ArrowUpRight className="h-3.5 w-3.5 text-stone-500" />
            </Link>
            <Link to="/datasets" className={buttonClass("secondary")}>
              <Plug className="h-4 w-4" /> Datasets <ArrowUpRight className="h-3.5 w-3.5 text-stone-500" />
            </Link>
            <Link to="/cost" className={buttonClass("secondary")}>
              <CircleDollarSign className="h-4 w-4" /> Cost calculator <ArrowUpRight className="h-3.5 w-3.5 text-stone-500" />
            </Link>
          </>
        }
      >
        <div className="mt-5 flex items-center gap-4">
          <Link to="/" className="text-sm font-medium text-brand-700 hover:underline">
            See the leaderboard →
          </Link>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            <Link2 className="h-3.5 w-3.5" /> {copied ? "Link copied" : "Share page"}
          </Button>
        </div>
      </PageHeader>

      <div className="mb-5">
        <Tabs<"directory" | "gpu">
          tabs={[
            { value: "directory", label: "Model directory", count: listings.length },
            { value: "gpu", label: "Run on your GPU" },
          ]}
          value={tab}
          onChange={(t) => setParams(t === "gpu" ? { tab: "gpu" } : {})}
        />
      </div>

      {tab === "gpu" ? (
        <SelfHostPanel />
      ) : (
      <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-5">
        <FilterPanel onReset={reset}>
          <FilterSection title="Served via">
            {providerCounts.length > 6 && (
              <SearchInput value={providerQ} onChange={setProviderQ} placeholder={`Search ${providerCounts.length} providers`} size="md" shortcut={false} />
            )}
            {providerCounts
              .filter(([, [name]]) => name.toLowerCase().includes(providerQ.toLowerCase()))
              .map(([id, [name, n]]) => (
                <CheckRow
                  key={id}
                  checked={providers.includes(id)}
                  onChange={() => setProviders((l) => toggleIn(l, id))}
                  label={name}
                  count={n}
                  icon={<ProviderLogo provider={id} size="sm" />}
                />
              ))}
          </FilterSection>
          <FilterSection title="Provider">
            {developerCounts.map(([p, n]) => (
              <CheckRow
                key={p}
                checked={developers.includes(p)}
                onChange={() => setDevelopers((l) => toggleIn(l, p))}
                label={developerName(p)}
                count={n}
                icon={<ModelLogo provider={p} size="sm" />}
              />
            ))}
          </FilterSection>
          <FilterSection title="Weights & license">
            {(
              [
                ["proprietary", "Proprietary"],
                ["open_weight", "Open weight"],
              ] as const
            ).map(([v, l]) => (
              <CheckRow
                key={v}
                checked={license.includes(v)}
                onChange={() => setLicense((l) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]))}
                label={l}
              />
            ))}
          </FilterSection>
          <FilterSection title="Mode">
            <Tabs<ModeFilter>
              full
              tabs={[
                { value: "all", label: "All" },
                { value: "reasoning", label: "Reasoning" },
                { value: "standard", label: "Standard" },
              ]}
              value={mode}
              onChange={setMode}
            />
          </FilterSection>
          <FilterSection title="Runs on">
            {(["api", "gpu"] as const).map((p) => (
              <CheckRow
                key={p}
                checked={pathways.includes(p)}
                onChange={() => setPathways((l) => toggleIn(l, p))}
                label={p === "api" ? "Provider API" : "Our GPUs (vLLM)"}
                count={listings.filter((l) => l.deployment?.pathway === p).length}
              />
            ))}
          </FilterSection>
        </FilterPanel>

        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <div className="flex flex-wrap gap-3 p-5 pb-4">
            <SearchInput className="min-w-[16rem] flex-1" value={q} onChange={setQ} placeholder="Search models, providers or families" />
            <ReloadButton size="lg" onReload={() => models.refetch()} busy={models.isFetching} />
            <SortSelect<Sort>
              value={sort}
              onChange={setSort}
              options={[
                { value: "price", label: "Price (low → high)" },
                { value: "context", label: "Context window" },
                { value: "name", label: "Name" },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 text-sm text-stone-600">
            <span>
              <span className="font-semibold text-stone-900">{filtered.length}</span> of{" "}
              <span className="font-semibold text-stone-900">{listings.length}</span> listings
            </span>
          </div>

          <TrashBulkBar kind="models" items={chosen} onClear={() => setSelected([])} className="mx-5 mb-3" />
          {models.isLoading ? (
            <Spinner />
          ) : models.error ? (
            <ErrorState error={models.error} />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-10">
                      <SelectAll ids={[...new Set(sorted.map((r) => r.model.slug))]} selected={selected} onChange={setSelected} />
                    </th>
                    <th className="rownum">#</th>
                    <th>ID</th>
                    <th>Model</th>
                    <th>Served via</th>
                    <th>Model ID</th>
                    <th>Context</th>
                    <th title="3:1 input:output blend, USD per 1M tokens">
                      <span className="inline-flex items-center gap-1">
                        Blended $ / 1M <Info className="h-3 w-3" />
                      </span>
                    </th>
                    <th>Model family</th>
                    <th>Configs</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(({ key, model: m, deployment: d, provider: p }, i) => {
                    const n = configCount[m.slug] ?? 0;
                    const to = d ? `/models/${m.slug}?via=${d.id}` : `/models/${m.slug}`;
                    return (
                      <tr key={key} className="cursor-pointer" onClick={() => navigate(to)}>
                        <td className="w-10" onClick={(e) => e.stopPropagation()}>
                          <RowCheck id={m.slug} selected={selected} onChange={setSelected} label={m.display_name} />
                        </td>
                        <td className="rownum">{i + 1}</td>
                        <td>
                          <IdCell id={d?.id ?? m.id} />
                        </td>
                        <td>
                          <ModelCell to={to} slug={m.slug} name={m.display_name} provider={m.provider} detail={m.model_type === "open_weight" ? "Open weight" : "Proprietary"} />
                        </td>
                        <td>
                          {p && d ? (
                            <div className="flex items-center gap-2.5">
                              <ProviderLogo provider={p.id} size="sm" />
                              <span className="text-sm font-medium text-stone-900">{p.name}</span>
                            </div>
                          ) : (
                            <Link to="/models/new" onClick={(e) => e.stopPropagation()} className="text-sm text-brand-700 hover:underline">
                              Connect a provider
                            </Link>
                          )}
                        </td>
                        <td className="text-sm text-stone-700">{d?.provider_model_id ?? "—"}</td>
                        <td>
                          <div className="tabular-nums">{fmtContext(m.context_window)}</div>
                          <div className="text-xs text-stone-500">{modeLabel(m.capabilities)}</div>
                        </td>
                        <td className="tabular-nums">{fmtUsd(blendedPrice(m))}</td>
                        <td>
                          <FamilyCell model={m} siblings={(byFamily.get(familyKey(m) ?? "") ?? []).filter((s) => s.id !== m.id)} />
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <Link to={`/configs?model=${m.slug}`} className="text-sm font-medium text-brand-700 hover:underline">
                            {n ? `${n} config${n === 1 ? "" : "s"}` : "Add config"}
                          </Link>
                        </td>
                        <StampCell iso={d?.created_at ?? m.created_at} />
                      </tr>
                    );
                  })}
                  {!sorted.length && (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-sm text-stone-500">
                        No models match these filters.{" "}
                        <button className="link" onClick={reset}>
                          Reset filters
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      )}
    </>
  );
}
