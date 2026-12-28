-- =====================================================
-- 13 - Content approvals (20261223090000): workflow, version binding,
-- tenant isolation and file access
-- Run locally with: npx supabase test db
-- =====================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email, email_confirmed_at, aud, role) VALUES
    ('00000000-0000-4000-8000-0000000013ad', 'staff@p13.test',  NOW(), 'authenticated', 'authenticated'),
    ('00000000-0000-4000-8000-0000000013a1', 'owner@a13.test',  NOW(), 'authenticated', 'authenticated'),
    ('00000000-0000-4000-8000-0000000013a2', 'viewer@a13.test', NOW(), 'authenticated', 'authenticated'),
    ('00000000-0000-4000-8000-0000000013b1', 'owner@b13.test',  NOW(), 'authenticated', 'authenticated');
INSERT INTO public.platform_admins (user_id) VALUES ('00000000-0000-4000-8000-0000000013ad');
INSERT INTO public.tenants (id, business_name, slug) VALUES
    ('a1300000-0000-4000-8000-000000000000', 'Content A', 'content-a'),
    ('b1300000-0000-4000-8000-000000000000', 'Content B', 'content-b');
INSERT INTO public.tenant_memberships (tenant_id, user_id, role) VALUES
    ('a1300000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-0000000013a1', 'owner'),
    ('a1300000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-0000000013a2', 'viewer'),
    ('b1300000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-0000000013b1', 'owner');

-- Item ids are generated; keep them in settings so each role can use them.
CREATE FUNCTION pg_temp.media(VARIADIC p_paths TEXT[]) RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_agg(jsonb_build_object('path', p, 'name', 'f', 'mime', 'image/png', 'size', 10)) FROM unnest(p_paths) p $$;
CREATE FUNCTION pg_temp.item() RETURNS UUID LANGUAGE sql AS $$ SELECT current_setting('t.item')::UUID $$;
-- Newest version of the item that the current role can see.
CREATE FUNCTION pg_temp.ver() RETURNS UUID LANGUAGE sql AS $$
    SELECT id FROM public.content_versions WHERE item_id = pg_temp.item() ORDER BY version_no DESC LIMIT 1 $$;

-- Structure and privileges
SELECT is((SELECT count(*)::int FROM pg_class WHERE relrowsecurity AND oid IN (
    'public.content_items'::regclass, 'public.content_versions'::regclass, 'public.content_reviews'::regclass)), 3, 'RLS enabled on all content tables');
SELECT ok(NOT has_table_privilege('authenticated', 'public.content_items', 'INSERT, UPDATE, DELETE')
      AND NOT has_table_privilege('authenticated', 'public.content_versions', 'INSERT, UPDATE, DELETE')
      AND NOT has_table_privilege('authenticated', 'public.content_reviews', 'INSERT, UPDATE, DELETE'), 'no direct writes for signed-in users');
SELECT ok(NOT has_table_privilege('anon', 'public.content_items', 'SELECT'), 'anon reads nothing');
SELECT is((SELECT public FROM storage.buckets WHERE id = 'content'), FALSE, 'content bucket is private');

SET LOCAL ROLE authenticated;

-- Staff: aal1 denied, aal2 allowed
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal1"}';
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'post', '{"title":"x"}') $$, '42501', NULL, 'aal1 staff cannot create content');
SELECT throws_ok($$ INSERT INTO storage.objects (bucket_id, name) VALUES ('content', 'a1300000-0000-4000-8000-000000000000/1.png') $$, '42501', NULL, 'aal1 staff cannot upload');

SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
SELECT lives_ok($$ INSERT INTO storage.objects (bucket_id, name) VALUES
    ('content', 'a1300000-0000-4000-8000-000000000000/1.png'), ('content', 'a1300000-0000-4000-8000-000000000000/2.png'),
    ('content', 'a1300000-0000-4000-8000-000000000000/3.png'), ('content', 'b1300000-0000-4000-8000-000000000000/1.png') $$, 'staff upload files');
