import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Clapperboard, ExternalLink, FileText, GalleryHorizontal, Image as ImageIcon, Play } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, type BadgeTone } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { MetricRow, MetricTile } from "../../components/dashboard/Dashboard";
import { formatDate, formatDateTime, relativeTime } from "../../lib/analytics";
import { queryKeys, useApi } from "../../lib/api/ApiProvider";
import type { ContentItem, ContentMedia, ContentStatus, ContentType, ContentVersion, Tenant } from "../../lib/api/types";
import { cn } from "../../lib/utils";
import { STATUS_LABELS, approvalOf, contentType, draftVersion, isVideo, newestVersion, reviewOf, sentVersions, versionChanges } from "./model";

const STATUS_TONES: Record<ContentStatus, BadgeTone> = {
  draft: "neutral",
  in_review: "info",
  changes_requested: "warning",
  approved: "success",
};

export function ContentStatusBadge({ status }: { status: ContentStatus }) {
  return <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}

const TYPE_ICONS: Record<ContentType, typeof ImageIcon> = {
  reel: Clapperboard,
  post: ImageIcon,
  carousel: GalleryHorizontal,
  script: FileText,
  description: FileText,
};

export function ContentTypeLabel({ type }: { type: ContentType }) {
  const Icon = TYPE_ICONS[type];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <Icon aria-hidden="true" className="h-3.5 w-3.5" /> {contentType(type).label}
    </span>
  );
}

/** Private, one-hour URLs. Reused for 50 minutes so a playing video is not reloaded. */
export function useContentUrls(media: ContentMedia[]) {
  const api = useApi();
  const paths = [...new Set(media.map((file) => file.path))].sort();
  return useQuery({
    queryKey: queryKeys.contentUrls(paths),
    queryFn: () => api.getContentUrls(paths),
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
    refetchInterval: 50 * 60_000,
    refetchOnWindowFocus: false,
  });
}

function MediaFrame({ file, url, label }: { file: ContentMedia; url: string | undefined; label: string }) {
  if (!url) return <div className="flex h-full min-h-64 items-center justify-center px-6 text-center text-sm text-slate-300">This file couldn't be loaded. Reload the page to try again.</div>;
  return isVideo(file.mime)
    ? <video controls playsInline preload="metadata" src={url} aria-label={label} className="max-h-[70vh] w-full" />
    : <img src={url} alt={label} className="max-h-[70vh] w-full object-contain" />;
}

