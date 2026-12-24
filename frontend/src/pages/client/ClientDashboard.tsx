import { campaignView, dailySeries, summarizePlatforms, type DailyMetric } from "@functions/_shared/analytics/platform.ts";
import { formatMoney, formatNumber } from "@functions/_shared/format.ts";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ClipboardCheck, FileCheck2, FileText, History, Link2, Megaphone } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart,
  DashboardShell,
  FilterSelect,
  halfOverHalf,
  ListCard,
  MetricTile,
  PeriodChip,
  primaryLinkButton,
  SearchInput,
  secondaryLinkButton,
  SegmentedControl,
  TrendPill,
  UpdatesFeed,
  type FeedEntry,
} from "../../components/dashboard/Dashboard";
import { Badge, ProviderBadge, SeverityBadge, StatusBadge, statusLabel } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { LoadingState } from "../../components/ui/LoadingState";
import { EmptyState, PageHeader, QueryView, SectionCard } from "../../components/ui/States";
import { useAuth } from "../../context/AuthProvider";
import { PlatformScoreRings, ScoreStatusBanner } from "../../features/audits/AuditComponents";
import { ApprovalHistory } from "../../features/content/ContentViews";
import { approvedItems, contentType, newestVersion, sortByStatus } from "../../features/content/model";
import { currenciesOf, dailyTotals, formatDate, presetRange, relativeTime } from "../../lib/analytics";
import { queryKeys, useApi, useRealtime } from "../../lib/api/ApiProvider";
import type { Provider } from "../../lib/api/types";
import { useWorkspace } from "./workspace";

const platformName = (provider: string) => (provider === "meta" ? "Meta Ads" : "Google Ads");
const shortDay = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const shortName = (provider: string) => (provider === "meta" ? "Meta" : "Google");

