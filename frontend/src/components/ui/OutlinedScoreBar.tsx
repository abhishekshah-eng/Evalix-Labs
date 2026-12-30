import { fmtScore } from "@/lib/format";

/** Score as an outlined pill on a plain track (white inside in light mode, black in dark); ticks mark the 95% CI. */
const OUTLINES = { slate: "border-[#728A94]", green: "border-[#10b981]" };

export function OutlinedScoreBar({
  score,
  ci,
  outline = "slate",
}: {
  score: number | null;
  ci: [number, number] | null;
  outline?: keyof typeof OUTLINES;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-12 text-right text-xs font-semibold tabular-nums">
        {fmtScore(score)}
      </span>
      <div className="relative h-2.5 w-40 rounded-full bg-[#e7e5e4] dark:bg-[#2c2c2c]">
        {score !== null && (
          <div
            className={`absolute inset-y-0 left-0 rounded-full border-2 ${OUTLINES[outline]} bg-[#ffffff] dark:bg-[#000000]`}
            style={{ width: `${Math.max(score, 3)}%` }}
          />
        )}
        {ci &&
          ci.map((v, i) => (
            <div
              key={i}
              className="absolute -inset-y-0.5 w-0.5 rounded bg-[#1c1917] dark:bg-[#ffffff]"
              style={{ left: `calc(${v}% - 1px)` }}
              title={`95% CI ${ci[0].toFixed(1)}–${ci[1].toFixed(1)}`}
            />
          ))}
      </div>
    </div>
  );
}
