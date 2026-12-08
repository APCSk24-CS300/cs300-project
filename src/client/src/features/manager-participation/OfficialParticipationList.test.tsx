import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { resetAttendanceListMock, setAttendanceVersionMock, verificationNoticeMock } from "@/mocks/handlers/function7-attendance-lists";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { attendanceApi, type OfficialParticipationVersion } from "./attendance-api";
import { OfficialParticipationList } from "./OfficialParticipationList";
import { assertMatchesContract } from "../../../tests/contract";

const activityId = "UC21-B2-OUTREACH";
const endpoint = `http://localhost:8080/api/v1/manager/attendance-result/activities/${activityId}/versions`;
const dialog = () => within(screen.getByRole("dialog"));
const choose = (version: number) => fireEvent.change(dialog().getByRole("combobox", { name: "Version history" }), { target: { value: String(version) } });

function snapshot(version: number, names: string[]): Omit<OfficialParticipationVersion, "pagination"> {
  return {
    activityId, title: "Confirmed outreach", completedAt: "2026-11-01T08:00:00Z", initialDeadlineAt: "2026-11-06T08:00:00Z",
    scoringSemesterId: "1", minimumAttendedSessions: 1, sessions: [],
    summary: { version, confirmedAt: "2026-11-02T08:00:00Z", confirmedByName: `Manager ${version}`,
      confirmedByUserId: "user-002", participantCount: names.length, initialLate: version === 1 ? false : null },
    items: names.map((studentName, index) => ({ student: { studentName, registrationId: String(index + 1),
      studentNumber: String(index + 1).padStart(8, "0") }, attendedCount: 1, attendedSessionIds: ["810"] })),
  };
}

beforeEach(() => {
  resetAttendanceListMock();
  setTokenProvider(() => issueToken(readDb().users.find(user => user.id === "user-002")!).token);
});
afterEach(() => { setTokenProvider(null); vi.restoreAllMocks(); });

it("opens the latest snapshot and pages version history and participants independently", async () => {
  const versions = Array.from({ length: 12 }, (_, index) => snapshot(index + 1,
    index === 11 ? Array.from({ length: 12 }, (_, row) => `Confirmed student ${row + 1}`) : [`Historical student ${index + 1}`]));
  setAttendanceVersionMock(activityId, versions);
  render(<OfficialParticipationList activityId={activityId} locale="en" hasOfficialVersion />);
  const user = userEvent.setup();
  const opener = screen.getByRole("button", { name: "View Participation List" });
  await user.click(opener);
  expect(await dialog().findByRole("heading", { name: "Confirmed outreach · Version 12" })).toBeVisible();
  expect(dialog().getByText("Manager 12")).toBeVisible();
  expect(screen.getByText("Manager 12").closest("section")?.querySelector("time")).toHaveAttribute("datetime", "2026-11-02T08:00:00Z");
  expect(dialog().getByRole("table")).toHaveTextContent("00000001");
  expect(dialog().getByText(/filters only the students on this page/i)).toBeVisible();
  await user.type(dialog().getByLabelText("Filter this page"), "00000012");
  expect(dialog().getByText("No matching students on this page.")).toBeVisible();
  expect(dialog().getByText("12", { selector: "dd" })).toBeVisible();
  await user.click(within(dialog().getByRole("group", { name: "Confirmed participants" })).getByRole("button", { name: "Next" }));
  expect(await dialog().findByText("Confirmed student 12")).toBeVisible();
  await user.click(within(dialog().getByRole("group", { name: "Version history" })).getByRole("button", { name: "Next" }));
  await dialog().findByRole("option", { name: "Version 1" });
  choose(1);
  expect(await dialog().findByText("Historical student 1")).toBeVisible();
  expect(dialog().getByText("Historical version")).toBeVisible();
  expect(dialog().getByText("Manager 1")).toBeVisible();
  expect(dialog().getByLabelText("Filter this page")).toHaveValue("");
  setAttendanceVersionMock(activityId, [...versions, snapshot(13, ["Newly confirmed"])]);
  await user.click(dialog().getByRole("button", { name: "Refresh versions" }));
  expect(await dialog().findByText("Historical student 1")).toBeVisible();
  expect(dialog().queryByText("Newly confirmed")).toBeNull();
  await user.click(dialog().getByRole("button", { name: "Return to latest" }));
  expect(await dialog().findByText("Newly confirmed")).toBeVisible();
  expect(dialog().getByRole("heading", { name: "Confirmed outreach · Version 13" })).toBeVisible();
  expect(dialog().getByRole("table")).toBeVisible();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(opener).toHaveFocus();
});

