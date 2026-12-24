import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CheckCheck, ClipboardCheck, History, Link2, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart,
  countByDay,
  DashboardShell,
  FilterSelect,
  halfOverHalf,
  lastDays,
  ListCard,
  MetricTile,
  PeriodChip,
  SearchInput,
  secondaryLinkButton,
  SegmentedControl,
  TrendPill,
  UpdatesFeed,
  type FeedEntry,
  type Trend,
} from "../../components/dashboard/Dashboard";
import { ProviderBadge, StatusBadge, statusLabel } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { EmptyState, PageHeader, QueryView, SectionCard } from "../../components/ui/States";
import { useAuth } from "../../context/AuthProvider";
import { AuditRunTable, RunAuditButton } from "../../features/audits/AuditComponents";
import { ApprovalHistory, ContentList } from "../../features/content/ContentViews";
import { approvedItems, newestVersion, sortByStatus } from "../../features/content/model";
import { queryKeys, useApi, useRealtime } from "../../lib/api/ApiProvider";
import type { AuditStatus } from "../../lib/api/types";

type ActivityMetric = "audits" | "syncs" | "content";
const ACTIVITY: Array<{ value: ActivityMetric; label: string; unit: string }> = [
  { value: "audits", label: "Audits", unit: "audits run" },
  { value: "syncs", label: "Syncs", unit: "data syncs completed" },
  { value: "content", label: "Content", unit: "content versions sent" },
];
const AUDIT_STATUSES: AuditStatus[] = ["draft", "in_review", "published", "archived"];
const DAY = 86_400_000;
const shortDay = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const providerName = (provider: string) => (provider === "meta" ? "Meta Ads" : "Google Ads");

