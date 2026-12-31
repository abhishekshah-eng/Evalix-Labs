import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Lock, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { useCrumb } from "@/components/layout/crumbs";
import { confirm } from "@/components/ui/Confirm";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { CodeEditor } from "@/components/ui/CodeEditor";
import { flash } from "@/components/ui/Flash";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";
import {
  useCreateConfig,
  useInferenceConfig,
  useModels,
  useValidateConfig,
} from "@/hooks/queries";
import { configsApi } from "@/lib/api/endpoints";
import type { InferenceConfig } from "@/lib/api/types";

import { modelOf, SamplePanel } from "./SamplePanel";
import { configCompletions, configTemplate } from "./template";

/** The copy's YAML: a free `<key>-copy` id and "[Copy]" after the name. */
function duplicateYaml(
  source: string,
  key: string,
  taken: Set<string>,
): string {
  let id = `${key}-copy`;
  for (let n = 2; taken.has(id); n++) id = `${key}-copy-${n}`;
  return source
    .replace(/^id:.*$/m, `id: ${id}`)
    .replace(
      /^name:\s*(.*?)\s*$/m,
      (_, name: string) => `name: ${name.replace(/^["']|["']$/g, "")} [Copy]`,
    );
}

/**
 * One editor for every way of writing a config:
 * /configs/new?model=        a new config from the model's template
 * /configs/new?from=key&v=   a duplicate, saved as a separate config
 * /configs/:key/edit?v=      change a version: update it in place (while unused) or save as a new version
 * /configs/:key/edit?v=&as=new  a copy of a version that saves as the next version
 */
