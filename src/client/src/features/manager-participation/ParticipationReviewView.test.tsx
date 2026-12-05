import { fireEvent, render, screen, within } from "@testing-library/react";
import { delay, http } from "msw";
import { afterEach, expect, it, vi } from "vitest";
import { server } from "@/mocks/node";
import { setTokenProvider } from "@/libs/api-client";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { AttendanceResultView } from "./AttendanceResultView";
import { ParticipationReviewView } from "./ParticipationReviewView";

const mode = vi.hoisted(() => ({ mock: false }));
vi.mock("@/mocks/MockProvider", () => ({ useIsMockMode: () => mode.mock }));

function asManager() {
  const token = issueToken(readDb().users.find(user => user.id === "user-002")!).token;
  setTokenProvider(() => token);
}

afterEach(() => {
  mode.mock = false;
  setTokenProvider(null);
});

it("renders overdue and scoring blocker in both languages without an award command", async () => {
  updateDb(db => {
    const manager = ensureManager(db);
    manager.links.push("user-002|ACT-DONE");
    manager.activities.find(activity => activity.activityId === "ACT-DONE")!.minAttendedSessions = 1;
  });
  asManager();
  const { rerender } = render(<ParticipationReviewView activityId="ACT-DONE" locale="vi" />);
  expect(await screen.findByText("Chưa có cấu hình tính điểm được phê duyệt.")).toBeVisible();
  expect(screen.getByText("Không có sinh viên đủ điều kiện đang chờ xác minh")).toBeVisible();
  rerender(<ParticipationReviewView activityId="ACT-DONE" locale="en" />);
  expect(screen.getByText("Approved scoring configuration is unavailable.")).toBeVisible();
  expect(screen.queryByRole("button", { name: /verify|award/i })).toBeNull();
});

it("keeps verification controls unavailable outside mock mode even with a clear review", async () => {
  asManager();
  render(<ParticipationReviewView activityId="UC21-DEMO-PENDING" locale="en" />);
  expect(await screen.findByText("Pending Verification")).toBeVisible();
  expect(screen.queryByRole("button", { name: /verify/i })).toBeNull();
});

it("confirms once, refreshes outstanding students and opens a bilingual receipt", async () => {
  asManager();
  mode.mock = true;
  let submissions = 0;
  server.use(http.post("http://localhost:8080/api/v1/manager/activities/:id/participation-review/verify", async () => {
    submissions++;
    await delay(25);
  }));
  const { rerender } = render(<AttendanceResultView language="en" />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Activity" }), { target: { value: "UC21-DEMO-PENDING" } });
  fireEvent.click(await screen.findByRole("button", { name: "Verify participation" }));
  const dialog = screen.getByRole("dialog", { name: "Confirm participation verification" });
  expect(within(dialog).getByText(/all 3/)).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(submissions).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Verify participation" }));
  const confirm = within(dialog).getByRole("button", { name: "Confirm verification" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(await screen.findByText("No eligible students are awaiting verification")).toBeVisible();
  expect(submissions).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "View verification receipt" }));
  const receipt = screen.getByRole("dialog", { name: "Verification receipt" });
  for (const label of ["Awarded", "Already Credited", "Requalified"]) {
    expect(await within(receipt).findByRole("cell", { name: label })).toBeVisible();
  }
  rerender(<AttendanceResultView language="vi" />);
  expect(await within(receipt).findByRole("cell", { name: "Đã cấp điểm" })).toBeVisible();
});

it("offers supplemental verification for overdue work and keeps blockers visible in mock mode", async () => {
  asManager();
  mode.mock = true;
  const { unmount } = render(<ParticipationReviewView activityId="UC21-DEMO-OVERDUE" locale="en" />);
  expect(await screen.findByText("Overdue")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Verify outstanding participation" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm verification" }));
  fireEvent.click(await screen.findByRole("button", { name: "View verification receipt" }));
  expect(await screen.findByText("Verified after the original deadline.")).toBeVisible();
  unmount();
  render(<ParticipationReviewView activityId="UC21-DEMO-BLOCKED" locale="vi" />);
  expect(await screen.findByText("Chưa có cấu hình tính điểm được phê duyệt.")).toBeVisible();
  expect(screen.queryByRole("button", { name: /xác minh/i })).toBeNull();
});

it("shows a retryable localized error", async () => {
  server.use(http.get("http://localhost:8080/api/v1/manager/activities/:id/participation-review", () =>
    Response.json({ success: false, code: "SERVICE_UNAVAILABLE" }, { status: 503 })));
  render(<ParticipationReviewView activityId="ACT-DONE" locale="en" />);
  expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
});
