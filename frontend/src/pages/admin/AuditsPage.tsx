import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, FileText } from "lucide-react";
import { useMemo, useState } from "react";
import { countByDay, FilterSelect, halfOverHalf, lastDays, MetricRow, MetricTile, plural, SearchInput, TableCard } from "../../components/dashboard/Dashboard";
import { statusLabel } from "../../components/ui/Badge";
import { EmptyState, PageHeader, QueryView } from "../../components/ui/States";
import { AuditRunTable, RunAuditButton } from "../../features/audits/AuditComponents";
import { ReportsTable } from "../../features/reports/ReportsTable";
import { queryKeys, useApi, useRealtime } from "../../lib/api/ApiProvider";
import type { AuditStatus, ReportStatus } from "../../lib/api/types";

const AUDIT_STATUSES: AuditStatus[] = ["draft", "in_review", "published", "archived"];
const REPORT_STATUSES: ReportStatus[] = ["pending", "generating", "ready", "failed"];
const ALL = { value: "all", label: "All" };

export function AuditsPage() {
  const api = useApi();
  useRealtime(["audit_runs"]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [client, setClient] = useState("all");
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants() });
  const runs = useQuery({ queryKey: queryKeys.auditRuns(), queryFn: () => api.listAuditRuns() });
  const all = runs.data ?? [];
  const names = new Map((tenants.data ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const days = useMemo(() => lastDays(30), []);
  const created = countByDay(days, all.map((run) => run.created_at)).map((point) => point.value);
  const published = countByDay(days, all.filter((run) => run.status === "published").map((run) => run.published_at)).map((point) => point.value);
  const count = (...statuses: AuditStatus[]) => all.filter((run) => statuses.includes(run.status)).length;

  const query = search.trim().toLowerCase();
  const visible = all
    .filter((run) => status === "all" || run.status === status)
    .filter((run) => client === "all" || run.tenant_id === client)
    .filter((run) => !query || run.title.toLowerCase().includes(query) || (names.get(run.tenant_id) ?? "").toLowerCase().includes(query));

  return (
    <div className="space-y-5">
      <PageHeader title="Advertising audits" description="Engine-generated drafts are reviewed by PRISIM, then published to the client." actions={<RunAuditButton />} />
      <MetricRow label="Audit figures">
        <MetricTile label="To review" value={runs.isLoading ? "–" : count("draft", "in_review")} detail={`${plural(count("draft"), "draft")} · ${count("in_review")} in review`} />
        <MetricTile label="Published" value={runs.isLoading ? "–" : count("published")} trend={{ label: `${published.reduce((sum, value) => sum + value, 0)} in 30 days`, direction: "flat" }} series={published} />
        <MetricTile label="Audits run, last 30 days" value={runs.isLoading ? "–" : created.reduce((sum, value) => sum + value, 0)} trend={halfOverHalf(created)} series={created} />
      </MetricRow>
      <TableCard
        title="Audits"
        toolbar={<>
          <SearchInput label="Search audits" value={search} onChange={setSearch} />
          <FilterSelect label="Status" value={status} onChange={setStatus} options={[ALL, ...AUDIT_STATUSES.map((value) => ({ value, label: statusLabel(value) }))]} />
          <FilterSelect label="Client" value={client} onChange={setClient} options={[ALL, ...(tenants.data ?? []).map((tenant) => ({ value: tenant.id, label: tenant.business_name }))]} />
        </>}
        footer={<span>{visible.length === all.length ? plural(all.length, "audit") : `${visible.length} of ${plural(all.length, "audit")}`}</span>}
      >
        <QueryView query={runs} isEmpty={() => visible.length === 0} empty={<EmptyState icon={<ClipboardCheck />} title={all.length === 0 ? "No audits yet" : "No audits match"} description={all.length === 0 ? "Run an audit for a client to create a draft." : "Change the search or the filters."} />}>
          {() => <AuditRunTable runs={visible} tenants={tenants.data} linkTo={(run) => `/admin/audits/${run.id}`} />}
        </QueryView>
      </TableCard>
    </div>
  );
}

export function ReportsPage() {
  const api = useApi();
  useRealtime(["reports"]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [visibility, setVisibility] = useState("all");
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants() });
  const reports = useQuery({ queryKey: queryKeys.reports(), queryFn: () => api.listReports() });
  const all = reports.data ?? [];
  const names = new Map((tenants.data ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const days = useMemo(() => lastDays(30), []);
  const generated = countByDay(days, all.filter((report) => report.status === "ready").map((report) => report.generated_at)).map((point) => point.value);
  const shared = all.filter((report) => report.visibility === "client").length;
  const failed = all.filter((report) => report.status === "failed").length;
  const working = all.filter((report) => report.status === "pending" || report.status === "generating").length;

  const query = search.trim().toLowerCase();
  const visible = all
    .filter((report) => status === "all" || report.status === status)
    .filter((report) => visibility === "all" || report.visibility === visibility)
    .filter((report) => !query || report.report_name.toLowerCase().includes(query) || (names.get(report.tenant_id) ?? "").toLowerCase().includes(query));

  return (
    <div className="space-y-5">
      <PageHeader title="Audit reports" description="PDFs are stored in the private reports bucket. Clients can download only reports shared with them." />
      <MetricRow label="Report figures">
        <MetricTile label="Reports ready" value={reports.isLoading ? "–" : all.filter((report) => report.status === "ready").length} trend={{ label: `${generated.reduce((sum, value) => sum + value, 0)} in 30 days`, direction: "flat" }} series={generated} />
        <MetricTile label="Shared with clients" value={reports.isLoading ? "–" : shared} detail={`${all.length - shared} internal only`} />
        <MetricTile
          label="Failed"
          value={reports.isLoading ? "–" : failed}
          trend={failed > 0 ? { label: "Needs a retry", direction: "flat", good: false } : { label: "None failed", direction: "flat", good: true }}
          detail={working > 0 ? `${working} generating` : undefined}
        />
      </MetricRow>
      <TableCard
        title="Reports"
        toolbar={<>
          <SearchInput label="Search reports" value={search} onChange={setSearch} />
          <FilterSelect label="Status" value={status} onChange={setStatus} options={[ALL, ...REPORT_STATUSES.map((value) => ({ value, label: statusLabel(value) }))]} />
          <FilterSelect label="Shared" value={visibility} onChange={setVisibility} options={[ALL, { value: "client", label: "With client" }, { value: "internal", label: "Internal only" }]} />
        </>}
        footer={<span>{visible.length === all.length ? plural(all.length, "report") : `${visible.length} of ${plural(all.length, "report")}`}</span>}
      >
        <QueryView query={reports} isEmpty={() => visible.length === 0} empty={<EmptyState icon={<FileText />} title={all.length === 0 ? "No reports yet" : "No reports match"} description={all.length === 0 ? "Open an audit and choose Generate report." : "Change the search or the filters."} />}>
          {() => <ReportsTable reports={visible} staff tenants={tenants.data} />}
        </QueryView>
      </TableCard>
    </div>
  );
}
