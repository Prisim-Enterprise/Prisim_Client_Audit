import type { SupabaseClient } from "@supabase/supabase-js";
import { num } from "@functions/_shared/audit/input.ts";
import type { TenantRole } from "../auth-context";
import { ApiError, databaseError, functionError } from "./errors";
import type {
  ActivityEntry,
  AdAccount,
  AuditFinding,
  AuditRun,
  CampaignPerformance,
  Connection,
  ContentItem,
  ContentMedia,
  DailyPerformance,
  CreateTenantUserResult,
  IntegrationStatus,
  Member,
  OAuthCompletion,
  PlatformOverview,
  PortalApi,
  Provider,
  Report,
  SyncJob,
  Tenant,
  TenantSyncStatus,
} from "./types";

// Column lists are explicit: several tables use column-level grants, so
// select("*") would be rejected (and must never expose hidden columns).
const TENANT_COLUMNS = "id, business_name, slug, email, status, industry, website, primary_contact_name, created_at, updated_at";
const CONNECTION_COLUMNS = "id, tenant_id, provider, provider_account_id, account_name, status, token_expires_at, scopes, created_at, updated_at";
const AD_ACCOUNT_COLUMNS = "id, tenant_id, connection_id, provider, external_account_id, account_name, currency, timezone, status, sync_enabled, last_synced_at";
const SYNC_JOB_COLUMNS = "id, tenant_id, connection_id, provider, job_type, status, attempts, started_at, completed_at, error_message, created_at";
const AUDIT_RUN_COLUMNS = "id, tenant_id, title, period_start, period_end, status, engine_version, overall_score, platform_scores, category_scores, kpis, summary, ad_account_ids, reviewed_at, published_at, created_at, updated_at";
const FINDING_COLUMNS = "id, tenant_id, audit_run_id, ad_account_id, campaign_id, rule_id, category, platform, severity, title, description, recommendation, evidence, estimated_impact, impact_currency, status, reviewer_note, sort_order";
const REPORT_COLUMNS = "id, tenant_id, audit_run_id, report_name, report_type, storage_path, status, visibility, file_size_bytes, error_message, generated_at, published_at, created_at";
const CONTENT_COLUMNS = "id, tenant_id, content_type, status, created_at, updated_at, "
  + "versions:content_versions(id, version_no, title, body, note, link_url, due_date, media, submitted_at, created_at), "
  + "reviews:content_reviews(id, version_id, decision, comment, reviewer_name, created_at)";
const CONTENT_URL_SECONDS = 3600;
const FILE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
};

const PAGE_SIZE = 1000;

function unwrap<T>(result: { data: T | null; error: { code?: string; message?: string } | null }, fallback?: string): T {
  if (result.error) throw databaseError(result.error, fallback);
  return result.data as T;
}

function normalizeRun(row: AuditRun): AuditRun {
  return { ...row, overall_score: row.overall_score === null ? null : num(row.overall_score) };
}

function normalizeCampaign(row: CampaignPerformance): CampaignPerformance {
  return {
    ...row,
    daily_budget: row.daily_budget === null ? null : num(row.daily_budget),
    impressions: num(row.impressions),
    reach: num(row.reach),
    clicks: num(row.clicks),
    spend: num(row.spend),
    conversions: num(row.conversions),
    conversion_value: num(row.conversion_value),
    active_days: num(row.active_days),
    ...platformFields(row),
  };
}

/** Coverage counts and numeric platform metrics (PostgREST sends NUMERIC as strings). */
function platformFields(row: { metric_rows?: unknown; platform_metric_rows?: unknown; platform_metrics?: unknown }) {
  if (row.metric_rows === undefined) return {};
  const metrics = row.platform_metrics && typeof row.platform_metrics === "object"
    ? Object.fromEntries(Object.entries(row.platform_metrics as Record<string, unknown>).map(([key, value]) => [key, num(value as number)]))
    : null;
  return { metric_rows: num(row.metric_rows as number), platform_metric_rows: num(row.platform_metric_rows as number), platform_metrics: metrics };
}

function normalizeDaily(row: DailyPerformance): DailyPerformance {
  return {
    ...row,
    impressions: num(row.impressions),
    reach: num(row.reach),
    clicks: num(row.clicks),
    spend: num(row.spend),
    conversions: num(row.conversions),
    conversion_value: num(row.conversion_value),
    ...platformFields(row),
  };
}

