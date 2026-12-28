import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { BrandLockup } from "@/components/brand/Brand";

const UPDATED = "28 December 2026";

function LegalLayout({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-canvas px-4 py-12">
      <div className="mx-auto max-w-2xl">
        <Link to="/login" aria-label="Evalix Labs sign-in">
          <BrandLockup />
        </Link>
        <article className="mt-10 rounded-xl border border-line bg-white p-8 shadow-sm sm:p-10">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            {title}
          </h1>
          <p className="mt-1 text-sm text-stone-500">Last updated {UPDATED}</p>
          <div className="mt-8 space-y-6 text-[15px] leading-relaxed text-stone-700 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-stone-900 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
            {children}
          </div>
        </article>
        <p className="mt-6 flex gap-4 text-sm text-stone-500">
          <Link to="/privacy" className="hover:text-stone-900">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-stone-900">
            Terms
          </Link>
          <Link to="/login" className="hover:text-stone-900">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <LegalLayout title="Privacy policy">
      <p>
        Evalix Labs is an internal tool for benchmarking AI models. Only people
        with an allowed company email address can sign in. This page explains
        what it stores about you and why.
      </p>
      <section>
        <h2>What we store</h2>
        <ul>
          <li>Your name and email address.</li>
          <li>
            If you sign in with Google: your Google account ID, so the same
            account signs you in next time. We ask Google only for your name,
            email and ID, never for access to your mail, files or contacts.
          </li>
          <li>
            If you sign in with a password: a one-way hash of it, never the
            password itself.
          </li>
          <li>Your role (member or admin) and when you last signed in.</li>
          <li>
            For each signed-in browser: its name (user agent), when it was last
            used and when it expires.
          </li>
          <li>
            Your IP address, for at most 15 minutes, to limit repeated sign-in
            attempts.
          </li>
          <li>
            The work you create in the app, such as configs, prompts and
            experiments.
          </li>
        </ul>
      </section>
      <section>
        <h2>How it's used</h2>
        <p>
          Only to sign you in, keep your account secure and show your work to
          your team. We don't sell it, share it for advertising or use it to
          train AI models.
        </p>
      </section>
      <section>
        <h2>Where it's kept</h2>
        <p>
          On the server that runs Evalix Labs for your team. Model API keys and
          machine credentials are stored encrypted and are never shown back in
          full. When you run an experiment, its prompts are sent to the model
          provider you chose for it, under that provider's terms.
        </p>
      </section>
      <section>
        <h2>Your choices</h2>
        <p>
          You can sign out at any time. To have your account removed, ask an
          Evalix Labs admin at your company: removing it deletes your sign-in
          details and every signed-in session at once.
        </p>
      </section>
      <section>
        <h2>Changes</h2>
        <p>If this policy changes, the date at the top changes with it.</p>
      </section>
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout title="Terms of service">
      <p>
        Evalix Labs is an internal tool for benchmarking AI models, provided to
        people with an allowed company email address. By signing in you agree to
        these terms.
      </p>
      <section>
        <h2>Who can use it</h2>
        <p>
          Only people with an allowed company account. Keep your password and
          signed-in browsers to yourself, and tell an admin if you think someone
          else has access to your account.
        </p>
      </section>
      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>Use it for your work, following your company's policies.</li>
          <li>
            Only add API keys, datasets and machines you're allowed to use.
          </li>
          <li>
            Don't try to reach other people's accounts or data, or to get around
            its limits.
          </li>
        </ul>
      </section>
      <section>
        <h2>Your content</h2>
        <p>
          Configs, prompts, datasets and results you add stay your company's.
          Third-party data, such as public leaderboards, keeps its own licence
          and is shown with its source.
        </p>
      </section>
      <section>
        <h2>Availability</h2>
        <p>
          The tool is provided as is, without guarantees of availability or
          accuracy. Benchmark results depend on the models, settings and data
          used; check them before relying on them.
        </p>
      </section>
      <section>
        <h2>Accounts</h2>
        <p>
          Admins can change roles, turn off or remove accounts, for example when
          someone leaves the company.
        </p>
      </section>
      <section>
        <h2>Changes</h2>
        <p>If these terms change, the date at the top changes with it.</p>
      </section>
    </LegalLayout>
  );
}
