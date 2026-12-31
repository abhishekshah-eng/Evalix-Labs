import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { Blocker } from "react-router-dom";

import { Button } from "./Button";
import { Dialog } from "./Dialog";

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for deletes and other changes that can't be undone. */
  danger?: boolean;
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** The app's own confirmation dialog, in place of window.confirm. Resolves true on confirm. */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...options, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(ok);
}

/** Mounted once at the app root; shows whatever confirm() asked for. */
export function ConfirmHost() {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );

  return (
    <Dialog
      open={!!current}
      onClose={() => settle(false)}
      title={current?.title ?? ""}
    >
      {current?.message && (
        <div className="text-sm text-stone-600">{current.message}</div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => settle(false)}>
          {current?.cancelLabel ?? "Cancel"}
        </Button>
        <Button
          autoFocus
          variant={current?.danger ? "danger" : "primary"}
          onClick={() => settle(true)}
        >
          {current?.confirmLabel ?? "OK"}
        </Button>
      </div>
    </Dialog>
  );
}

/** Asks before leaving a page that useBlocker is holding back. */
export function useConfirmLeave(blocker: Blocker) {
  const latest = useRef(blocker);
  latest.current = blocker;
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void confirm({
      title: "Leave without saving?",
      message:
        "You have unsaved changes. They'll be lost if you leave this page.",
      confirmLabel: "Leave",
      cancelLabel: "Stay",
      danger: true,
    }).then((ok) => {
      const b = latest.current;
      if (b.state === "blocked") (ok ? b.proceed : b.reset)();
    });
  }, [blocker.state]);
}