it("distinguishes a missing list and a confirmed empty list in Vietnamese", async () => {
  const view = render(<OfficialParticipationList activityId={activityId} locale="vi" hasOfficialVersion={false} />);
  expect(screen.getByText("Chưa có danh sách tham gia được xác nhận.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Xem danh sách tham gia" })).toBeNull();
  setAttendanceVersionMock(activityId, [snapshot(1, [])]);
  view.rerender(<OfficialParticipationList activityId={activityId} locale="vi" hasOfficialVersion />);
  fireEvent.click(screen.getByRole("button", { name: "Xem danh sách tham gia" }));
  expect(await dialog().findByText("Phiên bản đã xác nhận này không có người tham gia.")).toBeVisible();
  expect(dialog().getByText("0", { selector: "dd" })).toBeVisible();
  expect(dialog().queryByText("Chưa có danh sách tham gia được xác nhận.")).toBeNull();
  expect(dialog().getByRole("button", { name: "Xuất phiên bản xác nhận mới nhất (PDF)" })).toBeEnabled();
  expect(dialog().queryByRole("button", { name: /xóa|chỉnh sửa/i })).toBeNull();
});

it("exports only the latest version while the historical selection and filter stay in place", async () => {
  const latest = snapshot(2, Array.from({ length: 13 }, (_, i) => `Latest student ${i + 1}`));
  setAttendanceVersionMock(activityId, [latest, snapshot(1, ["Historical student"])]);
  let filename: string | undefined;
  const save = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { filename = this.download; });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:participation-test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const actions: string[] = [];
  server.use(http.get(endpoint.replace(/versions$/, "export"), async ({ request }) => {
    actions.push(new URL(request.url).search);
    await delay(70);
  }));
  render(<OfficialParticipationList activityId={activityId} locale="en" hasOfficialVersion />);
  fireEvent.click(screen.getByRole("button", { name: "View Participation List" }));
  await dialog().findByText("Latest student 1");
  choose(1);
  await dialog().findByText("Historical student");
  fireEvent.change(dialog().getByLabelText("Filter this page"), { target: { value: "missing" } });
  fireEvent.click(dialog().getByRole("button", { name: "Export latest confirmed version (PDF)" }));
  expect(dialog().getByRole("button", { name: "Preparing PDF…" })).toBeDisabled();
  expect(await dialog().findByText("PDF download started.")).toBeVisible();
  expect(save).toHaveBeenCalledOnce();
  expect(filename).toBe(`participation-list-${activityId}-v2.pdf`);
  expect(actions).toEqual(["?language=en"]);
  expect(dialog().getByRole("combobox", { name: "Version history" })).toHaveValue("1");
  expect(dialog().getByLabelText("Filter this page")).toHaveValue("missing");
});

it("reports export failure, supports retry, and explains lost authorization or a missing version", async () => {
  setAttendanceVersionMock(activityId, [snapshot(1, [])]);
  const errors = [503, 403, 409, 401];
  server.use(http.get(endpoint.replace(/versions$/, "export"), () => {
    const status = errors.shift()!;
    const code = { 503: "EXPORT_FAILED", 403: "FORBIDDEN", 409: "INVALID_STATE", 401: "UNAUTHENTICATED" }[status];
    return Response.json({ success: false, code, message: code }, { status });
  }));
  render(<OfficialParticipationList activityId={activityId} locale="en" hasOfficialVersion />);
  fireEvent.click(screen.getByRole("button", { name: "View Participation List" }));
  const exportButton = () => dialog().getByRole("button", { name: "Export latest confirmed version (PDF)" });
  fireEvent.click(await dialog().findByRole("button", { name: "Export latest confirmed version (PDF)" }));
  expect(await dialog().findByText("The PDF could not be downloaded.")).toBeVisible();
  fireEvent.click(dialog().getByRole("button", { name: "Retry" }));
  expect(await dialog().findByText("You do not have access to these official participation results.")).toBeVisible();
  fireEvent.click(exportButton());
  expect(await dialog().findByText("No confirmed Participation List yet.")).toBeVisible();
  fireEvent.click(exportButton());
  expect(await dialog().findByRole("alert")).toHaveTextContent(/sign in/i);
});

