import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, CheckCheck, MessageSquareText } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { countByDay, FilterSelect, lastDays, MetricRow, MetricTile, SearchInput, TableCard } from "../../components/dashboard/Dashboard";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { ConfirmButton, Select, Tabs, Textarea } from "../../components/ui/Controls";
import { Field } from "../../components/ui/Field";
import { LoadingState } from "../../components/ui/LoadingState";
import { EmptyState, ErrorState, PageHeader, QueryView, SectionCard } from "../../components/ui/States";
import { ContentList, ContentPreview, ContentStatusBadge, ContentTypeLabel, VersionHistory } from "../../features/content/ContentViews";
import { CONTENT_GROUPS, approvalOf, newestVersion, reviewOf, sentVersions, type ContentGroup } from "../../features/content/model";
import { formatDate, formatDateTime } from "../../lib/analytics";
import { queryKeys, useApi } from "../../lib/api/ApiProvider";
import { errorMessage } from "../../lib/api/errors";
import type { ContentDecision, ContentStatus } from "../../lib/api/types";
import { roleAtLeast, useWorkspace } from "./workspace";

type Stage = Exclude<ContentStatus, "draft">;

export function ApprovalsPage() {
  const api = useApi();
  const workspace = useWorkspace();
  const [stage, setStage] = useState<Stage>("in_review");
  const [group, setGroup] = useState<ContentGroup | "">("");
  const [search, setSearch] = useState("");
  const content = useQuery({ queryKey: queryKeys.content(workspace.tenant_id), queryFn: () => api.listContent(workspace.tenant_id) });
  const everything = content.data ?? [];
  const types = CONTENT_GROUPS.find((entry) => entry.value === group)?.types;
  const query = search.trim().toLowerCase();
  const all = everything
    .filter((item) => !types || types.includes(item.content_type))
    .filter((item) => !query || (newestVersion(item)?.title ?? "").toLowerCase().includes(query));
  const visible = all.filter((item) => item.status === stage);
  const count = (value: Stage, items = all) => items.filter((item) => item.status === value).length;
  const empty = query || group ? { title: "No content matches", description: "Change the search or the filters." } : {
    in_review: { icon: <CheckCheck />, title: "You're all caught up", description: "New content from your PRISIM team appears here for your approval." },
    changes_requested: { title: "No open change requests", description: "Content you asked PRISIM to change stays here until the next version arrives." },
    approved: { title: "Nothing approved yet", description: "Content you approve is kept here." },
  }[stage];
  // Figures cover everything, whatever the search and filters say.
  const days = useMemo(() => lastDays(30), []);
  const received = countByDay(days, everything.flatMap((item) => item.versions.map((version) => version.submitted_at))).map((point) => point.value);
  const approvals = countByDay(days, everything.map((item) => approvalOf(item)?.created_at)).map((point) => point.value);
  const due = everything
    .filter((item) => item.status === "in_review")
    .map((item) => newestVersion(item)?.due_date)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  return (
    <div className="space-y-5">
      <PageHeader title="Approvals" description="Review reels, posts, carousels and writing before they go live." />
      <MetricRow label="Approval figures">
        <MetricTile label="Waiting for you" value={content.isLoading ? "–" : count("in_review", everything)} detail={due ? `Next due ${formatDate(due)}` : undefined} trend={{ label: `${received.reduce((sum, value) => sum + value, 0)} received in 30 days`, direction: "flat" }} series={received} />
        <MetricTile label="With PRISIM for changes" value={content.isLoading ? "–" : count("changes_requested", everything)} detail="A new version comes back to you" />
        <MetricTile label="Approved" value={content.isLoading ? "–" : count("approved", everything)} trend={{ label: `${approvals.reduce((sum, value) => sum + value, 0)} in 30 days`, direction: "flat" }} series={approvals} />
      </MetricRow>
      <TableCard
        title={{ in_review: "Waiting for your approval", changes_requested: "With PRISIM for changes", approved: "Approved content" }[stage]}
        toolbar={<>
          <SearchInput label="Search content" value={search} onChange={setSearch} />
          <FilterSelect label="Type" value={group || "all"} onChange={(value) => setGroup(value === "all" ? "" : value as ContentGroup)} options={[{ value: "all", label: "All" }, ...CONTENT_GROUPS.map((entry) => ({ value: entry.value, label: entry.label }))]} />
        </>}
        tabs={(
          <Tabs
            label="Approval status"
            value={stage}
            onChange={setStage}
            items={[
              { value: "in_review", label: "To review", count: count("in_review") },
              { value: "changes_requested", label: "Changes requested", count: count("changes_requested") },
              { value: "approved", label: "Approved", count: count("approved") },
            ]}
          />
        )}
      >
        <QueryView query={content} isEmpty={() => visible.length === 0} empty={<EmptyState {...empty} />}>
          {() => <ContentList items={visible} linkTo={(item) => `${workspace.base}/approvals/${item.id}`} />}
        </QueryView>
      </TableCard>
    </div>
  );
}

export function ApprovalDetailPage() {
  const { itemId = "" } = useParams();
  // Remount per item, so feedback typed for one never carries over to the next.
  return <ApprovalDetail key={itemId} itemId={itemId} />;
}

