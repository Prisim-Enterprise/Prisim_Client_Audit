import { ArrowDownUp, ArrowUpRight, CalendarDays, ChevronDown, Minus, Search, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { relativeTime } from "../../lib/analytics";
import { cn } from "../../lib/utils";
import { Badge, type BadgeTone } from "../ui/Badge";
import { Card } from "../ui/Card";

/** A link that looks like a small outlined button. */
export const linkButton = "inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-ink-900 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";
export const primaryLinkButton = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-accent-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 sm:min-h-9";
export const secondaryLinkButton = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-ink-900 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 sm:min-h-9";

/** Updates panel on the left, the overview on the right; stacked on small screens. */
export function DashboardShell({ feed, children }: { feed: ReactNode; children: ReactNode }) {
  return (
    <div className="-mx-4 -my-6 flex min-h-[calc(100vh-4rem)] flex-col sm:-mx-6 lg:-mx-8 xl:flex-row">
      <div className="order-2 border-t border-slate-200 xl:order-1 xl:w-[340px] xl:shrink-0 xl:border-r xl:border-t-0">{feed}</div>
      <div className="order-1 min-w-0 flex-1 space-y-5 px-4 py-6 sm:px-6 lg:px-8 xl:order-2">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- trends

export type Trend = { label: string; direction: "up" | "down" | "flat"; good?: boolean; title?: string };

/** Second half of a series against the first half, as a percentage. Null when there is nothing to compare. */
export function halfOverHalf(values: Array<number | null>, goodWhenUp?: boolean): Trend | null {
  const known = values.map((value) => value ?? 0);
  const middle = Math.floor(known.length / 2);
  const before = known.slice(0, middle).reduce((sum, value) => sum + value, 0);
  const after = known.slice(known.length - middle).reduce((sum, value) => sum + value, 0);
  if (middle === 0 || before <= 0) return null;
  const change = ((after - before) / before) * 100;
  const direction = Math.abs(change) < 0.05 ? "flat" : change > 0 ? "up" : "down";
  return {
    label: `${Math.abs(change).toFixed(1)}%`,
    direction,
    good: goodWhenUp === undefined || direction === "flat" ? undefined : (direction === "up") === goodWhenUp,
    title: `Last ${middle} days against the ${middle} days before`,
  };
}

export function TrendPill({ trend }: { trend: Trend }) {
  const Icon = trend.direction === "up" ? TrendingUp : trend.direction === "down" ? TrendingDown : Minus;
  const tone = trend.good === undefined
    ? "border-slate-300 bg-slate-50 text-slate-700"
    : trend.good ? "border-emerald-600/40 bg-emerald-50 text-emerald-700" : "border-rose-600/40 bg-rose-50 text-rose-700";
  return (
    <span title={trend.title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums", tone)}>
      <Icon aria-hidden="true" className="h-3.5 w-3.5" />
      <span className="sr-only">{trend.direction === "up" ? "Up " : trend.direction === "down" ? "Down " : ""}</span>
      {trend.label}
    </span>
  );
}

/** Small line with a soft fill and a dot on the latest value. Decorative: the number beside it carries the meaning. */
export function Sparkline({ values, width = 112, height = 48 }: { values: number[]; width?: number; height?: number }) {
  const id = useId();
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pad = 6;
  const points = values.map((value, index) => ({
    x: pad + (index / (values.length - 1)) * (width - pad * 2),
    y: max === min ? height / 2 : pad + (1 - (value - min) / span) * (height - pad * 2),
  }));
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  return (
    <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 self-end">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#2563eb" stopOpacity={0.28} />
          <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${line} L${last.x.toFixed(1)},${height} L${points[0].x.toFixed(1)},${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="#2563eb" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last.x} cy={last.y} r={3} fill="#fff" stroke="#2563eb" strokeWidth={1.75} />
    </svg>
  );
}

/** Label, big number, a trend pill and a sparkline. */
export function MetricTile({ label, value, trend, detail, series }: { label: string; value: ReactNode; trend?: Trend | null; detail?: string; series?: number[] }) {
  return (
    <Card className="flex min-h-[124px] flex-col overflow-hidden py-4 pl-5 pr-3">
      <p className="text-[13px] leading-5 text-slate-500">{label}</p>
      <p className="mt-1 whitespace-nowrap text-[22px] font-semibold leading-7 tracking-tight tabular-nums text-ink-950">{value}</p>
      <div className="mt-auto flex items-end justify-between gap-2 pt-2">
        <div className="flex min-w-0 flex-col items-start gap-1">
          {trend && <TrendPill trend={trend} />}
          {detail && <span className="max-w-full truncate text-xs text-slate-500">{detail}</span>}
        </div>
        {series && <Sparkline values={series} />}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- controls

export function SegmentedControl<T extends string>({ value, onChange, items, label }: { value: T; onChange: (value: T) => void; items: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
          className={cn(
            "rounded-md px-3 py-1 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
            value === item.value ? "bg-white text-ink-950 shadow-sm" : "text-slate-600 hover:text-ink-950",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="relative w-full sm:w-56">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-[13px] text-ink-950 shadow-sm outline-none placeholder:text-slate-400 focus:border-accent-500 focus:ring-2 focus:ring-accent-100"
      />
    </div>
  );
}

/** Compact filter that reads "Status: All". */
export function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  const id = useId();
  return (
    <div className="relative inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white text-[13px] shadow-sm focus-within:border-accent-500 focus-within:ring-2 focus-within:ring-accent-100">
      <label htmlFor={id} className="pl-2.5 font-medium text-ink-900">{label}:</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="h-full max-w-40 appearance-none bg-transparent pl-1.5 pr-7 text-slate-600 outline-none">
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
    </div>
  );
}

/** Small outlined chip showing the period a card covers. */
export function PeriodChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-ink-900 shadow-sm">
      <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-slate-500" /> {children}
    </span>
  );
}

// ---------------------------------------------------------------- bar chart

function niceMax(value: number) {
  if (value <= 0) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const scaled = value / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 4 ? 4 : scaled <= 8 ? 8 : 10) * power;
}

/** One bar per day. A single series, so the card title names it and there is no legend. */
export function BarChart({ points, format, label, height = 220, whole = false }: { points: Array<{ date: string; value: number }>; format: (value: number) => string; label: string; height?: number; /** Counts: keep every axis tick a whole number. */ whole?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  if (points.length === 0) return null;

  const highest = Math.max(0, ...points.map((point) => point.value));
  const max = whole ? Math.ceil(Math.max(4, highest) / 4) * 4 : niceMax(highest);
  // Room for the widest axis label.
  const padding = { top: 10, right: 4, bottom: 24, left: Math.max(28, format(max).length * 6.5 + 14) };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const step = innerWidth / points.length;
  const barWidth = Math.max(2, Math.min(10, step * 0.55));
  const baseline = padding.top + innerHeight;
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerWidth / 64))));
  const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const active = hover === null ? null : points[hover];

  return (
    <div ref={ref} className="relative w-full">
      <svg
        role="img"
        aria-label={`${label} by day, ${day(points[0].date)} to ${day(points[points.length - 1].date)}`}
        width={width}
        height={height}
        className="block select-none"
        onMouseMove={(event) => {
          const x = event.clientX - event.currentTarget.getBoundingClientRect().left - padding.left;
          setHover(Math.min(points.length - 1, Math.max(0, Math.floor(x / step))));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const y = baseline - tick * innerHeight;
          return (
            <g key={tick}>
              <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="#e5e7eb" strokeWidth={1} strokeDasharray={tick === 0 ? undefined : "2 4"} />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" className="fill-slate-500 text-[11px] tabular-nums">{format(max * tick)}</text>
            </g>
          );
        })}
        {points.map((point, index) => {
          const x = padding.left + index * step + (step - barWidth) / 2;
          const barHeight = (point.value / max) * innerHeight;
          return (
            <g key={point.date}>
              {point.value > 0
                ? <rect x={x} y={baseline - barHeight} width={barWidth} height={barHeight} rx={Math.min(2, barWidth / 2)} fill={hover === index ? "#15803d" : "#16a34a"} />
                : <circle cx={x + barWidth / 2} cy={baseline} r={1.5} fill="#cbd5e1" />}
              {index % labelEvery === 0 && (
                <text x={x + barWidth / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[11px]">{day(point.date)}</text>
              )}
            </g>
          );
        })}
      </svg>
      {active && hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: Math.min(Math.max(padding.left + hover * step - 50, 0), width - 130) }}
        >
          <p className="text-slate-500">{day(active.date)}</p>
          <p className="font-semibold tabular-nums text-ink-950">{format(active.value)}</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- list card

export type ListCardItem = { id: string; icon: ReactNode; label: string; detail?: ReactNode; badge?: ReactNode; to: string; action: string };

/** Short list of things to open, each with its own button, and one wide button underneath. */
export function ListCard({ title, description, items, empty, footer }: { title: string; description?: string; items: ListCardItem[]; empty: string; footer: { label: string; to: string } }) {
  return (
    <Card className="flex min-w-0 flex-col">
      <div className="border-b border-slate-200 px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink-950">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] leading-5 text-slate-500">{description}</p>}
      </div>
      {items.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-5 py-8 text-center text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="flex-1 divide-y divide-slate-100 px-5">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 [&>svg]:h-4 [&>svg]:w-4">{item.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink-950">{item.label}</span>
                {item.detail && <span className="block truncate text-xs text-slate-500">{item.detail}</span>}
              </span>
              {item.badge}
              <Link to={item.to} aria-label={`${item.action} ${item.label}`} className={linkButton}>
                {item.action} <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="p-4 pt-2">
        <Link to={footer.to} className={cn(linkButton, "min-h-9 w-full text-sm")}>{footer.label}</Link>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- updates feed

export type FeedEntry = {
  id: string;
  /** ISO timestamp of the event. */
  at: string;
  /** What it is: Audit, Content, Sync, Report. */
  kind: string;
  /** Tailwind background class for the dot before the kind. */
  dot: string;
  status: string;
  tone: BadgeTone;
  /** Whose update it is; its first letter is the avatar. */
  who: string;
  text: string;
  to: string;
  /** Waiting on the person looking at the feed. */
  open: boolean;
  /** Finished: nothing more to do. */
  done: boolean;
};

type FeedTab = "open" | "all" | "done";

const feedDate = (value: string) => {
  const date = new Date(value);
  return `${date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${date.getFullYear()}`;
};

/** Everything that happened, newest first, grouped by day. */
export function UpdatesFeed({ entries, loading, openLabel = "Needs action" }: { entries: FeedEntry[]; loading?: boolean; openLabel?: string }) {
  const [chosen, setChosen] = useState<FeedTab | null>(null);
  const [oldestFirst, setOldestFirst] = useState(false);
  const open = entries.filter((entry) => entry.open);
  const done = entries.filter((entry) => entry.done);
  // Start on what needs attention; fall back to everything when nothing does.
  const tab: FeedTab = chosen ?? (open.length > 0 ? "open" : "all");
  const tabs: Array<{ value: FeedTab; label: string; count: number }> = [
    { value: "open", label: openLabel, count: open.length },
    { value: "all", label: "All", count: entries.length },
    { value: "done", label: "Done", count: done.length },
  ];
  const shown = [...(tab === "open" ? open : tab === "done" ? done : entries)]
    .sort((a, b) => (oldestFirst ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)))
    .slice(0, 30);
  const groups: Array<{ date: string; items: FeedEntry[] }> = [];
  for (const entry of shown) {
    const date = feedDate(entry.at);
    const group = groups[groups.length - 1];
    if (group && group.date === date) group.items.push(entry);
    else groups.push({ date, items: [entry] });
  }

  return (
    <section aria-label="Updates">
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-6">
        <h2 className="text-[20px] font-semibold leading-7 tracking-tight text-ink-950">Updates</h2>
        <button type="button" onClick={() => setOldestFirst(!oldestFirst)} aria-label={`Sort updates: ${oldestFirst ? "oldest" : "newest"} first`} className={linkButton}>
          {oldestFirst ? "Oldest" : "Newest"} <ArrowDownUp aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
      <div role="group" aria-label="Filter updates" className="flex gap-4 border-b border-slate-200 px-5">
        {tabs.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={tab === item.value}
            onClick={() => setChosen(item.value)}
            className={cn(
              "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
              tab === item.value ? "border-accent-600 font-semibold text-ink-950" : "border-transparent font-medium text-slate-500 hover:text-ink-950",
            )}
          >
            {item.label}
            <span className="rounded-md border border-slate-200 bg-white px-1.5 text-xs font-medium tabular-nums text-slate-600">{item.count}</span>
          </button>
        ))}
      </div>
      {loading ? (
        <p role="status" className="px-5 py-8 text-sm text-slate-500">Loading updates…</p>
      ) : groups.length === 0 ? (
        <p className="px-5 py-8 text-sm text-slate-500">{tab === "open" ? "Nothing is waiting for you." : "No updates yet."}</p>
      ) : (
        groups.map((group) => (
          <div key={group.date}>
            <p className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2 text-[13px] text-slate-700">
              <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-slate-500" />
              {group.date}
              <span className="ml-auto font-medium tabular-nums text-ink-950">{group.items.length}</span>
            </p>
            <ul>
              {group.items.map((entry) => (
                <li key={entry.id} className="border-b border-slate-200">
                  <Link to={entry.to} className="block px-5 py-3.5 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", entry.dot)} />
                      <span className="text-sm font-medium text-ink-950">{entry.kind}</span>
                      <Badge tone={entry.tone}>{entry.status}</Badge>
                      <span className="ml-auto whitespace-nowrap text-xs text-slate-500">{relativeTime(entry.at)}</span>
                    </span>
                    <span className="mt-2 flex items-center gap-2">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-700">{entry.who.slice(0, 1).toUpperCase()}</span>
                      <span className="truncate text-sm text-slate-700">{entry.text}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

// ---------------------------------------------------------------- day series

/** The last `days` calendar days (UTC), oldest first, as YYYY-MM-DD. */
export function lastDays(days: number, now = Date.now()): string[] {
  return Array.from({ length: days }, (_, index) => new Date(now - (days - 1 - index) * 86_400_000).toISOString().slice(0, 10));
}

/** How many of the timestamps fall on each of the given days. */
export function countByDay(dates: string[], timestamps: Array<string | null | undefined>): Array<{ date: string; value: number }> {
  const counts = new Map(dates.map((date) => [date, 0]));
  for (const timestamp of timestamps) {
    const day = timestamp?.slice(0, 10);
    if (day && counts.has(day)) counts.set(day, counts.get(day)! + 1);
  }
  return dates.map((date) => ({ date, value: counts.get(date)! }));
}

// ---------------------------------------------------------------- page building blocks

/** The row of figures at the top of a page. */
export function MetricRow({ label, children }: { label: string; children: ReactNode }) {
  return <section aria-label={label} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</section>;
}

/** A card whose header holds a title, search and filters, with a table or list underneath. */
export function TableCard({ title, toolbar, tabs, footer, children }: { title: string; toolbar?: ReactNode; tabs?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
        <h2 className="text-[15px] font-semibold text-ink-950">{title}</h2>
        {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
      </div>
      {tabs && <div className="px-3">{tabs}</div>}
      <div className={tabs ? undefined : "border-t border-slate-200"}>{children}</div>
      {footer && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-2.5 text-[13px] text-slate-500">{footer}</div>}
    </Card>
  );
}

/** A bar chart in a card: a control or title on the left, the period on the right, a total above the bars. */
export function ChartCard({ control, period, total, unit, trend, children }: { control: ReactNode; period: ReactNode; total: ReactNode; unit: string; trend?: Trend | null; children: ReactNode }) {
  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
        {control}
        <PeriodChip>{period}</PeriodChip>
      </div>
      <div className="px-5 pb-3 pt-4">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-[22px] font-semibold leading-7 tracking-tight tabular-nums text-ink-950">{total}</span>
          <span className="text-sm text-slate-500">{unit}</span>
          {trend && <TrendPill trend={trend} />}
        </p>
        <div className="mt-3">{children}</div>
      </div>
    </Card>
  );
}

export const shortDay = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
