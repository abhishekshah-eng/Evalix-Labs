import clsx from "clsx";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

export type BannerTone = "info" | "success" | "warning" | "error";

const ICONS: Record<BannerTone, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};

// Subtle reads theme variables, so it follows light/dark. Solid keeps fixed fills so white text stays legible.
const SUBTLE: Record<BannerTone, string> = {
  info: "border-[#8b5cf6] bg-[#f5f3ff] text-[#4c1d95] dark:bg-[#1c1530] dark:text-[#ddd6fe]",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  error: "border-rose-200 bg-rose-50 text-rose-800",
};
const SOLID: Record<BannerTone, string> = {
  info: "border-[#0369a1] bg-[#0369a1] text-[#ffffff]",
  success: "border-[#047857] bg-[#047857] text-[#ffffff]",
  warning: "border-[#b45309] bg-[#b45309] text-[#ffffff]",
  error: "border-[#be123c] bg-[#be123c] text-[#ffffff]",
};

/** Info, success, warning or error message; subtle (tinted) or solid (filled). */
export function Banner({
  tone = "info",
  variant = "subtle",
  title,
  children,
  action,
  onDismiss,
  icon,
  compact,
  className,
}: {
  tone?: BannerTone;
  variant?: "subtle" | "solid";
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  icon?: ReactNode | false;
  compact?: boolean;
  className?: string;
}) {
  const Icon = ICONS[tone];
  const solid = variant === "solid";
  return (
    <div
      role={tone === "error" || tone === "warning" ? "alert" : "status"}
      className={clsx(
        "flex gap-3 rounded-lg border-2 text-sm",
        compact ? "px-3 py-2" : "px-4 py-3",
        solid ? SOLID[tone] : SUBTLE[tone],
        className,
      )}
    >
      {icon !== false && (
        <span className={clsx("shrink-0", compact ? "mt-px" : "mt-0.5")}>
          {icon ?? (
            <Icon
              className={clsx(
                "h-4 w-4",
                tone === "info" && !solid && "text-[#7c3aed] dark:text-[#a78bfa]",
              )}
            />
          )}
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <div className="font-semibold">{title}</div>}
        {children && (
          <div
            className={clsx("leading-relaxed", !solid && title && "opacity-90")}
          >
            {children}
          </div>
        )}
      </div>
      {action && (
        <div className="shrink-0 self-center font-medium">{action}</div>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className={clsx(
            "-mr-1 shrink-0 self-start rounded p-0.5",
            solid ? "hover:bg-[#ffffff26]" : "hover:bg-black/5",
          )}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
