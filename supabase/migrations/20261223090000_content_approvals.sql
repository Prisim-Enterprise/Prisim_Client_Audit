-- =====================================================
-- 20261223090000 - Content approvals
--
-- STATUS: Not applied to hosted. Requires 20261111100000_audit_platform.sql
-- and 20261113120000_staff_only_client_management.sql. Apply only with
-- explicit owner approval (docs/production-rollout.md). Once applied, never
-- edit this file; add a new migration instead.
--
-- PRISIM staff send social content (reels, posts, carousels) and writing
-- (scripts, reel descriptions) to a client, who approves it or asks for
-- changes.
--
--   content_items     one piece of content and its workflow status
--   content_versions  what was sent. Frozen once submitted; changes after
--                     feedback are a new version
--   content_reviews   the client's decision: exactly one per version, bound
--                     to the version the client was looking at
--
--   draft -> in_review -> approved (final)
--                      -> changes_requested -> in_review (next version) ...
--   in_review -> draft / changes_requested   (staff recall, before a decision)
--
-- Security
--   * RLS on every table; no API role has direct write privileges. All
--     writes go through the SECURITY DEFINER RPCs below.
--   * Staff RPCs require an aal2 platform admin. review_content requires an
--     owner/admin/manager of the tenant: viewers can look but not decide,
--     and staff cannot approve on a client's behalf.
--   * Members never see drafts, recalled versions or their files.
--   * Files live in the private `content` bucket under <tenant_id>/. There
--     is no update policy, and files of a submitted version cannot be
--     deleted, so what a client approved cannot be swapped afterwards.
--
-- Additive: no existing table, policy or function changes.
-- =====================================================


-- -----------------------------------------------------
-- 1. TABLES
-- -----------------------------------------------------
CREATE TABLE public.content_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL
        CHECK (content_type IN ('reel', 'post', 'carousel', 'script', 'description')),
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT content_items_id_tenant_key UNIQUE (id, tenant_id)
);
ALTER TABLE public.content_items ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_content_items_tenant ON public.content_items (tenant_id, updated_at DESC);

CREATE TABLE public.content_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    item_id UUID NOT NULL,
    version_no INTEGER NOT NULL CHECK (version_no >= 1),
    title TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 200),
    -- Caption of a reel/post/carousel, or the full text of a script/description.
    body TEXT CHECK (body IS NULL OR char_length(body) <= 20000),
    -- Message from PRISIM to the client about this version.
    note TEXT CHECK (note IS NULL OR char_length(note) <= 2000),
    -- External preview, for videos too large for the bucket.
    link_url TEXT CHECK (
        link_url IS NULL OR (char_length(link_url) <= 1000 AND link_url ~ '^https://[^[:space:]]+$')
    ),
    due_date DATE,
    -- Ordered [{path, name, mime, size}], validated by private.check_content_media.
    media JSONB NOT NULL DEFAULT '[]'::JSONB CHECK (jsonb_typeof(media) = 'array'),
    -- NULL = staff draft, never visible to the client.
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT content_versions_item_no_key UNIQUE (item_id, version_no),
    CONSTRAINT content_versions_id_item_tenant_key UNIQUE (id, item_id, tenant_id),
    FOREIGN KEY (item_id, tenant_id)
        REFERENCES public.content_items (id, tenant_id) ON DELETE CASCADE
);
ALTER TABLE public.content_versions ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_content_versions_tenant ON public.content_versions (tenant_id);
CREATE INDEX idx_content_versions_media ON public.content_versions USING GIN (media jsonb_path_ops);
-- At most one unsent draft per item.
CREATE UNIQUE INDEX content_versions_one_draft ON public.content_versions (item_id) WHERE submitted_at IS NULL;

