import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, Pencil, Plus, Replace, Send, Trash2, Undo2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { countByDay, DashboardShell, FilterSelect, lastDays, MetricRow, MetricTile, plural, SearchInput, TableCard } from "../../components/dashboard/Dashboard";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { ConfirmButton, Select, Tabs, Textarea } from "../../components/ui/Controls";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { LoadingState } from "../../components/ui/LoadingState";
import { EmptyState, ErrorState, PageHeader, QueryView, SectionCard } from "../../components/ui/States";
import { ContentFigures, ContentList, ContentPreview, ContentStatusBadge, ContentTypeLabel, HistoryRail, useContentUrls } from "../../features/content/ContentViews";
import {
  CONTENT_GROUPS,
  CONTENT_TYPES,
  MAX_FILES,
  MAX_FILE_BYTES,
  acceptedTypes,
  approvalOf,
  contentProblem,
  contentType,
  draftVersion,
  isVideo,
  isWriting,
  newestVersion,
  reviewOf,
  sentVersions,
  type ContentGroup,
} from "../../features/content/model";
import { formatDate } from "../../lib/analytics";
import { queryKeys, useApi } from "../../lib/api/ApiProvider";
import { errorMessage } from "../../lib/api/errors";
import type { ContentItem, ContentMedia, ContentType } from "../../lib/api/types";
import { cn } from "../../lib/utils";

const primaryLink = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-accent-600 px-4 font-medium text-white shadow-sm hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2";

function useRefreshContent() {
  const queryClient = useQueryClient();
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["content"] }),
    queryClient.invalidateQueries({ queryKey: ["content-item"] }),
  ]);
}

export function ContentPage() {
  const api = useApi();
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants() });
  const [client, setClient] = useState("");
  return (
    <div className="space-y-5">
      <PageHeader
        title="Content approvals"
        description="Send reels, posts, carousels and writing to clients, and act on their feedback."
        actions={(
          <>
            <FilterSelect label="Client" value={client || "all"} onChange={(value) => setClient(value === "all" ? "" : value)} options={[{ value: "all", label: "All" }, ...(tenants.data ?? []).map((tenant) => ({ value: tenant.id, label: tenant.business_name }))]} />
            <NewContentLink tenantId={client || undefined} />
          </>
        )}
      />
      <StaffContentBoard tenantId={client || undefined} />
    </div>
  );
}

export function NewContentLink({ tenantId }: { tenantId?: string }) {
  return (
    <Link to={`/admin/content/new${tenantId ? `?client=${tenantId}` : ""}`} className={primaryLink}>
      <Plus aria-hidden="true" className="h-4 w-4" /> New content
    </Link>
  );
}

type Stage = "todo" | "waiting" | "approved";

