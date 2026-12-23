// SYNTHETIC content-approval fixtures (demo mode only, see fixtures.ts).

import { addDays, isoDate } from "@functions/_shared/format.ts";
import type { ContentItem, ContentMedia, ContentVersion } from "../lib/api/types";
import { DEMO_TENANT_IDS } from "./fixtures";

const id = (n: number) => `d7000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

function image(name: string, headline: string, color: string): ContentMedia {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="${color}"/>`
    + `<text x="200" y="245" font-family="sans-serif" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">${headline}</text>`
    + `<text x="200" y="285" font-family="sans-serif" font-size="16" fill="#fff" text-anchor="middle">Synthetic demo creative</text></svg>`;
  return { path: `data:image/svg+xml,${encodeURIComponent(svg)}`, name, mime: "image/png", size: 240_000 };
}

function version(n: number, no: number, hours: number, fields: Partial<ContentVersion> & { title: string }): ContentVersion {
  return { id: id(n), version_no: no, body: null, note: null, link_url: null, due_date: null, media: [], submitted_at: hoursAgo(hours), created_at: hoursAgo(hours + 1), ...fields };
}

export function demoContent(): ContentItem[] {
  const due = (days: number) => addDays(isoDate(new Date()), days);
  const item = (n: number, tenant: string, type: ContentItem["content_type"], status: ContentItem["status"], hours: number, versions: ContentVersion[], reviews: ContentItem["reviews"] = []): ContentItem =>
    ({ id: id(n), tenant_id: tenant, content_type: type, status, created_at: hoursAgo(hours + 24), updated_at: hoursAgo(hours), versions, reviews });
  const { northwind, harbor } = DEMO_TENANT_IDS;
  return [
    item(1, northwind, "carousel", "in_review", 3, [
      version(11, 1, 3, {
        title: "5 habits for healthier gums",
        body: "Healthy gums, happy smile.\n\nSwipe for five habits you can start tonight.\n\n#DentalCare #HealthySmile",
        note: "Slide 3 uses the new clinic photo you shared.",
        due_date: due(2),
        media: [image("slide-1.png", "5 gum habits", "#117564"), image("slide-2.png", "1. Floss daily", "#24344b"), image("slide-3.png", "2. Soft brush", "#168a78")],
      }),
    ]),
    item(2, northwind, "reel", "in_review", 6, [
      version(21, 1, 6, { title: "Clinic tour reel", body: "Step inside our new clinic. Book your first visit today.", link_url: "https://example.com/demo-reel", due_date: due(3) }),
    ]),
    item(3, northwind, "script", "in_review", 9, [
      version(31, 1, 54, { title: "Whitening myths script", body: "HOOK: Think whitening ruins your enamel?\n\nBODY: Here is what actually happens in the chair." }),
      version(32, 2, 9, {
        title: "Whitening myths script",
        body: "HOOK: Think whitening ruins your enamel?\n\nBODY: Dr. Mehta explains what actually happens in the chair, in 20 seconds.\n\nCTA: Book a free whitening consult.",
        note: "Added Dr. Mehta and a call to action, as you asked.",
      }),
    ], [{ id: id(39), version_id: id(31), decision: "changes_requested", comment: "Please mention Dr. Mehta by name and end with a booking line.", reviewer_name: "Rohan (Demo Owner)", created_at: hoursAgo(30) }]),
    item(4, northwind, "post", "approved", 50, [
      version(41, 1, 60, { title: "Diwali offer post", body: "Brighten your smile this Diwali.", media: [image("diwali.png", "Diwali smiles", "#9a3412")] }),
    ], [{ id: id(49), version_id: id(41), decision: "approved", comment: null, reviewer_name: "Rohan (Demo Owner)", created_at: hoursAgo(50) }]),
    item(5, harbor, "description", "changes_requested", 5, [
      version(51, 1, 28, { title: "Sea-view 3BHK reel description", body: "Wake up to the sea. 3BHK homes, ready to move in." }),
    ], [{ id: id(59), version_id: id(51), decision: "changes_requested", comment: "Add the location and the starting price.", reviewer_name: "Sam (Demo Owner)", created_at: hoursAgo(5) }]),
    item(6, northwind, "carousel", "approved", 170, [
      version(61, 1, 220, {
        title: "Kids' first visit carousel",
        body: "Bringing your little one in? Here is what to expect.",
        media: [image("kids-1.png", "First visit?", "#24344b"), image("kids-2.png", "Meet the team", "#117564")],
      }),
      version(62, 2, 175, {
        title: "Kids' first visit carousel",
        body: "Bringing your little one in? Here is what to expect, step by step.",
        note: "Brighter cover and one more slide, as you asked.",
        media: [image("kids-1b.png", "First visit?", "#b45309"), image("kids-2.png", "Meet the team", "#117564"), image("kids-3.png", "Pick a sticker", "#168a78")],
      }),
    ], [
      { id: id(68), version_id: id(61), decision: "changes_requested", comment: "The cover feels too serious. Please make it brighter and add the sticker reward.", reviewer_name: "Rohan (Demo Owner)", created_at: hoursAgo(200) },
      { id: id(69), version_id: id(62), decision: "approved", comment: "Love this one!", reviewer_name: "Rohan (Demo Owner)", created_at: hoursAgo(170) },
    ]),
  ];
}
