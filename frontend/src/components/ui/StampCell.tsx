import { fmtAgo, fmtStamp } from "@/lib/format";

/** A table cell with a date and time in IST; hovering shows how long ago. */
export function StampCell({
  iso,
  empty = "—",
}: {
  iso: string | null | undefined;
  empty?: string;
}) {
  return (
    <td
      className="whitespace-nowrap text-sm text-stone-600"
      title={iso ? fmtAgo(iso) : undefined}
    >
      {iso ? fmtStamp(iso) : empty}
    </td>
  );
}