CREATE TABLE public.content_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    item_id UUID NOT NULL,
    version_id UUID NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'changes_requested')),
    comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 4000),
    reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    -- Copied at decision time: the record must stay readable if the account goes.
    reviewer_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT content_reviews_one_per_version UNIQUE (version_id),
    CONSTRAINT content_reviews_changes_need_comment CHECK (
        decision = 'approved' OR btrim(COALESCE(comment, '')) <> ''
    ),
    FOREIGN KEY (item_id, tenant_id)
        REFERENCES public.content_items (id, tenant_id) ON DELETE CASCADE,
    FOREIGN KEY (version_id, item_id, tenant_id)
        REFERENCES public.content_versions (id, item_id, tenant_id) ON DELETE CASCADE
);
ALTER TABLE public.content_reviews ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_content_reviews_item ON public.content_reviews (item_id);
CREATE INDEX idx_content_reviews_tenant ON public.content_reviews (tenant_id);
CREATE INDEX idx_content_reviews_reviewer ON public.content_reviews (reviewer_id);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.content_items FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON public.content_items   FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();
CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON public.content_reviews FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();


-- -----------------------------------------------------
-- 2. HELPERS
-- -----------------------------------------------------
-- Members read a file only while a version sent to them uses it.
CREATE FUNCTION private.can_read_content_object(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT private.is_platform_admin()
        OR EXISTS (
            SELECT 1
            FROM public.content_versions v
            WHERE v.media @> jsonb_build_array(jsonb_build_object('path', p_object_name))
              AND v.submitted_at IS NOT NULL
              AND v.tenant_id = private.try_uuid(split_part(p_object_name, '/', 1))
              AND private.has_tenant_role(v.tenant_id, 'client')
        );
$$;

-- Files of a submitted version are part of the approval record.
CREATE FUNCTION private.content_object_locked(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.content_versions v
        WHERE v.media @> jsonb_build_array(jsonb_build_object('path', p_object_name))
          AND v.submitted_at IS NOT NULL
    );
$$;

-- Media must be uploaded files in the tenant's own folder.
CREATE FUNCTION private.check_content_media(p_tenant_id UUID, p_media JSONB)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF jsonb_typeof(p_media) IS DISTINCT FROM 'array' OR jsonb_array_length(p_media) > 20 THEN
        RAISE EXCEPTION 'Invalid content files' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_media) AS m(file)
        WHERE jsonb_typeof(m.file) <> 'object'
           OR split_part(COALESCE(m.file ->> 'path', ''), '/', 1) <> p_tenant_id::TEXT
           OR char_length(COALESCE(m.file ->> 'name', '')) NOT BETWEEN 1 AND 255
           OR COALESCE(m.file ->> 'mime', '') NOT IN (
                'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm')
           OR jsonb_typeof(m.file -> 'size') IS DISTINCT FROM 'number'
           OR NOT EXISTS (
                SELECT 1 FROM storage.objects o
                WHERE o.bucket_id = 'content' AND o.name = m.file ->> 'path')
    ) THEN
        RAISE EXCEPTION 'Invalid content files' USING ERRCODE = '22023';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION
    private.can_read_content_object(TEXT),
    private.content_object_locked(TEXT),
    private.check_content_media(UUID, JSONB)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
    private.can_read_content_object(TEXT),
    private.content_object_locked(TEXT)
TO authenticated, service_role;


-- -----------------------------------------------------
-- 3. ROW LEVEL SECURITY (read only; writes use the RPCs)
-- -----------------------------------------------------
CREATE POLICY "Platform admins read content items" ON public.content_items
FOR SELECT TO authenticated USING ((SELECT private.is_platform_admin()));
CREATE POLICY "Members read sent content items" ON public.content_items
FOR SELECT TO authenticated
USING (status <> 'draft' AND tenant_id IN (SELECT private.my_tenant_ids('client')));

CREATE POLICY "Platform admins read content versions" ON public.content_versions
FOR SELECT TO authenticated USING ((SELECT private.is_platform_admin()));
CREATE POLICY "Members read sent content versions" ON public.content_versions
FOR SELECT TO authenticated
USING (submitted_at IS NOT NULL AND tenant_id IN (SELECT private.my_tenant_ids('client')));

