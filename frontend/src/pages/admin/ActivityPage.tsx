import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { useMemo, useState } from "react";
import { BarChart, ChartCard, countByDay, FilterSelect, halfOverHalf, lastDays, MetricRow, MetricTile, plural, SearchInput, shortDay, TableCard } from "../../components/dashboard/Dashboard";
import { EmptyState, PageHeader, QueryView } from "../../components/ui/States";
import { formatDateTime } from "../../lib/analytics";
import { queryKeys, useApi } from "../../lib/api/ApiProvider";
import type { ActivityEntry } from "../../lib/api/types";

const ENTITY_LABELS: Record<string, string> = {
  tenants: "Client",
  tenant_memberships: "Membership",
  tenant_invitations: "Invitation",
  platform_admins: "Staff access",
  oauth_connections: "Ad platform connection",
  oauth_credentials: "Connection credentials",
  ad_accounts: "Ad account",
  reports: "Report",
  audit_scores: "Audit score",
  audit_runs: "Audit",
  audit_findings: "Audit finding",
  sync_jobs: "Sync job",
  privileged_actions: "Authorized action",
  profiles: "Profile",
};

const VERBS: Record<string, string> = { insert: "created", update: "updated", delete: "deleted" };

export function describeActivity(action: string) {
  const [table, operation] = action.split(".");
  return `${ENTITY_LABELS[table] ?? table} ${VERBS[operation] ?? operation}`;
}

function actorOf(entry: ActivityEntry) {
  return entry.actor_email ?? (entry.actor_role === "service_role" ? "PRISIM system" : entry.actor_role ?? "system");
}

function ActivityRows({ entries }: { entries: ActivityEntry[] }) {
  return (
    <ul className="divide-y divide-slate-100">
      {entries.map((entry) => (
        <li key={entry.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 sm:px-6">
          <span className="w-36 shrink-0 text-xs tabular-nums text-slate-500">{formatDateTime(entry.created_at)}</span>
          <span className="min-w-0 flex-1 text-sm text-ink-950">{describeActivity(entry.action)}</span>
          <span className="text-xs text-slate-500">{actorOf(entry)}</span>
        </li>
      ))}
    </ul>
  );
}

const noActivity = <EmptyState icon={<Activity />} title="No activity recorded" description="Changes to clients, members, connections, audits and reports are recorded here automatically." />;

export function ActivityList({ tenantId }: { tenantId?: string }) {
  const api = useApi();
  const activity = useQuery({ queryKey: queryKeys.activity(tenantId), queryFn: () => api.listActivity(tenantId) });
  return <QueryView query={activity} empty={noActivity}>{(entries) => <ActivityRows entries={entries} />}</QueryView>;
}

export function ActivityPage() {
  const api = useApi();
  const activity = useQuery({ queryKey: queryKeys.activity(undefined), queryFn: () => api.listActivity() });
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [change, setChange] = useState("all");
  const all = activity.data ?? [];
  // The list holds the most recent entries only, so the figures cover what is loaded.
  const days = useMemo(() => lastDays(14), []);
  const perDay = countByDay(days, all.map((entry) => entry.created_at));
  const today = perDay[perDay.length - 1]?.value ?? 0;
  const week = perDay.slice(-7).reduce((sum, point) => sum + point.value, 0);
  const people = new Set(all.filter((entry) => entry.actor_email).map((entry) => entry.actor_email)).size;
  const kinds = [...new Set(all.map((entry) => entry.action.split(".")[0]))].sort((a, b) => (ENTITY_LABELS[a] ?? a).localeCompare(ENTITY_LABELS[b] ?? b));
  const query = search.trim().toLowerCase();
  const shown = all
    .filter((entry) => kind === "all" || entry.action.split(".")[0] === kind)
    .filter((entry) => change === "all" || entry.action.split(".")[1] === change)
    .filter((entry) => !query || describeActivity(entry.action).toLowerCase().includes(query) || actorOf(entry).toLowerCase().includes(query));

  return (
    <div className="space-y-5">
      <PageHeader title="Audit trail" description="Append-only record written by the database. Secrets, token hashes and provider payloads are never recorded." />
      <MetricRow label="Activity figures">
        <MetricTile label="Changes today" value={activity.isLoading ? "–" : today} detail={`${plural(all.length, "entry", "entries")} loaded`} />
        <MetricTile label="Changes, last 7 days" value={activity.isLoading ? "–" : week} trend={halfOverHalf(perDay.map((point) => point.value))} series={perDay.map((point) => point.value)} />
        <MetricTile label="People who made changes" value={activity.isLoading ? "–" : people} detail="Signed-in users in the loaded entries" />
      </MetricRow>
      <ChartCard
        control={<h2 className="text-[15px] font-semibold text-ink-950">Changes per day</h2>}
        period={<>{shortDay(days[0])} – {shortDay(days[days.length - 1])}</>}
        total={perDay.reduce((sum, point) => sum + point.value, 0)}
        unit="recorded changes"
      >
        <BarChart points={perDay} label="Recorded changes" format={(value) => String(Math.round(value))} height={180} whole />
      </ChartCard>
      <TableCard
        title="Activity"
        toolbar={<>
          <SearchInput label="Search activity" value={search} onChange={setSearch} />
          <FilterSelect label="Type" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, ...kinds.map((value) => ({ value, label: ENTITY_LABELS[value] ?? value }))]} />
          <FilterSelect label="Change" value={change} onChange={setChange} options={[{ value: "all", label: "All" }, { value: "insert", label: "Created" }, { value: "update", label: "Updated" }, { value: "delete", label: "Deleted" }]} />
        </>}
        footer={<span>{shown.length === all.length ? plural(all.length, "entry", "entries") : `${shown.length} of ${plural(all.length, "entry", "entries")}`}</span>}
      >
        <QueryView query={activity} isEmpty={() => shown.length === 0} empty={all.length === 0 ? noActivity : <EmptyState icon={<Activity />} title="No activity matches" description="Change the search or the filters." />}>
          {() => <ActivityRows entries={shown} />}
        </QueryView>
      </TableCard>
    </div>
  );
}
