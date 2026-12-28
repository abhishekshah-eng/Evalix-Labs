import clsx from "clsx";
import { useEffect, useRef, type ReactNode } from "react";

const box = "h-4 w-4 rounded border-stone-300 accent-brand-700";

export const toggleIn = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

/** Header checkbox: ticks every visible row, shows a dash when only some are ticked. */
export function SelectAll({
  ids,
  selected,
  onChange,
}: {
  ids: string[];
  selected: string[];
  onChange: (s: string[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const all = ids.length > 0 && ids.every((id) => selected.includes(id));
  const some = ids.some((id) => selected.includes(id));
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !all;
  }, [some, all]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Select all"
      className={box}
      checked={all}
      onChange={() => onChange(all ? [] : ids)}
    />
  );
}

export function RowCheck({
  id,
  selected,
  onChange,
  label,
}: {
  id: string;
  selected: string[];
  onChange: (s: string[]) => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      aria-label={`Select ${label}`}
      className={box}
      checked={selected.includes(id)}
      onClick={(e) => e.stopPropagation()}
      onChange={() => onChange(toggleIn(selected, id))}
    />
  );
}

/** "3 selected · actions · Clear", shown above a table while rows are ticked. */
export function BulkBar({
  count,
  onClear,
  children,
  className,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
  className?: string;
}) {
  if (!count) return null;
  return (
    <div
      className={clsx(
        "flex flex-wrap items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2 text-sm",
        className,
      )}
    >
      <span className="font-medium text-stone-900">{count} selected</span>
      <span className="h-4 w-px bg-brand-200" />
      {children}
      <button
        className="ml-auto text-xs text-stone-500 hover:text-stone-900"
        onClick={onClear}
      >
        Clear
      </button>
    </div>
  );
}

/** Keep only selections that are still visible after filtering. */
export function usePruneSelection(
  ids: string[],
  selected: string[],
  onChange: (s: string[]) => void,
) {
  const key = ids.join("|");
  useEffect(() => {
    const keep = selected.filter((s) => ids.includes(s));
    if (keep.length !== selected.length) onChange(keep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
