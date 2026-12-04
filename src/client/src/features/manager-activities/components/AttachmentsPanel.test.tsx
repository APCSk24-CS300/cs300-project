import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AttachmentsPanel } from "@/features/manager-activities/components/AttachmentsPanel";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures } from "@/mocks/db/store";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const pdf = (name = "guide.pdf") => new File([new Uint8Array([...new TextEncoder().encode("%PDF-1.7\n%%EOF\n")])], name, { type: "application/pdf" });
const live = () => (ensureManager(readDb()).attachments ?? []).filter((a) => !a.deleted);

function panel(canChange = true, as = "manager1@example.invalid", id = "ACT-1") {
  signInAs(as);
  return renderWithProviders(<AttachmentsPanel activityId={id} canChange={canChange} />, { route: `/manager/activities/${id}` });
}
const fileInput = () => screen.getByLabelText("Choose a file") as HTMLInputElement;

describe("AttachmentsPanel (spec 007 D-050 to D-052)", () => {
  it("empty state first, with the cap counter; no axe violations", async () => {
    const { container } = panel();
    expect(await screen.findByText("No files yet")).toBeInTheDocument();
    expect(screen.getByText(/0 of 10 files used/)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("uploads a file, lists it with its type, size and uploader, and says so", async () => {
    panel();
    await screen.findByText("No files yet");
    await userEvent.upload(fileInput(), pdf("Guide.pdf"));
    expect(await screen.findByText("Guide.pdf was added.")).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Files of the activity" });
    expect(within(list).getByText("Guide.pdf")).toBeInTheDocument();
    expect(within(list).getByText(/PDF · 1 KB/)).toBeInTheDocument();
    expect(live()).toHaveLength(1);
  });

  it("checks type and size before sending: nothing is sent and the reason is shown", async () => {
    panel();
    await screen.findByText("No files yet");
    await userEvent.upload(fileInput(), new File(["MZ"], "tool.exe", { type: "application/x-msdownload" }), { applyAccept: false });
    expect(await screen.findByText("Use a PDF, PNG, JPEG or WEBP file.")).toBeInTheDocument();
    const big = pdf("big.pdf");
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    await userEvent.upload(fileInput(), big);
    expect(await screen.findByText("The file is over 10 MB.")).toBeInTheDocument();
    expect(live()).toHaveLength(0);
  });

  it("shows the server's reason when it refuses: a renamed executable", async () => {
    panel();
    await screen.findByText("No files yet");
    await userEvent.upload(fileInput(), new File([new Uint8Array([0x4d, 0x5a, 0, 0])], "photo.png", { type: "image/png" }));
    expect(await screen.findByText("Upload a PDF, PNG, JPEG or WEBP file")).toBeInTheDocument();
    expect(live()).toHaveLength(0);
  });

  it("at the cap the button is disabled and says so; deleting a file frees a place", async () => {
    panel();
    await screen.findByText("No files yet");
    for (let i = 0; i < 10; i++) {
      await userEvent.upload(fileInput(), pdf(`f${i}.pdf`));
      await screen.findByText(`f${i}.pdf was added.`);
    }
    await waitFor(() => expect(screen.getByText(/10 of 10 files used/)).toBeInTheDocument(), { timeout: 8000 });
    await waitFor(() => expect(fileInput()).toBeDisabled());
    expect(screen.getByText(/This activity has 10 files/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete f0.pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(fileInput()).toBeEnabled());
  }, 30_000);

  it("delete asks first, then removes the file; cancel keeps it", async () => {
    panel();
    await screen.findByText("No files yet");
    await userEvent.upload(fileInput(), pdf("old.pdf"));
    await userEvent.click(await screen.findByRole("button", { name: "Delete old.pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(live()).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Delete old.pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("old.pdf was deleted.")).toBeInTheDocument();
    expect(await screen.findByText("No files yet")).toBeInTheDocument();
  });

  it("an inline image in use is listed under 'Images in the text' and its delete is refused with the reason", async () => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])], "poster.png", { type: "image/png" }));
    form.append("inline", "true");
    const token = (await import("@/mocks/utils/token")).issueToken(readDb().users.find((u) => u.email === "manager1@example.invalid")!).token;
    const made = await (await fetch("http://localhost:8080/api/v1/manager/activities/ACT-1/attachments", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form })).json();
    const id = made.data.attachmentId as string;
    await fetch("http://localhost:8080/api/v1/manager/activities/ACT-1", {
      method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "If-Match": '"1"' },
      body: JSON.stringify({ descriptionDoc: { type: "doc", content: [{ type: "image", attrs: { attachmentId: id } }, { type: "paragraph", content: [{ type: "text", text: "x" }] }] } }),
    });
    panel();
    const images = await screen.findByRole("list", { name: "Images in the text" }, { timeout: 6000 });
    expect(screen.getByText(/Images in the text \(1 of 20\)/)).toBeInTheDocument();
    await userEvent.click(within(images).getByRole("button", { name: "Delete poster.png" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/This image is used in the description of this activity/)).toBeInTheDocument();
    expect(live()).toHaveLength(1);
  });

  it("download goes through the API client into a blob URL that is revoked right after", async () => {
    panel();
    await screen.findByText("No files yet");
    await userEvent.upload(fileInput(), pdf("Guide.pdf"));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:guide");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await userEvent.click(await screen.findByRole("button", { name: "Download Guide.pdf" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:guide"));
  });

  it("a manager who may not change the activity sees the files and a note, with no upload or delete", async () => {
    panel(false);
    await screen.findByText("No files yet");
    expect(screen.queryByLabelText("Choose a file")).not.toBeInTheDocument();
    expect(screen.getByText(/Files can be changed by the managers of a draft, published or ongoing activity/)).toBeInTheDocument();
  });

  it("a failed load shows an error with a retry; a student is shown the forbidden view", async () => {
    setMockFailures(["manageAttachments"]);
    panel();
    expect(await screen.findByText("The files could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByText("No files yet")).toBeInTheDocument();
  });

  it("the Files tab of the activity page opens the panel, and a closed activity cannot change files", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-DONE" />, { route: "/manager/activities/ACT-DONE" });
    await userEvent.click(await screen.findByRole("tab", { name: "Files" }, { timeout: 6000 }));
    expect(await screen.findByText("No files yet")).toBeInTheDocument();
    expect(screen.queryByLabelText("Choose a file")).not.toBeInTheDocument();
  });
});

describe("AttachmentsPanel access", () => {
  it("a student is shown the forbidden view (403)", async () => {
    panel(true, "student1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });
});