/** Content by stage; for one client when tenantId is given. */
export function StaffContentBoard({ tenantId, showClient = true }: { tenantId?: string; showClient?: boolean }) {
  const api = useApi();
  const [stage, setStage] = useState<Stage>("todo");
  const [group, setGroup] = useState<ContentGroup | "">("");
  const [search, setSearch] = useState("");
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants(), enabled: showClient });
  const content = useQuery({ queryKey: queryKeys.content(tenantId), queryFn: () => api.listContent(tenantId) });
  const everything = content.data ?? [];
  const types = CONTENT_GROUPS.find((entry) => entry.value === group)?.types;
  const query = search.trim().toLowerCase();
  const names = new Map((tenants.data ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const all = everything
    .filter((item) => !types || types.includes(item.content_type))
    .filter((item) => !query || (newestVersion(item)?.title ?? "").toLowerCase().includes(query) || (names.get(item.tenant_id) ?? "").toLowerCase().includes(query));
  const inStage = (value: Stage, items = all) => items.filter((item) => (
    value === "approved" ? item.status === "approved" : value === "waiting" ? item.status === "in_review" : item.status === "draft" || item.status === "changes_requested"
  ));
  // Client feedback first: it is what the client is waiting on.
  const visible = inStage(stage).sort((a, b) => Number(b.status === "changes_requested") - Number(a.status === "changes_requested"));
  const empty = query || group ? { title: "No content matches", description: "Change the search or the filters." } : {
    todo: { title: "Nothing to work on", description: "Drafts and client change requests appear here." },
    waiting: { title: "Nothing is waiting on a client", description: "Content you send for approval appears here until the client decides." },
    approved: { title: "Nothing approved yet", description: "Content a client has approved appears here." },
  }[stage];

  // Figures cover everything in scope, whatever the search and filters say.
  const days = useMemo(() => lastDays(30), []);
  const sent = countByDay(days, everything.flatMap((item) => item.versions.map((version) => version.submitted_at))).map((point) => point.value);
  const approvals = countByDay(days, everything.map((item) => approvalOf(item)?.created_at)).map((point) => point.value);
  const changes = everything.filter((item) => item.status === "changes_requested").length;
  return (
    <div className="space-y-5">
      <MetricRow label="Content figures">
        <MetricTile
          label="To do"
          value={content.isLoading ? "–" : inStage("todo", everything).length}
          trend={changes > 0 ? { label: `${plural(changes, "change request")}`, direction: "flat", good: false } : undefined}
          detail={`${plural(everything.filter((item) => item.status === "draft").length, "draft")}`}
        />
        <MetricTile label="Awaiting client" value={content.isLoading ? "–" : inStage("waiting", everything).length} trend={{ label: `${sent.reduce((sum, value) => sum + value, 0)} sent in 30 days`, direction: "flat" }} series={sent} />
        <MetricTile label="Approved" value={content.isLoading ? "–" : inStage("approved", everything).length} trend={{ label: `${approvals.reduce((sum, value) => sum + value, 0)} in 30 days`, direction: "flat" }} series={approvals} />
      </MetricRow>
      <TableCard
        title={{ todo: "Drafts and change requests", waiting: "Awaiting client approval", approved: "Approved content" }[stage]}
        toolbar={<>
          <SearchInput label="Search content" value={search} onChange={setSearch} />
          <FilterSelect label="Type" value={group || "all"} onChange={(value) => setGroup(value === "all" ? "" : value as ContentGroup)} options={[{ value: "all", label: "All" }, ...CONTENT_GROUPS.map((entry) => ({ value: entry.value, label: entry.label }))]} />
        </>}
        tabs={(
          <Tabs
            label="Content stage"
            value={stage}
            onChange={setStage}
            items={[
              { value: "todo", label: "To do", count: inStage("todo").length },
              { value: "waiting", label: "Awaiting client", count: inStage("waiting").length },
              { value: "approved", label: "Approved", count: inStage("approved").length },
            ]}
          />
        )}
      >
        <QueryView query={content} isEmpty={() => visible.length === 0} empty={<EmptyState {...empty} />}>
          {() => <ContentList items={visible} tenants={showClient ? tenants.data ?? [] : undefined} linkTo={(item) => `/admin/content/${item.id}`} />}
        </QueryView>
      </TableCard>
    </div>
  );
}

export function StaffContentDetailPage() {
  const api = useApi();
  const navigate = useNavigate();
  const refresh = useRefreshContent();
  const { itemId = "" } = useParams();
  const [selected, setSelected] = useState<string | null>(null);
  const query = useQuery({ queryKey: queryKeys.contentItem(itemId), queryFn: () => api.getContent(itemId) });
  const tenantId = query.data?.tenant_id ?? "";
  const tenant = useQuery({ queryKey: queryKeys.tenant(tenantId), queryFn: () => api.getTenant(tenantId), enabled: Boolean(tenantId) });
  const send = useMutation({
    mutationFn: () => api.submitContent(itemId),
    onSuccess: () => {
      toast.success("Sent to the client for approval");
      setSelected(null);
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: refresh,
  });

  if (query.isLoading) return <LoadingState label="Loading content…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const item = query.data;
  const newest = item && newestVersion(item);
  if (!item || !newest) return <EmptyState title="Content not found" action={<Link className="text-sm font-medium text-accent-700" to="/admin/content">Back to content</Link>} />;

  const version = item.versions.find((entry) => entry.id === selected) ?? newest;
  const draft = draftVersion(item);
  const problem = draft && contentProblem(item.content_type, draft);
  const lastSent = sentVersions(item)[0];
  const feedback = item.status === "changes_requested" && lastSent ? reviewOf(item, lastSent.id) : null;
  const act = async (action: () => Promise<void>, message: string) => {
    try {
      await action();
      toast.success(message);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      void refresh();
    }
  };

  return (
    <DashboardShell feed={<HistoryRail item={item} selectedId={version.id} onSelect={setSelected} />}>
      <Link to="/admin/content" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-ink-950">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Content
      </Link>
      <PageHeader
        title={newest.title}
        description={<span className="inline-flex flex-wrap items-center gap-3"><span>{tenant.data?.business_name ?? "Client"}</span><ContentTypeLabel type={item.content_type} /><ContentStatusBadge status={item.status} />{newest.due_date && <span>Approve by {formatDate(newest.due_date)}</span>}</span>}
        actions={(
          <>
            {item.status === "draft" && (
              <ConfirmButton
                title="Delete this draft?"
                description="The draft and its files are removed. The client has not decided on it."
                confirmLabel="Delete draft"
                variant="ghost"
                size="default"
                onConfirm={async () => {
                  if (await act(() => api.deleteContent(item), "Draft deleted")) navigate("/admin/content", { replace: true });
                }}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" /> Delete
              </ConfirmButton>
            )}
            {item.status === "in_review" && (
              <ConfirmButton
                title="Recall this content?"
                description="The client can no longer see or approve this version until you send it again."
                confirmLabel="Recall"
                confirmVariant="primary"
                size="default"
                onConfirm={() => act(() => api.recallContent(item.id), "Recalled. You can edit it now")}
              >
                <Undo2 aria-hidden="true" className="h-4 w-4" /> Recall
              </ConfirmButton>
            )}
            {(item.status === "draft" || item.status === "changes_requested") && (
              <Button variant={draft ? "secondary" : "primary"} onClick={() => navigate(`/admin/content/${item.id}/edit`)}>
                <Pencil aria-hidden="true" className="h-4 w-4" /> {draft ? "Edit" : "Revise"}
              </Button>
            )}
            {draft && (
              <Button loading={send.isPending} disabled={Boolean(problem)} onClick={() => send.mutate()}>
                <Send aria-hidden="true" className="h-4 w-4" /> Send for approval
              </Button>
            )}
          </>
        )}
      />
      <ContentFigures item={item} staff />
      {feedback && <Alert title={`${feedback.reviewer_name} requested changes`}><span className="whitespace-pre-wrap">{feedback.comment}</span></Alert>}
      {problem && <Alert title="Not ready to send">{problem}.</Alert>}
      <SectionCard
          title={version.submitted_at ? `Version ${version.version_no}` : `Version ${version.version_no} (not sent)`}
          description={version.submitted_at ? "As the client sees it." : "Only PRISIM staff can see this version."}
          actions={version.id !== newest.id && <Button size="small" variant="secondary" onClick={() => setSelected(null)}>Show latest</Button>}
        >
          {version.note && <p className="whitespace-pre-wrap border-b border-slate-100 px-5 py-4 text-sm leading-6 text-slate-600 sm:px-6"><span className="font-semibold text-ink-950">Note to client: </span>{version.note}</p>}
          <ContentPreview type={item.content_type} version={version} />
      </SectionCard>
    </DashboardShell>
  );
}

export function ContentEditorPage() {
  const api = useApi();
  const { itemId } = useParams();
  const query = useQuery({
    queryKey: queryKeys.contentItem(itemId ?? "new"),
    queryFn: () => api.getContent(itemId!),
    enabled: Boolean(itemId),
  });
  if (!itemId) return <ContentEditor key="new" />;
  if (query.isLoading) return <LoadingState label="Loading content…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const back = <Link className="text-sm font-medium text-accent-700" to={query.data ? `/admin/content/${itemId}` : "/admin/content"}>Back to content</Link>;
  if (!query.data) return <EmptyState title="Content not found" action={back} />;
  if (query.data.status === "approved" || query.data.status === "in_review") {
    return <EmptyState title="This content can't be edited" description={query.data.status === "approved" ? "The client has approved it." : "Recall it first, so the client doesn't approve something that is changing."} action={back} />;
  }
  return <ContentEditor key={itemId} item={query.data} />;
}

type MediaEntry = ContentMedia | File;

/** Object URLs for files picked but not uploaded yet. */
function useFileUrls(media: MediaEntry[]) {
  const [urls, setUrls] = useState(new Map<File, string>());
  useEffect(() => {
    const next = new Map(media.filter((file): file is File => file instanceof File).map((file) => [file, URL.createObjectURL(file)]));
    setUrls(next);
    return () => next.forEach((url) => URL.revokeObjectURL(url));
  }, [media]);
  return urls;
}

function ContentEditor({ item }: { item?: ContentItem }) {
  const api = useApi();
  const navigate = useNavigate();
  const refresh = useRefreshContent();
  const [params] = useSearchParams();
  // A revision starts from the version the client commented on.
  const [start] = useState(() => (item ? newestVersion(item) : null));
  const [tenantId, setTenantId] = useState(item?.tenant_id ?? params.get("client") ?? "");
  const [type, setType] = useState<ContentType>(item?.content_type ?? "reel");
  const [title, setTitle] = useState(start?.title ?? "");
  const [body, setBody] = useState(start?.body ?? "");
  const [note, setNote] = useState(start?.submitted_at ? "" : start?.note ?? "");
  const [linkUrl, setLinkUrl] = useState(start?.link_url ?? "");
  const [dueDate, setDueDate] = useState(start?.submitted_at ? "" : start?.due_date ?? "");
  const [media, setMedia] = useState<MediaEntry[]>(start?.media ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants(), enabled: !item });

  const writing = isWriting(type);
  const single = type === "reel" || type === "post";
  const link = type === "reel" ? linkUrl.trim() : "";
  const files = writing ? [] : media;
  const feedback = item && sentVersions(item)[0] ? reviewOf(item, sentVersions(item)[0].id) : null;

  const save = useMutation({
    mutationFn: async (sendNow: boolean) => {
      const kept = new Set(files.map((file) => (file instanceof File ? "" : file.path)));
      const id = await api.saveContent({
        tenantId,
        itemId: item?.id,
        type,
        title,
        body,
        note,
        linkUrl: link,
        dueDate,
        media: files,
        removed: (start?.media ?? []).filter((file) => !kept.has(file.path)),
      });
      // The draft is saved either way; a failed send is reported on its page.
      let sendError: unknown = null;
      if (sendNow) await api.submitContent(id).catch((error: unknown) => { sendError = error; });
      return { id, sendNow, sendError };
    },
    onSuccess: async ({ id, sendNow, sendError }) => {
      if (sendError) toast.error(`Saved as a draft, but not sent: ${errorMessage(sendError)}`);
      else toast.success(sendNow ? "Sent to the client for approval" : "Draft saved");
      await refresh();
      navigate(`/admin/content/${id}`, { replace: true });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const submit = (sendNow: boolean) => {
    const found: Record<string, string> = {};
    if (!tenantId) found.client = "Choose a client.";
    if (!title.trim()) found.title = "Enter a title.";
    if (link && !/^https:\/\/\S+$/.test(link)) found.link = "Enter a link that starts with https://";
    // Otherwise a revision could show the client the old video next to the new one.
    if (link && files.length > 0) found.link = "Use the uploaded video or a link, not both. Remove the one you don't need.";
    if (sendNow) {
      const problem = contentProblem(type, {
        body,
        link_url: link || null,
        media: files.map((file) => ({ mime: file instanceof File ? file.type : file.mime })),
      });
      // A reel with both is already reported on the link field.
      if (problem && !found.link) found[writing ? "body" : "media"] = `${problem}.`;
    }
    setErrors(found);
    if (Object.keys(found).length === 0) save.mutate(sendNow);
  };

  const addFiles = (picked: File[], replaceIndex?: number) => {
    const rejected: string[] = [];
    const accepted = picked.filter((file) => {
      if (!acceptedTypes(type).includes(file.type)) rejected.push(`${file.name}: this file type isn't supported.`);
      else if (file.size > MAX_FILE_BYTES) rejected.push(`${file.name}: larger than 50 MB.${type === "reel" ? " Add a link to the video instead." : ""}`);
      else return true;
      return false;
    });
    const next = accepted.length === 0
      ? media
      : single
        ? accepted.slice(0, 1)
        : replaceIndex === undefined ? [...media, ...accepted] : media.map((file, index) => (index === replaceIndex ? accepted[0] : file));
    if (next.length > MAX_FILES) rejected.push(`A carousel can have up to ${MAX_FILES} slides.`);
    setMedia(next.slice(0, MAX_FILES));
    setErrors((current) => ({ ...current, media: rejected.join(" ") }));
  };

  const changeType = (next: ContentType) => {
    setType(next);
    setErrors({});
    // Keep only files the new type can hold.
    const fitting = media.filter((file) => acceptedTypes(next).includes(file instanceof File ? file.type : file.mime));
    setMedia(isWriting(next) ? [] : next === "carousel" ? fitting : fitting.slice(0, 1));
  };

  const label = contentType(type);
  const ready = contentProblem(type, { body, link_url: link || null, media: files.map((file) => ({ mime: file instanceof File ? file.type : file.mime })) }) === null;
  const checklist: Array<{ label: string; done: boolean; optional?: boolean }> = [
    { label: "Client chosen", done: Boolean(tenantId) },
    { label: "Title entered", done: Boolean(title.trim()) },
    { label: writing ? "Text written" : type === "carousel" ? "Slides added" : type === "reel" ? "Video or link added" : "Image or video added", done: ready },
    { label: "Note to the client", done: Boolean(note.trim()), optional: true },
    { label: "Approve-by date", done: Boolean(dueDate), optional: true },
  ];
  const missing = checklist.filter((step) => !step.optional && !step.done).length;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to={item ? `/admin/content/${item.id}` : "/admin/content"} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-ink-950">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> {item ? "Back without saving" : "Content"}
      </Link>
      <PageHeader title={item ? `Edit ${label.label.toLowerCase()}` : "New content"} description="The client sees it only after you send it for approval." />
      {feedback?.decision === "changes_requested" && (
        <Alert title={`${feedback.reviewer_name} asked for`}><span className="whitespace-pre-wrap">{feedback.comment}</span></Alert>
      )}
      <form noValidate className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]" onSubmit={(event: FormEvent) => { event.preventDefault(); submit(true); }}>
        <SectionCard title="Content">
          <div className="space-y-5 p-5 sm:p-6">
            {!item && (
              <>
                <fieldset>
                  <legend className="text-sm font-medium text-slate-700">Type</legend>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {CONTENT_TYPES.map((option) => (
                      <label key={option.value} className={cn("cursor-pointer rounded-lg border px-3.5 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-accent-500", type === option.value ? "border-accent-600 bg-accent-50 text-accent-700" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                        <input type="radio" name="content-type" value={option.value} checked={type === option.value} onChange={() => changeType(option.value)} className="sr-only" />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label="Client" htmlFor="content-client" error={errors.client}>
                  <Select id="content-client" value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
                    <option value="">Choose a client</option>
                    {(tenants.data ?? []).filter((tenant) => tenant.status === "active").map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.business_name}</option>)}
                  </Select>
                </Field>
              </>
            )}
            <Field label="Title" htmlFor="content-title" error={errors.title}>
              <Input id="content-title" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
            </Field>
            {!writing && (
              <MediaField type={type} single={single} media={media} error={errors.media} onAdd={addFiles} onChange={setMedia} />
            )}
            {type === "reel" && (
              <Field label="Or a link to the video" htmlFor="content-link" error={errors.link} hint="For videos over 50 MB. Make sure the client can open the link without asking for access.">
                <Input id="content-link" type="url" placeholder="https://" maxLength={1000} value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} />
              </Field>
            )}
            <Field label={label.bodyLabel} htmlFor="content-body" error={errors.body}>
              <Textarea id="content-body" className={writing ? "min-h-72" : "min-h-32"} maxLength={20000} value={body} onChange={(event) => setBody(event.target.value)} />
            </Field>
            <Field label="Note to client (optional)" htmlFor="content-note">
              <Textarea id="content-note" className="min-h-20" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <Field label="Approve by (optional)" htmlFor="content-due">
              <Input id="content-due" type="date" className="sm:max-w-56" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-4 sm:px-6">
            <Button type="button" variant="secondary" disabled={save.isPending} loading={save.isPending && !save.variables} onClick={() => submit(false)}>Save draft</Button>
            <Button type="submit" disabled={save.isPending} loading={save.isPending && save.variables}>
              <Send aria-hidden="true" className="h-4 w-4" /> {save.isPending && save.variables ? "Sending…" : "Send for approval"}
            </Button>
          </div>
        </SectionCard>
        <SectionCard title="Before you send" description={missing === 0 ? "Ready to send" : `${missing} still needed`} className="lg:sticky lg:top-24">
          <ul className="divide-y divide-slate-100 px-5">
            {checklist.map((step) => (
              <li key={step.label} className="flex items-center gap-2.5 py-3 text-sm">
                {step.done
                  ? <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" />
                  : <Circle aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-300" />}
                <span className={step.done ? "text-slate-500" : "font-medium text-ink-950"}>{step.label}</span>
                <span className="sr-only">{step.done ? "(done)" : step.optional ? "(optional, not added)" : "(to do)"}</span>
                {step.optional && !step.done && <span className="ml-auto text-xs text-slate-500">Optional</span>}
              </li>
            ))}
          </ul>
          <p className="border-t border-slate-100 px-5 py-3 text-xs leading-5 text-slate-500">A saved draft stays with PRISIM. The client is told only when you send it.</p>
        </SectionCard>
      </form>
    </div>
  );
}

function MediaField({ type, single, media, error, onAdd, onChange }: {
  type: ContentType;
  single: boolean;
  media: MediaEntry[];
  error?: string;
  /** With an index, the picked file takes the place of that slide. */
  onAdd: (files: File[], replaceIndex?: number) => void;
  onChange: (media: MediaEntry[]) => void;
}) {
  const fileUrls = useFileUrls(media);
  const stored = useContentUrls(media.filter((file): file is ContentMedia => !(file instanceof File)));
  const move = (index: number, by: number) => {
    const next = [...media];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const iconButton = "rounded-md p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";
  const what = type === "reel" ? "video" : type === "post" ? "image or video" : "slides";
  return (
    <div className="space-y-1.5">
      <label htmlFor="content-files" className="block text-sm font-medium text-slate-700">{type === "reel" ? "Video" : type === "post" ? "Image or video" : "Slides"}</label>
      {media.length > 0 && (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {media.map((file, index) => {
            const url = file instanceof File ? fileUrls.get(file) : stored.data?.[file.path];
            const video = isVideo(file instanceof File ? file.type : file.mime);
            return (
              <li key={file instanceof File ? `${file.name}-${file.lastModified}-${index}` : file.path} className="overflow-hidden rounded-lg border border-slate-200">
                <div className="flex aspect-[4/5] items-center justify-center bg-ink-950">
                  {url && (video
                    ? <video src={url} controls playsInline preload="metadata" className="max-h-full w-full" />
                    : <img src={url} alt={file.name} className="h-full w-full object-contain" />)}
                </div>
                <div className="flex items-center justify-between px-1.5 py-1">
                  {single ? <span className="truncate px-1 text-xs text-slate-500">{file.name}</span> : (
                    <span className="flex items-center">
                      <button type="button" className={iconButton} disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move slide ${index + 1} earlier`}><ArrowLeft aria-hidden="true" className="h-4 w-4" /></button>
                      <span className="text-xs text-slate-600">{index + 1}</span>
                      <button type="button" className={iconButton} disabled={index === media.length - 1} onClick={() => move(index, 1)} aria-label={`Move slide ${index + 1} later`}><ArrowRight aria-hidden="true" className="h-4 w-4" /></button>
                    </span>
                  )}
                  <span className="flex items-center">
                    {!single && (
                      <label title="Replace this slide" className="cursor-pointer rounded-md p-1.5 text-slate-600 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-accent-500">
                        <Replace aria-hidden="true" className="h-4 w-4" />
                        <input
                          type="file"
                          className="sr-only"
                          aria-label={`Replace slide ${index + 1}`}
                          accept={acceptedTypes(type).join(",")}
                          onChange={(event) => {
                            onAdd([...(event.target.files ?? [])], index);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    )}
                    <button type="button" className={iconButton} onClick={() => onChange(media.filter((_, position) => position !== index))} aria-label={`Remove ${file.name}`}><X aria-hidden="true" className="h-4 w-4" /></button>
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm font-medium text-slate-600 hover:border-accent-500 hover:text-accent-700 focus-within:ring-2 focus-within:ring-accent-500">
        <Upload aria-hidden="true" className="h-4 w-4" /> {single && media.length > 0 ? `Replace ${what}` : `Add ${what}`}
        <input
          id="content-files"
          type="file"
          className="sr-only"
          multiple={!single}
          accept={acceptedTypes(type).join(",")}
          onChange={(event) => {
            onAdd([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
      </label>
      {error
        ? <p role="alert" className="text-sm text-rose-600">{error}</p>
        : <p className="text-xs leading-5 text-slate-500">{type === "reel" ? "MP4, MOV or WebM" : "JPG, PNG, WebP, MP4, MOV or WebM"}, up to 50 MB{single ? "" : " each"}. MP4 plays in every browser; MOV may not.</p>}
    </div>
  );
}
