import clsx from "clsx";
import type { ReactNode } from "react";

import { ReloadButton } from "./ReloadButton";
import { SearchInput } from "./SearchInput";
import { Select } from "./Select";

/** Search bar (+ optional filters/sort on the right) that sits on top of every data table. */
export function TableToolbar({
  q,
  onQ,
  placeholder,
  children,
  summary,
  shortcut = false,
  className,
  onReload,
  reloading = false,
}: {
  q: string;
  onQ: (v: string) => void;
  placeholder: string;
  children?: ReactNode;
  summary?: ReactNode;
  shortcut?: boolean;
  className?: string;
  /** Shows a reload button after the filters. */
  onReload?: () => unknown;
  reloading?: boolean;
}) {
  return (
    <div className={clsx("border-b border-line px-5 py-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput size="md" className="min-w-[14rem] flex-1" value={q} onChange={onQ} placeholder={placeholder} shortcut={shortcut} />
        {children}
        {onReload && <ReloadButton onReload={onReload} busy={reloading} />}
      </div>
      {summary && <div className="mt-2 text-xs text-stone-500">{summary}</div>}
    </div>
  );
}

/** Compact native select styled like BenchLM's outlined controls (h-10). */
export function SelectControl<T extends string>({
  value,
  onChange,
  options,
  className,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
  label?: string;
}) {
  return (
    <Select
      aria-label={label}
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      options={options}
    />
  );
}
