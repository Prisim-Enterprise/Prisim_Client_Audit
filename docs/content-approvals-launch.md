# Launch guide: content approvals

For the maintainer (Varun) and the coding agent helping them, once the branch
`feat/content-approvals` has been reviewed and accepted.

To start, the maintainer can tell their agent:

> Read docs/content-approvals-launch.md and take me through the launch. Ask me
> before every step marked ⚠️.

## Rules for the agent

- Accepting the branch is **not** approval to change production. Get the
  maintainer's explicit yes in chat, at the time, for each ⚠️ step.
- [deployment-checklist.md](deployment-checklist.md) is authoritative. Its hard
  rules apply here: no `migration repair`, `db reset --remote`, `--include-all`,
  `--include-seed` or `test db --remote`.
- Do not paste the migration into the SQL editor. The CLI would not record it.
- Never edit a migration that is already applied. Fix problems with a new one.
- Stop and report at the first result that differs from what is written here.
- Never print, commit or ask for passwords or keys in chat. The maintainer
  signs in to Supabase and enters the database password themselves.

## What is being launched

| Part | Where |
|---|---|
| Database | `supabase/migrations/20261223090000_content_approvals.sql` |
| Frontend | Content (staff) and Approvals (client) pages, approval and history cards on both Overview pages |
| Security header | `frontend/vercel.json`: images and video from the Supabase project |
| Edge Functions | No changes |

The migration only adds objects: three tables, five RPCs, helper functions, a
private `content` bucket and three storage policies. It needs
`20261111100000_audit_platform.sql` and everything before it.

**Order matters: database first, then frontend.** Without the migration, the
approvals pages and Overview cards show errors.

## 1. Code checks (local)

Check out the accepted code, then:

```bash
npm ci
npm --prefix frontend ci
npm run check:secrets
npm run sql:parse
npm --prefix frontend run typecheck
npm --prefix frontend test
```

The GitHub "Database tests" workflow must also be green for the commit being
launched. It runs every migration and the pgTAP suite on a fresh database.

Before merging, check in Vercel which branch is the Production Branch. If the
merge target is that branch, merging publishes the site: do steps 2 to 4 from
`feat/content-approvals` first, and merge at step 5.

## 2. See what production already has (read-only)

With the CLI signed in and linked to the correct project by the maintainer:

```bash
npx supabase migration list --remote
```

| Remote column shows | Do this |
|---|---|
| Everything up to `20261126100000`; only `20261223090000` missing | Continue with step 3 |
| Some or all versions between `20261105120000` and `20261126100000` missing | Stop. This is the larger first rollout: follow deployment-checklist.md and [production-rollout.md](production-rollout.md) in full, including its preflights, restore rehearsal, first admin, secrets and function deploys. The content migration can go in the same push. Return here at step 4 |
| A version that is not in `supabase/migrations`, or no history | Stop and ask the maintainer |

## 3. Back up and apply

Take the dumps in deployment-checklist.md, Phase E1, in a new dated folder under
`backups/` (git-ignored). They contain client data, so keep them private.

```bash
npx supabase db push --remote --dry-run
```

For the first row of the table above, this must list exactly
`20261223090000_content_approvals.sql`. Show the maintainer the output.

⚠️ After their yes:

```bash
npx supabase db push --remote
```

## 4. Verify the database (read-only)

`npx supabase migration list --remote` must show `20261223090000` on both
sides. Then run this in the SQL editor. Every row must be `t`:

```sql
BEGIN READ ONLY;
SELECT check_name, ok FROM (VALUES
  ('three tables with RLS',       (SELECT count(*) = 3 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname IN ('content_items','content_versions','content_reviews') AND c.relrowsecurity)),
  ('five RPCs',                   (SELECT count(*) = 5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('save_content_draft','submit_content','recall_content','delete_content','review_content'))),
  ('anon cannot review',          NOT has_function_privilege('anon', 'public.review_content(uuid,text,text)', 'EXECUTE')),
  ('no direct writes',            NOT has_table_privilege('authenticated', 'public.content_reviews', 'INSERT,UPDATE,DELETE')),
  ('content bucket private',      COALESCE((SELECT NOT public AND file_size_limit = 52428800 FROM storage.buckets WHERE id = 'content'), FALSE)),
  ('three content policies',      (SELECT count(*) = 3 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'content:%')),
  ('realtime on content_items',   EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'content_items'))
) AS t(check_name, ok) ORDER BY ok, check_name;
ROLLBACK;
```

If a row is `f`, stop. Do not publish the frontend.

## 5. Publish the frontend

⚠️ After the maintainer's yes, merge the branch and publish it the way this
project normally goes to production in Vercel. Confirm the Production
deployment is built from the intended commit.

## 6. Live test

⚠️ This creates real records, so use a test client, not a real one. An approved
item cannot be deleted. The people who own the test accounts sign in themselves.

1. Staff: create a reel with a small MP4, save the draft, send it.
2. Client (owner, admin or manager): the item shows on Overview and in
   Approvals, and the video plays. Type
   feedback under Request changes and send it.
3. Staff: the comment shows. Revise and send version 2.
4. Client: approve version 2. Both sides show Approved, and the
   item appears under Approval history on both Overview pages with both versions.
5. Repeat the upload with a carousel (two images) and a script (text only).
6. A user of a different client must not see any of these items.
7. The browser console shows no Content-Security-Policy errors.

Real Supabase uploads, playback and Realtime have not been tested before this
point, so do not skip this step.

## If something goes wrong

- **Frontend:** promote the previous Production deployment in Vercel. The new
  tables can stay; the older frontend does not use them.
- **Database:** a failed push should leave the migration unrecorded; check with
  `migration list` before retrying. After a successful push, write a new
  forward-fix migration (deployment-checklist.md, Recovery).

## Known limits

- 50 MiB per file. Larger videos are added as an https link.
- No e-mail or WhatsApp alerts. Requests appear in the portal only.
- One staff role: every staff member can see every client's content.
