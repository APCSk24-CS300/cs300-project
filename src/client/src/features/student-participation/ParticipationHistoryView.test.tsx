import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { http } from "msw";
import { afterEach, expect, it } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb, updateDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { ParticipationHistoryView } from "./ParticipationHistoryView";
import { refreshTestLocale } from "../../../tests/intl";
import { LOCALE_COOKIE, type Locale } from "@/i18n/config";

function asStudent(id = "user-001") {
  const user = readDb().users.find(item => item.id === id)!;
  const token = issueToken(user).token;
  setTokenProvider(() => token);
}

afterEach(() => setTokenProvider(null));

function setLanguage(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/`;
  act(() => refreshTestLocale());
}

it("shows four outcomes, separates Corrected and Missing Record, and filters owned history", async () => {
  asStudent();
  setLanguage("en");
  render(<ParticipationHistoryView />);
  expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  const table = await screen.findByRole("table", { name: "Participation History" });
  for (const label of ["Pending Verification", "Overdue", "Verified", "Not Eligible", "Corrected", "Missing Record"]) {
    expect(within(table).getByText(label)).toBeVisible();
  }
  const official = within(table).getByRole("row", { name: /Community service day/ });
  expect(within(official).getByText(/Official version 1/)).toBeVisible();
  expect(within(official).getByText(/Changes are pending reconfirmation/)).toBeVisible();
  expect(screen.queryByText("Private second-student activity")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "View details: Mentoring programme" }));
  const detail = screen.getByRole("dialog", { name: "Participation details" });
  expect(await within(detail).findByText(/recorded as successful/)).toBeVisible();
  expect(within(detail).queryByText("Verified")).toBeNull();
  fireEvent.click(within(detail).getByRole("button", { name: "Close" }));
  fireEvent.change(screen.getByLabelText("Semester"), { target: { value: "20262" } });
  expect(await screen.findByText("Open participation week")).toBeVisible();
  expect(screen.queryByText("Mentoring programme")).toBeNull();
  fireEvent.change(screen.getByLabelText("Activity ID"), { target: { value: "UNKNOWN" } });
  fireEvent.click(screen.getByRole("button", { name: "Filter by activity" }));
  expect(await screen.findByText("No matching participation records")).toBeVisible();
});

it("uses Vietnamese detail and explains a concealed detail failure", async () => {
  updateDb(db => { db.users.find(user => user.id === "user-004")!.status = "active"; });
  asStudent("user-004");
  setLanguage("vi");
  server.use(http.get("http://localhost:8080/api/v1/participation/me/201", () => Response.json(
    { success: false, code: "NOT_FOUND", message: "Not found" }, { status: 404 })));
  render(<ParticipationHistoryView />);
  expect(await screen.findByText("Private second-student activity")).toBeVisible();
  expect(screen.queryByText("Mentoring programme")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết: Private second-student activity" }));
  expect(await screen.findByText("Không thể truy cập hồ sơ này")).toBeVisible();
});

it("retries a failed list request and displays an empty history", async () => {
  asStudent();
  server.use(http.get("http://localhost:8080/api/v1/participation/me", () => Response.json(
    { success: false, code: "SERVICE_UNAVAILABLE", message: "Unavailable" }, { status: 503 }), { once: true }));
  setLanguage("en");
  render(<ParticipationHistoryView />);
  expect(await screen.findByText("Unable to load the data")).toBeVisible();
  server.use(http.get("http://localhost:8080/api/v1/participation/me", () => Response.json({
    success: true, data: { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } },
  })));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No participation history yet")).toBeVisible();
});

it("follows the global locale while preserving the filter draft", async () => {
  asStudent();
  setLanguage("en");
  render(<ParticipationHistoryView />);
  await screen.findByRole("table", { name: "Participation History" });
  fireEvent.change(screen.getByLabelText("Activity ID"), { target: { value: "ACT-DRAFT" } });

  setLanguage("vi");
  expect(screen.getByRole("heading", { name: "Lịch sử tham gia" })).toBeVisible();
  expect(screen.getByRole("table", { name: "Lịch sử tham gia" })).toBeVisible();
  expect(screen.getByLabelText("Mã hoạt động")).toHaveValue("ACT-DRAFT");
  expect(screen.getByRole("button", { name: "Lọc theo hoạt động" })).toBeEnabled();

  setLanguage("en");
  expect(screen.getByRole("heading", { name: "Participation History" })).toBeVisible();
  expect(screen.getByLabelText("Activity ID")).toHaveValue("ACT-DRAFT");
});
