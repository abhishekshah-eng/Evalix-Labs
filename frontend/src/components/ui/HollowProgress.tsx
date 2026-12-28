/** Progress bar. Light: green outline, black for done. Dark: grey track, done as a light outlined pill. Red for failed. */
export function HollowProgress({
  total,
  done,
  failed,
}: {
  total: number;
  done: number;
  failed: number;
}) {
  const pct = (n: number) => (total ? Math.min(100, (n / total) * 100) : 0);
  return (
    <div
      className="flex h-2.5 w-full overflow-hidden rounded-full border-2 border-emerald-500 dark:border-0 dark:bg-[#2c2c2c]"
      role="progressbar"
      aria-valuenow={done + failed}
      aria-valuemax={total}
    >
      <div
        className="bg-black transition-all dark:rounded-full dark:border-2 dark:border-[#d9d9d9] dark:bg-transparent"
        style={{ width: `${pct(done)}%` }}
      />
      <div
        className="bg-rose-500 transition-all"
        style={{ width: `${pct(failed)}%` }}
      />
    </div>
  );
}