SELECT throws_ok($$ INSERT INTO storage.objects (bucket_id, name) VALUES ('content', 'loose.png') $$, '42501', NULL, 'files must sit in a tenant folder');

SELECT lives_ok($$ SELECT set_config('t.item', public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'carousel',
    jsonb_build_object('title', ' Diwali ', 'body', 'v1', 'media', pg_temp.media('a1300000-0000-4000-8000-000000000000/1.png')))::TEXT, TRUE) $$, 'staff create a draft');
SELECT is((SELECT title FROM public.content_versions WHERE id = pg_temp.ver()), 'Diwali', 'title is trimmed');
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'post',
    jsonb_build_object('title', 'x', 'media', pg_temp.media('b1300000-0000-4000-8000-000000000000/1.png'))) $$, '22023', 'Invalid content files', 'another tenant''s file is rejected');
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'post',
    jsonb_build_object('title', 'x', 'media', pg_temp.media('a1300000-0000-4000-8000-000000000000/missing.png'))) $$, '22023', 'Invalid content files', 'a file that was not uploaded is rejected');
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'reel', '{"title":"x","link_url":"javascript:alert(1)"}') $$, '23514', NULL, 'only https links');
SELECT throws_ok($$ SELECT public.save_content_draft('b1300000-0000-4000-8000-000000000000', pg_temp.item(), 'carousel', '{"title":"x"}') $$, '22023', NULL, 'an item cannot change tenant');
SELECT throws_ok($$ SELECT public.submit_content(pg_temp.item()) $$, '23514', 'A carousel needs at least two slides', 'incomplete carousel is not sent');

-- The client sees nothing of a draft
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013a1","role":"authenticated"}';
SELECT is_empty($$ SELECT 1 FROM public.content_items $$, 'draft item hidden from client');
SELECT is_empty($$ SELECT 1 FROM public.content_versions $$, 'draft version hidden from client');
SELECT is_empty($$ SELECT 1 FROM storage.objects WHERE bucket_id = 'content' $$, 'draft files hidden from client');
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'post', '{"title":"x"}') $$, '42501', NULL, 'client cannot create content');
SELECT throws_ok($$ SELECT public.submit_content(pg_temp.item()) $$, '42501', NULL, 'client cannot submit content');
SELECT throws_ok($$ SELECT public.recall_content(pg_temp.item()) $$, '42501', NULL, 'client cannot recall content');
SELECT throws_ok($$ SELECT public.delete_content(pg_temp.item()) $$, '42501', NULL, 'client cannot delete content');

-- Send version 1
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
SELECT lives_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', pg_temp.item(), 'carousel',
    jsonb_build_object('title', 'Diwali', 'body', 'v1', 'media', pg_temp.media('a1300000-0000-4000-8000-000000000000/1.png', 'a1300000-0000-4000-8000-000000000000/2.png'))) $$, 'draft is updated');
SELECT is((SELECT count(*)::int FROM public.content_versions WHERE item_id = pg_temp.item()), 1, 'saving a draft again keeps one version');
SELECT lives_ok($$ SELECT public.submit_content(pg_temp.item()) $$, 'staff send it');
SELECT throws_ok($$ SELECT public.submit_content(pg_temp.item()) $$, '55000', NULL, 'nothing left to send');
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', pg_temp.item(), 'carousel', '{"title":"x"}') $$, '55000', 'Recall this content before editing it', 'sent content is frozen');
SELECT throws_ok($$ SELECT public.review_content(pg_temp.ver(), 'approved') $$, '42501', NULL, 'staff cannot approve for the client');
SELECT throws_ok($$ SELECT public.delete_content(pg_temp.item()) $$, '55000', NULL, 'sent content cannot be deleted');
SET LOCAL storage.allow_delete_query = 'true';
WITH d AS (DELETE FROM storage.objects WHERE name = 'a1300000-0000-4000-8000-000000000000/1.png' RETURNING 1)
SELECT is(count(*)::int, 0, 'files of a sent version cannot be deleted') FROM d;
WITH d AS (DELETE FROM storage.objects WHERE name = 'a1300000-0000-4000-8000-000000000000/3.png' RETURNING 1)
SELECT is(count(*)::int, 1, 'unused files can be deleted') FROM d;
WITH u AS (UPDATE storage.objects SET metadata = '{"x":1}' WHERE name = 'a1300000-0000-4000-8000-000000000000/1.png' RETURNING 1)
SELECT is(count(*)::int, 0, 'files cannot be overwritten') FROM u;

