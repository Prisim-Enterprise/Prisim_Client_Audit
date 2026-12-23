import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Clapperboard, ExternalLink, FileText, GalleryHorizontal, Image as ImageIcon, Play } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, type BadgeTone } from "../../components/ui/Badge";
import { formatDate, formatDateTime } from "../../lib/analytics";
import { queryKeys, useApi } from "../../lib/api/ApiProvider";
import type { ContentItem, ContentMedia, ContentStatus, ContentType, ContentVersion, Tenant } from "../../lib/api/types";
import { cn } from "../../lib/utils";
import { STATUS_LABELS, contentType, draftVersion, isVideo, newestVersion, reviewOf, sentVersions } from "./model";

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
              {review && (
                <>
                  {review.comment && <span className="mt-2 block whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{review.comment}</span>}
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

export function ContentList({ items, linkTo, tenants }: { items: ContentItem[]; linkTo: (item: ContentItem) => string; tenants?: Tenant[] }) {
  const names = new Map((tenants ?? []).map((tenant) => [tenant.id, tenant.business_name]));
  const covers = items.flatMap((item) => newestVersion(item)?.media.slice(0, 1) ?? []);
  const urls = useContentUrls(covers.filter((file) => !isVideo(file.mime)));
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => {
        const version = newestVersion(item);
        const cover = version?.media[0];
        const url = cover && !isVideo(cover.mime) ? urls.data?.[cover.path] : undefined;
        const Icon = TYPE_ICONS[item.content_type];
        const revising = item.status === "changes_requested" && draftVersion(item);
        return (
          <li key={item.id}>
            <Link to={linkTo(item)} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 sm:px-6">
              <span className="flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
                {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <Icon aria-hidden="true" className="h-5 w-5" />}
              </span>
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
