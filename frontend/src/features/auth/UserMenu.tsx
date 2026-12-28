import { KeyRound, LogOut, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";

import { authApi, useMe, useSignOut, type User } from "./api";

export const initials = (u: Pick<User, "name" | "email">) =>
  (u.name || u.email)
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Avatar in the header: who you are, People (admins), change password, sign out. */
export function UserMenu() {
  const me = useMe().data;
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  if (!me) return null;

  const item =
    "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-100";
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-10 items-center justify-center rounded-full border border-stone-300 bg-white text-xs font-semibold text-brand-700 hover:border-stone-400"
        aria-label="Your account"
        title={me.email}
      >
        {initials(me)}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-lg border border-line bg-white p-1.5 shadow-lg">
          <div className="border-b border-line px-3 pb-2.5 pt-1.5">
            <div className="truncate text-sm font-semibold text-stone-900">
              {me.name || me.email}
            </div>
            <div className="truncate text-xs text-stone-500">{me.email}</div>
            <div className="mt-1 text-xs capitalize text-stone-400">
              {me.role}
            </div>
          </div>
          <div className="pt-1.5">
            {me.role === "admin" && (
              <Link to="/settings/people" className={item}>
                <Users className="h-4 w-4" /> People
              </Link>
            )}
            <button
              className={item}
              onClick={() => (setOpen(false), setChanging(true))}
            >
              <KeyRound className="h-4 w-4" />{" "}
              {me.has_password ? "Change password" : "Set a password"}
            </button>
            <button className={item} onClick={() => signOut.mutate()}>
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      )}
      <ChangePasswordDialog
        open={changing}
        onClose={() => setChanging(false)}
        hasPassword={me.has_password}
      />
    </div>
  );
}

function ChangePasswordDialog({
  open,
  onClose,
  hasPassword,
}: {
  open: boolean;
  onClose: () => void;
  hasPassword: boolean;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [state, setState] = useState<{
    busy?: boolean;
    error?: string;
    done?: boolean;
  }>({});
  const close = () => {
    setCurrent("");
    setNext("");
    setState({});
    onClose();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState({ busy: true });
    try {
      await authApi.changePassword(current, next);
      setState({ done: true });
    } catch (err) {
      setState({ error: (err as Error).message });
    }
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={hasPassword ? "Change password" : "Set a password"}
    >
      {state.done ? (
        <div className="space-y-4">
          <Banner tone="success">Password saved.</Banner>
          <div className="flex justify-end">
            <Button onClick={close}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {state.error && <Banner tone="error">{state.error}</Banner>}
          {hasPassword && (
            <Field label="Current password">
              <input
                className={`${inputClass} w-full`}
                type="password"
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </Field>
          )}
          <Field label="New password" hint="At least 10 characters">
            <input
              className={`${inputClass} w-full`}
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={state.busy}>
              Save
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