CREATE POLICY "Platform admins read content reviews" ON public.content_reviews
FOR SELECT TO authenticated USING ((SELECT private.is_platform_admin()));
CREATE POLICY "Members read content reviews" ON public.content_reviews
FOR SELECT TO authenticated
USING (tenant_id IN (SELECT private.my_tenant_ids('client')));


-- -----------------------------------------------------
-- 4. STORAGE: PRIVATE CONTENT BUCKET
-- -----------------------------------------------------
-- Object path: <tenant_id>/<random uuid>.<ext>. 50 MiB is the Supabase free
-- tier limit per file; larger videos are sent as a link.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('content', 'content', FALSE, 52428800,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
ON CONFLICT (id) DO UPDATE
SET public             = FALSE,
    file_size_limit    = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "content: read own sent files" ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'content' AND private.can_read_content_object(name));

CREATE POLICY "content: platform admins upload" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'content'
    AND (SELECT private.is_platform_admin())
    AND private.try_uuid(split_part(name, '/', 1)) IS NOT NULL
);

CREATE POLICY "content: platform admins delete unsent files" ON storage.objects
FOR DELETE TO authenticated
USING (
    bucket_id = 'content'
    AND (SELECT private.is_platform_admin())
    AND NOT private.content_object_locked(name)
);


-- -----------------------------------------------------
-- 5. STAFF RPCs (aal2 platform admins)
-- -----------------------------------------------------
-- Create an item (p_item_id NULL) or save its unsent draft. After a change
-- request the first save starts the next version.
CREATE FUNCTION public.save_content_draft(
    p_tenant_id UUID, p_item_id UUID, p_content_type TEXT, p_version JSONB)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_item public.content_items%ROWTYPE;
    v_media JSONB := COALESCE(p_version -> 'media', '[]'::JSONB);
    v_draft UUID;
BEGIN
    IF NOT private.is_platform_admin() THEN
        RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_version) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid content' USING ERRCODE = '22023';
    END IF;

    IF p_item_id IS NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = p_tenant_id) THEN
            RAISE EXCEPTION 'Unknown tenant' USING ERRCODE = '22023';
        END IF;
        INSERT INTO public.content_items (tenant_id, content_type)
        VALUES (p_tenant_id, p_content_type)
        RETURNING * INTO v_item;
    ELSE
        SELECT * INTO v_item FROM public.content_items i WHERE i.id = p_item_id FOR UPDATE;
        IF NOT FOUND OR v_item.tenant_id IS DISTINCT FROM p_tenant_id
           OR v_item.content_type IS DISTINCT FROM p_content_type THEN
            RAISE EXCEPTION 'Unknown content' USING ERRCODE = '22023';
        END IF;
        IF v_item.status = 'approved' THEN
            RAISE EXCEPTION 'Approved content cannot be changed' USING ERRCODE = '55000';
        ELSIF v_item.status = 'in_review' THEN
            RAISE EXCEPTION 'Recall this content before editing it' USING ERRCODE = '55000';
        END IF;
    END IF;

    PERFORM private.check_content_media(v_item.tenant_id, v_media);

    SELECT v.id INTO v_draft FROM public.content_versions v
    WHERE v.item_id = v_item.id AND v.submitted_at IS NULL;
    IF v_draft IS NULL THEN
        INSERT INTO public.content_versions (tenant_id, item_id, version_no, title)
        SELECT v_item.tenant_id, v_item.id, COALESCE(max(v.version_no), 0) + 1, btrim(p_version ->> 'title')
        FROM public.content_versions v WHERE v.item_id = v_item.id
        RETURNING id INTO v_draft;
    END IF;

    UPDATE public.content_versions
    SET title    = btrim(p_version ->> 'title'),
        body     = NULLIF(btrim(p_version ->> 'body'), ''),
        note     = NULLIF(btrim(p_version ->> 'note'), ''),
        link_url = NULLIF(btrim(p_version ->> 'link_url'), ''),
        due_date = NULLIF(p_version ->> 'due_date', '')::DATE,
        media    = v_media
    WHERE id = v_draft;

    UPDATE public.content_items SET updated_at = NOW() WHERE id = v_item.id;
    RETURN v_item.id;
END;
$$;

