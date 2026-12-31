import { Info } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** An ⓘ button that shows its text on hover, focus or click; fixed to the window so scroll areas can't clip it. */
export function InfoPopover({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [pinned, setPinned] = useState(false);

  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const width = 288;
    setPos({
      top: r.bottom + 6,
      left: Math.max(
        8,
        Math.min(r.right - width, window.innerWidth - width - 8),
      ),
    });
  };
  const hide = () => {
    setPos(null);
    setPinned(false);
  };

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    const onDown = (e: MouseEvent) =>
      !btn.current?.contains(e.target as Node) &&
      !tip.current?.contains(e.target as Node) &&
      hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", hide, true);
    };
  }, [pos]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-expanded={!!pos}
        onMouseEnter={show}
        onMouseLeave={() => !pinned && setPos(null)}
        onFocus={show}
        onBlur={() => !pinned && setPos(null)}
        onClick={() => {
          if (pinned) hide();
          else {
            show();
            setPinned(true);
          }
        }}
        className="shrink-0 rounded p-0.5 text-[#7c3aed] hover:bg-[#f5f3ff] dark:text-[#a78bfa] dark:hover:bg-[#1c1530]"
      >
        <Info className="h-4 w-4" />
      </button>
      {pos &&
        createPortal(
          <div
            ref={tip}
            role="tooltip"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-72 rounded-lg border-2 border-[#8b5cf6] bg-[#f5f3ff] px-3 py-2 text-xs leading-relaxed text-[#4c1d95] shadow-lg dark:bg-[#1c1530] dark:text-[#ddd6fe]"
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