-- Recall gives the version a new id, so a stale page cannot approve it
SELECT set_config('t.stale', pg_temp.ver()::TEXT, TRUE);
SELECT lives_ok($$ SELECT public.recall_content(pg_temp.item()) $$, 'staff recall');
SELECT is((SELECT status FROM public.content_items WHERE id = pg_temp.item()), 'draft', 'recalled first version is a draft again');
SELECT lives_ok($$ SELECT public.submit_content(pg_temp.item()) $$, 'staff send it again');

-- Other tenant
SELECT set_config('t.version', pg_temp.ver()::TEXT, TRUE);
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013b1","role":"authenticated"}';
SELECT is_empty($$ SELECT 1 FROM public.content_items UNION ALL SELECT 1 FROM public.content_versions UNION ALL SELECT 1 FROM public.content_reviews $$, 'another tenant sees nothing');
SELECT is_empty($$ SELECT 1 FROM storage.objects WHERE bucket_id = 'content' $$, 'another tenant sees no files');
SELECT throws_ok($$ SELECT public.review_content(current_setting('t.version')::UUID, 'approved') $$, '42501', NULL, 'another tenant cannot decide');

-- Viewer: reads, does not decide
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013a2","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.content_items), 1, 'viewer sees sent content');
SELECT throws_ok($$ SELECT public.review_content(pg_temp.ver(), 'approved') $$, '42501', NULL, 'viewer cannot decide');

-- Owner requests changes
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013a1","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'content'), 2, 'owner sees exactly the sent files');
SELECT throws_ok($$ SELECT public.review_content(current_setting('t.stale')::UUID, 'approved') $$, '55000', NULL, 'recalled version cannot be approved');
SELECT throws_ok($$ SELECT public.review_content(pg_temp.ver(), 'changes_requested', '  ') $$, '23514', 'Describe the changes you need', 'a change request needs a comment');
SELECT throws_ok($$ SELECT public.review_content(pg_temp.ver(), 'published') $$, '22023', NULL, 'unknown decision');
SELECT lives_ok($$ SELECT public.review_content(pg_temp.ver(), 'changes_requested', 'Bigger logo') $$, 'owner requests changes');
SELECT throws_ok($$ SELECT public.review_content(pg_temp.ver(), 'approved') $$, '55000', NULL, 'a version is decided once');
SELECT is((SELECT reviewer_name FROM public.content_reviews), 'owner@a13.test', 'reviewer is recorded');

-- Version 2: invisible until sent, version 1 stays readable
SELECT set_config('t.version', pg_temp.ver()::TEXT, TRUE);
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
SELECT lives_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', pg_temp.item(), 'carousel',
    jsonb_build_object('title', 'Diwali', 'body', 'v2', 'media', pg_temp.media('a1300000-0000-4000-8000-000000000000/1.png', 'a1300000-0000-4000-8000-000000000000/2.png'))) $$, 'staff revise');
