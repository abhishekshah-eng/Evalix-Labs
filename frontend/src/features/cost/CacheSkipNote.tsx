import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

/** Says a model is priced without caching; burgundy so it sits well under the violet rule banner. */
export function CacheSkipNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex gap-3 rounded-lg border-2 border-[#9f1239] bg-[#fff1f2] px-3 py-2 text-sm text-[#881337] dark:border-[#be123c] dark:bg-[#2a0f18] dark:text-[#fecdd3]"
    >
      <AlertTriangle className="mt-px h-4 w-4 shrink-0 text-[#be123c] dark:text-[#fb7185]" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
