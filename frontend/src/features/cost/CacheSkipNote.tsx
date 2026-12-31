import { AlertTriangle, X } from "lucide-react";
import type { ReactNode } from "react";

/** Says caching doesn't apply; orange, so it reads apart from the red error banner. */
export function CacheSkipNote({
  children,
  onDismiss,
}: {
  children: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="status"
      className="flex gap-3 rounded-lg border-2 border-[#c2410c] bg-[#fff7ed] px-3 py-2 text-sm text-[#7c2d12] dark:border-[#ea580c] dark:bg-[#2a1708] dark:text-[#fed7aa]"
    >
      <AlertTriangle className="mt-px h-4 w-4 shrink-0 text-[#c2410c] dark:text-[#fb923c]" />
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-m-1 shrink-0 self-start rounded p-1 opacity-70 hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
