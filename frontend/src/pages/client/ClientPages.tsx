import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ClipboardCheck, FileText } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { countByDay, lastDays, MetricRow, MetricTile, plural, SearchInput, TableCard } from "../../components/dashboard/Dashboard";
import { LoadingState } from "../../components/ui/LoadingState";
import { EmptyState, ErrorState, PageHeader, QueryView, SectionCard } from "../../components/ui/States";
import { PerformancePanel } from "../../features/analytics/PerformancePanel";
import { AuditOverview, AuditRunTable, FindingsList, FindingTiles, platformScoresOf } from "../../features/audits/AuditComponents";
import { ConnectionsPanel } from "../../features/connections/ConnectionsPanel";
import { ReportsTable } from "../../features/reports/ReportsTable";
import { formatDate, formatDateTime, relativeTime } from "../../lib/analytics";
import { queryKeys, useApi, useRealtime } from "../../lib/api/ApiProvider";
import { useWorkspace } from "./workspace";

// Connections are set up and managed by PRISIM staff; clients see their status.
export function AdAccountsPage() {
  const api = useApi();
  const workspace = useWorkspace();
  const accounts = useQuery({ queryKey: queryKeys.adAccounts(workspace.tenant_id), queryFn: () => api.listAdAccounts(workspace.tenant_id) });
  const all = accounts.data ?? [];
  const syncing = all.filter((account) => account.sync_enabled);
  const lastSync = syncing.map((account) => account.last_synced_at).filter(Boolean).sort().at(-1) ?? null;
  const count = (provider: string) => all.filter((account) => account.provider === provider).length;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Ad accounts"
        description="The advertising accounts PRISIM analyses for you. Your PRISIM team manages connections and data syncs."
      />
      <MetricRow label="Ad account figures">
        <MetricTile label="Ad accounts" value={accounts.isLoading ? "–" : all.length} detail={`${count("google")} Google Ads · ${count("meta")} Meta Ads`} />
        <MetricTile
          label="Syncing daily"
          value={accounts.isLoading ? "–" : syncing.length}
          trend={all.length === 0 ? undefined : syncing.length === all.length ? { label: "All accounts", direction: "flat", good: true } : { label: `${all.length - syncing.length} paused`, direction: "flat" }}
        />
        <MetricTile label="Data last updated" value={accounts.isLoading ? "–" : syncing.length === 0 ? "Not yet" : relativeTime(lastSync)} detail="Complete days only; today is added tomorrow" />
      </MetricRow>
      <ConnectionsPanel tenantId={workspace.tenant_id} canManage={false} />
    </div>
  );
}

export function CampaignsPage() {
  const api = useApi();
  const workspace = useWorkspace();
  useRealtime(["ad_accounts"]);
  const accounts = useQuery({ queryKey: queryKeys.adAccounts(workspace.tenant_id), queryFn: () => api.listAdAccounts(workspace.tenant_id) });
  return (
    <div className="space-y-5">
      <PageHeader title="Campaign analytics" description="Spend, results and efficiency for every synced campaign." />
      {accounts.isLoading ? <LoadingState /> : accounts.error ? <ErrorState error={accounts.error} /> : (
        <PerformancePanel tenantId={workspace.tenant_id} accounts={(accounts.data ?? []).filter((account) => account.sync_enabled)} />
      )}
    </div>
  );
}

export function ClientAuditsPage() {
  const api = useApi();
  const workspace = useWorkspace();
  useRealtime(["audit_runs"]);
  const runs = useQuery({ queryKey: queryKeys.auditRuns(workspace.tenant_id), queryFn: () => api.listAuditRuns(workspace.tenant_id) });
  const [search, setSearch] = useState("");
  const all = runs.data ?? [];
  const latest = all.find((run) => run.status === "published") ?? all[0];
  // One score per platform: Google and Meta are never averaged together.
  const scores = latest ? platformScoresOf(latest) : [];
  const query = search.trim().toLowerCase();
  const shown = all.filter((run) => !query || run.title.toLowerCase().includes(query));
  return (
    <div className="space-y-5">
      <PageHeader title="Audit findings" description="Audits reviewed and published by your PRISIM team." />
      <MetricRow label="Audit figures">
        <MetricTile label="Published audits" value={runs.isLoading ? "–" : all.length} detail={latest ? `Latest: ${formatDate(latest.period_start)} – ${formatDate(latest.period_end)}` : undefined} />
        {scores.map((entry) => (
          <MetricTile
            key={entry.provider}
            label={`${entry.provider === "meta" ? "Meta Ads" : "Google Ads"} score, latest audit`}
            value={entry.score === null ? "Not scored" : Math.round(entry.score)}
            trend={entry.score === null ? undefined : entry.status === "provisional" ? { label: "Provisional", direction: "flat" } : { label: "Final", direction: "flat", good: true }}
            detail={entry.score === null ? entry.reason ?? undefined : "Out of 100"}
          />
        ))}
      </MetricRow>
      <TableCard
        title="Published audits"
        toolbar={<SearchInput label="Search audits" value={search} onChange={setSearch} />}
        footer={<span>{shown.length === all.length ? plural(all.length, "audit") : `${shown.length} of ${plural(all.length, "audit")}`}</span>}
      >
        <QueryView query={runs} isEmpty={() => shown.length === 0} empty={all.length === 0
          ? <EmptyState icon={<ClipboardCheck />} title="No audits published yet" description="Your PRISIM team reviews every audit before it is published here." />
          : <EmptyState icon={<ClipboardCheck />} title="No audits match" description="Change the search." />}>
          {() => <AuditRunTable runs={shown} linkTo={(run) => `${workspace.base}/audits/${run.id}`} />}
        </QueryView>
      </TableCard>
    </div>
  );
}

