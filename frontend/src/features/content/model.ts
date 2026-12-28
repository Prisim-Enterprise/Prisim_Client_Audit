import type { ContentItem, ContentMedia, ContentStatus, ContentType, ContentVersion } from "../../lib/api/types";

export const CONTENT_TYPES: Array<{ value: ContentType; label: string; bodyLabel: string }> = [
  { value: "reel", label: "Reel", bodyLabel: "Caption" },
  { value: "post", label: "Post", bodyLabel: "Caption" },
  { value: "carousel", label: "Carousel", bodyLabel: "Caption" },
  { value: "script", label: "Script", bodyLabel: "Script" },
  { value: "description", label: "Reel description", bodyLabel: "Description" },
];

/** The three groups content is reviewed in. */
export type ContentGroup = "reels" | "posts" | "writing";
export const CONTENT_GROUPS: Array<{ value: ContentGroup; label: string; types: ContentType[] }> = [
  { value: "reels", label: "Reels", types: ["reel"] },
  { value: "posts", label: "Posts & carousels", types: ["post", "carousel"] },
  { value: "writing", label: "Content writing", types: ["script", "description"] },
];

export const STATUS_LABELS: Record<ContentStatus, string> = {
  draft: "Draft",
  in_review: "Awaiting approval",
  changes_requested: "Changes requested",
  approved: "Approved",
};

export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

export const contentType = (type: ContentType) => CONTENT_TYPES.find((item) => item.value === type)!;
export const isWriting = (type: ContentType) => type === "script" || type === "description";
export const acceptedTypes = (type: ContentType) => (type === "reel" ? VIDEO_TYPES : [...IMAGE_TYPES, ...VIDEO_TYPES]);
export const isVideo = (mime: string) => mime.startsWith("video/");

const newestFirst = (versions: ContentVersion[]) => [...versions].sort((a, b) => b.version_no - a.version_no);

/** Versions the client has been sent, newest first. */
export const sentVersions = (item: ContentItem) => newestFirst(item.versions.filter((version) => version.submitted_at));
/** The unsent staff draft, if any. Clients never receive it. */
export const draftVersion = (item: ContentItem) => item.versions.find((version) => !version.submitted_at) ?? null;
export const newestVersion = (item: ContentItem): ContentVersion | null => newestFirst(item.versions)[0] ?? null;
export const reviewOf = (item: ContentItem, versionId: string) => item.reviews.find((review) => review.version_id === versionId) ?? null;

/** The client's approval. Final, so an item has at most one. */
export const approvalOf = (item: ContentItem) => item.reviews.find((review) => review.decision === "approved") ?? null;

/** Approved items, most recently approved first. */
export const approvedItems = (items: ContentItem[]) =>
  items
    .filter((item) => item.status === "approved")
    .sort((a, b) => (approvalOf(b)?.created_at ?? b.updated_at).localeCompare(approvalOf(a)?.created_at ?? a.updated_at));

/** What differs from the version sent before this one, or null for the first version. */
export function versionChanges(item: ContentItem, version: ContentVersion): string[] | null {
  const previous = sentVersions(item).find((entry) => entry.version_no < version.version_no);
  if (!previous) return null;
  const files = (entry: ContentVersion) => entry.media.map((file) => file.path).join("\n");
  return [
    previous.title !== version.title && "title",
    (previous.body ?? "") !== (version.body ?? "") && contentType(item.content_type).bodyLabel.toLowerCase(),
    files(previous) !== files(version) && (item.content_type === "carousel" ? "slides" : "media"),
    (previous.link_url ?? "") !== (version.link_url ?? "") && "video link",
  ].filter((change): change is string => Boolean(change));
}

/** Items with one of the given statuses, in that status order (stable within each). */
export const sortByStatus = (items: ContentItem[], order: ContentStatus[]) =>
  order.flatMap((status) => items.filter((item) => item.status === status));

/** Why a version cannot be sent yet, or null. Same rules as public.submit_content. */
export function contentProblem(
  type: ContentType,
  version: { body: string | null; link_url: string | null; media: Array<Pick<ContentMedia, "mime">> },
): string | null {
  const files = version.media.length;
  if (type === "reel") {
    if (files > 0 && version.link_url) return "A reel takes an uploaded video or a link, not both";
    const uploaded = files === 1 && isVideo(version.media[0].mime);
    return uploaded || (files === 0 && version.link_url) ? null : "A reel needs one video or a link to it";
  }
  if (type === "post") return files === 1 ? null : "A post needs exactly one image or video";
  if (type === "carousel") return files >= 2 ? null : "A carousel needs at least two slides";
  return version.body?.trim() ? null : "Write the text before sending it for approval";
}
