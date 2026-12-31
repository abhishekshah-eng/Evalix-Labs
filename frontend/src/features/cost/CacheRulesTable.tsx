import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";

import { CatalogLogo } from "@/components/ui/CatalogLogo";
import { SearchInput } from "@/components/ui/SearchInput";
import { catalogApi } from "@/lib/api/endpoints";
import { labLogo } from "@/lib/catalogLogos";

import { CACHE_RULES, CHECKED, type Support } from "./cacheRules";
import { fmtTokens } from "./shared";

function SupportTd({ s }: { s: Support }) {
  return (
    <td className={s ? "text-sm text-stone-900" : "text-sm text-stone-500"}>
      {s === false
        ? "No"
        : s === null
          ? "Not documented"
          : s.min === null
            ? "Yes, no published minimum"
            : `From ${fmtTokens(s.min)} tokens`}
    </td>
  );
}

/** The caching table behind the calculator's banners, laid out like the model catalogue. */
export function CacheRulesTable() {
  const [q, setQ] = useState("");
  const providers = useQuery({
    queryKey: ["catalog-providers"],
    queryFn: catalogApi.providers,
    staleTime: 3_600_000,
  });
  const byId = useMemo(
    () => new Map((providers.data ?? []).map((p) => [p.id, p])),
    [providers.data],
  );
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? CACHE_RULES.filter((r) =>
          `${r.models} ${r.lab}`.toLowerCase().includes(t),
        )
      : CACHE_RULES;
  }, [q]);

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-white">
      <div className="flex flex-wrap items-center gap-3 p-5 pb-4">
        <SearchInput
          className="min-w-[16rem] flex-1"
          value={q}
          onChange={setQ}
          placeholder="Search models or labs"
        />
      </div>
      <div className="px-5 pb-3 text-sm text-stone-600">
        <span className="font-semibold text-stone-900">{rows.length}</span> rows
        · each lab's own API, checked {CHECKED}. Implicit caching is automatic;
        explicit caching caches only what the request marks.
      </div>
      {rows.length === 0 ? (
        <p className="border-t border-line px-5 py-10 text-center text-sm text-stone-500">
          No rows match this search.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Models</th>
                <th>Lab</th>
                <th>Implicit caching</th>
                <th>Explicit caching</th>
                <th>Docs</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const p = byId.get(r.labId);
                return (
                  <tr key={r.models}>
                    <td className="min-w-[10rem] whitespace-normal text-sm font-medium text-stone-900">
                      {r.models}
                    </td>
                    <td>
                      <span className="flex items-center gap-2 whitespace-nowrap text-sm text-stone-800">
                        <CatalogLogo
                          provider={r.labId}
                          name={r.lab}
                          hasLogo={!!p?.has_logo}
                          mono={!!p?.logo_mono}
                          color={labLogo(r.labId)}
                          size="xs"
                        />
                        {r.lab}
                      </span>
                    </td>
                    <SupportTd s={r.implicit} />
                    <SupportTd s={r.explicit} />
                    <td>
                      <a
                        href={r.docs}
                        target="_blank"
                        rel="noreferrer"
                        className="link inline-flex items-center gap-1 whitespace-nowrap text-sm"
                      >
                        Docs <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </td>
                    <td className="min-w-[18rem] whitespace-normal text-xs leading-relaxed text-stone-600">
                      {r.note}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
