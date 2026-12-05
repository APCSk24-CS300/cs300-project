import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { server } from "@/mocks/node";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { AttendanceResultView } from "./AttendanceResultView";

function openAttendance(language?: string) {
  const user = readDb().users.find(user => user.id === "user-002")!;
  const token = issueToken(user).token;
  setTokenProvider(() => token);
  render(<AttendanceResultView language={language} />);
}

async function choose(activityId: string, activity = "Activity", session = "Session") {
  const picker = await screen.findByRole("combobox", { name: activity });
  fireEvent.change(picker, { target: { value: activityId } });
  const sessions = await screen.findByRole("combobox", { name: session });
  fireEvent.change(sessions, { target: { value: `s-${activityId}` } });
}

afterEach(() => { setTokenProvider(null); vi.restoreAllMocks(); });

describe("Attendance & Result (UC-21)", () => {
  it("shows loading, a registered roster with no information, manual review and cancellation in English", async () => {
    openAttendance("en");
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    await choose("ACT-2");
    const row = (await screen.findAllByText("No information"))[0].closest("tr")!;
    fireEvent.change(within(row).getByRole("combobox"), { target: { value: "absent" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview manual attendance" }));
    const preview = await screen.findByRole("region", { name: "Attendance preview" });
    expect(within(preview).getByText("Ready")).toBeVisible();
    fireEvent.click(within(preview).getByRole("button", { name: "Cancel preview" }));
    expect(await screen.findByText("Preview cancelled")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Attendance preview" })).toBeNull();
  });

  it("previews a CSV, guards duplicate confirmation and surfaces material drift", async () => {
    let calls = 0;
    server.use(http.post("http://localhost:8080/api/v1/manager/attendance-previews/:id/confirm", async ({ params }) => {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 40));
      if (calls === 1) return Response.json({ success: false, code: "STALE_PREVIEW" }, { status: 409 });
      return Response.json({ success: true, data: {
        previewId: params.id, confirmedAt: "2026-12-05T03:00:00.000Z", auditRef: params.id,
        resultRows: [{ rowId: "1", outcome: "applied", resultingAttendanceState: "attended" }],
      } });
    }));
    openAttendance("en");
    await choose("ACT-2");
    const row = (await screen.findAllByText("No information"))[0].closest("tr")!;
    const number = /\(([^)]+)\)/.exec(within(row).getByRole("cell", { name: /\(/ }).textContent ?? "")![1];
    const file = new File([`studentNumber,attendanceState\n${number},attended\n`], "roster.csv");
    fireEvent.change(screen.getByLabelText("CSV or XLSX file"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Preview file" }));
    const preview = await screen.findByRole("region", { name: "Attendance preview" });
    fireEvent.click(within(preview).getByRole("checkbox", { name: "Select row 1" }));
    fireEvent.click(within(preview).getByRole("button", { name: "Confirm selected rows" }));
    const dialog = screen.getByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Confirm selected rows" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(await screen.findByText("The activity, registrations, or attendance changed. Create a fresh preview.")).toBeVisible();
    expect(calls).toBe(1);
    fireEvent.click(within(preview).getByRole("button", { name: "Close" }));
    fireEvent.change(screen.getByLabelText("CSV or XLSX file"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Preview file" }));
    const fresh = await screen.findByRole("region", { name: "Attendance preview" });
    fireEvent.click(within(fresh).getByRole("checkbox", { name: "Select row 1" }));
    fireEvent.click(within(fresh).getByRole("button", { name: "Confirm selected rows" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm selected rows" }));
    expect(await screen.findByText(/Attendance saved.*Audit reference/)).toBeVisible();
    expect(calls).toBe(2);
  });

  it("uses Vietnamese labels and explains unsupported evidence", async () => {
    openAttendance();
    expect(screen.getByRole("heading", { name: "Điểm danh và kết quả" })).toBeVisible();
    await choose("ACT-RESTRICTED", "Hoạt động", "Buổi");
    expect(await screen.findByText("Thiếu minh chứng đăng ký theo buổi.")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Xem trước điểm danh" })).toBeNull());
  });
});
