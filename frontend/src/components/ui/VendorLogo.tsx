import clsx from "clsx";
import { Cpu } from "lucide-react";
import {
  siAmazonwebservices,
  siAmd,
  siApple,
  siArm,
  siIntel,
  siNvidia,
  siQualcomm,
} from "simple-icons";

import { GoogleMark } from "./ProviderLogo";

const MARKS: Record<string, { path: string; hex: string; title: string }> = {
  nvidia: siNvidia,
  amd: siAmd,
  intel: siIntel,
  aws: { ...siAmazonwebservices, hex: "FF9900" },
  arm: siArm,
  apple: { ...siApple, hex: "1c1917" },
  qualcomm: siQualcomm,
};

/** Hardware vendor mark (NVIDIA, AMD, Intel, Google, AWS…) in a white tile, like model logos. */
export function VendorLogo({
  vendor,
  size = "md",
  title,
}: {
  vendor: string | null | undefined;
  size?: "sm" | "md" | "lg";
  title?: string;
}) {
  const inner =
    size === "lg" ? "h-6 w-6" : size === "md" ? "h-5 w-5" : "h-3.5 w-3.5";
  const si = vendor ? MARKS[vendor] : undefined;
  const mark =
    vendor === "google" ? (
      <GoogleMark className={inner} />
    ) : si ? (
      <svg
        viewBox="0 0 24 24"
        className={inner}
        role="img"
        aria-label={title ?? si.title}
        fill={`#${si.hex}`}
      >
        <path d={si.path} />
      </svg>
    ) : (
      <Cpu
        className={clsx(inner, "text-stone-600")}
        aria-label={title ?? "CPU"}
      />
    );
  return (
    <span
      title={title ?? si?.title}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-md border border-line bg-tile",
        size === "lg" ? "h-11 w-11" : size === "md" ? "h-9 w-9" : "h-6 w-6",
      )}
    >
      {mark}
    </span>
  );
}
