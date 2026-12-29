import { fmtDate } from "@/lib/format";
import type { AcceleratorFamily, GpuMachine, GpuSettings } from "@/lib/api/types";

export function bytes(n: number | null | undefined): string {
  if (n == null) return "—";
  const gb = n / 1024 ** 3;
  if (n < 1024 ** 2) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (gb < 1) return `${Math.round(n / 1024 ** 2)} MB`;
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  return gb >= 10 ? `${gb.toFixed(0)} GB` : `${gb.toFixed(1)} GB`;
}

export function familySummary(f: AcceleratorFamily): string {
  const counts = new Map<string, number>();
  f.devices.forEach((d) => counts.set(d.name, (counts.get(d.name) ?? 0) + 1));
  return [...counts]
    .map(([name, n]) => (n > 1 ? `${n} × ${name}` : name))
    .join(", ");
}

export function acceleratorSummary(m: GpuMachine): string {
  const fams = m.facts.accelerators ?? [];
  return fams.length ? fams.map(familySummary).join("; ") : "—";
}

export function vllmSummary(m: GpuMachine): string {
  const installs = m.facts.vllm_installs ?? [];
  if (!installs.length) return m.last_checked_at ? "None found" : "—";
  return [...new Set(installs.map((i) => i.version.replace(/^v/, "")))].join(
    ", ",
  );
}

export function ago(iso: string | null): string {
  if (!iso) return "Never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return fmtDate(iso);
}

/** Logo vendor for a machine: its accelerator's vendor, or its CPU maker for CPU-only machines. */
export function machineVendor(m: GpuMachine, s: GpuSettings | undefined): string {
  const fams = m.facts.accelerators ?? [];
  const acc = fams.find((f) => !f.fallback);
  if (acc) return familyVendor(acc.id, s);
  const cpu = m.facts.cpu_model ?? "";
  const hit = Object.entries(s?.cpu_vendors ?? {}).find(([, pattern]) => cpu && new RegExp(pattern).test(cpu));
  return hit?.[0] ?? "cpu";
}

export const familyVendor = (id: string, s: GpuSettings | undefined) =>
  s?.accelerators.find((a) => a.id === id)?.vendor ?? id;