function ApprovalDetail({ itemId }: { itemId: string }) {
  const api = useApi();
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState("");
  const query = useQuery({ queryKey: queryKeys.contentItem(itemId), queryFn: () => api.getContent(itemId) });
  const list = useQuery({ queryKey: queryKeys.content(workspace.tenant_id), queryFn: () => api.listContent(workspace.tenant_id) });
  const review = useMutation({
    mutationFn: ({ versionId, decision }: { versionId: string; decision: ContentDecision }) => api.reviewContent(versionId, decision, comment),
    onSuccess: (_data, { decision }) => {
      toast.success(decision === "approved" ? "Approved. PRISIM can go ahead" : "Your feedback was sent to PRISIM");
      setComment("");
    },
    onError: (error) => toast.error(errorMessage(error)),
    // Also after an error: it usually means a newer version has arrived.
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["content"] }),
      queryClient.invalidateQueries({ queryKey: ["content-item"] }),
    ]),
  });

  if (query.isLoading) return <LoadingState label="Loading content…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const item = query.data;
  const latest = item && sentVersions(item)[0];
  if (!item || !latest || item.tenant_id !== workspace.tenant_id) {
    return <EmptyState title="Content not available" description="Your PRISIM team may have taken it back to make changes." action={<Link className="text-sm font-medium text-accent-700" to={`${workspace.base}/approvals`}>Back to approvals</Link>} />;
  }

  const version = item.versions.find((entry) => entry.id === selected) ?? latest;
  const viewingLatest = version.id === latest.id;
  const decision = reviewOf(item, latest.id);
  const canDecide = roleAtLeast(workspace.role, "manager");
  const next = (list.data ?? []).find((entry) => entry.status === "in_review" && entry.id !== item.id);

  return (
    <div className="space-y-6">
      <Link to={`${workspace.base}/approvals`} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-ink-950">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Approvals
      </Link>
      <PageHeader
        eyebrow={workspace.business_name}
        title={version.title}
        description={<span className="inline-flex flex-wrap items-center gap-3"><ContentTypeLabel type={item.content_type} /><ContentStatusBadge status={item.status} />{item.status === "in_review" && latest.due_date && <span>Please approve by {formatDate(latest.due_date)}</span>}</span>}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
        <SectionCard
          title={`Version ${version.version_no}`}
          description={`Sent ${formatDateTime(version.submitted_at)}`}
          actions={!viewingLatest && <Button size="small" variant="secondary" onClick={() => setSelected(null)}>Show latest</Button>}
        >
          {version.note && <p className="whitespace-pre-wrap border-b border-slate-100 px-5 py-4 text-sm leading-6 text-slate-600 sm:px-6"><span className="font-semibold text-ink-950">From PRISIM: </span>{version.note}</p>}
          <ContentPreview type={item.content_type} version={version} />
        </SectionCard>
        <div className="space-y-5 lg:sticky lg:top-24">
          <SectionCard title={item.status === "in_review" ? "Your decision" : "Decision"}>
            <div className="space-y-4 p-5 sm:p-6">
              {item.status !== "in_review" ? (
                <>
                  <Alert tone={item.status === "approved" ? "success" : "info"} title={item.status === "approved" ? "Approved" : "Changes requested"}>
                    {decision && `${decision.reviewer_name}, ${formatDateTime(decision.created_at)}. `}
                    {item.status === "changes_requested" && "PRISIM will send a new version for your approval."}
                  </Alert>
                  {decision?.comment && (
                    <div>
                      <p className="text-xs font-medium text-slate-500">Feedback sent</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{decision.comment}</p>
                    </div>
                  )}
                  {next && canDecide && (
                    <Link to={`${workspace.base}/approvals/${next.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-700 hover:underline">
                      Review next: {sentVersions(next)[0]?.title} <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                    </Link>
                  )}
                </>
              ) : !canDecide ? (
                <p className="text-sm leading-6 text-slate-600">You can view this content. Your workspace owner approves it or requests changes.</p>
              ) : !viewingLatest ? (
                <p className="text-sm leading-6 text-slate-600">You're viewing an older version. Show the latest version to approve it or request changes.</p>
              ) : (
                <>
                  <div className="grid">
                    <ConfirmButton
                      title="Approve this content?"
                      description={`PRISIM can publish "${latest.title}" exactly as shown. An approval can't be undone here.${comment.trim() ? " The feedback you typed is sent as a note, not as a change request." : ""}`}
                      confirmLabel="Approve"
                      confirmVariant="primary"
                      variant="primary"
                      size="default"
                      disabled={review.isPending}
                      onConfirm={() => review.mutateAsync({ versionId: latest.id, decision: "approved" }).catch(() => undefined)}
                    >
                      <Check aria-hidden="true" className="h-4 w-4" /> Approve
                    </ConfirmButton>
                  </div>
                  <form
                    aria-labelledby="request-changes-title"
                    className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4"
                    noValidate
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (comment.trim()) review.mutate({ versionId: latest.id, decision: "changes_requested" });
                      else {
                        setCommentError("Describe the changes you need.");
                        document.getElementById("review-comment")?.focus();
                      }
                    }}
                  >
                    <h3 id="request-changes-title" className="flex items-center gap-2 text-sm font-semibold text-ink-950">
                      <MessageSquareText aria-hidden="true" className="h-4 w-4 text-amber-700" /> Request changes
                    </h3>
                    <Field label="Your feedback" htmlFor="review-comment" error={commentError} hint="Tell us how it felt and what to change. PRISIM sees this word for word.">
                      <Textarea
                        id="review-comment"
                        rows={5}
                        maxLength={4000}
                        placeholder="For example: the intro feels slow, and the cover should be brighter."
                        value={comment}
                        onChange={(event) => {
                          setComment(event.target.value);
                          setCommentError("");
                        }}
                      />
                    </Field>
                    <Button
                      type="submit"
                      variant="secondary"
                      className="w-full"
                      disabled={review.isPending}
                      loading={review.isPending && review.variables?.decision === "changes_requested"}
                    >
                      Send feedback
                    </Button>
                  </form>
                </>
              )}
            </div>
          </SectionCard>
          {(sentVersions(item).length > 1 || item.reviews.length > 0) && (
            <SectionCard title="History">
              <VersionHistory item={item} selectedId={version.id} onSelect={setSelected} />
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
