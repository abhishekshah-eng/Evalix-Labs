import clsx from "clsx";
import { RefreshCw } from "lucide-react";

/** Square icon button that refetches a table's data; spins while it loads. */
export function ReloadButton({
  onReload,
  busy = false,
  size = "md",
  className,
}: {
  onReload: () => unknown;
  busy?: boolean;
  /** md matches h-10 controls, lg the h-12 search boxes. */
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => void onReload()}
      disabled={busy}
      title="Reload"
      aria-label="Reload"
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-md border border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-60",
        size === "lg" ? "h-12 w-12" : size === "md" ? "h-10 w-10" : "h-8 w-8",
        className,
      )}
    >
      <RefreshCw className={clsx("h-4 w-4", busy && "animate-spin")} />
    </button>
  );
}
