import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";
import { flash } from "@/components/ui/Flash";
import { Toggle } from "@/components/ui/Toggle";
import { registryApi } from "@/lib/api/endpoints";
import type { Model } from "@/lib/api/types";

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Set a model's list prices; optionally give past calls without a cost one from their stored tokens. */
export function PricesDialog({
  model: m,
  open,
  onClose,
}: {
  model: Model;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [backfill, setBackfill] = useState(true);
  useEffect(() => {
    if (!open) return;
    setInput(
      m.input_price_per_mtok === null || m.input_price_per_mtok === undefined
        ? ""
        : String(Number(m.input_price_per_mtok)),
    );
    setOutput(
      m.output_price_per_mtok === null || m.output_price_per_mtok === undefined
        ? ""
        : String(Number(m.output_price_per_mtok)),
    );
    setBackfill(true);
  }, [open, m.input_price_per_mtok, m.output_price_per_mtok]);

  const save = useMutation({
    mutationFn: () =>
      registryApi.setPrices(m.slug, {
        input_price_per_mtok: num(input),
        output_price_per_mtok: num(output),
        backfill,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      const filled = r.results_filled + r.judge_calls_filled;
      flash({
        title: "Prices saved",
        body: filled
          ? `Filled in the cost of ${r.results_filled.toLocaleString()} model calls and ${r.judge_calls_filled.toLocaleString()} judge calls.`
          : undefined,
      });
      onClose();
    },
  });

  const bad = [input, output].some((v) => v.trim() !== "" && !(Number(v) >= 0));
  const both = input.trim() !== "" && output.trim() !== "";
  return (
    <Dialog open={open} onClose={onClose} title={`${m.display_name} · Prices`}>
      <div className="space-y-5">
        <p className="text-sm text-stone-600">
          USD per 1 million tokens, from the provider's pricing page. Thinking
          tokens are billed as output.
        </p>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Input price">
            <input
              type="number"
              min={0}
              step="0.01"
              className={`${inputClass} w-full`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. 1.25"
            />
          </Field>
          <Field label="Output price">
            <input
              type="number"
              min={0}
              step="0.01"
              className={`${inputClass} w-full`}
              value={output}
              onChange={(e) => setOutput(e.target.value)}
              placeholder="e.g. 10"
            />
          </Field>
        </div>
        <Toggle
          checked={backfill}
          onChange={setBackfill}
          disabled={!both}
          label={
            <span>
              Fill in costs for past runs and judge calls
              <span className="block text-xs text-stone-500">
                Only calls with no cost yet, worked out from their stored
                tokens. Costs already recorded are kept.
              </span>
            </span>
          }
        />
        {!both && (
          <p className="-mt-3 text-xs text-stone-500">Enter both prices to fill in past costs.</p>
        )}
        {bad && (
          <p className="text-sm text-rose-700">Prices must be zero or more.</p>
        )}
        {save.error && (
          <Banner tone="error" compact>
            {(save.error as Error).message}
          </Banner>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={bad}
            onClick={() => save.mutate()}
          >
            Save prices
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
