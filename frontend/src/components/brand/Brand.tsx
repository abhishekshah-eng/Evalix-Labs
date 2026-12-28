import clsx from "clsx";

export const BRAND = "Evalix Labs";

const LEAF = "M32 4C46 18 46 46 32 60C18 46 18 18 32 4Z";

/** Two crossed leaves: a four-petal flower and an X, like a test's pass or fail. */
export function EvalixMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={clsx("shrink-0 text-green-600", className)}
    >
      <path d={LEAF} fill="currentColor" transform="rotate(45 32 32)" />
      <path
        d={LEAF}
        fill="currentColor"
        opacity="0.55"
        transform="rotate(-45 32 32)"
      />
    </svg>
  );
}

const SIZES = {
  md: { mark: "h-8 w-8", text: "text-[20px]", gap: "gap-2" },
  lg: { mark: "h-12 w-12", text: "text-[32px]", gap: "gap-3" },
};

export function BrandLockup({
  size = "md",
  className,
}: {
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  return (
    <span className={clsx("inline-flex items-center", s.gap, className)}>
      <EvalixMark className={s.mark} />
      <span
        className={clsx(
          "whitespace-nowrap leading-none tracking-[-0.035em]",
          s.text,
        )}
      >
        <span className="font-bold text-stone-900">Evalix</span>{" "}
        <span className="font-medium text-stone-500">Labs</span>
      </span>
    </span>
  );
}
