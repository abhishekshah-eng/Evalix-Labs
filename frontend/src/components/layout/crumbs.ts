import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";

// Readable names for path segments (a machine's name instead of its id), set by the page showing them.
const labels = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((l) => l());
}

/** Names the current page's breadcrumb, e.g. useCrumb(machine?.name). */
export function useCrumb(label: string | null | undefined, path?: string) {
  const { pathname } = useLocation();
  const key = path ?? pathname;
  useEffect(() => {
    if (!label) return;
    labels.set(key, label);
    notify();
  }, [key, label]);
}

export function useCrumbLabels(): Map<string, string> {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return labels;
}
