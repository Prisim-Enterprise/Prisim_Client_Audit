import { cleanup, configure, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contentProblem } from "../features/content/model";
import { createDemoApi } from "./demo-api";
import { DemoRoot } from "./DemoRoot";
import { DEMO_TENANT_IDS, DEMO_USERS } from "./fixtures";

configure({ asyncUtilTimeout: 5000 });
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
    await userEvent.click(await screen.findByRole("link", { name: /Braces script/ }));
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
    await userEvent.click(await screen.findByRole("link", { name: /Braces script/ }));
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
    await userEvent.click(await screen.findByRole("link", { name: /Braces script/ }));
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

  it("lets viewers look but not decide", async () => {
    render(<DemoRoot />);
    await choose(/Client viewer/);
    await openNav("Approvals");
    await userEvent.click(await screen.findByRole("link", { name: /Clinic tour reel/ }));
    expect(await screen.findByText(/Your workspace owner approves it/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  }, 20_000);
});
