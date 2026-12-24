import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** Soft tag: tinted background, text in the same hue. */
const tones = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-500/15",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  warning: "bg-amber-50 text-amber-700 ring-amber-600/20",
  danger: "bg-rose-50 text-rose-700 ring-rose-600/15",
  info: "bg-sky-50 text-sky-700 ring-sky-600/15",
  accent: "bg-accent-50 text-accent-700 ring-accent-600/15",
  dark: "bg-ink-950 text-white ring-ink-950",
};

export type BadgeTone = keyof typeof tones;

export function Badge({ tone = "neutral", children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone], className)}>
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, BadgeTone> = {
  active: "success",
  connected: "success",
  completed: "success",
  ready: "success",
  published: "success",
  accepted: "success",
  resolved: "success",
  pending: "warning",
  processing: "info",
  generating: "info",
  in_review: "info",
  draft: "neutral",
  open: "neutral",
  internal: "neutral",
  client: "accent",
  inactive: "neutral",
  archived: "neutral",
  paused: "warning",
  invited: "warning",
  expired: "warning",
  suspended: "danger",
  revoked: "danger",
  failed: "danger",
  error: "danger",
  dismissed: "neutral",
  disabled: "danger",
  closed: "neutral",
  unknown: "neutral",
};

const STATUS_LABELS: Record<string, string> = {
  in_review: "In review",
  client: "Shared with client",
  internal: "Internal",
  manual_sync: "Manual",
  daily_sync: "Daily",
  backfill: "Backfill",
};

/** Status pill: white, outlined, with a dot and text in the status colour. */
const STATUS_TEXT: Record<BadgeTone, string> = {
  neutral: "text-slate-600",
  success: "text-emerald-700",
  warning: "text-amber-700",
  danger: "text-rose-700",
  info: "text-sky-700",
  accent: "text-accent-700",
  dark: "text-ink-950",
};

export function statusLabel(status: string) {
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  const value = (status ?? "unknown").toLowerCase();
  const tone = STATUS_TONES[value] ?? "neutral";
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium", STATUS_TEXT[tone], className)}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {statusLabel(value)}
    </span>
  );
}

const SEVERITY_STYLES: Record<string, string> = {
  critical: "bg-rose-600 text-white ring-rose-600",
  high: "bg-orange-50 text-orange-700 ring-orange-600/20",
  medium: "bg-amber-50 text-amber-700 ring-amber-600/20",
  low: "bg-sky-50 text-sky-700 ring-sky-600/15",
  info: "bg-slate-100 text-slate-600 ring-slate-500/15",
};

export function SeverityBadge({ severity }: { severity: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset", SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.info)}>
      {severity}
    </span>
  );
}

export function ProviderBadge({ provider }: { provider: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-600">
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", provider === "meta" ? "bg-[#1877f2]" : "bg-[#34a853]")} />
      {provider === "meta" ? "Meta Ads" : provider === "google" ? "Google Ads" : provider}
    </span>
  );
}
