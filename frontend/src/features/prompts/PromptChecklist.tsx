import clsx from "clsx";
import { AlertTriangle, CheckCircle2, MinusCircle } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";

import type { CheckItem } from "./promptCheck";

const ICON = { done: CheckCircle2, review: AlertTriangle, skip: MinusCircle };
const ICON_CLASS = {
  done: "text-emerald-600",
  review: "text-amber-600",
  skip: "text-stone-400",
};

/** The caching and format checks for the draft, as a checklist with a score. */
export function PromptChecklist({
  items,
  empty,
}: {
  items: CheckItem[];
  empty: boolean;
}) {
  const counted = items.filter((i) => i.status !== "skip");
  const done = counted.filter((i) => i.status === "done").length;
  const share = counted.length ? done / counted.length : 0;
  return (
    <Card>
      <CardHeader
        title="Prompt checklist"
        subtitle={
          empty ? "Write a user template to check it." : "Updates as you type."
        }
        actions={
          !empty && (
            <span className="text-sm font-semibold tabular-nums text-stone-900">
              {done} of {counted.length} done
            </span>
          )
        }
      />
      {!empty && (
        <>
          <div className="px-5 pt-4">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-stone-100"
              aria-hidden
            >
              <div
                className={clsx(
                  "h-full rounded-full transition-[width]",
                  share === 1 ? "bg-emerald-500" : "bg-amber-500",
                )}
                style={{ width: `${share * 100}%` }}
              />
            </div>
          </div>
          <ul className="divide-y divide-line px-5 py-2">
            {items.map((i) => {
              const Icon = ICON[i.status];
              return (
                <li key={i.id} className="flex gap-3 py-3">
                  <Icon
                    className={clsx(
                      "mt-0.5 h-4 w-4 shrink-0",
                      ICON_CLASS[i.status],
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium text-stone-900">
                        {i.title}
                      </div>
                      <Badge
                        tone={
                          i.status === "done"
                            ? "green"
                            : i.status === "review"
                              ? "amber"
                              : "neutral"
                        }
                      >
                        {i.status === "done"
                          ? "Done"
                          : i.status === "review"
                            ? "Review"
                            : "Not used"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-500">{i.summary}</p>
                    {i.detail && (
                      <p className="mt-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs leading-relaxed text-amber-800">
                        {i.detail}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}
