import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { CodeEditor } from "@/components/ui/CodeEditor";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";
import { flash } from "@/components/ui/Flash";
import {
  useCreateConfig,
  useInferenceConfig,
  useModels,
  useValidateConfig,
} from "@/hooks/queries";
import { configsApi } from "@/lib/api/endpoints";

import { configCompletions, configTemplate } from "./template";

/** New config (/configs/new?model=) or a new version of one (/configs/:key/edit), validated as you type. */
export function ConfigEditorPage() {
  const { key } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const existing = useInferenceConfig(key ?? null);
  const models = useModels();
  const [yaml, setYaml] = useState<string | null>(null);
  const validate = useValidateConfig();
  const create = useCreateConfig();
  const { mutate: runValidate } = validate;
  const schema = useQuery({ queryKey: ["configs", "editor-schema"], queryFn: configsApi.editorSchema, staleTime: Infinity });
  const completions = useMemo(() => configCompletions(schema.data), [schema.data]);
  useCrumb(key, key ? `/configs/${encodeURIComponent(key)}` : undefined);

  useEffect(() => {
    if (yaml !== null) return;
    if (key && existing.data) setYaml(existing.data.latest.yaml_source);
    else if (!key && models.data && !schema.isLoading) {
      const slug = params.get("model");
      setYaml(
        configTemplate(
          models.data.find((m) => m.slug === slug) ?? models.data[0],
          schema.data,
        ),
      );
    }
  }, [key, existing.data, models.data, params, yaml, schema.data, schema.isLoading]);

  useEffect(() => {
    if (!yaml?.trim()) return;
    const t = setTimeout(() => runValidate(yaml), 400);
    return () => clearTimeout(t);
  }, [yaml, runValidate]);

  if (key ? existing.isLoading : models.isLoading) return <Spinner />;
  if (existing.error) return <ErrorState error={existing.error} />;

  const v = validate.data;
  const back = key ? `/configs/${encodeURIComponent(key)}` : "/configs";
  const save = () =>
    yaml &&
    create.mutate(yaml, {
      onSuccess: (cfg) => {
        const path = `/configs/${encodeURIComponent(cfg.config_key)}`;
        flash({
          title: cfg.version === 1 ? `Created config ${cfg.config_key}` : `Saved ${cfg.config_key} as v${cfg.version}`,
          path,
        });
        navigate(path);
      },
    });

  return (
    <>
      <PageHeader
        back={{ to: back, label: key ? "Back to config" : "Back to configs" }}
        title={key ? "New version" : "New config"}
        description={
          <>
            Name configs{" "}
            <code className="rounded bg-stone-100 px-1 font-mono">
              &lt;model-id&gt;--&lt;variant&gt;
            </code>
            . Saving identical content changes nothing; changed content becomes
            a new version, and older versions stay attached to past experiments.
          </>
        }
      />
      <Card>
        <CardHeader
          title="YAML"
          actions={
            v?.valid ? (
              <span className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone="green">Valid</Badge>
                <span className="font-mono">{v.config_key}</span>
                {v.current_version === null ? (
                  <Badge tone="brand">new config, v1</Badge>
                ) : v.changed ? (
                  <Badge tone="brand">becomes v{v.current_version + 1}</Badge>
                ) : (
                  <Badge>same as v{v.current_version}</Badge>
                )}
              </span>
            ) : validate.isPending ? (
              <span className="text-xs text-stone-500">Checking…</span>
            ) : null
          }
        />
        <div className="space-y-4 p-5">
          <CodeEditor value={yaml ?? ""} onChange={setYaml} height="30rem" completions={completions} />
          <p className="text-xs text-stone-500">
            Lines starting with <code className="font-mono">#</code> are off. Remove the <code className="font-mono">#</code> to use a
            setting. Press <span className="kbd">Ctrl Space</span> for suggestions.
          </p>
          {v && !v.valid && (
            <ul className="space-y-1 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {v.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {create.error && <ErrorState error={create.error} />}
          <div className="flex justify-end gap-2">
            <Link className={buttonClass("secondary", "md")} to={back}>
              Cancel
            </Link>
            <Button
              onClick={save}
              loading={create.isPending}
              disabled={!v?.valid || v.changed === false}
            >
              Save
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}