it("recovers history failures, ignores a slow previous selection, and handles unavailable and forbidden reads", async () => {
  const data = [snapshot(3, ["Newest student"]), snapshot(2, ["Previous student"]), snapshot(1, ["Older student"])];
  setAttendanceVersionMock(activityId, data);
  let first = true;
  let deny = false;
  let previousFinished = false;
  server.use(
    http.get(endpoint, () => {
      if (deny) return Response.json({ success: false, code: "FORBIDDEN" }, { status: 403 });
      if (first) {
        first = false;
        return Response.json({ success: false, code: "SERVICE_UNAVAILABLE" }, { status: 503 });
      }
    }),
    http.get(`${endpoint}/2`, async () => {
      await delay(140);
      previousFinished = true;
      return Response.json({ success: true, data: { ...data[1], pagination: { page: 1, limit: 10, totalItems: 1, totalPages: 1 } } });
    }),
    http.get(`${endpoint}/1`, () => Response.json({ success: false, code: "NOT_FOUND" }, { status: 404 })),
  );
  render(<OfficialParticipationList activityId={activityId} locale="en" hasOfficialVersion />);
  fireEvent.click(screen.getByRole("button", { name: "View Participation List" }));
  fireEvent.click(await dialog().findByRole("button", { name: "Retry" }));
  expect(await dialog().findByText("Newest student")).toBeVisible();
  choose(2);
  expect(dialog().queryByText("Newest student")).toBeNull();
  choose(1);
  expect(await dialog().findByText("This official version is unavailable or outside your access.")).toBeVisible();
  await waitFor(() => expect(previousFinished).toBe(true));
  expect(dialog().queryByText("Previous student")).toBeNull();
  choose(2);
  expect(await dialog().findByText("Previous student")).toBeVisible();
  deny = true;
  fireEvent.click(dialog().getByRole("button", { name: "Refresh versions" }));
  await waitFor(() => expect(dialog().queryByText("Previous student")).toBeNull());
  expect(dialog().queryByRole("table")).toBeNull();
});

it("keeps snapshots read-only through a saved-list deletion and obscures unauthorized mock versions", async () => {
  const id = "UC21-B3-VERIFIED";
  const stored = await attendanceApi.version(id, 1, 1);
  const draft = await attendanceApi.create(id, "850", { operation: "create", registrationIds: ["32"] });
  await attendanceApi.confirm(draft, { confirmed: true });
  const beforeDelete = await attendanceApi.session(id, "850", "attendees");
  await attendanceApi.deleteList(id, "850", beforeDelete.etag, { confirmed: true, reason: "Fixture deletion" });
  expect((await attendanceApi.activity(id)).activity).toMatchObject({ latestVersion: 2, resultState: "pending_reconfirmation" });
  expect((await attendanceApi.versions(id, 1)).items.map(row => row.version)).toEqual([2, 1]);
  expect(await attendanceApi.version(id, 1, 1)).toEqual(stored);
  const download = await attendanceApi.exportLatest(id, "en");
  expect(download.headers.get("Content-Disposition")).toBe(`attachment; filename="participation-list-${id}-v2.pdf"`);
  expect(download.headers.get("Content-Language")).toBe("en");
  expect(download.data.type).toBe("application/pdf");
  await expect(attendanceApi.exportLatest(activityId, "vi")).rejects.toMatchObject({ status: 409, code: "INVALID_STATE" });
  await expect(attendanceApi.exportLatest("UC21-B2-OTHER", "vi")).rejects.toMatchObject({ status: 404 });
  setAttendanceVersionMock(activityId, [snapshot(1, [])]);
  const empty = await attendanceApi.exportLatest(activityId, "vi");
  expect(empty.headers.get("Content-Language")).toBe("vi");
  expect(await empty.data.text()).toContain("So nguoi tham gia 0");
  await expect(attendanceApi.versions("UC21-B2-OTHER", 1)).rejects.toMatchObject({ status: 404 });
  await expect(attendanceApi.version("UC21-B2-OTHER", 1, 1)).rejects.toMatchObject({ status: 404 });
  await expect(attendanceApi.version(id, 99, 1)).rejects.toMatchObject({ status: 404 });
  await expect(attendanceApi.confirmParticipation(id, '"review"')).rejects.toMatchObject({ status: 405 });
});

it("evaluates fixture reminders and overdue notices against the original deadline and suppresses them after an empty first version", async () => {
  const activity = (await attendanceApi.activity(activityId)).activity;
  const deadline = Date.parse(activity.initialDeadlineAt!);
  const reminder = deadline - 86_400_000;
  expect(verificationNoticeMock(activityId, new Date(reminder - 1))).toBeNull();
  expect(verificationNoticeMock(activityId, new Date(reminder))).toEqual({ kind: "reminder", recipient: "user-002" });
  expect(verificationNoticeMock(activityId, new Date(deadline))?.kind).toBe("reminder");
  expect(verificationNoticeMock(activityId, new Date(deadline + 1))?.kind).toBe("overdue");
  expect(verificationNoticeMock("UC21-B2-LEGACY", new Date(deadline + 1))).toBeNull();
  setAttendanceVersionMock(activityId, [snapshot(1, [])]);
  expect(verificationNoticeMock(activityId, new Date(reminder))).toBeNull();
  expect(verificationNoticeMock(activityId, new Date(deadline + 1))).toBeNull();
});

