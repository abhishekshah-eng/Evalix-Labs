import { Copy, Pencil, Plus, Settings2 } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";
import { CodeEditor } from "@/components/ui/CodeEditor";
import { IdCell } from "@/components/ui/IdCell";
import { Select } from "@/components/ui/Select";
import { useInferenceConfig } from "@/hooks/queries";
import { fmtDateTime, fmtStamp } from "@/lib/format";
import { DeleteButton, InTrashBanner } from "@/features/trash/TrashActions";


export function ConfigDetailPage() {
  const { key = "" } = useParams();
  const { data, isLoading, error } = useInferenceConfig(key);
  const [params] = useSearchParams();
  const [version, setVersion] = useState<number | null>(Number(params.get("v")) || null);
  useCrumb(key);

  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} />;
  const shown =
    data!.versions.find((v) => v.version === version) ?? data!.latest;
  const latest = shown.version === data!.latest.version;

  return (
    <>
      <InTrashBanner kind="configs" id={key} deletedAt={data!.latest.deleted_at} />
      <PageHeader
        back={{ to: "/configs", label: "Back to configs" }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#c7c4f2] bg-[#eeedfb] text-[#3b3689] dark:border-[#4b4796] dark:bg-[#24224a] dark:text-[#b4b0ff]">
              <Settings2 className="h-5 w-5" strokeWidth={2.25} />
            </span>
            {shown.name}
            <Badge tone="brand">v{shown.version}</Badge>
            {latest && <Badge tone="green">latest</Badge>}
          </span>
        }
        meta={
          <MetaLine
            items={[
              key,
              shown.model && (
                <Link
                  key="m"
                  className="link"
                  to={`/models/${shown.model.slug}`}
                >
                  {shown.model.display_name}
                </Link>
              ),
              `${data!.versions.length} version${data!.versions.length === 1 ? "" : "s"}`,
            ]}
          />
        }
        description={shown.description || undefined}
        actions={
          <>
            <DeleteButton kind="configs" id={key} name={shown.name} back="/configs" />
            <Link
              className={buttonClass("secondary", "md")}
              to={`/configs/new?from=${encodeURIComponent(key)}&v=${shown.version}`}
              title="A separate config, starting from a copy of this one"
            >
              <Copy className="h-4 w-4" /> Duplicate
            </Link>
            <Link
              className={buttonClass("secondary", "md")}
              to={`/configs/${encodeURIComponent(key)}/edit?v=${shown.version}`}
              title="Update this version, or save your changes as a new version"
            >
              <Pencil className="h-4 w-4" /> Edit
            </Link>
            <Link
              className={buttonClass("primary", "md")}
              to={`/configs/${encodeURIComponent(key)}/edit?v=${shown.version}&as=new`}
              title="A copy of this version that saves as the next version"
            >
              <Plus className="h-4 w-4" /> New version
            </Link>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader
            title="YAML"
            actions={
              <label className="flex items-center gap-2 text-xs text-stone-600">
                Version
                <Select
                  size="sm"
                  className="w-72"
                  value={shown.version}
                  onChange={(e) => setVersion(Number(e.target.value))}
                >
                  {data!.versions.map((v) => (
                    <option key={v.id} value={v.version}>
                      v{v.version} · {fmtDateTime(v.created_at)}
                      {v.experiments ? ` · used by ${v.experiments}` : ""}
                    </option>
                  ))}
                </Select>
              </label>
            }
          />
          <div className="p-5">
            <CodeEditor value={shown.yaml_source || "# (no source)"} readOnly />
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <dl className="space-y-3 p-5 text-sm">
              <div>
                <dt className="text-xs text-stone-500">ID</dt>
                <dd>
                  <IdCell id={data!.latest.config_uid ?? shown.id} className="text-xs" />
                </dd>
              </div>
              {shown.id !== (data!.latest.config_uid ?? shown.id) && (
                <div>
                  <dt className="text-xs text-stone-500">Version {shown.version} ID</dt>
                  <dd>
                    <IdCell id={shown.id} className="text-xs" />
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-stone-500">Source</dt>
                <dd className="text-stone-800">
                  {shown.source.startsWith("repo:") ? `configs/inference/${shown.source.slice(5)}` : "Created in the app"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-stone-500">Used by</dt>
                <dd className="text-stone-800">
                  {shown.experiments
                    ? `${shown.experiments} experiment${shown.experiments === 1 ? "" : "s"} (frozen)`
                    : "No experiments yet"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-stone-500">Version created</dt>
                <dd className="text-stone-800">{fmtStamp(shown.created_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-stone-500">Checksum</dt>
                <dd className="break-all text-xs text-stone-600">{shown.checksum}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
