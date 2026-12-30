import clsx from "clsx";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";

import { inputClass } from "./Field";
import {
  OptionRow,
  panelClass,
  useFloating,
  type SelectOption,
} from "./Select";

/** A text input with suggestions in the app's style (instead of a native <datalist>); any value can be typed. */
export function Combobox({
  value,
  onValueChange,
  options,
  className,
  searchable = false,
  ...rest
}: Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "list"
> & {
  value: string;
  onValueChange: (v: string) => void;
  options: SelectOption[];
  /** Adds a search box at the top of the list. */
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const style = useFloating(open, input, 240);

  // Filter only once the user types, so opening shows every suggestion.
  const shown = useMemo(() => {
    const q = (searchable ? search : typed ? value : "").trim().toLowerCase();
    return q
      ? options.filter((o) =>
          `${o.value} ${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q),
        )
      : options;
  }, [options, value, typed, search, searchable]);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (
        !input.current?.contains(e.target as Node) &&
        !panel.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => {
    if (open && active >= 0)
      panel.current
        ?.querySelector(`[id="${listId}-${active}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  const pick = (o: SelectOption) => {
    onValueChange(o.value);
    setOpen(false);
    setTyped(false);
  };

  return (
    <>
      <input
        {...rest}
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        value={value}
        className={clsx(inputClass, className)}
        onFocus={(e) => {
          setOpen(true);
          setTyped(false);
          rest.onFocus?.(e);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onValueChange(e.target.value);
          setTyped(true);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            const d = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) =>
              shown.length ? (a + d + shown.length) % shown.length : -1,
            );
          } else if (
            e.key === "Enter" &&
            open &&
            active >= 0 &&
            shown[active]
          ) {
            e.preventDefault();
            pick(shown[active]!);
          } else if (e.key === "Escape" || e.key === "Tab") setOpen(false);
          rest.onKeyDown?.(e);
        }}
      />
      {open &&
        (shown.length > 0 || (searchable && options.length > 0)) &&
        createPortal(
          <div ref={panel} style={style} className={panelClass}>
            {searchable && (
              <div className="relative mb-1 shrink-0">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  autoFocus
                  value={search}
                  placeholder={`Search ${options.length} options`}
                  aria-label="Search options"
                  className="h-8 w-full rounded-md border border-line bg-white pl-8 pr-2 font-sans text-sm text-stone-900 outline-none focus:border-brand-500"
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setActive(-1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      const d = e.key === "ArrowDown" ? 1 : -1;
                      setActive((a) => (shown.length ? (a + d + shown.length) % shown.length : -1));
                    } else if (e.key === "Enter" && shown[Math.max(active, 0)]) {
                      e.preventDefault();
                      pick(shown[Math.max(active, 0)]!);
                    } else if (e.key === "Escape") setOpen(false);
                  }}
                />
              </div>
            )}
            {shown.length === 0 && <div className="px-2.5 py-2 text-stone-500">No matches</div>}
            <ul id={listId} role="listbox" className="overflow-y-auto">
              {shown.map((o, i) => (
                <OptionRow
                  key={o.value}
                  id={`${listId}-${i}`}
                  option={o}
                  active={i === active}
                  selected={o.value === value}
                  onPick={() => pick(o)}
                  onHover={() => setActive(i)}
                />
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
