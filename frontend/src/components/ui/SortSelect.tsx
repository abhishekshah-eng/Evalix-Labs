import { ArrowDownWideNarrow } from "lucide-react";

import { Select } from "./Select";

/** "Sort by <value> ⌄" — an outlined button that opens the app's dropdown. */
export function SortSelect<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <Select
      value={value}
      options={options}
      onChange={(e) => onChange(e.target.value as T)}
      aria-label="Sort by"
      className="h-12 px-3.5 text-stone-600"
      display={(current) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <ArrowDownWideNarrow className="h-4 w-4" />
          Sort by{" "}
          <span className="font-semibold text-stone-900">{current?.label}</span>
        </span>
      )}
    />
  );
}