SELECT is((SELECT version_no FROM public.content_versions WHERE id = pg_temp.ver()), 2, 'the revision is version 2');
SELECT throws_ok($$ SELECT public.delete_content(pg_temp.item()) $$, '55000', NULL, 'content with a decision cannot be deleted');
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013a1","role":"authenticated"}';
SELECT is(pg_temp.ver(), current_setting('t.version')::UUID, 'client still sees version 1 while staff revise');
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
SELECT lives_ok($$ SELECT public.submit_content(pg_temp.item()) $$, 'version 2 sent');
SELECT lives_ok($$ SELECT public.recall_content(pg_temp.item()) $$, 'version 2 recalled');
SELECT is((SELECT status FROM public.content_items WHERE id = pg_temp.item()), 'changes_requested', 'recall after feedback returns to changes requested');
SELECT lives_ok($$ SELECT public.submit_content(pg_temp.item()) $$, 'version 2 sent again');
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013a1","role":"authenticated"}';
SELECT throws_ok($$ SELECT public.review_content(current_setting('t.version')::UUID, 'approved') $$, '55000', NULL, 'an older version cannot be approved');
SELECT lives_ok($$ SELECT public.review_content(pg_temp.ver(), 'approved') $$, 'owner approves version 2');

-- Approved is final
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
SELECT is((SELECT status FROM public.content_items WHERE id = pg_temp.item()), 'approved', 'item is approved');
SELECT throws_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', pg_temp.item(), 'carousel', '{"title":"x"}') $$, '55000', 'Approved content cannot be changed', 'approved content is locked');
SELECT throws_ok($$ SELECT public.recall_content(pg_temp.item()) $$, '55000', NULL, 'approved content cannot be recalled');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'content_reviews.insert'
    AND user_id = '00000000-0000-4000-8000-0000000013a1'), 'the decision is in the audit trail');

-- Per-type rules and draft deletion
SELECT set_config('t.item', public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'script', '{"title":"Script"}')::TEXT, TRUE);
SELECT throws_ok($$ SELECT public.submit_content(pg_temp.item()) $$, '23514', 'Write the text before sending it for approval', 'empty script is not sent');
SELECT lives_ok($$ SELECT public.delete_content(pg_temp.item()) $$, 'drafts can be deleted');
SELECT set_config('t.item', public.save_content_draft('a1300000-0000-4000-8000-000000000000', NULL, 'reel', '{"title":"Reel"}')::TEXT, TRUE);
SELECT throws_ok($$ SELECT public.submit_content(pg_temp.item()) $$, '23514', 'A reel needs one video or a link to it', 'reel without video is not sent');
SELECT lives_ok($$ SELECT public.save_content_draft('a1300000-0000-4000-8000-000000000000', pg_temp.item(), 'reel', '{"title":"Reel","link_url":"https://drive.example/x"}') $$, 'reel link saved');
SELECT lives_ok($$ SELECT public.submit_content(pg_temp.item()) $$, 'a linked reel can be sent');

-- A change request on each file type is answered with a replacement file.
-- The old file stays with version 1; the new one is hidden until it is sent.
CREATE FUNCTION pg_temp.file(p_name TEXT, p_mime TEXT) RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_build_object('path', 'b1300000-0000-4000-8000-000000000000/' || p_name, 'name', p_name, 'mime', p_mime, 'size', 10) $$;
CREATE FUNCTION pg_temp.can_see(p_name TEXT) RETURNS BOOLEAN LANGUAGE sql AS $$
    SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'content' AND name = 'b1300000-0000-4000-8000-000000000000/' || p_name) $$;
CREATE FUNCTION pg_temp.swap_file(p_type TEXT, p_before JSONB, p_after JSONB, p_old TEXT, p_new TEXT) RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
    c_tenant CONSTANT UUID := 'b1300000-0000-4000-8000-000000000000';
    c_staff CONSTANT TEXT := '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
    c_owner CONSTANT TEXT := '{"sub":"00000000-0000-4000-8000-0000000013b1","role":"authenticated"}';
    v_deleted INTEGER;
