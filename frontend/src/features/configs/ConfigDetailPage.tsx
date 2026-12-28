import { Copy, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ModelLogo } from "@/components/ui/ModelLogo";
import { MetaLine, PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";
import { CodeEditor } from "@/components/ui/CodeEditor";
import { Select } from "@/components/ui/Select";
import { useInferenceConfig } from "@/hooks/queries";
import { fmtDateTime } from "@/lib/format";
import { DeleteButton, InTrashBanner } from "@/features/trash/TrashActions";

import { ConfigSummary } from "./ConfigSummary";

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
            {shown.model && (
              <ModelLogo
                provider={shown.model.provider}
                model={shown.model.slug}
                size="md"
              />
            )}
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

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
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
            <CardHeader title="Settings" />
            <div className="p-5">
              <ConfigSummary
                params={shown.params}
                options={shown.provider_options}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Details" />
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 p-5 text-sm">
              <dt className="text-stone-500">Source</dt>
              <dd className="text-stone-800">{shown.source}</dd>
              <dt className="text-stone-500">Checksum</dt>
              <dd
                className="truncate font-mono text-xs text-stone-800"
                title={shown.checksum}
              >
                {shown.checksum.slice(0, 16)}…
              </dd>
              <dt className="text-stone-500">Created</dt>
              <dd className="text-stone-800">
                {fmtDateTime(shown.created_at)}
              </dd>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
