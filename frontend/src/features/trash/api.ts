import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api/client";

export type TrashKind =
  | "models"
  | "datasets"
  | "collections"
  | "prompts"
  | "judges"
  | "configs"
  | "benchmarks"
  | "experiments"
  | "runs";

export const KINDS: {
  kind: TrashKind;
  label: string;
  one: string;
  path: (id: string) => string;
}[] = [
  {
    kind: "models",
    label: "Models",
    one: "model",
    path: (id) => `/models/${id}`,
  },
  {
    kind: "datasets",
    label: "Datasets",
    one: "dataset",
    path: (id) => `/datasets/${id}`,
  },
  {
    kind: "collections",
    label: "Collections",
    one: "collection",
    path: (id) => `/collections/${id}`,
  },
  {
    kind: "prompts",
    label: "Prompts",
    one: "prompt",
    path: (id) => `/prompts/${id}`,
  },
  {
    kind: "judges",
    label: "Judges",
    one: "judge",
    path: (id) => `/evaluators/judges/${id}`,
  },
  {
    kind: "configs",
    label: "Configs",
    one: "config",
    path: (id) => `/configs/${encodeURIComponent(id)}`,
  },
  {
    kind: "benchmarks",
    label: "Benchmarks",
    one: "benchmark",
    path: (id) => `/benchmarks/${id}`,
  },
  {
    kind: "experiments",
    label: "Experiments",
    one: "experiment",
    path: (id) => `/experiments/${id}`,
  },
  {
    kind: "runs",
    label: "Runs",
    one: "run",
    path: (id) => `/runs/${id}`,
  },
];
export const kindInfo = (k: TrashKind) => KINDS.find((x) => x.kind === k)!;

export interface TrashItem {
  kind: TrashKind;
  ident: string;
  name: string;
  deleted_at: string;
  purge_at: string;
  kept_because: string | null;
}
export interface TrashList {
  retention_days: number;
  counts: Record<TrashKind, number>;
  items: TrashItem[];
}
export interface PurgeResult {
  deleted: string[];
  kept: Record<string, string>;
}

const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(`/trash${path}`, { method: "POST", body });

export const trashApi = {
  list: () => apiFetch<TrashList>("/trash"),
  move: (kind: TrashKind, ids: string[]) =>
    post<{ count: number }>(`/${kind}`, { ids }),
  restore: (kind: TrashKind, ids: string[]) =>
    post<{ count: number }>(`/${kind}/restore`, { ids }),
  purge: (kind: TrashKind, ids: string[]) =>
    post<PurgeResult>(`/${kind}/purge`, { ids }),
  empty: () => post<PurgeResult>("/empty"),
};

export const useTrash = () =>
  useQuery({ queryKey: ["trash"], queryFn: trashApi.list });

/** Trash changes what every list shows, so refresh everything afterwards. */
function useTrashMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => qc.invalidateQueries(),
  });
}

export const useMoveToTrash = () =>
  useTrashMutation((a: { kind: TrashKind; ids: string[] }) =>
    trashApi.move(a.kind, a.ids),
  );
export const useRestore = () =>
  useTrashMutation((a: { kind: TrashKind; ids: string[] }) =>
    trashApi.restore(a.kind, a.ids),
  );
export const usePurge = () =>
  useTrashMutation((a: { kind: TrashKind; ids: string[] }) =>
    trashApi.purge(a.kind, a.ids),
  );
export const useEmptyTrash = () => useTrashMutation(() => trashApi.empty());
