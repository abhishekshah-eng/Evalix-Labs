import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { Banner, type BannerTone } from "./Banner";

/** A message for the top of a page after an action, like AWS's flashbar. */
export interface FlashMessage {
  id: number;
  tone: BannerTone;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  path: string;
}

let items: FlashMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Shows a banner on `path` (default: this page); set it before navigating there. */
export function flash(
  m: Omit<FlashMessage, "id" | "path" | "tone"> & {
    tone?: BannerTone;
    path?: string;
  },
) {
  const path = m.path ?? window.location.pathname;
  // One banner per page: a newer action replaces the last message.
  items = [{ tone: "success", ...m, path, id: nextId++ }];
  emit();
}

export function dismissFlash(id: number) {
  items = items.filter((i) => i.id !== id);
  emit();
}

/** The banners for the current page; leaving the page clears them. */
export function FlashBar() {
  const { pathname } = useLocation();
  const all = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items,
  );
  useEffect(() => {
    if (items.some((i) => decodeURI(i.path) !== decodeURI(pathname))) {
      items = items.filter((i) => decodeURI(i.path) === decodeURI(pathname));
      emit();
    }
  }, [pathname]);
  const shown = all.filter((i) => decodeURI(i.path) === decodeURI(pathname));
  if (!shown.length) return null;
  return (
    <div className="mb-6 space-y-2">
      {shown.map((m) => (
        <Banner
          key={m.id}
          tone={m.tone}
          variant="solid"
          title={m.title}
          action={m.action}
          onDismiss={() => dismissFlash(m.id)}
        >
          {m.body}
        </Banner>
      ))}
    </div>
  );
}
