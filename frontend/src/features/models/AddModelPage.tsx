import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowUpRight, Check, Eye, EyeOff, KeyRound, Lock, PlugZap, RefreshCw } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, inputClass } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { ProviderLogo } from "@/components/ui/ProviderLogo";
import { ErrorState, Spinner } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { flash } from "@/components/ui/Flash";
import { Combobox } from "@/components/ui/Combobox";
import { Select } from "@/components/ui/Select";
import { queryKeys, useProviders } from "@/hooks/queries";
import { ApiError } from "@/lib/api/client";
import { catalogApi, registryApi } from "@/lib/api/endpoints";
import type {
  ConfigKind,
  ConnectionTest,
  ProviderConnection,
  ProviderField,
  ProviderInfo,
  ProviderModel,
} from "@/lib/api/types";
import { fmtContext, humanize } from "@/lib/format";

type KeyMode = "paste" | "env";

interface Form {
  api_key: string;
  credential_env: string;
  model_id: string;
  endpoint_url: string;
  api_version: string;
  organization: string;
  client_id: string;
  client_secret: string;
  refresh_token: string;
  project_id: string;
  location: string;
  access_key_id: string;
  secret_access_key: string;
  session_token: string;
  engine: string;
  gpu: string;
  gpu_count: string;
  quantization: string;
  gpu_hour_cost: string;
  display_name: string;
  family: string;
  description: string;
  context_window: string;
  input_price: string;
  output_price: string;
}

const EMPTY: Form = {
  api_key: "",
  credential_env: "",
  model_id: "",
  endpoint_url: "",
  api_version: "",
  organization: "",
  client_id: "",
  client_secret: "",
  refresh_token: "",
  project_id: "",
  location: "",
  access_key_id: "",
  secret_access_key: "",
  session_token: "",
  engine: "",
  gpu: "",
  gpu_count: "",
  quantization: "",
  gpu_hour_cost: "",
  display_name: "",
  family: "",
  description: "",
  context_window: "",
  input_price: "",
  output_price: "",
};

// Add model provider → its provider in the model catalogue, for prices and context
const CATALOG_PROVIDER: Record<string, string> = {
  vertex_ai: "google-vertex",
  bedrock: "amazon-bedrock",
  gemini: "google",
  openai: "openai",
  anthropic: "anthropic",
  azure_openai: "azure",
  deepseek: "deepseek",
  zai: "zai",
  tencent: "tencent-tokenhub",
  minimax: "minimax",
  moonshot: "moonshotai",
  nvidia: "nvidia",
  alibaba: "alibaba",
};

/** Fields that together are the provider's secret (entered on the form or read from one env var). */
const KIND_LABEL: Record<ConfigKind, string> = {
  chat: "Chat (text)",
  transcription: "Speech to text",
  speech: "Text to speech",
  image: "Image generation",
  video: "Video generation",
  embedding: "Embeddings",
  rerank: "Rerank",
};

const SECRET_FIELDS = new Set([
  "api_key",
  "client_id",
  "client_secret",
  "refresh_token",
  "access_key_id",
  "secret_access_key",
  "session_token",
]);

const ENV_DEFAULT: Record<string, string> = {
  gemini: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  azure_openai: "AZURE_OPENAI_API_KEY",
  vertex_ai: "VERTEX_AI_CREDENTIALS",
  bedrock: "AWS_BEDROCK_CREDENTIALS",
  openrouter: "OPENROUTER_API_KEY",
  // the names models.dev lists for each provider
  deepseek: "DEEPSEEK_API_KEY",
  zai: "ZHIPU_API_KEY",
  tencent: "TENCENT_TOKENHUB_API_KEY",
  minimax: "MINIMAX_API_KEY",
  moonshot: "MOONSHOT_API_KEY",
  nvidia: "NVIDIA_API_KEY",
  alibaba: "DASHSCOPE_API_KEY",
};

const num = (v: string) => (v.trim() === "" ? null : Number(v));
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