export function createSupabaseApi(typedClient: SupabaseClient<never> | SupabaseClient): PortalApi {
  // Generated types cover only the auth RPCs; data queries use explicit row types.
  const supabase = typedClient as unknown as SupabaseClient;

  async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
    const { data, error } = await supabase.functions.invoke(name, { body });
    if (error) throw await functionError(error, name);
    return data as T;
  }

  async function allRows<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; from < 50000; from += PAGE_SIZE) {
      const data = unwrap(await build(from, from + PAGE_SIZE - 1));
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }
    return rows;
  }

  return {
    mode: "live",

    async getPlatformOverview() {
      return unwrap(await supabase.rpc("get_platform_overview")) as PlatformOverview;
    },

    async listTenants() {
      return unwrap(await supabase.from("tenants").select(TENANT_COLUMNS).order("business_name")) as Tenant[];
    },

    async getTenant(tenantId) {
      return unwrap(await supabase.from("tenants").select(TENANT_COLUMNS).eq("id", tenantId).maybeSingle()) as Tenant | null;
    },

    async createTenant(input) {
      return unwrap(
        await supabase.from("tenants").insert({ ...input, status: "active" }).select(TENANT_COLUMNS).single(),
        "The client could not be created. Check that the slug is unique.",
      ) as Tenant;
    },

    async updateTenant(tenantId, patch) {
      unwrap(await supabase.from("tenants").update(patch).eq("id", tenantId));
    },

    async listMembers(tenantId) {
      return unwrap(await supabase.rpc("get_tenant_members", { p_tenant_id: tenantId })) as Member[];
    },

    async createTenantUser({ tenantId, email, fullName, role }) {
      return invoke<CreateTenantUserResult>("manage-tenant-user", { action: "create", tenantId, email, fullName: fullName ?? null, role });
    },

    async issuePasswordLink(tenantId, userId) {
      return invoke<{ url: string }>("manage-tenant-user", { action: "password-link", tenantId, userId });
    },

    async changeMemberRole(tenantId, userId, role: TenantRole) {
      unwrap(await supabase.rpc("change_member_role", { p_tenant_id: tenantId, p_user_id: userId, p_role: role }));
    },

    async deactivateMember(tenantId, userId) {
      unwrap(await supabase.rpc("deactivate_member", { p_tenant_id: tenantId, p_user_id: userId }));
    },

    async getIntegrationStatus(): Promise<IntegrationStatus> {
      try {
        const data = await invoke<{ providers: Record<Provider, { configured: boolean; missing: string[]; apiVersion: string }> }>(
          "ad-connections",
          { action: "providers" },
        );
        return { state: "available", providers: data.providers };
      } catch (error) {
        return {
          state: "service_unavailable",
          message: error instanceof ApiError ? error.message : "The connection service could not be reached.",
        };
      }
    },

    async listConnections(tenantId) {
      let query = supabase.from("oauth_connections").select(CONNECTION_COLUMNS).neq("status", "pending").order("created_at", { ascending: false });
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return unwrap(await query) as Connection[];
    },

    async listAdAccounts(tenantId) {
      let query = supabase.from("ad_accounts").select(AD_ACCOUNT_COLUMNS).order("provider").order("account_name");
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return unwrap(await query) as AdAccount[];
    },

    async startOAuth(tenantId, provider) {
      return invoke<{ authorizeUrl: string }>("ad-connections", { action: "start", tenantId, provider });
    },

    async completeOAuth(code, state) {
      return invoke<OAuthCompletion>("ad-connections", { action: "complete", code, state });
    },

    async disconnect(connectionId) {
      await invoke("ad-connections", { action: "disconnect", connectionId });
    },

    async setAdAccountSync(connectionId, adAccountIds) {
      return unwrap(await supabase.rpc("set_ad_account_sync", { p_connection_id: connectionId, p_ad_account_ids: adAccountIds })) as number;
    },

    async startSync(connectionId, jobType = "manual_sync") {
      return invoke<{ jobId: string }>("sync-ad-data", { action: "start", connectionId, jobType });
    },

    async listSyncJobs(tenantId) {
      let query = supabase.from("sync_jobs").select(SYNC_JOB_COLUMNS).order("created_at", { ascending: false }).limit(100);
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return unwrap(await query) as SyncJob[];
    },

    async getTenantSyncStatus(tenantId) {
      return unwrap(await supabase.rpc("get_tenant_sync_status", { p_tenant_id: tenantId })) as TenantSyncStatus[];
    },

    async getCampaignPerformance(tenantId, range, adAccountId) {
      const rows = await allRows<CampaignPerformance>((from, to) =>
        supabase
          .rpc("get_campaign_performance", { p_tenant_id: tenantId, p_from: range.from, p_to: range.to, p_ad_account_id: adAccountId ?? null })
          .range(from, to)
      );
      return rows.map(normalizeCampaign);
    },

    async getDailyPerformance(tenantId, range, adAccountId) {
      const rows = await allRows<DailyPerformance>((from, to) =>
        supabase
          .rpc("get_daily_performance", { p_tenant_id: tenantId, p_from: range.from, p_to: range.to, p_ad_account_id: adAccountId ?? null })
          .range(from, to)
      );
      return rows.map(normalizeDaily);
    },

    async listAuditRuns(tenantId) {
      let query = supabase.from("audit_runs").select(AUDIT_RUN_COLUMNS).order("created_at", { ascending: false }).limit(200);
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return (unwrap(await query) as AuditRun[]).map(normalizeRun);
    },

    async getAuditRun(auditRunId) {
      const row = unwrap(await supabase.from("audit_runs").select(AUDIT_RUN_COLUMNS).eq("id", auditRunId).maybeSingle()) as AuditRun | null;
      return row ? normalizeRun(row) : null;
    },

    async listFindings(auditRunId) {
      const rows = unwrap(await supabase.from("audit_findings").select(FINDING_COLUMNS).eq("audit_run_id", auditRunId).order("sort_order")) as AuditFinding[];
      return rows.map((row) => ({ ...row, estimated_impact: row.estimated_impact === null ? null : num(row.estimated_impact) }));
    },

    async runAudit(input) {
      return invoke<{ auditRunId: string }>("run-audit", input);
    },

    async updateFinding(findingId, patch) {
      unwrap(await supabase.from("audit_findings").update(patch).eq("id", findingId));
    },

    async setAuditStatus(auditRunId, status, summary) {
      unwrap(await supabase.rpc("set_audit_run_status", { p_run_id: auditRunId, p_status: status, p_summary: summary ?? null }));
    },

    async updateAuditSummary(auditRunId, summary) {
      unwrap(await supabase.from("audit_runs").update({ summary: summary.trim() || null }).eq("id", auditRunId));
    },

    async deleteAuditRun(auditRunId) {
      unwrap(await supabase.from("audit_runs").delete().eq("id", auditRunId));
    },

    async listReports(tenantId) {
      let query = supabase.from("reports").select(REPORT_COLUMNS).order("created_at", { ascending: false }).limit(200);
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return unwrap(await query) as Report[];
    },

    async generateReport(auditRunId, shareWithClient) {
      return invoke<{ reportId: string }>("generate-report", { auditRunId, shareWithClient });
    },

    async setReportVisibility(reportId, visibility) {
      unwrap(await supabase.from("reports").update({ visibility }).eq("id", reportId));
    },

    async deleteReport(report) {
      // Record first: if it cannot be deleted, the file stays and the report
      // keeps working. A file left behind after the record is gone is never
      // readable by clients (storage access requires the shared report row).
      unwrap(await supabase.from("reports").delete().eq("id", report.id));
      if (report.storage_path) {
        const { error } = await supabase.storage.from("reports").remove([report.storage_path]);
        if (error) throw new ApiError("The report was deleted, but its PDF file could not be removed. Try deleting it again from storage.", "storage_error");
      }
    },

    async downloadReport(report) {
      if (!report.storage_path || report.status !== "ready") throw new ApiError("This report is not ready yet.", "not_ready");
      const filename = `${report.report_name.replace(/[^\w.-]+/g, "_").slice(0, 120)}.pdf`;
      const { data, error } = await supabase.storage.from("reports").createSignedUrl(report.storage_path, 60, { download: filename });
      if (error || !data?.signedUrl) throw new ApiError("The report could not be downloaded. You may not have access to it.", "storage_error");
      const link = document.createElement("a");
      link.href = data.signedUrl;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
    },

    async listContent(tenantId) {
      return allRows<ContentItem>((from, to) => {
        let query = supabase.from("content_items").select(CONTENT_COLUMNS).order("updated_at", { ascending: false }).order("id").range(from, to);
        if (tenantId) query = query.eq("tenant_id", tenantId);
        return query as unknown as PromiseLike<{ data: ContentItem[] | null; error: { code?: string; message?: string } | null }>;
      });
    },

    async getContent(itemId) {
      return unwrap(await supabase.from("content_items").select(CONTENT_COLUMNS).eq("id", itemId).maybeSingle()) as unknown as ContentItem | null;
    },

    async saveContent(input) {
      const bucket = supabase.storage.from("content");
      const uploaded: string[] = [];
      try {
        const media: ContentMedia[] = [];
        for (const file of input.media) {
          if (!(file instanceof File)) {
            media.push(file);
            continue;
          }
          const path = `${input.tenantId}/${crypto.randomUUID()}.${FILE_EXTENSIONS[file.type] ?? "bin"}`;
          const { error } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
          if (error) throw new ApiError(`"${file.name}" could not be uploaded. Check its type and size (up to 50 MB) and try again.`, "storage_error");
          uploaded.push(path);
          media.push({ path, name: file.name.slice(0, 255), mime: file.type, size: file.size });
        }
        const itemId = unwrap(await supabase.rpc("save_content_draft", {
          p_tenant_id: input.tenantId,
          p_item_id: input.itemId ?? null,
          p_content_type: input.type,
          p_version: { title: input.title, body: input.body, note: input.note, link_url: input.linkUrl, due_date: input.dueDate, media },
        })) as string;
        // Best effort: storage policy keeps files that a sent version uses.
        if (input.removed?.length) await bucket.remove(input.removed.map((file) => file.path)).catch(() => undefined);
        return itemId;
      } catch (error) {
        // Remove uploads only when the save was definitely rejected. After a lost
        // response the draft may exist and use them; leftovers are staff-only.
        const rejected = error instanceof ApiError && (error.code === "storage_error" || /^[0-9A-Z]{5}$/.test(error.code));
        if (rejected && uploaded.length > 0) await bucket.remove(uploaded).catch(() => undefined);
        throw error;
      }
    },

    async submitContent(itemId) {
      unwrap(await supabase.rpc("submit_content", { p_item_id: itemId }));
    },

    async recallContent(itemId) {
      unwrap(await supabase.rpc("recall_content", { p_item_id: itemId }));
    },

    async deleteContent(item) {
      // Record first, as for reports: a leftover file is never client-readable.
      unwrap(await supabase.rpc("delete_content", { p_item_id: item.id }));
      const paths = item.versions.flatMap((version) => version.media.map((file) => file.path));
      if (paths.length > 0) await supabase.storage.from("content").remove(paths);
    },

    async reviewContent(versionId, decision, comment) {
      unwrap(await supabase.rpc("review_content", { p_version_id: versionId, p_decision: decision, p_comment: comment?.trim() || null }));
    },

    async getContentUrls(paths) {
      if (paths.length === 0) return {};
      const { data, error } = await supabase.storage.from("content").createSignedUrls(paths, CONTENT_URL_SECONDS);
      if (error) throw new ApiError("The files could not be loaded. You may not have access to them.", "storage_error");
      return Object.fromEntries((data ?? []).flatMap((file) => (file.path && file.signedUrl ? [[file.path, file.signedUrl]] : [])));
    },

    async listActivity(tenantId) {
      let query = supabase
        .from("audit_logs")
        .select("id, tenant_id, user_id, actor_role, action, entity_type, entity_id, created_at")
        .order("created_at", { ascending: false })
        .limit(150);
      if (tenantId) query = query.eq("tenant_id", tenantId);
      const rows = unwrap(await query) as Omit<ActivityEntry, "actor_email">[];
      const ids = [...new Set(rows.map((row) => row.user_id).filter((id): id is string => Boolean(id)))];
      const emails = new Map<string, string | null>();
      if (ids.length > 0) {
        const { data } = await supabase.from("profiles").select("id, email").in("id", ids);
        for (const profile of (data ?? []) as Array<{ id: string; email: string | null }>) emails.set(profile.id, profile.email);
      }
      return rows.map((row) => ({ ...row, actor_email: row.user_id ? emails.get(row.user_id) ?? null : null }));
    },

    subscribe(tables, onChange) {
      const channel = supabase.channel(`prisim-${tables.join("-")}-${Math.random().toString(36).slice(2, 8)}`);
      for (const table of tables) {
        channel.on("postgres_changes", { event: "*", schema: "public", table }, () => onChange());
      }
      channel.subscribe();
      return () => {
        void supabase.removeChannel(channel);
      };
    },
  };
}
