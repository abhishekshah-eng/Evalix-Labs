import clsx from "clsx";
import type { ReactNode } from "react";

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={clsx("inline-flex items-center gap-2.5 text-sm text-stone-600", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative h-5 w-8 shrink-0 rounded-full transition-colors",
          checked ? "bg-[#3b3689] dark:bg-[#7c78e8]" : "bg-[#d6d3d1] dark:bg-[#44403c]",
        )}
      >
        {/* fixed white: the theme's "white" turns dark in dark mode */}
        <span className={clsx("absolute top-0.5 h-4 w-4 rounded-full bg-[#ffffff] shadow transition-all", checked ? "left-[0.875rem]" : "left-0.5")} />
      </button>
      {label}
    </label>
  );
}
