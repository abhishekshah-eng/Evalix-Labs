import { RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { BulkBar } from "@/components/ui/Selection";
import { Dialog } from "@/components/ui/Dialog";
import { flash } from "@/components/ui/Flash";
import { ErrorState } from "@/components/ui/States";
import { fmtDate } from "@/lib/format";

import {
  kindInfo,
  useMoveToTrash,
  useRestore,
  useTrash,
  type TrashKind,
} from "./api";

/** Confirms moving one or more items to the Trash. */
export function MoveToTrashDialog({
  open,
  onClose,
  kind,
  items,
  onDone,
  flashPath,
}: {
  open: boolean;
  onClose: () => void;
  kind: TrashKind;
  items: { id: string; name: string }[];
  onDone?: () => void;
  /** Page the confirmation banner shows on (default: this one). */
  flashPath?: string;
}) {
  const move = useMoveToTrash();
  const days = useTrash().data?.retention_days ?? 14;
  const info = kindInfo(kind);
  const one = items.length === 1;
  const close = () => {
    move.reset();
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={
        one
          ? `Delete ${items[0].name}?`
          : `Delete ${items.length} ${info.label.toLowerCase()}?`
      }
    >
      <div className="space-y-4 text-sm text-stone-600">
        <p>
          {one
            ? `This ${info.one} moves`
            : `These ${info.label.toLowerCase()} move`}{" "}
          to the{" "}
          <Link className="link" to="/trash">
            Trash
          </Link>
          . You can restore {one ? "it" : "them"} for {days} days; after that{" "}
          {one ? "it is" : "they are"} deleted for good. Past results that used{" "}
          {one ? "it" : "them"} are kept.
        </p>
        {!one && (
          <ul className="max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-stone-800">
            {items.map((i) => (
              <li key={i.id}>{i.name}</li>
            ))}
          </ul>
        )}
        {move.error && <ErrorState error={move.error} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={move.isPending}
            onClick={() =>
              move.mutate(
                { kind, ids: items.map((i) => i.id) },
                {
                  onSuccess: () => {
                    const what =
                      items.length === 1
                        ? `“${items[0]!.name}”`
                        : `${items.length} ${kindInfo(kind).label.toLowerCase()}`;
                    flash({
                      title: `Moved ${what} to Trash`,
                      body: "Items in the Trash are deleted for good after 14 days.",
                      action: <UndoTrash kind={kind} ids={items.map((i) => i.id)} />,
                      path: flashPath,
                    });
                    close();
                    onDone?.();
                  },
                },
              )
            }
          >
            <Trash2 className="h-4 w-4" /> Move to Trash
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Puts items back from the Trash, from the banner shown after deleting. */
function UndoTrash({ kind, ids }: { kind: TrashKind; ids: string[] }) {
  const restore = useRestore();
  const navigate = useNavigate();
  const info = kindInfo(kind);
  return (
    <span className="flex items-center gap-3">
      <button
        className="underline underline-offset-2 hover:no-underline disabled:opacity-60"
        disabled={restore.isPending}
        onClick={() =>
          restore.mutate(
            { kind, ids },
            {
              onSuccess: () => {
                const to = ids.length === 1 ? info.path(ids[0]!) : window.location.pathname;
                flash({ title: "Restored from Trash", path: to.split("?")[0] });
                if (ids.length === 1) navigate(to);
              },
            },
          )
        }
      >
        Undo
      </button>
      <Link to="/trash" className="underline underline-offset-2 hover:no-underline">
        View Trash
      </Link>
    </span>
  );
}

/** Delete button for a detail page: confirms, then returns to the list. */
export function DeleteButton({
  kind,
  id,
  name,
  back,
}: {
  kind: TrashKind;
  id: string;
  name: string;
  back: string;
}) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" /> Delete
      </Button>
      <MoveToTrashDialog
        open={open}
        onClose={() => setOpen(false)}
        kind={kind}
        items={[{ id, name }]}
        flashPath={back.split("?")[0]}
        onDone={() => navigate(back)}
      />
    </>
  );
}

/** Shown on a detail page whose item is in the Trash. */
export function InTrashBanner({
  kind,
  id,
  deletedAt,
}: {
  kind: TrashKind;
  id: string;
  deletedAt: string | null | undefined;
}) {
  const restore = useRestore();
  const days = useTrash().data?.retention_days ?? 14;
  if (!deletedAt) return null;
  const purge = new Date(
    new Date(deletedAt).getTime() + days * 86_400_000,
  ).toISOString();
  return (
    <Banner
      tone="warning"
      className="mb-6"
      title={`This ${kindInfo(kind).one} is in the Trash`}
      action={
        <Button
          size="sm"
          variant="secondary"
          loading={restore.isPending}
          onClick={() => restore.mutate({ kind, ids: [id] })}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Restore
        </Button>
      }
    >
      It's hidden from lists and will be deleted for good on {fmtDate(purge)},
      unless a past experiment still uses it.
    </Banner>
  );
}

/** "3 selected · Delete · Clear" over a list; Delete confirms and moves them to the Trash. */
export function TrashBulkBar({
  kind,
  items,
  onClear,
  className,
}: {
  kind: TrashKind;
  items: { id: string; name: string }[];
  onClear: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <BulkBar count={items.length} onClear={onClear} className={className}>
        <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </Button>
      </BulkBar>
      <MoveToTrashDialog
        open={open}
        onClose={() => setOpen(false)}
        kind={kind}
        items={items}
        onDone={onClear}
      />
    </>
  );
}
