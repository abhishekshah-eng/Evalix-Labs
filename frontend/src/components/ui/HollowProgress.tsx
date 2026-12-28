/** Progress as a green-outlined bar: black for done, red for failed. */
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
      className="flex h-2.5 w-full overflow-hidden rounded-full border-2 border-emerald-500"
      role="progressbar"
      aria-valuenow={done + failed}
      aria-valuemax={total}
    >
      <div
        className="bg-stone-900 transition-all"
        style={{ width: `${pct(done)}%` }}
      />
      <div
        className="bg-rose-500 transition-all"
        style={{ width: `${pct(failed)}%` }}
      />
    </div>
  );
}