export function ClientAuditDetailPage() {
  const api = useApi();
  const workspace = useWorkspace();
  const { auditId = "" } = useParams();
  const run = useQuery({ queryKey: queryKeys.auditRun(auditId), queryFn: () => api.getAuditRun(auditId) });
  const findings = useQuery({ queryKey: queryKeys.findings(auditId), queryFn: () => api.listFindings(auditId), enabled: Boolean(run.data) });
  const reports = useQuery({ queryKey: queryKeys.reports(workspace.tenant_id), queryFn: () => api.listReports(workspace.tenant_id) });

  if (run.isLoading) return <LoadingState label="Loading audit…" />;
  if (run.error) return <ErrorState error={run.error} />;
  if (!run.data || run.data.tenant_id !== workspace.tenant_id) {
    return <EmptyState title="Audit not available" description="It may have been archived." action={<Link className="text-sm font-medium text-accent-700" to={`${workspace.base}/audits`}>Back to audits</Link>} />;
  }
  const audit = run.data;
  const auditReports = (reports.data ?? []).filter((report) => report.audit_run_id === audit.id);
  return (
    <div className="space-y-5">
      <Link to={`${workspace.base}/audits`} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-ink-950">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Audits
      </Link>
      <PageHeader
        title={audit.title}
        description={`${formatDate(audit.period_start)} – ${formatDate(audit.period_end)} · published ${formatDateTime(audit.published_at)}`}
      />
      <FindingTiles findings={findings.data} loading={findings.isLoading} />
      <AuditOverview run={audit} />
      {auditReports.length > 0 && (
        <SectionCard title="Report"><ReportsTable reports={auditReports} /></SectionCard>
      )}
      <div>
        <h2 className="mb-3 text-lg font-semibold text-ink-950">Findings and recommendations</h2>
        <QueryView query={findings}>{(items) => <FindingsList findings={items} />}</QueryView>
      </div>
    </div>
  );
}

export function ClientReportsPage() {
  const api = useApi();
  const workspace = useWorkspace();
  useRealtime(["reports"]);
  const reports = useQuery({ queryKey: queryKeys.reports(workspace.tenant_id), queryFn: () => api.listReports(workspace.tenant_id) });
  const [search, setSearch] = useState("");
  const all = reports.data ?? [];
  const ready = all.filter((report) => report.status === "ready");
  const days = useMemo(() => lastDays(90), []);
  const shared = countByDay(days, ready.map((report) => report.published_at ?? report.generated_at)).map((point) => point.value);
  const newest = ready.map((report) => report.published_at ?? report.generated_at).filter(Boolean).sort().at(-1) ?? null;
  const query = search.trim().toLowerCase();
  const shown = all.filter((report) => !query || report.report_name.toLowerCase().includes(query));
  return (
    <div className="space-y-5">
      <PageHeader title="Reports" description="Professional audit reports shared by PRISIM. Download links are private and expire after one minute." />
      <MetricRow label="Report figures">
        <MetricTile label="Reports to download" value={reports.isLoading ? "–" : ready.length} trend={{ label: `${shared.reduce((sum, value) => sum + value, 0)} in 90 days`, direction: "flat" }} series={shared} />
        <MetricTile label="Newest report" value={reports.isLoading ? "–" : newest ? relativeTime(newest) : "None yet"} detail={newest ? formatDate(newest) : undefined} />
        <MetricTile label="Being prepared" value={reports.isLoading ? "–" : all.filter((report) => report.status === "pending" || report.status === "generating").length} detail="Appear here when ready" />
      </MetricRow>
      <TableCard
        title="Your reports"
        toolbar={<SearchInput label="Search reports" value={search} onChange={setSearch} />}
        footer={<span>{shown.length === all.length ? plural(all.length, "report") : `${shown.length} of ${plural(all.length, "report")}`}</span>}
      >
        <QueryView query={reports} isEmpty={() => shown.length === 0} empty={all.length === 0
          ? <EmptyState icon={<FileText />} title="No reports yet" description="Reports appear here once PRISIM shares an audit report with you." />
          : <EmptyState icon={<FileText />} title="No reports match" description="Change the search." />}>
          {() => <ReportsTable reports={shown} />}
        </QueryView>
      </TableCard>
    </div>
  );
}