BEGIN
    PERFORM set_config('request.jwt.claims', c_staff, TRUE);
    INSERT INTO storage.objects (bucket_id, name)
    SELECT 'content', f ->> 'path' FROM jsonb_array_elements(p_before) f;
    PERFORM set_config('t.item', public.save_content_draft(c_tenant, NULL, p_type, jsonb_build_object('title', p_type, 'media', p_before))::TEXT, TRUE);
    PERFORM public.submit_content(pg_temp.item());

    PERFORM set_config('request.jwt.claims', c_owner, TRUE);
    PERFORM public.review_content(pg_temp.ver(), 'changes_requested', 'New file please');

    PERFORM set_config('request.jwt.claims', c_staff, TRUE);
    INSERT INTO storage.objects (bucket_id, name) VALUES ('content', c_tenant || '/' || p_new);
    PERFORM public.save_content_draft(c_tenant, pg_temp.item(), p_type, jsonb_build_object('title', p_type, 'media', p_after));
    -- The app tries to remove files that a revision no longer uses.
    DELETE FROM storage.objects WHERE name = c_tenant || '/' || p_old;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN NEXT is(v_deleted, 0, p_type || ': the replaced file is kept for version 1');

    PERFORM set_config('request.jwt.claims', c_owner, TRUE);
    RETURN NEXT ok(NOT pg_temp.can_see(p_new), p_type || ': the new file is hidden until it is sent');
    PERFORM set_config('request.jwt.claims', c_staff, TRUE);
    PERFORM public.submit_content(pg_temp.item());

    PERFORM set_config('request.jwt.claims', c_owner, TRUE);
    RETURN NEXT ok(pg_temp.can_see(p_new) AND pg_temp.can_see(p_old), p_type || ': the client can open the new and the old file');
    RETURN NEXT is((SELECT media FROM public.content_versions WHERE id = pg_temp.ver()), p_after, p_type || ': version 2 has the new file');
    RETURN NEXT is((SELECT media FROM public.content_versions WHERE item_id = pg_temp.item() AND version_no = 1), p_before, p_type || ': version 1 is unchanged');
    PERFORM public.review_content(pg_temp.ver(), 'approved');
    RETURN NEXT is((SELECT status FROM public.content_items WHERE id = pg_temp.item()), 'approved', p_type || ': the new version is approved');
END;
$$;
SELECT pg_temp.swap_file('reel', jsonb_build_array(pg_temp.file('r1.mp4', 'video/mp4')), jsonb_build_array(pg_temp.file('r2.mp4', 'video/mp4')), 'r1.mp4', 'r2.mp4');
SELECT pg_temp.swap_file('post', jsonb_build_array(pg_temp.file('p1.png', 'image/png')), jsonb_build_array(pg_temp.file('p2.png', 'image/png')), 'p1.png', 'p2.png');
SELECT pg_temp.swap_file('carousel',
    jsonb_build_array(pg_temp.file('c1.png', 'image/png'), pg_temp.file('c2.png', 'image/png'), pg_temp.file('c3.png', 'image/png')),
    jsonb_build_array(pg_temp.file('c1.png', 'image/png'), pg_temp.file('c4.png', 'image/png'), pg_temp.file('c3.png', 'image/png')), 'c2.png', 'c4.png');

-- A reel is an uploaded video or a link, never both: the client would see two videos.
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-4000-8000-0000000013ad","role":"authenticated","aal":"aal2"}';
INSERT INTO storage.objects (bucket_id, name) VALUES ('content', 'b1300000-0000-4000-8000-000000000000/both.mp4');
SELECT set_config('t.item', public.save_content_draft('b1300000-0000-4000-8000-000000000000', NULL, 'reel',
    jsonb_build_object('title', 'Both', 'link_url', 'https://drive.example/x', 'media', jsonb_build_array(pg_temp.file('both.mp4', 'video/mp4'))))::TEXT, TRUE);
SELECT throws_ok($$ SELECT public.submit_content(pg_temp.item()) $$, '23514', 'A reel takes an uploaded video or a link, not both', 'a reel with a video and a link is not sent');
SELECT lives_ok($$ SELECT public.save_content_draft('b1300000-0000-4000-8000-000000000000', pg_temp.item(), 'reel',
    jsonb_build_object('title', 'Both', 'media', jsonb_build_array(pg_temp.file('both.mp4', 'video/mp4')))) $$, 'the link is taken off the draft');
SELECT lives_ok($$ SELECT public.submit_content(pg_temp.item()) $$, 'a reel with only the video can be sent');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
