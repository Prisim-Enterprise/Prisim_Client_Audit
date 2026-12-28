import { useQuery } from "@tanstack/react-query";
import { Link2, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart, ChartCard, countByDay, FilterSelect, halfOverHalf, lastDays, MetricRow, MetricTile, plural, SearchInput, SegmentedControl, shortDay, TableCard } from "../../components/dashboard/Dashboard";
import { Alert } from "../../components/ui/Alert";
import { ProviderBadge, StatusBadge, statusLabel } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { EmptyState, PageHeader, QueryView } from "../../components/ui/States";
import { formatDateTime, relativeTime } from "../../lib/analytics";
import { queryKeys, useApi, useRealtime } from "../../lib/api/ApiProvider";

export function ConnectionsPage() {
  const api = useApi();
  useRealtime(["sync_jobs", "ad_accounts"]);
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants() });
  const connections = useQuery({ queryKey: queryKeys.connections(), queryFn: () => api.listConnections() });
  const accounts = useQuery({ queryKey: queryKeys.adAccounts(), queryFn: () => api.listAdAccounts() });
  const jobs = useQuery({ queryKey: queryKeys.syncJobs(), queryFn: () => api.listSyncJobs() });
  const integrations = useQuery({ queryKey: queryKeys.integrations, queryFn: () => api.getIntegrationStatus(), staleTime: 5 * 60_000 });
  const names = new Map((tenants.data ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [platform, setPlatform] = useState("all");
  const [jobStatus, setJobStatus] = useState("all");
  const [outcome, setOutcome] = useState<"completed" | "failed">("completed");

  const live = (connections.data ?? []).filter((item) => item.status !== "revoked");
  const connected = live.filter((item) => item.status === "connected").length;
  const attention = live.filter((item) => item.status === "expired" || item.status === "error").length;
  const syncing = (accounts.data ?? []).filter((account) => account.sync_enabled).length;
  const days = useMemo(() => lastDays(30), []);
  const finished = (wanted: "completed" | "failed") => countByDay(days, (jobs.data ?? []).filter((job) => job.status === wanted).map((job) => job.completed_at ?? job.created_at));
  const completed = finished("completed");
  const failed = finished("failed");
  const lastWeek = (points: Array<{ value: number }>) => points.slice(-7).reduce((sum, point) => sum + point.value, 0);
  const charted = outcome === "completed" ? completed : failed;
  const chartTotal = charted.reduce((sum, point) => sum + point.value, 0);

  const query = search.trim().toLowerCase();
  const shown = live
    .filter((item) => status === "all" || item.status === status)
    .filter((item) => platform === "all" || item.provider === platform)
    .filter((item) => !query || (names.get(item.tenant_id) ?? "").toLowerCase().includes(query) || (item.account_name ?? "").toLowerCase().includes(query));
  const shownJobs = (jobs.data ?? []).filter((job) => jobStatus === "all" || job.status === jobStatus);

  return (
    <div className="space-y-5">
      <PageHeader title="Ad platform connections" description="Meta and Google Ads access across all clients. Tokens are stored in Supabase Vault and never reach the browser." />

      <MetricRow label="Connection figures">
        <MetricTile label="Connected" value={connections.isLoading ? "–" : connected} detail={`${plural(syncing, "ad account")} syncing`} />
        <MetricTile
          label="Need attention"
          value={connections.isLoading ? "–" : attention}
          trend={attention > 0 ? { label: "Expired or in error", direction: "flat", good: false } : { label: "All healthy", direction: "flat", good: true }}
        />
        <MetricTile
          label="Syncs completed, last 7 days"
          value={jobs.isLoading ? "–" : lastWeek(completed)}
          trend={lastWeek(failed) > 0 ? { label: `${lastWeek(failed)} failed`, direction: "flat", good: false } : halfOverHalf(completed.slice(-14).map((point) => point.value), true)}
          series={completed.slice(-14).map((point) => point.value)}
        />
      </MetricRow>

      {integrations.data && (
        <div className="grid gap-3 md:grid-cols-2">
          {integrations.data.state === "service_unavailable" ? (
            <Alert tone="info" title="Connection service unavailable" className="md:col-span-2">{integrations.data.message}</Alert>
          ) : (
            (["meta", "google"] as const).map((provider) => {
              const status = integrations.data.state === "available" ? integrations.data.providers[provider] : null;
              return (
                <Card key={provider} className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <ProviderBadge provider={provider} />
                    <p className="mt-1 text-xs text-slate-500">
                      {status?.configured ? `API ${status.apiVersion} · credentials configured` : `Missing: ${status?.missing.join(", ")}`}
                    </p>
                  </div>
                  <StatusBadge status={status?.configured ? "active" : "pending"} />
                </Card>
              );
            })
          )}
        </div>
      )}

      <TableCard
        title="Connections"
        toolbar={<>
          <SearchInput label="Search connections" value={search} onChange={setSearch} />
          <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, ...["connected", "pending", "expired", "error"].map((value) => ({ value, label: statusLabel(value) }))]} />
          <FilterSelect label="Platform" value={platform} onChange={setPlatform} options={[{ value: "all", label: "All" }, { value: "google", label: "Google Ads" }, { value: "meta", label: "Meta Ads" }]} />
        </>}
        footer={<span>{shown.length === live.length ? plural(live.length, "connection") : `${shown.length} of ${plural(live.length, "connection")}`}</span>}
      >
        <QueryView
          query={connections}
          isEmpty={() => shown.length === 0}
          empty={<EmptyState icon={<Link2 />} title={live.length === 0 ? "No connections yet" : "No connections match"} description={live.length === 0 ? "Connect ad accounts from a client's Connections tab, or let the client connect them in their portal." : "Change the search or the filters."} />}
        >
          {() => (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-medium">Client</th>
                    <th scope="col" className="px-3 py-3 font-medium">Platform</th>
                    <th scope="col" className="px-3 py-3 font-medium">Status</th>
                    <th scope="col" className="px-3 py-3 text-right font-medium">Syncing accounts</th>
                    <th scope="col" className="px-3 py-3 font-medium">Last data</th>
                    <th scope="col" className="px-5 py-3 font-medium">Access expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((connection) => {
                    const linked = (accounts.data ?? []).filter((account) => account.connection_id === connection.id);
                    const last = linked.map((account) => account.last_synced_at).filter(Boolean).sort().at(-1) ?? null;
                    return (
                      <tr key={connection.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <Link className="font-medium text-ink-950 hover:text-accent-700" to={`/admin/clients/${connection.tenant_id}?tab=connections`}>{names.get(connection.tenant_id) ?? "Client"}</Link>
                          <p className="text-xs text-slate-500">{connection.account_name ?? "–"}</p>
                        </td>
                        <td className="px-3 py-3"><ProviderBadge provider={connection.provider} /></td>
                        <td className="px-3 py-3"><StatusBadge status={connection.status} /></td>
                        <td className="px-3 py-3 text-right tabular-nums">{linked.filter((account) => account.sync_enabled).length} / {linked.length}</td>
                        <td className="px-3 py-3 text-slate-600">{relativeTime(last)}</td>
                        <td className="px-5 py-3 text-slate-600">{formatDateTime(connection.token_expires_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </QueryView>
      </TableCard>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <ChartCard
          control={<SegmentedControl label="Sync outcome" value={outcome} onChange={setOutcome} items={[{ value: "completed", label: "Completed" }, { value: "failed", label: "Failed" }]} />}
          period={<>{shortDay(days[0])} – {shortDay(days[days.length - 1])}</>}
          total={chartTotal}
          unit={outcome === "completed" ? "syncs completed" : "syncs failed"}
          trend={halfOverHalf(charted.map((point) => point.value), outcome === "completed")}
        >
          <BarChart points={charted} label={outcome === "completed" ? "Syncs completed" : "Syncs failed"} format={(value) => String(Math.round(value))} whole />
        </ChartCard>

        <TableCard
          title="Sync history"
          toolbar={<FilterSelect label="Status" value={jobStatus} onChange={setJobStatus} options={[{ value: "all", label: "All" }, ...["pending", "processing", "completed", "failed"].map((value) => ({ value, label: statusLabel(value) }))]} />}
          footer={<span>Latest 100 jobs. Errors are visible to PRISIM staff only.</span>}
        >
          <QueryView query={jobs} isEmpty={() => shownJobs.length === 0} empty={<EmptyState icon={<RefreshCw />} title={(jobs.data ?? []).length === 0 ? "No sync jobs yet" : "No sync jobs match"} />}>
          {() => (
            <ul className="max-h-[320px] divide-y divide-slate-100 overflow-y-auto">
              {shownJobs.map((job) => (
                <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 sm:px-6">
                  <span className="w-36 shrink-0 text-xs tabular-nums text-slate-500">{formatDateTime(job.created_at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink-950">{names.get(job.tenant_id) ?? "Client"}</span>
                    <span className="text-xs text-slate-500"><ProviderBadge provider={job.provider} /> · {statusLabel(job.job_type)} · attempt {job.attempts}</span>
                    {job.error_message && <span className="block text-xs text-rose-600">{job.error_message}</span>}
                  </span>
                  <StatusBadge status={job.status} />
                </li>
              ))}
            </ul>
          )}
          </QueryView>
        </TableCard>
      </div>
    </div>
  );
}