export function ConfigEditorPage() {
  const { key } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const from = key ? null : params.get("from");
  const existing = useInferenceConfig(key ?? from ?? null);
  const allConfigs = useQuery({
    queryKey: ["inference-configs", {}],
    queryFn: () => configsApi.list(),
    enabled: !!from,
  });
  const models = useModels();
  const [yaml, setYaml] = useState<string | null>(null);
  // The text last put in the editor by the page (template, copy, sample or file), to spot edits.
  const loaded = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileNote, setFileNote] = useState<string | null>(null);
  const replaceYaml = async (text: string) => {
    const edited =
      yaml !== null && yaml.trim() !== "" && yaml !== loaded.current;
    if (
      edited &&
      !(await confirm({
        title: "Replace the editor's contents?",
        message: "Your changes in the editor will be lost.",
        confirmLabel: "Replace",
        danger: true,
      }))
    )
      return false;
    loaded.current = text;
    setYaml(text);
    return true;
  };
  const uploadFile = async (file: File) => {
    if (file.size > 256 * 1024) {
      setFileNote(
        `${file.name} is over 256 KB; a config is a few lines of YAML.`,
      );
      return;
    }
    if (await replaceYaml(await file.text()))
      setFileNote(`Loaded ${file.name}.`);
  };
  const validate = useValidateConfig();
  const create = useCreateConfig();
  const update = useMutation({
    mutationFn: (a: { version: number; yaml: string }) =>
      configsApi.editVersion(key!, a.version, a.yaml),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["inference-configs"] }),
  });
  const { mutate: runValidate } = validate;
  const schema = useQuery({
    queryKey: ["configs", "editor-schema"],
    queryFn: configsApi.editorSchema,
    staleTime: Infinity,
  });
  const completions = useMemo(
    () => configCompletions(schema.data),
    [schema.data],
  );
  useCrumb(
    existing.data?.latest.name ?? key,
    key ? `/configs/${encodeURIComponent(key)}` : undefined,
  );

  const versions = existing.data?.versions ?? [];
  const latest = existing.data?.latest;
  const wanted = Number(params.get("v")) || latest?.version;
  const base: InferenceConfig | undefined =
    versions.find((x) => x.version === wanted) ?? latest;
  const asNew = !!key && params.get("as") === "new";
  const nextVersion = (latest?.version ?? 0) + 1;

  useEffect(() => {
    if (yaml === null) return;
    if (loaded.current === null) loaded.current = yaml;
  }, [yaml]);

  useEffect(() => {
    if (yaml !== null) return;
    if (key && base) setYaml(base.yaml_source);
    else if (from && base && allConfigs.data)
      setYaml(
        duplicateYaml(
          base.yaml_source,
          from,
          new Set(allConfigs.data.map((c) => c.config_key)),
        ),
      );
    else if (!key && !from && models.data && !schema.isLoading) {
      const slug = params.get("model");
      setYaml(
        configTemplate(
          models.data.find((m) => m.slug === slug) ?? models.data[0],
          schema.data,
        ),
      );
    }
  }, [
    key,
    from,
    base,
    allConfigs.data,
    models.data,
    params,
    yaml,
    schema.data,
    schema.isLoading,
  ]);

  useEffect(() => {
    if (!yaml?.trim()) return;
    const t = setTimeout(() => runValidate(yaml), 400);
    return () => clearTimeout(t);
  }, [yaml, runValidate]);

  if (key || from ? existing.isLoading : models.isLoading) return <Spinner />;
  if (existing.error) return <ErrorState error={existing.error} />;

  const v = validate.data;
  const dirty = !!base && yaml !== base.yaml_source;
  const used = base?.experiments ?? 0;
  const fromRepo = base?.source.startsWith("repo:");
  const editing = !!key && !asNew;
  const pageFor = (k: string) => `/configs/${encodeURIComponent(k)}`;
  const back = key ? pageFor(key) : from ? pageFor(from) : "/configs";

  const saveNew = () =>
    yaml &&
    create.mutate(yaml, {
      onSuccess: (cfg) => {
        const unchanged =
          key === cfg.config_key && cfg.version <= (latest?.version ?? 0);
        flash(
          unchanged
            ? {
                tone: "info",
                title: `Nothing new: these settings are already v${cfg.version}`,
                path: pageFor(cfg.config_key),
              }
            : {
                title:
                  cfg.version === 1
                    ? `Created ${cfg.name}`
                    : `Saved ${cfg.name} as v${cfg.version}`,
                path: pageFor(cfg.config_key),
              },
        );
        navigate(pageFor(cfg.config_key));
      },
    });

  const updateInPlace = () =>
    yaml &&
    base &&
    update.mutate(
      { version: base.version, yaml },
      {
        onSuccess: (cfg) => {
          flash({
            title: `Updated ${cfg.name} v${cfg.version}`,
            path: pageFor(cfg.config_key),
          });
          navigate(pageFor(cfg.config_key));
        },
      },
    );

  const name = base?.name ?? "";
  const title = asNew
    ? `${name} [v${nextVersion}]`
    : editing
      ? `${name} [v${base?.version}]`
      : from
        ? `${name} [Copy]`
        : "New config";
  const description = asNew
    ? `A copy of v${base?.version}. Change what you need; saving adds it as v${nextVersion}, and earlier versions stay as they are.`
    : editing
      ? "Update this version in place, or keep it as it is and save your changes as a new version."
      : from
        ? "A separate config with its own id and versions, starting from a copy."
        : undefined;
  const lock = editing
    ? used > 0
      ? `v${base?.version} was used by ${used} experiment${used === 1 ? "" : "s"}, so it is frozen. Save your edits as a new version.`
      : fromRepo
        ? `v${base?.version} comes from configs/inference/${base?.source.slice(5)}. Edit that file, or save as a new version here.`
        : null
    : null;
  const canSave = !!v?.valid && (!key || dirty || asNew);
  const error = create.error ?? update.error;

  return (
    <>
      <PageHeader
        back={{
          to: back,
          label: key || from ? "Back to config" : "Back to configs",
        }}
        title={title}
        description={
          description ?? (
            <>
              Name configs{" "}
              <code className="rounded bg-stone-100 px-1 font-mono">
                &lt;model-id&gt;--&lt;variant&gt;
              </code>
              . Each save of changed settings becomes a new version; past
              experiments keep the version they ran.
            </>
          )
        }
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_30rem]">
        <Card>
          <CardHeader
            title="YAML"
            actions={
              <div className="flex flex-wrap items-center gap-3">
                {v?.valid ? (
                  <span className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone="green">Valid</Badge>
                    <span className="font-mono">{v.config_key}</span>
                  </span>
                ) : validate.isPending ? (
                  <span className="text-xs text-stone-500">Checking…</span>
                ) : null}
                <input
                  ref={fileInput}
                  type="file"
                  accept=".yaml,.yml,text/yaml,application/x-yaml"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void uploadFile(f);
                  }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" /> Upload .yaml
                </Button>
              </div>
            }
          />
          <div className="space-y-4 p-5">
            <CodeEditor
              value={yaml ?? ""}
              onChange={setYaml}
              height="30rem"
              completions={completions}
            />
            {fileNote && <p className="text-sm text-emerald-700">{fileNote}</p>}
            <p className="text-xs text-stone-500">
              Lines starting with <code className="font-mono">#</code> are off.
              Remove the <code className="font-mono">#</code> to use a setting.
              Press <span className="kbd">Ctrl Space</span> for suggestions.
            </p>
            {!!v?.warnings?.length && (
              <div className="flex gap-2.5 rounded-lg border-2 border-[#8b5cf6] bg-[#f5f3ff] p-3 text-sm text-[#4c1d95] dark:border-[#8b5cf6] dark:bg-[#1c1530] dark:text-[#ddd6fe]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#7c3aed] dark:text-[#a78bfa]" />
                <ul className="space-y-1">
                  {v.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {v && !v.valid && (
              <ul className="space-y-1 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {v.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
            {error && <ErrorState error={error} />}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 text-sm text-stone-600">
                {lock ? (
                  <span className="flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 shrink-0" /> {lock}
                  </span>
                ) : editing && !dirty ? (
                  "No changes yet."
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Link className={buttonClass("secondary", "md")} to={back}>
                  Cancel
                </Link>
                {editing && (
                  <Button
                    variant="secondary"
                    onClick={updateInPlace}
                    loading={update.isPending}
                    disabled={!canSave || !!lock}
                  >
                    Update v{base?.version}
                  </Button>
                )}
                <Button
                  onClick={saveNew}
                  loading={create.isPending}
                  disabled={!canSave}
                >
                  {asNew
                    ? `Save as v${nextVersion}`
                    : editing
                      ? "Save as new version"
                      : "Save"}
                </Button>
              </div>
            </div>
          </div>
        </Card>
        <div className="xl:sticky xl:top-6">
          <SamplePanel
            model={modelOf(yaml ?? "")}
            onUse={async (text) => {
              if (await replaceYaml(text)) setFileNote(null);
            }}
          />
        </div>
      </div>
    </>
  );
}
