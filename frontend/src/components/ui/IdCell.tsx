import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** A row's UUID: the first 8 characters, the full id on hover, and a copy button. */
export function IdCell({ id }: { id: string | null | undefined }) {
  const [copied, setCopied] = useState(false);
  if (!id) return <span className="text-stone-400">—</span>;
  const copy = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault(); // also inside links, e.g. benchmark cards
    void navigator.clipboard?.writeText(id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  };
  return (
    <span
      className="group inline-flex items-center gap-1 whitespace-nowrap text-sm text-stone-600"
      title={id}
    >
      {id.slice(0, 8)}
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy id ${id}`}
        title={copied ? "Copied" : "Copy full id"}
        className="rounded p-0.5 text-stone-400 opacity-60 hover:bg-stone-100 hover:text-stone-900 group-hover:opacity-100"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
    </span>
  );
}
