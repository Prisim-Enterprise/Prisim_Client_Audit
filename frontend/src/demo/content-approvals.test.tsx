import { cleanup, configure, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { contentProblem } from "../features/content/model";
import { createDemoApi } from "./demo-api";
import { DemoRoot } from "./DemoRoot";
import { DEMO_TENANT_IDS, DEMO_USERS } from "./fixtures";

configure({ asyncUtilTimeout: 5000 });
const objectUrls = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
beforeAll(() => {
  // jsdom has no object URLs. Naming them after the file shows which one is on screen.
  URL.createObjectURL = (file) => `blob:${(file as File).name}`;
  URL.revokeObjectURL = () => undefined;
});
afterAll(() => Object.assign(URL, objectUrls));
afterEach(cleanup);
beforeEach(() => window.history.pushState({}, "", "/"));

async function choose(persona: RegExp) {
  await userEvent.click(await screen.findByRole("button", { name: persona }));
}
// Waits for the page itself: the Overview lists the same items, so a link found
// too early belongs to the page being left.
async function openNav(name: "Content" | "Approvals") {
  await userEvent.click((await screen.findAllByRole("link", { name: new RegExp(`^${name}`) }))[0]);
  await screen.findByRole("heading", { level: 1, name: name === "Content" ? "Content approvals" : name });
}

describe("content rules", () => {
  const image = { mime: "image/png" };
  const video = { mime: "video/mp4" };
  const base = { body: null, link_url: null, media: [] };
  it("matches the database rules per type", () => {
    expect(contentProblem("reel", base)).toMatch(/one video/);
    expect(contentProblem("reel", { ...base, media: [image] })).toMatch(/one video/);
    expect(contentProblem("reel", { ...base, media: [video] })).toBeNull();
    expect(contentProblem("reel", { ...base, link_url: "https://x.example" })).toBeNull();
    expect(contentProblem("reel", { ...base, media: [video], link_url: "https://x.example" })).toMatch(/not both/);
    expect(contentProblem("post", { ...base, media: [image, image] })).toMatch(/exactly one/);
    expect(contentProblem("carousel", { ...base, media: [image] })).toMatch(/two slides/);
    expect(contentProblem("carousel", { ...base, media: [image, video] })).toBeNull();
    expect(contentProblem("script", { ...base, body: "  " })).toMatch(/Write the text/);
    expect(contentProblem("description", { ...base, body: "Text" })).toBeNull();
  });
});

describe("content workflow", () => {
  it("binds decisions to the version on screen and hides drafts from clients", async () => {
    let actor = DEMO_USERS.staff;
    const api = createDemoApi({ actorId: () => actor.id, actorEmail: () => actor.email });
    const draft = { tenantId: DEMO_TENANT_IDS.northwind, type: "script" as const, title: "New script", body: "One", note: "", linkUrl: "", dueDate: "", media: [] };
    const id = await api.saveContent(draft);

    actor = DEMO_USERS.owner;
    expect(await api.getContent(id)).toBeNull();
    actor = DEMO_USERS.staff;
    await api.submitContent(id);
    await expect(api.saveContent({ ...draft, itemId: id })).rejects.toThrow(/Recall/);
    actor = DEMO_USERS.owner;
    const stale = (await api.getContent(id))!.versions[0].id;
    actor = DEMO_USERS.staff;
    await api.recallContent(id);
    await api.saveContent({ ...draft, itemId: id, body: "Two" });
    await api.submitContent(id);

    actor = DEMO_USERS.owner;
    await expect(api.reviewContent(stale, "approved")).rejects.toThrow(/has changed/);
    const current = (await api.getContent(id))!.versions[0];
    expect(current.body).toBe("Two");
    await expect(api.reviewContent(current.id, "changes_requested", " ")).rejects.toThrow(/Describe/);
    await api.reviewContent(current.id, "approved");
    actor = DEMO_USERS.staff;
    await expect(api.saveContent({ ...draft, itemId: id })).rejects.toThrow(/Approved content/);
  });
});

describe("content approval screens", () => {
  it("goes from staff to client, back with feedback, and to approval", async () => {
    render(<DemoRoot />);
    await choose(/PRISIM staff/);
    await openNav("Content");
    await userEvent.click(await screen.findByRole("link", { name: "New content" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Script" }));
    await screen.findByRole("option", { name: "Northwind Dental (Demo)" });
    await userEvent.selectOptions(screen.getByLabelText("Client"), DEMO_TENANT_IDS.northwind);
    await userEvent.type(screen.getByLabelText("Title"), "Braces script");
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByText(/Write the text before sending/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Script" }), "First take");
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByRole("heading", { name: "Braces script" })).toBeInTheDocument();
    expect((await screen.findAllByText("Awaiting approval")).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await choose(/Client owner/);
    // The Overview card lists what needs a decision.
    expect(await screen.findByText("4 waiting for your approval")).toBeInTheDocument();
    await userEvent.click((await screen.findAllByRole("link", { name: /Braces script/ }))[0]);
    await userEvent.click(await screen.findByRole("button", { name: "Send feedback" }));
    expect(await screen.findByText("Describe the changes you need.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Your feedback"), "Make it shorter");
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    expect(await screen.findByText(/PRISIM will send a new version/)).toBeInTheDocument();
    // The client keeps seeing what they sent.
    expect(await screen.findByText("Feedback sent")).toBeInTheDocument();
    expect(screen.getAllByText("Make it shorter").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await choose(/PRISIM staff/);
    await openNav("Content");
    await userEvent.click((await screen.findAllByRole("link", { name: /Braces script/ }))[0]);
    expect((await screen.findAllByText("Make it shorter")).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Revise" }));
    const body = await screen.findByRole("textbox", { name: "Script" });
    expect(body).toHaveValue("First take");
    await userEvent.clear(body);
    await userEvent.type(body, "Short");
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByRole("button", { name: "Recall" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await choose(/Client owner/);
    await openNav("Approvals");
    await userEvent.click((await screen.findAllByRole("link", { name: /Braces script/ }))[0]);
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Approve" }));
    expect(await screen.findByText(/^Review next/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();

    // Both Overviews keep every version of it, with the feedback and what changed.
    const checkHistory = async () => {
      await userEvent.click(await screen.findByRole("button", { name: /Braces script.*2 versions/ }));
      expect(screen.getByText("Make it shorter")).toBeInTheDocument();
      expect(screen.getByText("Changed:").parentElement).toHaveTextContent("Changed: script");
      expect(screen.getByText("Short")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: /^Version 1/ }));
      expect(await screen.findByText("First take")).toBeInTheDocument();
    };
    await userEvent.click(screen.getAllByRole("link", { name: "Overview" })[0]);
    await checkHistory();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await choose(/PRISIM staff/);
    await checkHistory();
  }, 60_000);

  const shownFiles = () => [...document.querySelectorAll("main video, main img")]
    .map((media) => media.getAttribute("src") ?? "").filter((src) => src.startsWith("blob:")).map((src) => src.slice(5));
  const video = (name: string) => new File(["x"], name, { type: "video/mp4" });
  const image = (name: string) => new File(["x"], name, { type: "image/png" });
  it.each([
    { type: "Reel", field: "Video", first: [video("old.mp4")], replace: "Video", update: video("new.mp4"), after: ["new.mp4"], changed: "media" },
    { type: "Post", field: "Image or video", first: [image("old.png")], replace: "Image or video", update: image("new.png"), after: ["new.png"], changed: "media" },
    { type: "Carousel", field: "Slides", first: [image("a.png"), image("b.png"), image("c.png")], replace: "Replace slide 2", update: image("b2.png"), after: ["a.png", "b2.png", "c.png"], changed: "slides" },
  ])("replaces the file of a $type the client wants changed", async ({ type, field, first, replace, update, after, changed }) => {
    render(<DemoRoot />);
    await choose(/PRISIM staff/);
    await openNav("Content");
    await userEvent.click(await screen.findByRole("link", { name: "New content" }));
    await userEvent.click(await screen.findByRole("radio", { name: type }));
    await screen.findByRole("option", { name: "Northwind Dental (Demo)" });
    await userEvent.selectOptions(screen.getByLabelText("Client"), DEMO_TENANT_IDS.northwind);
    await userEvent.type(screen.getByLabelText("Title"), "File swap");
    await userEvent.upload(screen.getByLabelText(field), first);
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    await screen.findByRole("button", { name: "Recall" });
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await choose(/Client owner/);
    await openNav("Approvals");
    await userEvent.click(await screen.findByRole("link", { name: /File swap/ }));
    await userEvent.type(await screen.findByLabelText("Your feedback"), "Please update the file");
    await waitFor(() => expect(shownFiles()).toEqual(first.map((file) => file.name)));
    await userEvent.click(screen.getByRole("button", { name: "Send feedback" }));
    await screen.findByText("Feedback sent");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await choose(/PRISIM staff/);
    await openNav("Content");
    await userEvent.click(await screen.findByRole("link", { name: /File swap/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Revise" }));
    await userEvent.upload(await screen.findByLabelText(replace), update);
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    await screen.findByRole("button", { name: "Recall" });
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    // The client gets the new file; version 1 keeps the old one.
    await choose(/Client owner/);
    await openNav("Approvals");
    await userEvent.click(await screen.findByRole("link", { name: /File swap/ }));
    await screen.findByRole("button", { name: "Approve" });
    await waitFor(() => expect(shownFiles()).toEqual(after));
    expect(screen.getByText("Changed:").parentElement).toHaveTextContent(`Changed: ${changed}`);
    await userEvent.click(screen.getByRole("button", { name: /^Version 1/ }));
    await waitFor(() => expect(shownFiles()).toEqual(first.map((file) => file.name)));
  }, 60_000);

  it("does not send a reel with both an old link and a new video", async () => {
    render(<DemoRoot />);
    await choose(/PRISIM staff/);
    await openNav("Content");
    await userEvent.click(await screen.findByRole("link", { name: "New content" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Reel" }));
    await screen.findByRole("option", { name: "Northwind Dental (Demo)" });
    await userEvent.selectOptions(screen.getByLabelText("Client"), DEMO_TENANT_IDS.northwind);
    await userEvent.type(screen.getByLabelText("Title"), "Linked reel");
    const link = screen.getByLabelText("Or a link to the video");
    await userEvent.type(link, "https://x.example/reel");
    await userEvent.upload(screen.getByLabelText("Video"), video("new.mp4"));
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByText(/not both/)).toBeInTheDocument();
    await userEvent.clear(link);
    await userEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByRole("button", { name: "Recall" })).toBeInTheDocument();
  }, 30_000);

  it("lets viewers look but not decide", async () => {
    render(<DemoRoot />);
    await choose(/Client viewer/);
    await openNav("Approvals");
    await userEvent.click(await screen.findByRole("link", { name: /Clinic tour reel/ }));
    expect(await screen.findByText(/Your workspace owner approves it/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  }, 20_000);
});