it("confirms and reconciles only the dedicated mock activity, with scoped replay and latest-only export", async () => {
  const id = "UC21-E1-CONFIRM";
  const base = `/manager/attendance-result/activities/${id}`;
  const save = async (session: string, registrationIds: string[], operation: "create" | "replace" = "create") => {
    const draft = await attendanceApi.create(id, session, { operation, registrationIds });
    return attendanceApi.confirm(draft, { confirmed: true, acknowledgeDestructive: true, reason: "Fixture roster" });
  };
  const call = async (status: number, etag?: string, actor = "user-002", data: unknown = { confirmed: true }) => {
    const token = issueToken(readDb().users.find(user => user.id === actor)!).token;
    const response = await fetch("http://localhost:8080/api/v1" + base + "/versions", { method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(etag ? { "If-Match": etag } : {}) },
      body: JSON.stringify(data) });
    const body = await response.json();
    expect(response.status).toBe(status);
    assertMatchesContract("POST", base + "/versions", status, body);
    return body;
  };
  const blocked = await attendanceApi.proposal(id, 1);
  expect(blocked.data.canConfirm).toBe(false);
  expect((await call(409, blocked.etag)).code).toBe("ATTENDANCE_EVIDENCE_UNAVAILABLE");
  await save("860", ["61", "62"]);
  await save("861", []);
  const review = await attendanceApi.proposal(id, 1);
  expect(review.data.canConfirm).toBe(true);
  expect((await attendanceApi.proposal(id, 2)).etag).toBe(review.etag);
  await call(403, review.etag, "user-001");
  await call(428);
  await call(422, review.etag, "user-002", { confirmed: false });
  await call(412, blocked.etag);
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(review.data.activity.initialDeadlineAt!) + 1);
  const first = (await call(200, review.etag)).data;
  expect(first).toMatchObject({ previousVersion: null, awardedCredits: 1, retainedIndependentCredits: 1,
    summary: { version: 1, participantCount: 2, initialLate: true } });
  const snapshot = await attendanceApi.version(id, 1, 1);
  const unchanged = (await call(200, (await attendanceApi.proposal(id, 1)).etag)).data;
  expect(unchanged).toMatchObject({ auditId: first.auditId, unchangedParticipants: 2, awardedCredits: 0 });

  await save("860", [], "replace");
  const pending = await attendanceApi.proposal(id, 1);
  expect(pending.etag).not.toBe(review.etag);
  expect(pending.data.activity.resultState).toBe("pending_reconfirmation");
  expect(await attendanceApi.version(id, 1, 1)).toEqual(snapshot);
  const session = await attendanceApi.session(id, "861", "attendees");
  await attendanceApi.deleteList(id, "861", session.etag, { confirmed: true, reason: "Fixture deletion" });
  await call(412, pending.etag);
  const pendingPdf = await attendanceApi.exportLatest(id, "vi");
  expect(pendingPdf.headers.get("Content-Disposition")).toContain("-v1.pdf");
  expect(await pendingPdf.data.text()).toContain("23127061  Student One  So buoi co mat: 1");
  await save("861", []);
  const empty = (await call(200, (await attendanceApi.proposal(id, 1)).etag)).data;
  expect(empty).toMatchObject({ excludedDependentCredits: 1, retainedIndependentCredits: 1,
    summary: { version: 2, participantCount: 0, initialLate: null } });
  expect(await attendanceApi.version(id, 2, 1)).toMatchObject({ items: [] });
  const emptyPdf = await attendanceApi.exportLatest(id, "en");
  expect(emptyPdf.headers.get("Content-Disposition")).toContain("-v2.pdf");
  const emptyText = await emptyPdf.data.text();
  expect(emptyText).toContain("This confirmed version has no participants.");
  expect(emptyText).not.toContain("Student One");

  await save("860", ["61"], "replace");
  expect((await call(200, (await attendanceApi.proposal(id, 1)).etag)).data).toMatchObject({
    reactivatedCredits: 1, awardedCredits: 0, summary: { version: 3, participantCount: 1 },
  });
  expect((await call(200, review.etag)).data).toEqual(first);
  expect((await attendanceApi.versions(id, 1)).items.map(row => row.version)).toEqual([3, 2, 1]);
  expect(await attendanceApi.version(id, 1, 1)).toEqual(snapshot);
});
