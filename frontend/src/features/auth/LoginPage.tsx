import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { BrandLockup } from "@/components/brand/Brand";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Field, inputClass } from "@/components/ui/Field";
import { GoogleMark } from "@/components/ui/ProviderLogo";

import { googleStartUrl, useAuthConfig, useMe, useSignIn } from "./api";

/** Only same-site paths, so a crafted link can't send people elsewhere after signing in. */
const safeNext = (p: string | null) =>
  p && p.startsWith("/") && !p.startsWith("//") && !p.includes("\\") ? p : "/";

export function LoginPage() {
  const [params, setParams] = useSearchParams();
  const next = safeNext(params.get("next"));
  const navigate = useNavigate();
  const me = useMe();
  const config = useAuthConfig();
  const signIn = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const domains = config.data?.domains ?? [];
  const allowed = domains.map((d) => `@${d}`).join(" or ");

  if (me.data) return <Navigate to={next} replace />;

  const error =
    localError ??
    params.get("error") ??
    (signIn.error ? (signIn.error as Error).message : null);

  const dismiss = () => {
    setLocalError(null);
    signIn.reset();
    if (params.has("error")) {
      params.delete("error");
      setParams(params, { replace: true });
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    dismiss();
    const domain = email.trim().toLowerCase().split("@")[1] ?? "";
    if (domains.length && !domains.includes(domain)) {
      setLocalError(`Only ${allowed} accounts can sign in to Evalix Labs.`);
      return;
    }
    signIn.mutate(
      { email, password },
      { onSuccess: () => navigate(next, { replace: true }) },
    );
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-canvas px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[url('/brand/evalix-bg.svg')] bg-cover bg-center dark:opacity-70"
      />
      <BrandLockup size="lg" className="relative mb-10" />

      <div className="relative w-full max-w-sm space-y-4">
        {error && (
          <Banner tone="error" title="Couldn't sign in" onDismiss={dismiss}>
            {error}
          </Banner>
        )}

        <div className="rounded-xl border border-line bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight text-stone-900">
            Sign in
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            {allowed
              ? `Use your ${allowed} account.`
              : "Reproducible benchmarks for API and GPU-hosted models."}
          </p>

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

          <form onSubmit={submit} className="space-y-4">
            <Field label="Email">
              <input
                className={`${inputClass} w-full`}
                type="email"
                autoComplete="email"
                placeholder={domains[0] ? `name@${domains[0]}` : undefined}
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
            {allowed
              ? `New here? Continue with your ${allowed} Google account to create one.`
              : "No account? Ask an admin to add you."}
          </p>
        </div>
        <p className="flex justify-center gap-4 text-xs text-stone-500">
          <Link to="/privacy" className="hover:text-stone-900">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-stone-900">
            Terms
          </Link>
        </p>
      </div>
    </div>
  );
}
