import clsx from "clsx";
import { Check, ChevronDown, Info, Search } from "lucide-react";
import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  disabled?: boolean;
  /** Shown behind an info icon, e.g. why the option is disabled. */
  info?: string;
  /** Shown before the label, e.g. a logo. */
  icon?: ReactNode;
}

/** Same shape as a native change event, so `onChange={(e) => set(e.target.value)}` keeps working. */
export type SelectChange = { target: { value: string } };

const text = (n: ReactNode): string =>
  Children.toArray(n)
    .map((c) =>
      typeof c === "string" || typeof c === "number"
        ? String(c)
        : isValidElement(c)
          ? text((c.props as { children?: ReactNode }).children)
          : "",
    )
    .join("");

/** Reads native-style <option> and <optgroup> children. */
function fromChildren(children: ReactNode, group?: string): SelectOption[] {
  return Children.toArray(children).flatMap((c) => {
    if (!isValidElement(c)) return [];
    const el = c as ReactElement<{
      value?: string | number;
      children?: ReactNode;
      label?: string;
      disabled?: boolean;
      "data-hint"?: string;
    }>;
    if (el.type === "optgroup")
      return fromChildren(el.props.children, el.props.label);
    if (el.type !== "option") return [];
    const label = text(el.props.children);
    return [
      {
        value: String(el.props.value ?? label),
        label,
        group,
        disabled: el.props.disabled,
        hint: el.props["data-hint"],
      },
    ];
  });
}