export function StaffDashboard() {
  const api = useApi();
  const { user, profile } = useAuth();
  useRealtime(["sync_jobs", "audit_runs", "reports", "content_items"]);
  const name = profile?.full_name?.trim().split(/\s+/)[0] || user?.email?.split("@")[0] || "there";

  const overview = useQuery({ queryKey: queryKeys.overview, queryFn: () => api.getPlatformOverview() });
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants() });
  const runs = useQuery({ queryKey: queryKeys.auditRuns(), queryFn: () => api.listAuditRuns() });
  const jobs = useQuery({ queryKey: queryKeys.syncJobs(), queryFn: () => api.listSyncJobs() });
  const connections = useQuery({ queryKey: queryKeys.connections(), queryFn: () => api.listConnections() });
  const content = useQuery({ queryKey: queryKeys.content(), queryFn: () => api.listContent() });
  const reports = useQuery({ queryKey: queryKeys.reports(), queryFn: () => api.listReports() });

  const [metric, setMetric] = useState<ActivityMetric>("audits");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [client, setClient] = useState("all");

  const approved = approvedItems(content.data ?? []);
  const openContent = sortByStatus(content.data ?? [], ["changes_requested", "in_review"]);
  const tenantName = useMemo(() => new Map((tenants.data ?? []).map((tenant) => [tenant.id, tenant.business_name])), [tenants.data]);
  const days = useMemo(() => lastDays(30), []);

  // Everything staff would want to hear about, newest first.
  const feed = useMemo(() => {
    const who = (tenantId: string) => tenantName.get(tenantId) ?? "Client";
    const entries: FeedEntry[] = [];
    for (const run of runs.data ?? []) {
      if (run.status === "archived") continue;
      const waiting = run.status === "draft" || run.status === "in_review";
      entries.push({
        id: `audit-${run.id}`, at: run.updated_at, kind: "Audit", dot: "bg-accent-600",
        status: waiting ? "To review" : "Published", tone: waiting ? "warning" : "success",
        who: who(run.tenant_id), text: `${who(run.tenant_id)} · ${run.title}`, to: `/admin/audits/${run.id}`, open: waiting, done: !waiting,
      });
    }
    for (const item of content.data ?? []) {
      if (item.status === "draft") continue;
      entries.push({
        id: `content-${item.id}`, at: item.updated_at, kind: "Content", dot: "bg-violet-500",
        status: item.status === "changes_requested" ? "Changes requested" : item.status === "approved" ? "Approved" : "With client",
        tone: item.status === "changes_requested" ? "warning" : item.status === "approved" ? "success" : "info",
        who: who(item.tenant_id), text: `${who(item.tenant_id)} · ${newestVersion(item)?.title ?? "Untitled"}`, to: `/admin/content/${item.id}`,
        open: item.status === "changes_requested", done: item.status === "approved",
      });
    }
    for (const job of jobs.data ?? []) {
      const running = job.status === "pending" || job.status === "processing";
      entries.push({
        id: `sync-${job.id}`, at: job.completed_at ?? job.started_at ?? job.created_at, kind: "Sync", dot: "bg-amber-500",
        status: running ? "Running" : statusLabel(job.status), tone: job.status === "failed" ? "danger" : running ? "info" : "success",
        who: who(job.tenant_id), text: `${who(job.tenant_id)} · ${providerName(job.provider)} ${statusLabel(job.job_type).toLowerCase()} sync`, to: `/admin/clients/${job.tenant_id}?tab=connections`,
        open: job.status === "failed", done: job.status === "completed",
      });
    }
    for (const report of reports.data ?? []) {
      const working = report.status === "pending" || report.status === "generating";
      entries.push({
        id: `report-${report.id}`, at: report.generated_at ?? report.created_at, kind: "Report", dot: "bg-emerald-500",
        status: working ? "Generating" : statusLabel(report.status), tone: report.status === "failed" ? "danger" : working ? "info" : "success",
        who: who(report.tenant_id), text: report.report_name, to: "/admin/reports", open: report.status === "failed", done: report.status === "ready",
      });
    }
    return entries;
  }, [runs.data, content.data, jobs.data, reports.data, tenantName]);

  // Daily counts behind the chart and the sparklines.
  const activity = useMemo(() => ({
    audits: countByDay(days, (runs.data ?? []).map((run) => run.created_at)),
    syncs: countByDay(days, (jobs.data ?? []).filter((job) => job.status === "completed").map((job) => job.completed_at)),
    content: countByDay(days, (content.data ?? []).flatMap((item) => item.versions.map((version) => version.submitted_at))),
  }), [days, runs.data, jobs.data, content.data]);
  const chosen = ACTIVITY.find((item) => item.value === metric)!;
  const chartTotal = activity[metric].reduce((sum, point) => sum + point.value, 0);
  const chartTrend = halfOverHalf(activity[metric].map((point) => point.value));

  const now = Date.now();
  const allTenants = tenants.data ?? [];
  const activeClients = overview.data?.tenants.active ?? allTenants.filter((tenant) => tenant.status === "active").length;
  const newClients = allTenants.filter((tenant) => now - new Date(tenant.created_at).getTime() < 30 * DAY).length;
  // Clients on the books at the end of each of the last twelve weeks.
  const clientGrowth = Array.from({ length: 12 }, (_, index) => {
    const cutoff = now - (11 - index) * 7 * DAY;
    return allTenants.filter((tenant) => new Date(tenant.created_at).getTime() <= cutoff).length;
  });
  const toReview = overview.data
    ? overview.data.audits.draft + overview.data.audits.in_review
    : (runs.data ?? []).filter((run) => run.status === "draft" || run.status === "in_review").length;
  const published = overview.data?.audits.published ?? (runs.data ?? []).filter((run) => run.status === "published").length;
  const lastWeek = (jobs.data ?? []).filter((job) => now - new Date(job.completed_at ?? job.created_at).getTime() < 7 * DAY);
  const syncsDone = lastWeek.filter((job) => job.status === "completed").length;
  const syncsFailed = lastWeek.filter((job) => job.status === "failed").length;
  const syncTrend: Trend | null = syncsDone + syncsFailed === 0 ? null : {
    label: `${Math.round((syncsDone / (syncsDone + syncsFailed)) * 100)}% succeeded`,
    direction: syncsFailed > 0 ? "down" : "up",
    good: syncsFailed === 0,
    title: `${syncsFailed} failed in the last 7 days`,
  };

  const attentionFirst = [...(connections.data ?? [])].sort((a, b) => Number(a.status === "connected") - Number(b.status === "connected"));
  const needAttention = attentionFirst.filter((connection) => connection.status === "expired" || connection.status === "error").length;

  const query = search.trim().toLowerCase();
  const audits = (runs.data ?? [])
    .filter((run) => status === "all" || run.status === status)
    .filter((run) => client === "all" || run.tenant_id === client)
    .filter((run) => !query || run.title.toLowerCase().includes(query) || (tenantName.get(run.tenant_id) ?? "").toLowerCase().includes(query))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  return (
    <DashboardShell feed={<UpdatesFeed entries={feed} loading={runs.isLoading || content.isLoading} />}>
      <PageHeader
        title="Overview"
        description={`Good to see you, ${name}. Client onboarding, ad platform health and audits awaiting review.`}
        actions={<>
          <RunAuditButton />
          <Link to="/admin/content/new" className={secondaryLinkButton}><Plus aria-hidden="true" className="h-4 w-4" /> New content</Link>
        </>}
      />

      <section aria-label="Key figures" className="grid gap-4 md:grid-cols-3">
        <MetricTile
          label="Active clients"
          value={tenants.isLoading ? "–" : activeClients}
          trend={{ label: `${newClients > 0 ? "+" : ""}${newClients} in 30 days`, direction: newClients > 0 ? "up" : "flat", good: newClients > 0 ? true : undefined }}
          series={clientGrowth}
        />
        <MetricTile
          label="Audits to review"
          value={runs.isLoading ? "–" : toReview}
          trend={{ label: `${published} published`, direction: "flat" }}
          series={activity.audits.map((point) => point.value)}
        />
        <MetricTile
          label="Syncs in 7 days"
          value={jobs.isLoading ? "–" : syncsDone}
          trend={syncTrend}
          detail={syncTrend ? undefined : "No syncs yet"}
          series={activity.syncs.slice(-14).map((point) => point.value)}
        />
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <ListCard
          title="Ad connections"
          description={needAttention > 0 ? `${needAttention} need attention` : "Every client's Meta Ads and Google Ads link"}
          empty="No ad platforms connected yet."
          footer={{ label: "Manage connections", to: "/admin/connections" }}
          items={attentionFirst.slice(0, 4).map((connection) => ({
            id: connection.id,
            icon: <Link2 aria-hidden="true" />,
            label: tenantName.get(connection.tenant_id) ?? "Client",
            detail: <ProviderBadge provider={connection.provider} />,
            badge: connection.status === "connected" ? undefined : <StatusBadge status={connection.status} />,
            to: `/admin/clients/${connection.tenant_id}?tab=connections`,
            action: "Open",
          }))}
        />

        <Card className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
            <SegmentedControl label="Activity shown" value={metric} onChange={setMetric} items={ACTIVITY} />
            <PeriodChip>{shortDay(days[0])} – {shortDay(days[days.length - 1])}</PeriodChip>
          </div>
          <div className="px-5 pb-3 pt-4">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[22px] font-semibold leading-7 tracking-tight tabular-nums text-ink-950">{chartTotal}</span>
              <span className="text-sm text-slate-500">{chosen.unit}</span>
              {chartTrend && <TrendPill trend={chartTrend} />}
            </p>
            <div className="mt-3">
              <BarChart points={activity[metric]} label={chosen.unit} format={(value) => String(Math.round(value))} whole />
            </div>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-[15px] font-semibold text-ink-950">Audits</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput label="Search audits" value={search} onChange={setSearch} />
            <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, ...AUDIT_STATUSES.map((value) => ({ value, label: statusLabel(value) }))]} />
            <FilterSelect label="Client" value={client} onChange={setClient} options={[{ value: "all", label: "All" }, ...allTenants.map((tenant) => ({ value: tenant.id, label: tenant.business_name }))]} />
          </div>
        </div>
        <div className="border-t border-slate-200">
          <QueryView
            query={runs}
            isEmpty={() => audits.length === 0}
            empty={<EmptyState icon={<ClipboardCheck />} title={(runs.data ?? []).length === 0 ? "No audits yet" : "No audits match"} description={(runs.data ?? []).length === 0 ? "Run an audit for a client to create a draft." : "Change the search or the filters."} />}
          >
            {() => <AuditRunTable runs={audits.slice(0, 8)} tenants={tenants.data} linkTo={(run) => `/admin/audits/${run.id}`} />}
          </QueryView>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-2.5 text-[13px] text-slate-500">
          <span>{audits.length > 8 ? `Showing 8 of ${audits.length}` : `${audits.length} ${audits.length === 1 ? "audit" : "audits"}`}</span>
          <Link to="/admin/audits" className="inline-flex items-center gap-1 font-medium text-accent-700">All audits <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
        </div>
      </Card>

      <SectionCard
        title="Content approvals"
        description="Client change requests first, then content awaiting a decision."
        actions={<Link to="/admin/content" className="inline-flex items-center gap-1 text-sm font-medium text-accent-700">All content <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></Link>}
      >
        <QueryView query={content} isEmpty={() => openContent.length === 0} empty={<EmptyState icon={<CheckCheck />} title="Nothing open with clients" description="Content you send for approval appears here." />}>
          {() => <ContentList items={openContent.slice(0, 5)} tenants={tenants.data ?? []} linkTo={(item) => `/admin/content/${item.id}`} />}
        </QueryView>
      </SectionCard>
      <SectionCard title="Approval history" description="Everything clients approved, with each version and the feedback on it.">
        <QueryView query={content} isEmpty={() => approved.length === 0} empty={<EmptyState icon={<History />} title="Nothing approved yet" description="Content clients approve is kept here." />}>
          {() => <ApprovalHistory items={approved} tenants={tenants.data ?? []} linkTo={(item) => `/admin/content/${item.id}`} />}
        </QueryView>
      </SectionCard>
    </DashboardShell>
  );
}
