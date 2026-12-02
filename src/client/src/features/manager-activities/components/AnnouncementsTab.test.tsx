import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { AnnouncementsTab } from "@/features/manager-activities/components/AnnouncementsTab";
import { setToken } from "@/libs/token-store";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

function tab(activityId = "ACT-1", canPublish = true, as = "manager1@example.invalid") {
  signInAs(as);
  return renderWithProviders(<AnnouncementsTab activityId={activityId} canPublish={canPublish} />, { route: `/manager/activities/${activityId}` });
}
/** The message is a rich-text editor (D-046): click into it and type. */
async function typeMessage(text: string) {
  const area = await screen.findByRole("textbox", { name: "Message" });
  await userEvent.click(area);
  await userEvent.type(area, text);
}
const notices = () => ensureManager(readDb()).notices.filter((n) => n.type === "activity_announcement");

// The editor is loaded on demand. Load its module once first, so that no test spends its waiting time on the cold import of Tiptap.
beforeAll(async () => {
  await import("@/components/ui/RichTextEditorImpl");
}, 180_000);

describe("AnnouncementsTab (UC-19)", () => {
  it("empty: no announcements yet, with the form ready; no axe violations", async () => {
    const { container } = tab();
    expect(await screen.findByText("No announcements yet")).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "New announcement" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("publishes an announcement, lists it first, says how many people were notified, and clears the form", async () => {
    tab();
    await screen.findByText("No announcements yet");
    await userEvent.type(screen.getByLabelText(/^Title/), "Room changed");
    await typeMessage("We moved to Hall B.");
    await userEvent.click(screen.getByRole("button", { name: "Publish announcement" }));
    expect(await screen.findByText("Published. 4 people were notified.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Room changed" })).toBeInTheDocument();
    expect(screen.getByText("We moved to Hall B.")).toBeInTheDocument();
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("");
    expect(notices()).toHaveLength(4);
  });

  it("blank text is stopped on screen, the typed text is kept, and nothing is published or sent", async () => {
    tab();
    await screen.findByText("No announcements yet");
    await typeMessage("Only a message");
    await userEvent.click(screen.getByRole("button", { name: "Publish announcement" }));
    expect(await screen.findByText("Enter a title")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveTextContent("Only a message");
    expect(ensureManager(readDb()).announcements).toHaveLength(0);
  });

  it("a notice failure keeps the announcement and offers a retry that never notifies twice (A6)", async () => {
    updateDb((db) => {
      (ensureManager(db) as { failNotices?: boolean }).failNotices = true;
    });
    tab();
    await screen.findByText("No announcements yet");
    await userEvent.type(screen.getByLabelText(/^Title/), "Important");
    await typeMessage("Please read");
    await userEvent.click(screen.getByRole("button", { name: "Publish announcement" }));
    expect(await screen.findByText(/The notices to participants could not be created yet/)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Important" })).toBeInTheDocument();
    expect(notices()).toHaveLength(0);
    updateDb((db) => {
      (ensureManager(db) as { failNotices?: boolean }).failNotices = false;
    });
    await userEvent.click(screen.getByRole("button", { name: "Retry the notices" }));
    expect(await screen.findByText("Notices created for 4 people.")).toBeInTheDocument();
    expect(notices()).toHaveLength(4);
    expect(ensureManager(readDb()).announcements).toHaveLength(1);
  });

  it("a read-only manager sees the list and the reason there is no form", async () => {
    tab("ACT-1", false);
    expect(await screen.findByText(/can be published by the managers of a published or ongoing activity/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "New announcement" })).not.toBeInTheDocument();
  });

  it("error: a failed load shows the error with retry", async () => {
    setMockFailures(["listAnnouncements"]);
    tab();
    expect(await screen.findByText("The announcements could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No announcements yet")).toBeInTheDocument();
  });

  it("error: a failed publish keeps the text and shows the message", async () => {
    tab();
    await screen.findByText("No announcements yet");
    setMockFailures(["publishAnnouncement"]);
    await userEvent.type(screen.getByLabelText(/^Title/), "T");
    await typeMessage("M");
    await userEvent.click(screen.getByRole("button", { name: "Publish announcement" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("T");
    expect(screen.getByRole("button", { name: "Publish announcement" })).toBeEnabled();
  });

  it("403: a student sees the forbidden state", async () => {
    tab("ACT-1", true, "student1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("manager1@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<AnnouncementsTab activityId="ACT-1" canPublish />, { route: "/manager/activities/ACT-1" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});

describe("Announcements on the activity page", () => {
  it("the Announcements tab opens from the activity page, and only a published or ongoing activity offers the form", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-1" />, { route: "/manager/activities/ACT-1" });
    await screen.findByDisplayValue("Open Day");
    await userEvent.click(screen.getByRole("tab", { name: "Announcements" }));
    expect(await screen.findByRole("form", { name: "New announcement" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Details" }));
    expect(screen.getByDisplayValue("Open Day")).toBeVisible();
  });

  it("a draft has the tab but no form", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-DRAFT" />, { route: "/manager/activities/ACT-DRAFT" });
    await screen.findByDisplayValue("Draft workshop");
    await userEvent.click(screen.getByRole("tab", { name: "Announcements" }));
    expect(await screen.findByText(/can be published by the managers of a published or ongoing activity/)).toBeInTheDocument();
  });
});