export function MediaViewer({ media, title }: { media: ContentMedia[]; title: string }) {
  const urls = useContentUrls(media);
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (media.length === 0) return null;
  const go = (next: number) => track.current?.scrollTo({ left: next * track.current.clientWidth, behavior: "smooth" });
  const arrow = "absolute top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-ink-950 shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";
  return (
    <div>
      <div className="relative overflow-hidden rounded-xl bg-ink-950">
        <div
          ref={track}
          onScroll={(event) => setIndex(Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth)))}
          className="flex snap-x snap-mandatory items-center overflow-x-auto [scrollbar-width:none]"
        >
          {media.map((file, position) => (
            <div key={file.path} className="w-full shrink-0 snap-center">
              {urls.isLoading
                ? <div className="h-64 animate-pulse bg-ink-800" />
                : <MediaFrame file={file} url={urls.data?.[file.path]} label={media.length > 1 ? `${title}, slide ${position + 1}` : title} />}
            </div>
          ))}
        </div>
        {index > 0 && (
          <button type="button" aria-label="Previous slide" onClick={() => go(index - 1)} className={cn(arrow, "left-3")}>
            <ChevronLeft aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
        {index < media.length - 1 && (
          <button type="button" aria-label="Next slide" onClick={() => go(index + 1)} className={cn(arrow, "right-3")}>
            <ChevronRight aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
        <span>{media.length > 1 ? `Slide ${Math.min(index, media.length - 1) + 1} of ${media.length}` : ""}</span>
        {urls.data?.[media[index]?.path] && (
          <a href={urls.data[media[index].path]} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent-700 hover:underline">
            Open full size <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}

/** Exactly what the client sees and approves. */
export function ContentPreview({ type, version }: { type: ContentType; version: ContentVersion }) {
  return (
    <div className="space-y-5 p-5 sm:p-6">
      <MediaViewer key={version.id} media={version.media} title={version.title} />
      {version.link_url && (
        <a href={version.link_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 hover:bg-slate-50">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-700"><Play aria-hidden="true" className="h-5 w-5" /></span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink-950">Watch the video</span>
            <span className="block truncate text-xs text-slate-500">{version.link_url}</span>
          </span>
        </a>
      )}
      <div>
        <h3 className="text-sm font-semibold text-ink-950">{contentType(type).bodyLabel}</h3>
        {version.body
          ? <p className="mt-1.5 max-w-prose whitespace-pre-wrap break-words text-[15px] leading-7 text-slate-700">{version.body}</p>
          : <p className="mt-1.5 text-sm text-slate-500">No {contentType(type).bodyLabel.toLowerCase()} added.</p>}
      </div>
    </div>
  );
}

/** Sent versions with the client's decisions; pick one to view it. */
export function VersionHistory({ item, selectedId, onSelect }: { item: ContentItem; selectedId: string | undefined; onSelect: (versionId: string) => void }) {
  const versions = sentVersions(item);
  if (versions.length === 0) return <p className="px-5 py-4 text-sm text-slate-500 sm:px-6">Nothing has been sent to the client yet.</p>;
  return (
    <ol className="divide-y divide-slate-100">
      {versions.map((version) => {
        const review = reviewOf(item, version.id);
        const changes = versionChanges(item, version);
        return (
          <li key={version.id}>
            <button
              type="button"
              aria-pressed={selectedId === version.id}
              onClick={() => onSelect(version.id)}
              className={cn("block w-full px-5 py-4 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 sm:px-6", selectedId === version.id && "bg-accent-50/60")}
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink-950">Version {version.version_no}</span>
                <ContentStatusBadge status={review?.decision ?? "in_review"} />
              </span>
              <span className="mt-1 block text-xs text-slate-500">Sent {formatDateTime(version.submitted_at)}</span>
              {changes && <span className="mt-2 block text-sm text-slate-700"><span className="font-medium text-ink-950">Changed: </span>{changes.length > 0 ? changes.join(", ") : "nothing in the content"}</span>}
              {review && (
                <>
                  {review.comment && <span className="mt-2 block whitespace-pre-wrap break-words text-sm leading-6 text-slate-700"><span className="font-medium text-ink-950">Feedback: </span>{review.comment}</span>}
                  <span className="mt-1 block text-xs text-slate-500">{review.reviewer_name}, {formatDateTime(review.created_at)}</span>
                </>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** The left-hand panel of a content page: every version sent and what the client said. */
export function HistoryRail({ item, selectedId, onSelect }: { item: ContentItem; selectedId: string | undefined; onSelect: (versionId: string) => void }) {
  const sent = sentVersions(item).length;
  return (
    <section aria-label="History">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 pb-4 pt-6">
        <h2 className="text-[20px] font-semibold leading-7 tracking-tight text-ink-950">History</h2>
        <span className="rounded-md border border-slate-200 bg-white px-1.5 text-xs font-medium tabular-nums text-slate-600">{sent} sent</span>
      </div>
      <VersionHistory item={item} selectedId={selectedId} onSelect={onSelect} />
    </section>
  );
}

/** Where a piece of content stands: versions, rounds of feedback and the date that matters now. */
export function ContentFigures({ item, staff = false }: { item: ContentItem; staff?: boolean }) {
  const sent = sentVersions(item);
  const rounds = item.reviews.filter((review) => review.decision === "changes_requested").length;
  const approval = approvalOf(item);
  const latest = sent[0];
  const date = approval
    ? { label: "Approved on", value: formatDate(approval.created_at), detail: approval.reviewer_name }
    : item.status === "in_review" && latest?.due_date
      ? { label: "Approve by", value: formatDate(latest.due_date), detail: `Sent ${relativeTime(latest.submitted_at)}` }
      : latest
        ? { label: "Last sent", value: relativeTime(latest.submitted_at), detail: formatDate(latest.submitted_at) }
        : { label: "Last sent", value: "Not yet", detail: "Not sent to the client" };
  return (
    <MetricRow label="Content figures">
      <MetricTile label="Versions sent" value={sent.length} detail={staff && draftVersion(item) ? "Plus a draft that is not sent" : undefined} />
      <MetricTile
        label="Rounds of changes"
        value={rounds}
        trend={item.status === "changes_requested" ? { label: "One open now", direction: "flat", good: false } : undefined}
        detail={rounds === 0 ? "No changes asked for" : undefined}
      />
      <MetricTile label={date.label} value={date.value} detail={date.detail} />
    </MetricRow>
  );
}

/** Cover images for a list, looked up in one request. */
function useCovers(items: ContentItem[]) {
  const images = items.flatMap((item) => newestVersion(item)?.media.slice(0, 1) ?? []).filter((file) => !isVideo(file.mime));
  const urls = useContentUrls(images);
  return (item: ContentItem) => urls.data?.[newestVersion(item)?.media[0]?.path ?? ""];
}

function Cover({ type, url }: { type: ContentType; url: string | undefined }) {
  const Icon = TYPE_ICONS[type];
  return (
    <span className="flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <Icon aria-hidden="true" className="h-5 w-5" />}
    </span>
  );
}

function HistoryPanel({ item, link }: { item: ContentItem; link: string }) {
  const versions = sentVersions(item);
  const [selected, setSelected] = useState(versions[0]?.id);
  const version = versions.find((entry) => entry.id === selected) ?? versions[0];
  if (!version) return null;
  // Wraps by the width of the tile, which differs between the two Overviews.
  return (
    <div className="flex flex-wrap border-t border-slate-100 bg-slate-50/60">
      <div className="min-w-0 flex-[1_1_16rem]">
        <VersionHistory item={item} selectedId={version.id} onSelect={setSelected} />
      </div>
      <div className="min-w-0 flex-[2_1_20rem] border-t border-slate-100 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5 sm:px-6">
          <h3 className="text-sm font-semibold text-ink-950">Version {version.version_no}: {version.title}</h3>
          <Link to={link} className="inline-flex items-center gap-1 text-sm font-medium text-accent-700">Open <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
        </div>
        {version.note && <p className="whitespace-pre-wrap break-words px-5 pt-3 text-sm leading-6 text-slate-600 sm:px-6"><span className="font-semibold text-ink-950">From PRISIM: </span>{version.note}</p>}
        <ContentPreview type={item.content_type} version={version} />
      </div>
    </div>
  );
}

const HISTORY_ROWS = 5;

/** Approved items; each opens to every version, its content and the feedback on it. */
export function ApprovalHistory({ items, linkTo, tenants }: { items: ContentItem[]; linkTo: (item: ContentItem) => string; tenants?: Tenant[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, HISTORY_ROWS);
  const names = new Map((tenants ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const cover = useCovers(shown);
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {shown.map((item) => {
          const approval = approvalOf(item);
          const count = sentVersions(item).length;
          const open = openId === item.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`history-${item.id}`}
                onClick={() => setOpenId(open ? null : item.id)}
                className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 sm:px-6"
              >
                <Cover type={item.content_type} url={cover(item)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink-950 sm:truncate">{newestVersion(item)?.title ?? "Untitled"}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <ContentTypeLabel type={item.content_type} />
                    {tenants && <span>{names.get(item.tenant_id) ?? "Client"}</span>}
                    <span>{count === 1 ? "1 version" : `${count} versions`}</span>
                    {approval && <span>Approved by {approval.reviewer_name}, {formatDate(approval.created_at)}</span>}
                  </span>
                </span>
                <ChevronDown aria-hidden="true" className={cn("h-5 w-5 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
              </button>
              <div id={`history-${item.id}`}>{open && <HistoryPanel item={item} link={linkTo(item)} />}</div>
            </li>
          );
        })}
      </ul>
      {items.length > HISTORY_ROWS && (
        <div className="border-t border-slate-100 px-5 py-3 sm:px-6">
          <Button variant="ghost" size="small" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${items.length}`}</Button>
        </div>
      )}
    </>
  );
}

export function ContentList({ items, linkTo, tenants }: { items: ContentItem[]; linkTo: (item: ContentItem) => string; tenants?: Tenant[] }) {
  const names = new Map((tenants ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const cover = useCovers(items);
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => {
        const version = newestVersion(item);
        const revising = item.status === "changes_requested" && draftVersion(item);
        return (
          <li key={item.id}>
            <Link to={linkTo(item)} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 sm:px-6">
              <Cover type={item.content_type} url={cover(item)} />
              <span className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <span className="w-full min-w-0 flex-1">
                  <span className="block font-medium sm:truncate text-ink-950">{version?.title ?? "Untitled"}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <ContentTypeLabel type={item.content_type} />
                    {tenants && <span>{names.get(item.tenant_id) ?? "Client"}</span>}
                    {version && version.version_no > 1 && <span>Version {version.version_no}</span>}
                    {item.status === "in_review" && version?.due_date && <span>Approve by {formatDate(version.due_date)}</span>}
                    {revising && <span>Revision saved, not sent</span>}
                  </span>
                </span>
                <ContentStatusBadge status={item.status} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
