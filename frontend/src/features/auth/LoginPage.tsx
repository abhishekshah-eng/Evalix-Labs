import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field, inputClass } from "@/components/ui/Field";
import { GoogleMark } from "@/components/ui/ProviderLogo";

import { googleStartUrl, useAuthConfig, useMe, useSignIn } from "./api";

/** Only same-site paths, so a crafted link can't send people elsewhere after signing in. */
const safeNext = (p: string | null) =>
  p && p.startsWith("/") && !p.startsWith("//") && !p.includes("\\") ? p : "/";

export function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const navigate = useNavigate();
  const me = useMe();
  const config = useAuthConfig();
  const signIn = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const redirectError = params.get("error");

  if (me.data) return <Navigate to={next} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signIn.mutate(
      { email, password },
      { onSuccess: () => navigate(next, { replace: true }) },
    );
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <div className="mb-8 flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-md border border-stone-300 bg-white font-mono text-sm font-semibold text-brand-700">
          [f]
        </span>
        <span className="text-xl font-semibold tracking-tight text-stone-900">
          FrontierLM
        </span>
      </div>

      <div className="w-full max-w-sm rounded-xl border border-line bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight text-stone-900">
          Sign in
        </h1>
        <p className="mt-1 text-sm text-stone-500">
          Reproducible benchmarks for API and GPU-hosted models.
        </p>

        {(redirectError || signIn.error) && (
          <Banner tone="error" compact className="mt-5">
            {redirectError ?? (signIn.error as Error).message}
          </Banner>
        )}

        {config.data?.google && (
          <>
            <a
              href={googleStartUrl(next)}
              className="mt-6 flex h-11 w-full items-center justify-center gap-3 rounded-md border border-stone-300 bg-white text-sm font-medium text-stone-800 hover:bg-stone-50"
            >
              <GoogleMark className="h-[18px] w-[18px]" /> Continue with Google
            </a>
            <div className="my-6 flex items-center gap-3 text-xs text-stone-400">
              <span className="h-px flex-1 bg-line" /> or{" "}
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}

        <form
          onSubmit={submit}
          className={config.data?.google ? "space-y-4" : "mt-6 space-y-4"}
        >
          <Field label="Email">
            <input
              className={`${inputClass} w-full`}
              type="email"
              autoComplete="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <input
              className={`${inputClass} w-full`}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full" loading={signIn.isPending}>
            Sign in
          </Button>
        </form>
        <p className="mt-6 text-center text-xs text-stone-500">
          No account? Ask an admin to add you.
        </p>
      </div>
    </div>
  );
}
