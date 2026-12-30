const TONES = {
  green: { track: "border-emerald-500", pill: "dark:border-[#10b981]" },
  blue: { track: "border-blue-500", pill: "dark:border-[#3b82f6]" },
};

/** Outlined progress bar. Light: coloured outline, black for done. Dark: grey track, done as an outlined pill. Red for failed. */
export function HollowProgress({
  total,
  done,
  failed,
  tone = "green",
}: {
  total: number;
  done: number;
  failed: number;
  tone?: keyof typeof TONES;
}) {
  const pct = (n: number) => (total ? Math.min(100, (n / total) * 100) : 0);
  const t = TONES[tone];
  return (
    <div
      className={`flex h-2 w-full overflow-hidden rounded-full border-2 ${t.track} dark:border-0 dark:bg-[#2c2c2c]`}
      role="progressbar"
      aria-valuenow={done + failed}
      aria-valuemax={total}
    >
      <div
        className={`bg-black transition-all dark:rounded-full dark:border-2 ${t.pill} dark:bg-transparent`}
        style={{ width: `${pct(done)}%` }}
      />
      <div
        className="bg-rose-500 transition-all"
        style={{ width: `${pct(failed)}%` }}
      />
    </div>
  );
}
