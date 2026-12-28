import clsx from "clsx";
import { LayoutGrid, Rows3 } from "lucide-react";

export type ListView = "grid" | "table";

const VIEWS = [
  ["grid", LayoutGrid, "Grid"],
  ["table", Rows3, "Table"],
] as const;

/** Grid or table switch for list pages. */
export function ViewToggle({
  value,
  onChange,
}: {
  value: ListView;
  onChange: (v: ListView) => void;
}) {
  return (
    <div
      className="inline-flex rounded-md bg-stone-100 p-0.5"
      role="group"
      aria-label="View"
    >
      {VIEWS.map(([v, Icon, label]) => (
        <button
          key={v}
          type="button"
          title={`${label} view`}
          aria-label={`${label} view`}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={clsx(
            "rounded p-1.5",
            value === v
              ? "bg-white text-stone-900 shadow-sm ring-1 ring-line"
              : "text-stone-500 hover:text-stone-900",
          )}
        >
          <Icon className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}