export function ClientDashboard() {
  const api = useApi();
  const workspace = useWorkspace();
  const { profile, user } = useAuth();
  useRealtime(["ad_accounts", "audit_runs", "reports"]);
  const name = profile?.full_name?.trim().split(/\s+/)[0] || user?.email?.split("@")[0] || "there";
  const range = useMemo(() => presetRange(30), []);
  const tenantId = workspace.tenant_id;

  const accounts = useQuery({ queryKey: queryKeys.adAccounts(tenantId), queryFn: () => api.listAdAccounts(tenantId) });
  const synced = (accounts.data ?? []).filter((account) => account.sync_enabled);
  const currencies = currenciesOf(synced);
  const singleCurrency = currencies.length <= 1;
  const campaigns = useQuery({
    queryKey: queryKeys.campaigns(tenantId, range.from, range.to),
    queryFn: () => api.getCampaignPerformance(tenantId, range),
    enabled: synced.length > 0 && singleCurrency,
  });
  const daily = useQuery({
    queryKey: queryKeys.daily(tenantId, range.from, range.to),
    queryFn: () => api.getDailyPerformance(tenantId, range),
    enabled: synced.length > 0 && singleCurrency,
  });
  const runs = useQuery({ queryKey: queryKeys.auditRuns(tenantId), queryFn: () => api.listAuditRuns(tenantId) });
  const latest = (runs.data ?? []).find((run) => run.status === "published") ?? null;
  const findings = useQuery({
    queryKey: queryKeys.findings(latest?.id ?? "none"),
    queryFn: () => api.listFindings(latest!.id),
    enabled: Boolean(latest),
  });
  const content = useQuery({ queryKey: queryKeys.content(tenantId), queryFn: () => api.listContent(tenantId) });
  const toApprove = (content.data ?? []).filter((item) => item.status === "in_review").length;
  const contentItems = sortByStatus(content.data ?? [], ["in_review", "changes_requested"]).slice(0, 4);
  const approved = approvedItems(content.data ?? []);
  const reports = useQuery({ queryKey: queryKeys.reports(tenantId), queryFn: () => api.listReports(tenantId) });

  const [chartPlatform, setChartPlatform] = useState<Provider | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [platform, setPlatform] = useState("all");

  // Totals are only meaningful in one currency. Check the returned rows too:
  // campaigns of accounts whose sync was later disabled can still be in range.
  const reportedCurrencies = currenciesOf([...synced, ...(campaigns.data ?? [])]);
  const mixedCurrencies = reportedCurrencies.length > 1;
  const summaries = summarizePlatforms(campaigns.data ?? []);
  const currency = reportedCurrencies[0] ?? null;
  const lastSync = synced.map((account) => account.last_synced_at).filter(Boolean).sort().at(-1) ?? null;
  const showPerformance = synced.length > 0 && !mixedCurrencies;

  // Daily series per platform: Google and Meta results are never added together.
  const dates = useMemo(() => dailyTotals([], range).map((day) => day.date), [range]);
  const series = (provider: Provider, metric: DailyMetric) =>
    dailySeries((daily.data ?? []).filter((row) => row.provider === provider), dates, metric).map((point) => point.value ?? 0);
  const money = (value: number | null) => formatMoney(value, currency, 0);

  const tiles = summaries.flatMap((summary) => {
    const spend = series(summary.provider, "spend");
    return [{
      key: `${summary.provider}-spend`,
      order: 0,
      label: `${platformName(summary.provider)} spend`,
      value: money(summary.spend),
      trend: halfOverHalf(spend),
      detail: `${formatNumber(summary.impressions)} impressions`,
      series: spend,
    }, summary.google ? {
      key: "google-conversions",
      order: 1,
      label: "Google conversions",
      value: formatNumber(summary.google.conversions, 0),
      trend: halfOverHalf(series("google", "google_conversions"), true),
      detail: summary.google.costPerConversion === null ? undefined : `${formatMoney(summary.google.costPerConversion, currency)} each`,
      series: series("google", "google_conversions"),
    } : {
      key: "meta-link-clicks",
      order: 2,
      label: "Meta link clicks",
      value: summary.meta?.linkClicks == null ? "Unavailable" : formatNumber(summary.meta.linkClicks),
      trend: summary.meta?.linkClicks == null ? null : halfOverHalf(series("meta", "meta_link_clicks"), true),
      detail: summary.meta?.linkClicks == null ? "Not captured for older data" : summary.meta.costPerLinkClick === null ? undefined : `${formatMoney(summary.meta.costPerLinkClick, currency)} each`,
      series: summary.meta?.linkClicks == null ? undefined : series("meta", "meta_link_clicks"),
    }];
  }).sort((a, b) => a.order - b.order).slice(0, 3);

  const platforms = summaries.map((summary) => summary.provider);
  const charted = chartPlatform && platforms.includes(chartPlatform) ? chartPlatform : platforms[0] ?? null;
  const chartPoints = charted
    ? dailySeries((daily.data ?? []).filter((row) => row.provider === charted), dates, "spend").map((point) => ({ date: point.date, value: point.value ?? 0 }))
    : [];
  const chartTotal = chartPoints.reduce((sum, point) => sum + point.value, 0);
  const chartTrend = halfOverHalf(chartPoints.map((point) => point.value));

  const query = search.trim().toLowerCase();
  const statuses = [...new Set((campaigns.data ?? []).map((campaign) => (campaign.campaign_status ?? "unknown").toLowerCase()))].sort();
  const rows = (campaigns.data ?? [])
    .filter((campaign) => status === "all" || (campaign.campaign_status ?? "unknown").toLowerCase() === status)
    .filter((campaign) => platform === "all" || campaign.provider === platform)
    .filter((campaign) => !query || (campaign.campaign_name ?? "").toLowerCase().includes(query) || (campaign.account_name ?? "").toLowerCase().includes(query))
    .sort((a, b) => b.spend - a.spend);

  // What happened in this workspace, newest first.
  const feed = useMemo(() => {
    const who = workspace.business_name;
    const entries: FeedEntry[] = [];
    for (const item of content.data ?? []) {
      if (item.status === "draft") continue;
      entries.push({
        id: `content-${item.id}`, at: item.updated_at, kind: contentType(item.content_type).label, dot: "bg-violet-500",
        status: item.status === "in_review" ? "To approve" : item.status === "approved" ? "Approved" : "Changes requested",
        tone: item.status === "in_review" ? "warning" : item.status === "approved" ? "success" : "info",
        who: "PRISIM", text: newestVersion(item)?.title ?? "Untitled", to: `${workspace.base}/approvals/${item.id}`,
        open: item.status === "in_review", done: item.status === "approved",
      });
    }
    for (const run of runs.data ?? []) {
      if (run.status !== "published") continue;
      entries.push({
        id: `audit-${run.id}`, at: run.updated_at, kind: "Audit", dot: "bg-accent-600", status: "Published", tone: "success",
        who: "PRISIM", text: `New audit · ${run.title}`, to: `${workspace.base}/audits/${run.id}`, open: false, done: true,
      });
    }
    for (const report of reports.data ?? []) {
      if (report.status !== "ready") continue;
      entries.push({
        id: `report-${report.id}`, at: report.published_at ?? report.generated_at ?? report.created_at, kind: "Report", dot: "bg-emerald-500", status: "Ready", tone: "success",
        who: "PRISIM", text: `Report · ${report.report_name}`, to: `${workspace.base}/reports`, open: false, done: true,
      });
    }
    for (const account of accounts.data ?? []) {
      if (!account.sync_enabled || !account.last_synced_at) continue;
      entries.push({
        id: `sync-${account.id}`, at: account.last_synced_at, kind: "Data sync", dot: "bg-amber-500", status: "Updated", tone: "neutral",
        who, text: `${account.account_name ?? platformName(account.provider)} · ${platformName(account.provider)} data updated`, to: `${workspace.base}/accounts`, open: false, done: true,
      });
    }
    return entries;
  }, [content.data, runs.data, reports.data, accounts.data, workspace.base, workspace.business_name]);

  return (
    <DashboardShell feed={<UpdatesFeed entries={feed} loading={content.isLoading || runs.isLoading} openLabel="To approve" />}>
      <PageHeader
        title="Overview"
        description={`Welcome, ${name}. ${synced.length > 0 ? `Advertising performance for the last 30 days · data updated ${relativeTime(lastSync)}` : "Your advertising performance and audit workspace."}`}
        actions={<>
          <Link to={`${workspace.base}/approvals`} className={primaryLinkButton}><FileCheck2 aria-hidden="true" className="h-4 w-4" /> Review approvals</Link>
          <Link to={`${workspace.base}/reports`} className={secondaryLinkButton}>View reports</Link>
        </>}
      />

      {showPerformance && (
        campaigns.isLoading || daily.isLoading ? <LoadingState /> : tiles.length > 0 && (
          <section aria-label="Key figures, last 30 days" className="grid gap-4 md:grid-cols-3">
            {tiles.map(({ key, order: _order, ...tile }) => <MetricTile key={key} {...tile} />)}
          </section>
        )
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <ListCard
          title="Content approvals"
          description={toApprove > 0 ? `${toApprove} waiting for your approval` : "Reels, posts, carousels and writing from your PRISIM team"}
          empty="Nothing to approve right now."
          footer={{ label: "All approvals", to: `${workspace.base}/approvals` }}
          items={contentItems.map((item) => ({
            id: item.id,
            icon: <FileCheck2 aria-hidden="true" />,
            label: newestVersion(item)?.title ?? "Untitled",
            detail: item.status === "in_review" && newestVersion(item)?.due_date
              ? `${contentType(item.content_type).label} · approve by ${formatDate(newestVersion(item)!.due_date)}`
              : contentType(item.content_type).label,
            badge: item.status === "changes_requested" ? <Badge tone="info" className="hidden sm:inline-flex">Changes requested</Badge> : undefined,
            to: `${workspace.base}/approvals/${item.id}`,
            action: item.status === "in_review" ? "Review" : "Open",
          }))}
        />

        {accounts.isLoading ? <Card><LoadingState /></Card> : synced.length === 0 ? (
          <Card className="overflow-hidden">
            <EmptyState
              icon={<Link2 />}
              title="Your advertising data is being set up"
              description="Your PRISIM team is connecting your Meta Ads and Google Ads accounts. Performance appears here after the first data sync."
              action={<Link to={`${workspace.base}/accounts`} className="inline-flex items-center gap-1 text-sm font-semibold text-accent-700">Go to ad accounts <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></Link>}
            />
          </Card>
        ) : mixedCurrencies ? (
          <Card className="p-5 text-sm text-slate-600">
            Your accounts report in different currencies ({reportedCurrencies.join(", ")}). See <Link className="font-medium text-accent-700" to={`${workspace.base}/campaigns`}>Campaigns</Link> for per-account performance.
          </Card>
        ) : (
          <Card className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
              {platforms.length > 1 && charted
                ? <SegmentedControl label="Platform shown" value={charted} onChange={setChartPlatform} items={platforms.map((value) => ({ value, label: platformName(value) }))} />
                : <h2 className="text-[15px] font-semibold text-ink-950">{charted ? `${platformName(charted)} spend` : "Daily spend"}</h2>}
              <PeriodChip>{shortDay(range.from)} – {shortDay(range.to)}</PeriodChip>
            </div>
            <div className="px-5 pb-3 pt-4">
              {daily.isLoading ? <LoadingState /> : !charted ? (
                <p className="py-10 text-center text-sm text-slate-500">No spend recorded in the last 30 days.</p>
              ) : (
                <>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-[22px] font-semibold leading-7 tracking-tight tabular-nums text-ink-950">{money(chartTotal)}</span>
                    <span className="text-sm text-slate-500">{shortName(charted)} spend per day</span>
                    {chartTrend && <TrendPill trend={chartTrend} />}
                  </p>
                  <div className="mt-3">
                    <BarChart points={chartPoints} label={`${platformName(charted)} spend`} format={money} />
                  </div>
                </>
              )}
            </div>
          </Card>
        )}
      </div>

      {showPerformance && (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <h2 className="text-[15px] font-semibold text-ink-950">Campaigns</h2>
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput label="Search campaigns" value={search} onChange={setSearch} />
              <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, ...statuses.map((value) => ({ value, label: statusLabel(value) }))]} />
              <FilterSelect label="Platform" value={platform} onChange={setPlatform} options={[{ value: "all", label: "All" }, ...platforms.map((value) => ({ value, label: platformName(value) }))]} />
            </div>
          </div>
          <div className="border-t border-slate-200">
            <QueryView
              query={campaigns}
              isEmpty={() => rows.length === 0}
              empty={<EmptyState icon={<Megaphone />} title={(campaigns.data ?? []).length === 0 ? "No campaigns in the last 30 days" : "No campaigns match"} description={(campaigns.data ?? []).length === 0 ? "Campaigns appear here after they deliver." : "Change the search or the filters."} />}
            >
              {() => (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr>
                        <th scope="col" className="px-5 py-2.5 font-medium">Campaign</th>
                        <th scope="col" className="px-3 py-2.5 font-medium">Platform</th>
                        <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">Spend</th>
                        <th scope="col" className="hidden px-3 py-2.5 text-right font-medium 2xl:table-cell">Impressions</th>
                        <th scope="col" className="px-5 py-2.5 text-right font-medium">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.slice(0, 6).map((campaign) => {
                        const result = campaignView(campaign).result;
                        return (
                          <tr key={campaign.campaign_id}>
                            <td className="max-w-[220px] px-5 py-3">
                              <span className="block truncate font-medium text-ink-950">{campaign.campaign_name ?? campaign.external_campaign_id}</span>
                              <span className="block truncate text-xs text-slate-500">{campaign.account_name ?? "Ad account"}</span>
                            </td>
                            <td className="px-3 py-3"><ProviderBadge provider={campaign.provider} /></td>
                            <td className="px-3 py-3"><StatusBadge status={campaign.campaign_status} /></td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-950">{formatMoney(campaign.spend, campaign.currency, 0)}</td>
                            <td className="hidden px-3 py-3 text-right tabular-nums text-slate-700 2xl:table-cell">{formatNumber(campaign.impressions)}</td>
                            <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums text-slate-700">
                              {!result ? "–" : result.count === null ? "Unavailable" : `${formatNumber(result.count, 0)} ${result.label.toLowerCase()}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </QueryView>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-2.5 text-[13px] text-slate-500">
            <span>{rows.length > 6 ? `Showing 6 of ${rows.length}, highest spend first` : `${rows.length} ${rows.length === 1 ? "campaign" : "campaigns"}`}</span>
            <Link to={`${workspace.base}/campaigns`} className="inline-flex items-center gap-1 font-medium text-accent-700">All campaigns <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
          </div>
        </Card>
      )}

      <SectionCard title="Approval history" description="Everything you approved, with each version and the feedback on it.">
        <QueryView query={content} isEmpty={() => approved.length === 0} empty={<EmptyState icon={<History />} title="Nothing approved yet" description="Content you approve is kept here." />}>
          {() => <ApprovalHistory items={approved} linkTo={(item) => `${workspace.base}/approvals/${item.id}`} />}
        </QueryView>
      </SectionCard>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <SectionCard
          title="Latest audit"
          actions={latest && <Link to={`${workspace.base}/audits/${latest.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-accent-700">View audit <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></Link>}
        >
          {runs.isLoading ? <LoadingState /> : !latest ? (
            <EmptyState icon={<ClipboardCheck />} title="No audit published yet" description="Your PRISIM team reviews every audit before it appears here." />
          ) : (
            <div className="grid gap-6 p-5 sm:grid-cols-[auto_1fr] sm:p-6">
              <PlatformScoreRings run={latest} size={110} />
              <div className="min-w-0">
                <p className="font-semibold text-ink-950">{latest.title}</p>
                <p className="text-xs text-slate-500">{formatDate(latest.period_start)} – {formatDate(latest.period_end)}</p>
                <div className="mt-3"><ScoreStatusBanner run={latest} /></div>
                <ul className="mt-4 space-y-2">
                  {(findings.data ?? []).filter((finding) => finding.severity !== "info").slice(0, 4).map((finding) => (
                    <li key={finding.id} className="flex items-start gap-2 text-sm">
                      <SeverityBadge severity={finding.severity} />
                      <span className="min-w-0 text-slate-700">{finding.title}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Reports"
          actions={<Link to={`${workspace.base}/reports`} className="text-sm font-medium text-accent-700">All reports</Link>}
        >
          {reports.isLoading ? <LoadingState /> : (reports.data ?? []).length === 0 ? (
            <EmptyState icon={<FileText />} title="No reports yet" description="Audit reports shared by PRISIM appear here as PDFs." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(reports.data ?? []).slice(0, 4).map((report) => (
                <li key={report.id} className="flex items-center gap-3 px-5 py-3">
                  <FileText aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-950">{report.report_name}</span>
                  <StatusBadge status={report.status} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <p className="text-xs text-slate-400">
        You're signed in with <span className="capitalize">{workspace.role}</span> access. Your workspace data is protected by database-level tenant policies.
      </p>
    </DashboardShell>
  );
}