export function AddModelPage() {
  const providers = useProviders();
  const [params, setParams] = useSearchParams();
  const selected = providers.data?.find((p) => p.id === params.get("provider"));

  if (providers.isLoading) return <Spinner />;
  if (providers.error) return <ErrorState error={providers.error} />;

  return (
    <>
      <PageHeader
        back={{ to: "/models", label: "Back to models" }}
        title="Add a model"
        meta="Connect a provider, test the connection, then save the model for benchmarks."
      />

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-500">1 · Choose a provider</h2>
        <ProviderPicker
          providers={providers.data!}
          selected={selected?.id}
          onSelect={(id) => setParams({ provider: id }, { replace: true })}
          onReload={() => providers.refetch()}
          reloading={providers.isFetching}
        />
      </section>

      {selected ? (
        <ConfigureForm key={selected.id} provider={selected} initialModel={params.get("model") ?? ""} />
      ) : (
        <p className="mt-8 text-sm text-stone-500">Pick a provider to see the fields it needs.</p>
      )}
    </>
  );
}

const PER_PAGE = 9;

/** Provider cards, nine to a page, with a search box; opens on the page of the selected card. */
function ProviderPicker({
  providers,
  selected,
  onSelect,
  onReload,
  reloading,
}: {
  providers: ProviderInfo[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  onReload: () => unknown;
  reloading: boolean;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = providers.filter((p) => !needle || `${p.name} ${p.id} ${p.description}`.toLowerCase().includes(needle));
  const at = shown.findIndex((p) => p.id === selected);
  const [offset, setOffset] = useState(at > 0 ? Math.floor(at / PER_PAGE) * PER_PAGE : 0);
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <SearchInput
          className="flex-1"
          value={q}
          onChange={(v) => {
            setQ(v);
            setOffset(0);
          }}
          placeholder={`Search ${providers.length} providers`}
          size="md"
          shortcut={false}
        />
        <ReloadButton onReload={onReload} busy={reloading} />
      </div>
      {shown.length === 0 ? (
        <p className="rounded-lg border border-line bg-white px-5 py-8 text-center text-sm text-stone-500">No providers match “{q}”.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.slice(offset, offset + PER_PAGE).map((p) => {
            const active = p.id === selected;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelect(p.id)}
                className={clsx(
                  "group flex flex-col rounded-lg border bg-white p-5 text-left transition-colors",
                  active ? "border-brand-600 ring-2 ring-brand-500/20" : "border-line hover:border-stone-400",
                )}
              >
                <div className="flex items-start justify-between">
                  <ProviderLogo provider={p.id} size="lg" />
                  {active && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <div className="mt-4 text-[15px] font-semibold text-stone-900">{p.name}</div>
                <p className="mt-1 text-xs leading-relaxed text-stone-500">{p.description}</p>
                <span className="mt-4 text-xs font-medium text-brand-700 group-hover:underline">
                  {active ? "Selected" : "Connect →"}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-3 overflow-hidden rounded-lg border border-line bg-white empty:hidden">
        <Pagination total={shown.length} limit={PER_PAGE} offset={offset} onChange={setOffset} />
      </div>
    </>
  );
}

function ConfigureForm({ provider, initialModel }: { provider: ProviderInfo; initialModel: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const defaults = Object.fromEntries(provider.fields.filter((f) => f.default).map((f) => [f.key, f.default!]));
  const [form, setForm] = useState<Form>({
    ...EMPTY,
    ...defaults,
    ...(initialModel ? { model_id: initialModel } : {}),
    credential_env: ENV_DEFAULT[provider.id] ?? "",
  });
  const [keyMode, setKeyMode] = useState<KeyMode>("paste");
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<ProviderModel[] | null>(null);
  // why the provider's own list couldn't be loaded, when the known list is shown instead
  const [listFailure, setListFailure] = useState<string | null>(null);
  const [test, setTest] = useState<{ result: ConnectionTest; signature: string } | null>(null);
  const [touchedName, setTouchedName] = useState(false);
  const [kind, setKind] = useState<ConfigKind>("chat");
  const kinds = provider.kinds ?? ["chat"];

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const vertex = provider.id === "vertex_ai";
  const aws = provider.id === "bedrock";
  // the secret is several fields (OAuth values, or an AWS key pair) rather than one key
  const multi = vertex || aws;
  const hosted = provider.id === "self_hosted";
  const keyOptional = provider.fields.some((f) => f.key === "api_key" && !f.required);
  const typed = keyMode === "paste";
  const connection: ProviderConnection = {
    provider: provider.id,
    kind,
    api_key: typed && !multi ? form.api_key.trim() || null : null,
    credential_env: !typed ? form.credential_env.trim() || null : null,
    model_id: form.model_id.trim(),
    endpoint_url: form.endpoint_url.trim() || null,
    api_version: form.api_version.trim() || null,
    organization: form.organization.trim() || null,
    // a region picker (labs with international and China endpoints)
    ...(provider.fields.some((f) => f.key === "location") ? { location: form.location.trim() || null } : {}),
    ...(vertex
      ? {
          client_id: typed ? form.client_id.trim() || null : null,
          client_secret: typed ? form.client_secret.trim() || null : null,
          refresh_token: typed ? form.refresh_token.trim() || null : null,
          project_id: form.project_id.trim() || null,
          location: form.location.trim() || null,
        }
      : {}),
    ...(aws
      ? {
          access_key_id: typed ? form.access_key_id.trim() || null : null,
          secret_access_key: typed ? form.secret_access_key.trim() || null : null,
          session_token: typed ? form.session_token.trim() || null : null,
          location: form.location.trim() || null,
        }
      : {}),
    ...(hosted
      ? {
          engine: form.engine.trim() || null,
          gpu: form.gpu.trim() || null,
          gpu_count: num(form.gpu_count),
          quantization: form.quantization.trim() || null,
          gpu_hour_cost: num(form.gpu_hour_cost),
        }
      : {}),
  };
  // hardware details don't change how we connect, so editing them doesn't invalidate a test
  const { engine: _e, gpu: _g, gpu_count: _c, quantization: _q, gpu_hour_cost: _h, ...reach } = connection;
  const signature = JSON.stringify(reach);
  const secretFields = provider.fields.filter((f) => SECRET_FIELDS.has(f.key));
  const hasKey =
    keyOptional ||
    (typed ? secretFields.every((f) => !f.required || form[f.key].trim()) : !!connection.credential_env);
  const tested = test?.signature === signature ? test.result : null;

  const listModels = useMutation({
    mutationFn: async () => {
      try {
        return { list: await registryApi.providerModels({ ...connection, model_id: "" }), failed: null };
      } catch (e) {
        const known = await registryApi.providerDirectory(provider.id).catch(() => []);
        if (!known.length) throw e;
        return { list: known, failed: errorText(e) };
      }
    },
    onSuccess: ({ list, failed }) => {
      setModels(list);
      setListFailure(failed);
    },
  });
  const testConn = useMutation({
    mutationFn: () => registryApi.testConnection(connection),
    onSuccess: (result) => {
      setTest({ result, signature });
      // fill in the engine the server reported, if the user left it blank
      if (hosted && !form.engine && result.server?.engine) set("engine", result.server.engine);
    },
  });
  const save = useMutation({
    mutationFn: () =>
      registryApi.createIntegration({
        ...connection,
        display_name: form.display_name.trim(),
        family: form.family.trim() || null,
        description: form.description.trim(),
        context_window: num(form.context_window),
        input_price_per_mtok: num(form.input_price),
        output_price_per_mtok: num(form.output_price),
      }),
    onError: (e) => {
      const duplicate = e instanceof ApiError && e.status === 409;
      flash({ tone: "error", title: duplicate ? "Model already exists" : "Couldn't add the model", body: errorText(e) });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: queryKeys.models });
      flash({ title: `Added ${m.display_name}`, body: "Next: create a config for it, then run a benchmark.", path: `/models/${m.slug}` });
      navigate(`/models/${m.slug}`);
    },
  });

  // picking a model fills the name, context window and prices (until the user edits the name);
  // what the list leaves out comes from the model catalogue
  const picked = models?.find((m) => m.id === form.model_id);
  const catalogProvider = CATALOG_PROVIDER[provider.id];
  const known = useQuery({
    queryKey: ["catalog-lookup", catalogProvider, form.model_id],
    queryFn: () => catalogApi.lookup(catalogProvider!, form.model_id.trim()),
    enabled: !!catalogProvider && form.model_id.trim().length > 0,
    staleTime: 5 * 60_000,
  });
  const info = known.data;
  const context = picked?.context_window ?? info?.context_window;
  const inPrice = picked?.input_price ?? info?.prices.input;
  const outPrice = picked?.output_price ?? info?.prices.output;
  useEffect(() => {
    if (!touchedName) set("display_name", picked?.label ?? info?.name ?? form.model_id);
    if (context) set("context_window", String(context));
    set("input_price", inPrice == null ? "" : String(inPrice));
    set("output_price", outPrice == null ? "" : String(outPrice));
  }, [form.model_id, picked?.id, info?.model_id]);

  const sortedModels = useMemo(() => models ?? [], [models]);
  const missing = provider.fields.filter((f) => f.required && !SECRET_FIELDS.has(f.key) && !form[f.key].trim());
  const canTest = hasKey && missing.length === 0;
  // listing needs everything but the model itself (e.g. a self-hosted server's URL)
  const canList = hasKey && missing.every((f) => f.key === "model_id");
  const canSave = canTest && form.display_name.trim().length > 0;
  const keyNoun = vertex
    ? "the client ID, client secret and refresh token"
    : aws
      ? "the access key ID and secret access key"
      : "an API key";
  const modelLabel = provider.id === "azure_openai" ? "Deployment name" : "Identifier (model ID)";

  const fieldInput = (f: ProviderField): ReactNode => {
    if (SECRET_FIELDS.has(f.key)) return f === secretFields[0] ? <div key="credentials">{renderKey()}</div> : null;
    if (f.group) {
      const members = provider.fields.filter((g) => g.group === f.group);
      if (members[0] !== f) return null;
      return (
        <fieldset key={`group-${f.group}`} className="border-t border-line pt-4">
          <legend className="pr-2 text-xs font-semibold uppercase tracking-wide text-stone-500">{f.group}</legend>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">{members.map(plainInput)}</div>
        </fieldset>
      );
    }
    if (f.key === "model_id" && provider.lists_models) {
      return (
        <Field
          key={f.key}
          label={modelLabel}
          hint={
            models
              ? `${models.length} ${models.length === 1 ? "model" : "models"} available. Pick one or type the full model ID.`
              : hosted
                ? `The model the server serves, e.g. ${f.placeholder}. Load the list from the server or type it.`
                : `The provider's full model ID, e.g. ${f.placeholder}. Load the list or type it.`
          }
        >
          <div className="flex gap-2">
            <Combobox
              className="w-full font-mono"
              placeholder={f.placeholder}
              options={sortedModels.map((m) => ({
                value: m.id,
                label: m.id,
                hint: `${m.label}${m.context_window ? ` · ${fmtContext(m.context_window)}` : ""}`,
              }))}
              value={form.model_id}
              onValueChange={(v) => set("model_id", v)}
              searchable
            />
            <Button
              type="button"
              variant="secondary"
              disabled={!canList}
              loading={listModels.isPending}
              className="shrink-0 whitespace-nowrap"
              onClick={() => listModels.mutate()}
              title={canList ? "List the models you can use" : hasKey ? "Fill in the fields above first" : `Enter ${keyNoun} first`}
            >
              <RefreshCw className="h-4 w-4" /> {models ? "Reload" : "Load models"}
            </Button>
          </div>
          {listModels.error && <p className="mt-1.5 text-xs text-rose-700">{errorText(listModels.error)}</p>}
          {listFailure && (
            <p className="mt-1.5 text-xs text-amber-700">
              Couldn't load the list from {provider.name} ({listFailure}). Showing all {models?.length} known
              models instead; which ones work depends on your account and region.
            </p>
          )}
          {models?.some((m) => m.source === "checked") && (
            <p className="mt-1.5 text-xs text-amber-700">
              Google's model list is closed to this account (it needs the Service Usage Consumer role on the
              project), so these are known Gemini models we checked your project can call.
              {models.some((m) => m.global_only) && " Models marked “global region only” need the region set to global."}
            </p>
          )}
        </Field>
      );
    }
    return plainInput(f);
  };

  function plainInput(f: ProviderField) {
    const grouped = !!f.group;
    return (
      <Field
        key={f.key}
        label={f.key === "model_id" ? modelLabel : `${f.label}${f.required || grouped ? "" : " (optional)"}`}
        hint={f.help || undefined}
      >
        {f.kind === "choice" ? (
          <Select className={clsx(inputClass, "w-full")} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)}>
            <option value="">{f.placeholder || "—"}</option>
            {f.options.map((o) => (
              <option key={o} value={o}>
                {f.key === "location" ? humanize(o) : o}
              </option>
            ))}
          </Select>
        ) : (
          <input
            className={clsx(inputClass, "w-full", f.key !== "organization" && !grouped && "font-mono", f.kind === "number" && "tabular-nums")}
            type={f.kind === "url" ? "url" : "text"}
            inputMode={f.kind === "number" ? "decimal" : undefined}
            placeholder={f.placeholder}
            value={form[f.key]}
            onChange={(e) => set(f.key, f.kind === "number" ? e.target.value.replace(/[^0-9.]/g, "") : e.target.value)}
          />
        )}
      </Field>
    );
  }

  function renderKey() {
    return (
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-sm font-medium text-stone-800">
            {vertex ? "OAuth credentials" : aws ? "AWS access key" : "API key"}
            {keyOptional && <span className="font-normal text-stone-500"> (optional)</span>}
          </span>
          <Tabs
            tabs={[
              { value: "paste", label: multi ? "Enter credentials" : "Paste key" },
              { value: "env", label: "Environment variable" },
            ]}
            value={keyMode}
            onChange={setKeyMode}
          />
        </div>
        {keyMode === "paste" && multi ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {secretFields.map((f) => (
              <label key={f.key} className="block">
                <span className="mb-1 block text-xs font-medium text-stone-600">
                  {f.label}
                  {!f.required && <span className="font-normal text-stone-500"> (optional)</span>}
                </span>
                <input
                  className={clsx(inputClass, "w-full font-mono")}
                  type={f.kind === "secret" && !showKey ? "password" : "text"}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={f.placeholder}
                  value={form[f.key]}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800 sm:col-span-3"
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {showKey ? "Hide" : "Show"} secrets
            </button>
          </div>
        ) : keyMode === "paste" ? (
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              className={clsx(inputClass, "w-full pl-9 pr-10 font-mono")}
              type={showKey ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              placeholder={provider.fields.find((f) => f.key === "api_key")?.placeholder || "Paste your API key"}
              value={form.api_key}
              onChange={(e) => set("api_key", e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-stone-400 hover:text-stone-700"
              title={showKey ? "Hide key" : "Show key"}
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        ) : (
          <input
            className={clsx(inputClass, "w-full font-mono")}
            placeholder={ENV_DEFAULT[provider.id] ?? "API_KEY"}
            value={form.credential_env}
            onChange={(e) => set("credential_env", e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))}
          />
        )}
        <span className="mt-1 block text-xs text-stone-500">
          {keyMode === "paste" ? (
            <>
              {keyOptional && `${provider.fields.find((f) => f.key === "api_key")?.help ?? ""} `}
              Encrypted before {multi ? "they're" : "it's"} stored and never shown again.{" "}
              <a href={provider.key_url} target="_blank" rel="noreferrer" className="link">
                {vertex ? "Google Cloud credentials" : aws ? "AWS access keys" : hosted ? "Setting a server key" : "Get a key"}{" "}
                <ArrowUpRight className="inline h-3 w-3" />
              </a>
            </>
          ) : vertex ? (
            "Name of a variable in the server's .env holding the credentials JSON. Only the name is saved."
          ) : aws ? (
            'Name of a variable in the server\'s .env holding {"access_key_id": …, "secret_access_key": …}. Only the name is saved.'
          ) : (
            "Name of a variable set in the server's .env. Only the name is saved."
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-500">2 · Connect</h2>
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2.5">
                  <ProviderLogo provider={provider.id} size="sm" /> {provider.name}
                </span>
              }
              subtitle="Fields this provider needs to reach the model."
              actions={
                <a href={provider.docs_url} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-700 hover:underline">
                  API docs ↗
                </a>
              }
            />
            <div className="space-y-5 p-5">
              {kinds.length > 1 && (
                <Field
                  label="Model type"
                  hint={
                    kind === "image"
                      ? "Testing generates one small image, which the provider bills."
                      : "Chat for text models. Others call the provider's speech, image, embedding or rerank endpoint."
                  }
                >
                  <Select
                    className={clsx(inputClass, "w-full")}
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ConfigKind)}
                  >
                    {kinds.map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {provider.fields.map(fieldInput)}
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-line bg-subtle px-5 py-4">
              <Button
                type="button"
                variant="secondary"
                disabled={!canTest}
                loading={testConn.isPending}
                onClick={() => testConn.mutate()}
                title={canTest ? "Send one short request to the model" : "Fill in the required fields first"}
              >
                <PlugZap className="h-4 w-4" /> Test connection
              </Button>
              {!canTest && (
                <span className="text-xs text-stone-500">
                  {!hasKey ? `Enter ${keyNoun}` : `Fill in ${missing.map((f) => f.label.toLowerCase()).join(", ")}`} to test.
                </span>
              )}
              {test && test.signature !== signature && (
                <span className="text-xs text-amber-700">Settings changed since the last test.</span>
              )}
            </div>
            {(tested || testConn.error) && (
              <div className="border-t border-line px-5 py-4">
                <TestResult
                  result={tested}
                  error={testConn.error ? errorText(testConn.error) : null}
                  onDismiss={() => {
                    setTest(null);
                    testConn.reset();
                  }}
                />
              </div>
            )}
          </Card>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-500">3 · Name and details</h2>
          <Card>
            <div className="grid gap-5 p-5 sm:grid-cols-2">
              <Field label="Display name" hint="Shown on the leaderboard and model pages. Defaults to the model's name.">
                <input
                  className={clsx(inputClass, "w-full")}
                  placeholder="Gemini 2.5 Flash"
                  value={form.display_name}
                  onChange={(e) => {
                    setTouchedName(true);
                    set("display_name", e.target.value);
                  }}
                />
              </Field>
              <Field label="Context window (optional)" hint="Tokens. Filled in from the model list when known.">
                <input
                  className={clsx(inputClass, "w-full tabular-nums")}
                  inputMode="numeric"
                  placeholder="1048576"
                  value={form.context_window}
                  onChange={(e) => set("context_window", e.target.value.replace(/\D/g, ""))}
                />
              </Field>
              <Field label="Input price (optional)" hint="USD per 1M input tokens. Filled in from the model list or the catalogue when known.">
                <input
                  className={clsx(inputClass, "w-full tabular-nums")}
                  inputMode="decimal"
                  placeholder="0.30"
                  value={form.input_price}
                  onChange={(e) => set("input_price", e.target.value.replace(/[^\d.]/g, ""))}
                />
              </Field>
              <Field label="Output price (optional)" hint="USD per 1M output tokens. Used to estimate run costs.">
                <input
                  className={clsx(inputClass, "w-full tabular-nums")}
                  inputMode="decimal"
                  placeholder="2.50"
                  value={form.output_price}
                  onChange={(e) => set("output_price", e.target.value.replace(/[^\d.]/g, ""))}
                />
              </Field>
              <Field label="Model family (optional)" hint="Groups versions of the same model, e.g. Flash and Pro of one generation.">
                <input
                  className={clsx(inputClass, "w-full")}
                  placeholder="Gemini 2.5"
                  value={form.family}
                  onChange={(e) => set("family", e.target.value)}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Description (optional)">
                  <textarea
                    className={clsx(inputClass, "h-20 w-full py-2")}
                    value={form.description}
                    onChange={(e) => set("description", e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </Card>
        </section>

        <div className="flex items-center justify-end gap-3">
          {!tested?.ok && canSave && <span className="text-xs text-stone-500">Tip: test the connection before saving.</span>}
          <Link to="/models" className="text-sm font-medium text-stone-600 hover:text-stone-900">
            Cancel
          </Link>
          <Button disabled={!canSave} loading={save.isPending} onClick={() => save.mutate()}>
            Save model
          </Button>
        </div>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <Card>
          <CardHeader title="Summary" />
          <dl className="divide-y divide-line text-sm">
            <Row label="Provider" value={provider.name} />
            {hosted && <Row label="Server" value={form.endpoint_url.trim() || "—"} mono />}
            <Row label={provider.id === "azure_openai" ? "Deployment" : "Identifier"} value={form.model_id || "—"} mono />
            <Row label="Display name" value={form.display_name || "—"} />
            {form.family.trim() && <Row label="Model family" value={form.family.trim()} />}
            {vertex && <Row label="Project" value={form.project_id ? `${form.project_id} · ${form.location || "us-central1"}` : "—"} mono />}
            <Row
              label={multi ? "Credentials" : "API key"}
              value={
                keyMode === "env"
                  ? form.credential_env
                    ? `env ${form.credential_env}`
                    : "—"
                  : vertex
                    ? hasKey
                      ? `OAuth ${form.client_id.trim().slice(0, 12)}…`
                      : "—"
                    : form.api_key
                      ? `••••${form.api_key.trim().slice(-4)}`
                      : keyOptional
                        ? "None"
                        : "—"
              }
              mono
            />
            <Row
              label="Connection"
              value={
                tested ? (
                  tested.ok ? (
                    <span className="text-emerald-700">Working</span>
                  ) : (
                    <span className="text-rose-700">Failed</span>
                  )
                ) : (
                  <span className="text-stone-400">Not tested</span>
                )
              }
            />
          </dl>
        </Card>
        <div className="flex gap-3 rounded-lg border border-line bg-subtle p-4 text-xs leading-relaxed text-stone-600">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
          <p>
            {vertex
              ? "The client secret and refresh token are encrypted before they're stored and never sent back to your browser. Workers swap the refresh token for a short-lived access token when they call Vertex AI."
              : "Pasted keys are encrypted before they're stored. The app never sends them back to your browser: you'll only see the last four characters."}
          </p>
        </div>
      </aside>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-2.5">
      <dt className="text-stone-500">{label}</dt>
      <dd className={clsx("min-w-0 truncate text-right text-stone-900", mono && "font-mono text-xs")}>{value}</dd>
    </div>
  );
}

function TestResult({
  result,
  error,
  onDismiss,
}: {
  result: ConnectionTest | null;
  error: string | null;
  onDismiss: () => void;
}) {
  if (error || (result && !result.ok)) {
    return (
      <Banner
        tone="error"
        title={
          <>
            Connection failed
            {result?.code && <span className="ml-2 font-mono text-xs font-normal">{result.code}</span>}
          </>
        }
        onDismiss={onDismiss}
      >
        <span className="break-words">{error ?? result?.message}</span>
      </Banner>
    );
  }
  if (!result) return null;
  const facts = [
    result.model_version && <span className="font-mono">{result.model_version}</span>,
    result.server?.engine &&
      `${result.server.engine}${result.server.version ? ` ${result.server.version}` : ""}${result.server.healthy ? " · healthy" : ""}`,
    result.kind && result.kind !== "chat"
      ? result.kind === "transcription"
        ? `transcribed a second of silence as “${result.reply ?? ""}”`
        : `returned ${result.reply ?? "nothing"}`
      : result.reply
        ? `replied “${result.reply}”`
        : `empty reply (${result.finish_reason})`,
    (result.input_tokens != null || result.output_tokens != null) &&
      `${result.input_tokens ?? "—"} in · ${result.output_tokens ?? "—"} out tokens`,
  ].filter(Boolean);
  return (
    <Banner tone="success" title={`Connected in ${result.latency_ms.toLocaleString()} ms`} onDismiss={onDismiss}>
      <span className="flex flex-wrap gap-x-2">
        {facts.map((f, k) => (
          <span key={k}>
            {k > 0 && <span className="mr-2 opacity-50">·</span>}
            {f}
          </span>
        ))}
      </span>
    </Banner>
  );
}