-- Send the draft version to the client.
CREATE FUNCTION public.submit_content(p_item_id UUID)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_item public.content_items%ROWTYPE;
    v_version public.content_versions%ROWTYPE;
    v_files INTEGER;
    v_videos INTEGER;
BEGIN
    IF NOT private.is_platform_admin() THEN
        RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_item FROM public.content_items i WHERE i.id = p_item_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unknown content' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_version FROM public.content_versions v
    WHERE v.item_id = p_item_id AND v.submitted_at IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Save a new version before sending it for approval' USING ERRCODE = '55000';
    END IF;

    SELECT count(*), count(*) FILTER (WHERE m.file ->> 'mime' LIKE 'video/%')
    INTO v_files, v_videos
    FROM jsonb_array_elements(v_version.media) AS m(file);

    -- Same rules as contentProblem() in frontend/src/features/content/model.ts.
    -- A reel with both would show the client two videos, one of them stale.
    IF v_item.content_type = 'reel' AND v_files > 0 AND v_version.link_url IS NOT NULL THEN
        RAISE EXCEPTION 'A reel takes an uploaded video or a link, not both' USING ERRCODE = '23514';
    ELSIF v_item.content_type = 'reel'
       AND NOT ((v_files = 1 AND v_videos = 1) OR (v_files = 0 AND v_version.link_url IS NOT NULL)) THEN
        RAISE EXCEPTION 'A reel needs one video or a link to it' USING ERRCODE = '23514';
    ELSIF v_item.content_type = 'post' AND v_files <> 1 THEN
        RAISE EXCEPTION 'A post needs exactly one image or video' USING ERRCODE = '23514';
    ELSIF v_item.content_type = 'carousel' AND v_files < 2 THEN
        RAISE EXCEPTION 'A carousel needs at least two slides' USING ERRCODE = '23514';
    ELSIF v_item.content_type IN ('script', 'description') AND v_version.body IS NULL THEN
        RAISE EXCEPTION 'Write the text before sending it for approval' USING ERRCODE = '23514';
    END IF;

    UPDATE public.content_versions SET submitted_at = NOW() WHERE id = v_version.id;
    UPDATE public.content_items SET status = 'in_review' WHERE id = p_item_id;
END;
$$;

-- Take back a version the client has not decided on yet.
CREATE FUNCTION public.recall_content(p_item_id UUID)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT;
BEGIN
    IF NOT private.is_platform_admin() THEN
        RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
    END IF;
    SELECT i.status INTO v_status FROM public.content_items i WHERE i.id = p_item_id FOR UPDATE;
    IF v_status IS DISTINCT FROM 'in_review' THEN
        RAISE EXCEPTION 'Only content awaiting approval can be recalled' USING ERRCODE = '55000';
    END IF;

    -- A new id: a client page still showing the recalled version must not be
    -- able to approve whatever is sent next under the same id.
    UPDATE public.content_versions v
    SET id = gen_random_uuid(), submitted_at = NULL
    WHERE v.item_id = p_item_id
      AND v.version_no = (SELECT max(x.version_no) FROM public.content_versions x WHERE x.item_id = p_item_id);

    UPDATE public.content_items
    SET status = CASE WHEN EXISTS (SELECT 1 FROM public.content_reviews r WHERE r.item_id = p_item_id)
                      THEN 'changes_requested' ELSE 'draft' END
    WHERE id = p_item_id;
END;
$$;

-- Delete a draft that carries no client decision.
CREATE FUNCTION public.delete_content(p_item_id UUID)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_platform_admin() THEN
        RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
    END IF;
    DELETE FROM public.content_items i WHERE i.id = p_item_id AND i.status = 'draft';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only drafts can be deleted' USING ERRCODE = '55000';
    END IF;
END;
$$;


