import {
  Check,
  Copy,
  KeyRound,
  Plus,
  Trash2,
  UserX,
  UserCheck,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/Badge";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { ReloadButton } from "@/components/ui/ReloadButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Spinner } from "@/components/ui/States";

import {
  authApi,
  useMe,
  usePeopleMutation,
  useUsers,
  type Role,
  type User,
} from "./api";
import { initials } from "./UserMenu";
import { StampCell } from "@/components/ui/StampCell";

/** Admins choose who can sign in. */
export function PeoplePage() {
  const me = useMe().data;
  const users = useUsers();
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<{
    email: string;
    password: string;
  } | null>(null);
  const [removing, setRemoving] = useState<User | null>(null);
  const update = usePeopleMutation(
    (a: { id: string; body: Partial<Pick<User, "role" | "is_active">> }) =>
      authApi.updateUser(a.id, a.body),
  );
  const reset = usePeopleMutation((u: User) => authApi.resetPassword(u.id));
  const remove = usePeopleMutation((u: User) => authApi.removeUser(u.id));
  const error = update.error ?? reset.error ?? remove.error;

  if (users.isLoading) return <Spinner />;
  if (users.error) return <ErrorState error={users.error} />;

  return (
    <>
      <PageHeader
        title="People"
        description="Only people listed here can sign in, with a password or with the Google account for their email. Admins can also manage this list."
        actions={
          <div className="flex items-center gap-2">
            <ReloadButton onReload={() => users.refetch()} busy={users.isFetching} />
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add person
            </Button>
          </div>
        }
      />
      {error && (
        <Banner tone="error" className="mb-4">
          {(error as Error).message}
        </Banner>
      )}
      <Card>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Person</th>
                <th>Signs in with</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last signed in</th>
                <th>Created</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.data!.map((u) => {
                const self = u.id === me?.id;
                return (
                  <tr key={u.id} className={u.is_active ? "" : "opacity-60"}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-tile text-xs font-semibold text-brand-700">
                          {initials(u)}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-medium text-stone-900">
                            {u.name || u.email}{" "}
                            {self && (
                              <span className="text-xs font-normal text-stone-400">
                                (you)
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-stone-500">
                            {u.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="flex flex-wrap gap-1">
                        {u.has_google && <Badge>Google</Badge>}
                        {u.has_password && <Badge>Password</Badge>}
                        {!u.has_google && !u.has_password && (
                          <span className="text-xs text-stone-500">
                            Google, on first sign-in
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      <Select
                        size="sm"
                        className="w-28"
                        value={u.role}
                        disabled={self}
                        onChange={(e) =>
                          update.mutate({
                            id: u.id,
                            body: { role: e.target.value as Role },
                          })
                        }
                        aria-label={`Role for ${u.email}`}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </Select>
                    </td>
                    <td>
                      {u.is_active ? (
                        <Badge tone="green">Active</Badge>
                      ) : (
                        <Badge>Disabled</Badge>
                      )}
                    </td>
                    <StampCell iso={u.last_login_at} empty="Never" />
                    <StampCell iso={u.created_at} />
                    <td>
                      <div className="flex justify-end gap-1">
                        <IconButton
                          title="Reset password"
                          onClick={() =>
                            reset.mutate(u, {
                              onSuccess: (r) =>
                                setShown({
                                  email: u.email,
                                  password: r.password,
                                }),
                            })
                          }
                        >
                          <KeyRound className="h-4 w-4" />
                        </IconButton>
                        {!self && (
                          <IconButton
                            title={u.is_active ? "Disable" : "Enable"}
                            onClick={() =>
                              update.mutate({
                                id: u.id,
                                body: { is_active: !u.is_active },
                              })
                            }
                          >
                            {u.is_active ? (
                              <UserX className="h-4 w-4" />
                            ) : (
                              <UserCheck className="h-4 w-4" />
                            )}
                          </IconButton>
                        )}
                        {!self && (
                          <IconButton
                            title="Remove"
                            onClick={() => setRemoving(u)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <AddPersonDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(email, password) => password && setShown({ email, password })}
      />
      <PasswordDialog shown={shown} onClose={() => setShown(null)} />
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.email}?`}
      >
        <div className="space-y-4 text-sm text-stone-600">
          <p>
            They're signed out everywhere and can't sign in again unless someone
            adds them back. Their past work stays.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() =>
                removing &&
                remove.mutate(removing, { onSuccess: () => setRemoving(null) })
              }
            >
              <Trash2 className="h-4 w-4" /> Remove
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

function IconButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
    >
      {children}
    </button>
  );
}

function AddPersonDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (email: string, password: string | null) => void;
}) {
  const [form, setForm] = useState({
    email: "",
    name: "",
    role: "member" as Role,
    with_password: true,
  });
  const add = usePeopleMutation(authApi.addUser);
  const close = () => {
    setForm({ email: "", name: "", role: "member", with_password: true });
    add.reset();
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate(form, {
      onSuccess: (r) => {
        close();
        onAdded(r.user.email, r.password);
      },
    });
  };
  return (
    <Dialog open={open} onClose={close} title="Add person">
      <form onSubmit={submit} className="space-y-4">
        {add.error && (
          <Banner tone="error">{(add.error as Error).message}</Banner>
        )}
        <Field label="Email">
          <input
            className={`${inputClass} w-full`}
            type="email"
            required
            autoFocus
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          />
        </Field>
        <Field label="Name">
          <input
            className={`${inputClass} w-full`}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
        </Field>
        <Field label="Role" hint="Admins can also add and remove people.">
          <Select
            className={`${inputClass} w-full`}
            value={form.role}
            onChange={(e) =>
              setForm((f) => ({ ...f, role: e.target.value as Role }))
            }
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </Select>
        </Field>
        <label className="flex items-start gap-2.5 text-sm text-stone-700">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-brand-700"
            checked={form.with_password}
            onChange={(e) =>
              setForm((f) => ({ ...f, with_password: e.target.checked }))
            }
          />
          <span>
            Create a password for them
            <span className="block text-xs text-stone-500">
              Shown once after adding. Leave off if they'll sign in with Google.
            </span>
          </span>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={add.isPending}>
            Add person
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PasswordDialog({
  shown,
  onClose,
}: {
  shown: { email: string; password: string } | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const close = () => {
    setCopied(false);
    onClose();
  };
  return (
    <Dialog open={!!shown} onClose={close} title="Password for sign-in">
      <div className="space-y-4 text-sm">
        <Banner tone="warning">
          This is the only time it's shown. Send it to {shown?.email} privately.
        </Banner>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-md border border-line bg-tile px-3 py-2 font-mono text-sm text-stone-900">
            {shown?.password}
          </code>
          <Button
            variant="secondary"
            onClick={() =>
              shown &&
              navigator.clipboard
                .writeText(shown.password)
                .then(() => setCopied(true))
            }
          >
            {copied ? (
              <Check className="h-4 w-4" />
            ) : (
              <Copy className="h-4 w-4" />
            )}{" "}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <div className="flex justify-end">
          <Button onClick={close}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}
