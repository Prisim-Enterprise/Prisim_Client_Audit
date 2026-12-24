-- =====================================================
-- 07 - Catalog guards: function search_path and execute allowlists
-- Run locally with: npx supabase test db
-- These fail when a new function is added without the required hardening,
-- so every addition is a deliberate, reviewed change to this file.
-- =====================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

-- Functions we own in public/private (extension members excluded).
CREATE TEMP VIEW app_functions AS
SELECT p.oid, n.nspname, p.proname, p.prosecdef, p.proconfig,
       p.oid::regprocedure::text AS signature
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private')
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e');

SELECT is_empty(
    $$ SELECT signature FROM app_functions
       WHERE prosecdef AND NOT COALESCE(proconfig @> ARRAY['search_path=""'], FALSE) $$,
    'every SECURITY DEFINER function pins search_path to an empty string');

SELECT is_empty(
    $$ SELECT signature FROM app_functions
       WHERE NOT COALESCE(proconfig @> ARRAY['search_path=""'], FALSE) $$,
    'every application function (definer or not) pins search_path');

SELECT is_empty(
    $$ SELECT signature FROM app_functions WHERE has_function_privilege('anon', oid, 'EXECUTE') $$,
    'anon can execute no application function');

SELECT is_empty(
    $$ SELECT signature FROM app_functions
       WHERE nspname = 'private' AND has_function_privilege('public', oid, 'EXECUTE') $$,
    'no private function is executable by PUBLIC');

-- Exact allowlist for signed-in users in the exposed schema.
SELECT results_eq(
    $$ SELECT signature FROM app_functions
       WHERE nspname = 'public' AND has_function_privilege('authenticated', oid, 'EXECUTE')
       ORDER BY 1 $$,
    $$ VALUES
        ('begin_privileged_action(uuid,text,uuid)'),
        ('change_member_role(uuid,uuid,text)'),
        ('deactivate_member(uuid,uuid)'),
        ('delete_content(uuid)'),
        ('get_campaign_performance(uuid,date,date,uuid)'),
        ('get_daily_performance(uuid,date,date,uuid)'),
        ('get_my_context()'),
        ('get_platform_overview()'),
        ('get_tenant_members(uuid)'),
        ('get_tenant_sync_status(uuid)'),
        ('is_tenant_member(uuid)'),
        ('recall_content(uuid)'),
        ('review_content(uuid,text,text)'),
        ('revoke_invitation(uuid)'),
        ('save_audit_run(uuid,jsonb,jsonb)'),
        ('save_content_draft(uuid,uuid,text,jsonb)'),
        ('set_ad_account_sync(uuid,uuid[])'),
        ('set_audit_run_status(uuid,text,text)'),
        ('submit_content(uuid)') $$,
    'authenticated can execute exactly the approved public functions');

-- Private helpers callable by authenticated (needed inside RLS policies).
SELECT results_eq(
    $$ SELECT signature FROM app_functions
       WHERE nspname = 'private' AND has_function_privilege('authenticated', oid, 'EXECUTE')
       ORDER BY 1 $$,
    $$ VALUES
        ('private.can_read_content_object(text)'),
        ('private.can_read_report_object(text)'),
        ('private.can_read_tenant_object(text)'),
        ('private.can_view_profile(uuid)'),
        ('private.content_object_locked(text)'),
        ('private.has_tenant_role(uuid,text)'),
        ('private.is_listed_platform_admin()'),
        ('private.is_platform_admin()'),
        ('private.my_tenant_ids(text)'),
        ('private.tenant_role_rank(text)'),
        ('private.try_uuid(text)') $$,
    'authenticated can execute exactly the approved private helpers');

-- service_role-only RPCs
SELECT results_eq(
    $$ SELECT signature FROM app_functions
       WHERE nspname = 'public'
         AND has_function_privilege('service_role', oid, 'EXECUTE')
         AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')
       ORDER BY 1 $$,
    $$ VALUES
        ('claim_sync_job(uuid)'),
        ('complete_sync_job(uuid,boolean,text,jsonb)'),
        ('create_invitation(uuid,uuid,text,text,text)'),
        ('create_oauth_connection(uuid,uuid,text)'),
        ('delete_oauth_tokens(uuid,uuid)'),
        ('enqueue_scheduled_sync_jobs()'),
        ('expire_stale_invitations()'),
        ('fail_invitation_delivery(uuid,uuid)'),
        ('get_oauth_tokens(uuid)'),
        ('ingest_ad_account_data(uuid,uuid,jsonb,jsonb)'),
        ('set_connection_status(uuid,text)'),
        ('start_sync_job(uuid,uuid,text)'),
        ('store_ad_account_diagnostics(uuid,uuid,jsonb)'),
        ('store_oauth_tokens(uuid,text,text,timestamp with time zone,uuid)'),
        ('upsert_discovered_ad_accounts(uuid,uuid,jsonb,text,text,text[])') $$,
    'service_role-only public functions are exactly the approved RPCs');

-- Retired invitation acceptance (20261113120000): no API role may call it.
SELECT ok(NOT has_function_privilege('authenticated', 'public.accept_invitation(text)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.accept_invitation(text)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.accept_invitation(text)', 'EXECUTE'),
    'accept_invitation is not executable by any API role');

-- Client read policies removed by 20261113120000 stay removed.
SELECT is_empty(
    $$ SELECT tablename || ': ' || policyname FROM pg_policies
       WHERE schemaname = 'public'
         AND policyname IN ('Tenant admins read tenant memberships', 'Tenant admins read invitations',
                            'Tenant admins read tenant audit logs', 'Tenant managers read connections',
                            'Tenant managers read member profiles') $$,
    'client read policies for staff-managed data are absent');

-- Every write-capable policy on client-management tables requires a platform admin.
SELECT is_empty(
    $$ SELECT tablename || ': ' || policyname FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename IN ('tenants', 'tenant_memberships', 'tenant_invitations', 'oauth_connections', 'ad_accounts')
         AND cmd <> 'SELECT'
         AND COALESCE(qual, '') || COALESCE(with_check, '') NOT LIKE '%is_platform_admin()%' $$,
    'client-management tables: every non-SELECT policy requires a platform admin');

-- private.use_privileged_action binds identities; only definer RPCs may call it.
SELECT ok(NOT has_function_privilege('service_role',  'private.use_privileged_action(uuid,text,uuid,uuid)', 'EXECUTE'),
    'service_role cannot call use_privileged_action directly');
SELECT ok(NOT has_function_privilege('authenticated', 'private.use_privileged_action(uuid,text,uuid,uuid)', 'EXECUTE'),
    'authenticated cannot call use_privileged_action');
SELECT ok(NOT has_table_privilege('service_role', 'private.privileged_actions', 'SELECT, INSERT, UPDATE, DELETE'),
    'service_role cannot read or forge privileged actions');

-- The private schema is not exposed through the Data API.
SELECT ok(NOT has_schema_privilege('anon', 'private', 'USAGE'), 'anon has no usage on private');
SELECT ok(NOT EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'private' AND c.relkind IN ('r', 'p', 'v', 'm')
          AND (has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
               OR has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE'))),
    'no table in private is accessible to anon or authenticated');

-- Every table in public has RLS and is not FORCE-bypassed by grants to anon.
SELECT is_empty(
    $$ SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND has_table_privilege('authenticated', c.oid, 'TRUNCATE, REFERENCES, TRIGGER') $$,
    'authenticated has no TRUNCATE/REFERENCES/TRIGGER on any public table');

SELECT * FROM finish();
ROLLBACK;