-- -----------------------------------------------------
-- 6. CLIENT RPC (tenant owner / admin / manager)
-- -----------------------------------------------------
CREATE FUNCTION public.review_content(p_version_id UUID, p_decision TEXT, p_comment TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_item public.content_items%ROWTYPE;
    v_comment TEXT := NULLIF(btrim(p_comment), '');
BEGIN
    IF p_decision IS NULL OR p_decision NOT IN ('approved', 'changes_requested') THEN
        RAISE EXCEPTION 'Unknown decision' USING ERRCODE = '22023';
    END IF;
    IF p_decision = 'changes_requested' AND v_comment IS NULL THEN
        RAISE EXCEPTION 'Describe the changes you need' USING ERRCODE = '23514';
    END IF;

    SELECT i.* INTO v_item
    FROM public.content_items i
    JOIN public.content_versions v ON v.item_id = i.id
    WHERE v.id = p_version_id
    FOR UPDATE OF i;

    IF FOUND AND NOT private.has_tenant_role(v_item.tenant_id, 'manager') THEN
        RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
    END IF;
    -- Re-read after the lock: the version may have been recalled, replaced or
    -- decided while this call waited. Unknown ids get the same answer.
    IF v_item.id IS NULL OR v_item.status <> 'in_review' OR p_version_id IS DISTINCT FROM (
        SELECT v.id FROM public.content_versions v
        WHERE v.item_id = v_item.id AND v.submitted_at IS NOT NULL
        ORDER BY v.version_no DESC LIMIT 1) THEN
        RAISE EXCEPTION 'This content has changed. Reload to see the latest version' USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.content_reviews (tenant_id, item_id, version_id, decision, comment, reviewer_id, reviewer_name)
    SELECT v_item.tenant_id, v_item.id, p_version_id, p_decision, v_comment, v_uid,
           COALESCE((SELECT COALESCE(NULLIF(btrim(p.full_name), ''), p.email)
                     FROM public.profiles p WHERE p.id = v_uid), 'Client');

    UPDATE public.content_items SET status = p_decision WHERE id = v_item.id;
END;
$$;


-- -----------------------------------------------------
-- 7. PRIVILEGES
-- -----------------------------------------------------
GRANT SELECT ON public.content_items, public.content_versions, public.content_reviews TO authenticated;
GRANT ALL ON public.content_items, public.content_versions, public.content_reviews TO service_role;

REVOKE ALL ON FUNCTION
    public.save_content_draft(UUID, UUID, TEXT, JSONB),
    public.submit_content(UUID),
    public.recall_content(UUID),
    public.delete_content(UUID),
    public.review_content(UUID, TEXT, TEXT)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
    public.save_content_draft(UUID, UUID, TEXT, JSONB),
    public.submit_content(UUID),
    public.recall_content(UUID),
    public.delete_content(UUID),
    public.review_content(UUID, TEXT, TEXT)
TO authenticated;


-- -----------------------------------------------------
-- 8. REALTIME (subscriber RLS applies)
-- -----------------------------------------------------
-- Every workflow step updates content_items, so one table is enough.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'content_items') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.content_items;
    END IF;
END;
$$;


-- -----------------------------------------------------
-- 9. DOCUMENTATION COMMENTS
-- -----------------------------------------------------
COMMENT ON TABLE public.content_items IS
    'Content sent to clients for approval. Members see items once a version has been sent.';
COMMENT ON TABLE public.content_versions IS
    'Versions of a content item. submitted_at NULL = staff draft; submitted versions are frozen.';
COMMENT ON TABLE public.content_reviews IS
    'Client decision on a content version (one per version).';
COMMENT ON FUNCTION public.save_content_draft(UUID, UUID, TEXT, JSONB) IS
    'aal2 platform admin creates content or saves its unsent draft version.';
COMMENT ON FUNCTION public.submit_content(UUID) IS
    'aal2 platform admin sends the draft version to the client for approval.';
COMMENT ON FUNCTION public.recall_content(UUID) IS
    'aal2 platform admin takes back a version the client has not decided on.';
COMMENT ON FUNCTION public.delete_content(UUID) IS
    'aal2 platform admin deletes a draft without client decisions.';
COMMENT ON FUNCTION public.review_content(UUID, TEXT, TEXT) IS
    'Tenant manager+ approves or requests changes on the version they are viewing.';
