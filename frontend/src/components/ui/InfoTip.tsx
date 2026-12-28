import clsx from "clsx";
import { Info } from "lucide-react";
import { useState, type ReactNode } from "react";

/** An info icon that shows its text on hover, and keeps it open when clicked. */
export function InfoTip({
  children,
  label = "Why?",
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  const [pinned, setPinned] = useState(false);
  return (
    <span className={clsx("group relative inline-flex", className)}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={pinned}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setPinned((p) => !p);
        }}
        onBlur={() => setPinned(false)}
        className="rounded-full p-0.5 text-stone-500 hover:text-stone-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        <Info className="h-4 w-4" />
      </button>
      <span
        role="tooltip"
        className={clsx(
          "absolute right-0 top-full z-[70] mt-1 w-72 rounded-md border border-line bg-white p-2.5 text-xs font-normal leading-relaxed text-stone-700 shadow-lg",
          pinned ? "block" : "hidden group-hover:block",
        )}
      >
        {children}
      </span>
    </span>
  );
}
