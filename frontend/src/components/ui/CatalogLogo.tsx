import clsx from "clsx";

import { catalogApi } from "@/lib/api/endpoints";

/** A single-colour SVG drawn through a CSS mask: near-black on the white logo tiles (which stay white in
 * both themes), or in the text colour when ``onText``. */
export function MaskLogo({
  src,
  label,
  className,
  onText = false,
}: {
  src: string;
  label: string;
  className?: string;
  onText?: boolean;
}) {
  const mask = `url("${src}") center / contain no-repeat`;
  return (
    <span
      role="img"
      aria-label={label}
      className={clsx(
        "inline-block",
        onText ? "bg-stone-900" : "bg-[#1c1917]",
        className,
      )}
      style={{ mask, WebkitMask: mask }}
    />
  );
}

/** A catalogue provider's or lab's logo in the same bordered tile as the other logos: the colour logo when
 * there is one (``color``), else models.dev's single-colour one, else initials. */
export function CatalogLogo({
  provider,
  name,
  hasLogo,
  mono,
  color,
  size = "sm",
}: {
  provider: string;
  name: string;
  hasLogo: boolean;
  mono: boolean;
  color?: string;
  size?: "xs" | "sm" | "md";
}) {
  const inner =
    size === "md" ? "h-5 w-5" : size === "xs" ? "h-3.5 w-3.5" : "h-4 w-4";
  const src = catalogApi.logoUrl(provider);
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-md border border-line bg-tile",
        size === "md" ? "h-9 w-9" : size === "xs" ? "h-6 w-6" : "h-7 w-7",
      )}
    >
      {color ? (
        <img
          src={color}
          alt={name}
          className={clsx(inner, "object-contain")}
          loading="lazy"
        />
      ) : !hasLogo ? (
        <span className="text-[10px] font-semibold text-stone-600">
          {monogram(name)}
        </span>
      ) : mono ? (
        <MaskLogo src={src} label={name} className={inner} />
      ) : (
        <img src={src} alt={name} className={inner} loading="lazy" />
      )}
    </span>
  );
}

function monogram(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/);
  return (
    words
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}