/** Places a floating panel under (or above) an anchor, in a portal so cards don't clip it. */
export function useFloating(
  open: boolean,
  anchor: React.RefObject<HTMLElement>,
  minWidth = 0,
) {
  const [style, setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 8;
      const up = below < 240 && r.top > below;
      setStyle({
        position: "fixed",
        left: Math.min(
          r.left,
          window.innerWidth - Math.max(r.width, minWidth) - 8,
        ),
        width: Math.max(r.width, minWidth),
        maxHeight: Math.min(320, (up ? r.top : below) - 8),
        ...(up
          ? { bottom: window.innerHeight - r.top + 4 }
          : { top: r.bottom + 4 }),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, minWidth]);
  return style;
}

export const panelClass =
  "z-[60] flex flex-col overflow-hidden rounded-lg border border-line bg-white p-1 text-sm shadow-lg ring-1 ring-black/5";

export function OptionRow({
  option,
  active,
  selected,
  onPick,
  onHover,
  id,
  onInfo,
  infoPinned,
}: {
  option: SelectOption;
  active: boolean;
  selected: boolean;
  onPick: () => void;
  onHover: () => void;
  id: string;
  /** Info icon hovered (show), left (hide) or clicked (pin). */
  onInfo?: (e: "show" | "hide" | "pin", row: HTMLElement) => void;
  infoPinned?: boolean;
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      aria-disabled={option.disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => !option.disabled && onPick()}
      onMouseMove={onHover}
      className={clsx(
        "flex cursor-pointer items-start gap-2 rounded-md px-2.5 py-2",
        active && "bg-stone-100",
        option.disabled && "cursor-not-allowed",
      )}
    >
      {option.icon && (
        <span
          className={clsx(
            "mt-0.5 flex shrink-0",
            option.disabled && "opacity-50",
          )}
        >
          {option.icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={clsx("block", option.disabled && "opacity-50")}>
          <span
            className={clsx(
              "block truncate",
              selected ? "font-medium text-stone-900" : "text-stone-800",
            )}
          >
            {option.label}
          </span>
          {option.hint && (
            <span className="block truncate text-xs text-stone-500">
              {option.hint}
            </span>
          )}
        </span>
      </span>
      {option.info && (
        <button
          type="button"
          aria-label="Why is this unavailable?"
          aria-expanded={infoPinned}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseEnter={(e) => onInfo?.("show", e.currentTarget.closest("li")!)}
          onMouseLeave={(e) => onInfo?.("hide", e.currentTarget.closest("li")!)}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onInfo?.("pin", e.currentTarget.closest("li")!);
          }}
          className={clsx(
            "shrink-0 rounded-full p-0.5 hover:text-stone-900",
            infoPinned ? "text-stone-900" : "text-stone-500",
          )}
        >
          <Info className="h-4 w-4" />
        </button>
      )}
      {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />}
    </li>
  );
}

/** Drop-in replacement for a native <select>, drawn in the app's style. */
export function Select({
  value,
  onChange,
  children,
  options: given,
  className,
  disabled,
  placeholder = "Select…",
  searchable,
  size = "md",
  display,
  "aria-label": ariaLabel,
  id,
  title,
  required,
}: {
  value: string | number | undefined | null;
  onChange: (e: SelectChange) => void;
  children?: ReactNode;
  options?: SelectOption[];
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Show a filter box; on by default for long lists. */
  searchable?: boolean;
  size?: "sm" | "md";
  /** Custom content for the closed control (default: the chosen label). */
  display?: (current: SelectOption | undefined) => ReactNode;
  "aria-label"?: string;
  id?: string;
  title?: string;
  required?: boolean;
}) {
  const options = useMemo(
    () => given ?? fromChildren(children),
    [given, children],
  );
  const current = options.find((o) => o.value === String(value ?? ""));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  // Why-text for an option, shown in a box beside the open list rather than inside it.
  const [tip, setTip] = useState<{
    value: string;
    text: string;
    style: CSSProperties;
    pinned: boolean;
  } | null>(null);
  const onInfo =
    (o: SelectOption) => (e: "show" | "hide" | "pin", row: HTMLElement) => {
      if (e === "hide") return setTip((t) => (t?.pinned ? t : null));
      if (e === "pin" && tip?.value === o.value && tip.pinned)
        return setTip(null);
      const p = panel.current?.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      if (!p) return;
      const width = 288;
      const right = p.right + 8 + width <= window.innerWidth;
      setTip({
        value: o.value,
        text: o.info ?? "",
        pinned: e === "pin" || (tip?.value === o.value && tip.pinned),
        style: {
          position: "fixed",
          top: Math.min(r.top, window.innerHeight - 120),
          left: right ? p.right + 8 : Math.max(8, p.left - 8 - width),
          width,
        },
      });
    };
  const style = useFloating(open, button, 200);
  const withSearch = searchable ?? options.length > 10;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? options.filter((o) =>
          `${o.label} ${o.hint ?? ""} ${o.value}`.toLowerCase().includes(q),
        )
      : options;
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTip(null);
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === String(value ?? "")),
      ),
    );
    const close = (e: MouseEvent) => {
      if (
        !button.current?.contains(e.target as Node) &&
        !panel.current?.contains(e.target as Node) &&
        !tipRef.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open)
      panel.current
        ?.querySelector(`[id="${listId}-${active}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  const pick = (o: SelectOption) => {
    setOpen(false);
    button.current?.focus();
    if (o.value !== String(value ?? ""))
      onChange({ target: { value: o.value } });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    const step = (d: number) => {
      e.preventDefault();
      let i = active;
      for (let n = 0; n < shown.length; n++) {
        i = (i + d + shown.length) % shown.length;
        if (!shown[i]!.disabled) break;
      }
      setActive(i);
    };
    if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "Enter" || (e.key === " " && !withSearch)) {
      e.preventDefault();
      const o = shown[active];
      if (o && !o.disabled) pick(o);
    } else if (e.key === "Escape" || e.key === "Tab") setOpen(false);
  };

  let lastGroup: string | undefined;
  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-required={required}
        title={title}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
        className={clsx(
          "flex items-center justify-between gap-2 rounded-md border border-stone-300 bg-white text-left text-stone-900 hover:border-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60",
          size === "sm" ? "h-8 px-2.5 text-xs" : "h-10 px-3 text-sm",
          open && "border-brand-500 ring-2 ring-brand-500/20",
          className,
        )}
      >
        {display ? (
          display(current)
        ) : (
          <span
            className={clsx(
              "flex min-w-0 items-center gap-2",
              !current && "text-stone-400",
            )}
          >
            {current?.icon && (
              <span className="flex shrink-0">{current.icon}</span>
            )}
            <span className="truncate">{current?.label ?? placeholder}</span>
          </span>
        )}
        <ChevronDown
          className={clsx(
            "h-4 w-4 shrink-0 text-stone-500 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            style={style}
            className={panelClass}
            onKeyDown={onKey}
          >
            {withSearch && (
              <div className="mb-1 flex items-center gap-2 border-b border-line px-2 pb-1.5 pt-0.5">
                <Search className="h-3.5 w-3.5 text-stone-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  placeholder="Filter…"
                  className="h-7 w-full bg-transparent text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
                />
              </div>
            )}
            <ul id={listId} role="listbox" className="overflow-y-auto">
              {shown.length === 0 && (
                <li className="px-2.5 py-2 text-stone-500">No matches</li>
              )}
              {shown.map((o, i) => {
                const header =
                  o.group && o.group !== lastGroup ? o.group : null;
                lastGroup = o.group;
                return (
                  <div key={`${o.group ?? ""}:${o.value}`}>
                    {header && (
                      <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                        {header}
                      </div>
                    )}
                    <OptionRow
                      id={`${listId}-${i}`}
                      option={o}
                      active={i === active}
                      selected={o.value === String(value ?? "")}
                      onPick={() => pick(o)}
                      onHover={() => setActive(i)}
                      onInfo={o.info ? onInfo(o) : undefined}
                      infoPinned={tip?.value === o.value && tip.pinned}
                    />
                  </div>
                );
              })}
            </ul>
          </div>,
          document.body,
        )}
      {open &&
        tip &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={tip.style}
            className="z-[61] rounded-lg border border-line bg-white p-3 text-xs leading-relaxed text-stone-700 shadow-lg ring-1 ring-black/5"
          >
            {tip.text}
          </div>,
          document.body,
        )}
    </>
  );
}
