import { fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, expect, it, vi } from "vitest";
import NonActivityTrainingScoresPage from "@/app/(protected)/manager/non-activity-training-scores/page";
import { setTokenProvider } from "@/libs/api-client";
import { readDb, updateDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { NonActivityTrainingScoresView } from "./NonActivityTrainingScoresView";

const url = "http://localhost:8080/api/v1/manager";
afterEach(() => {
  setTokenProvider(null);
  vi.unstubAllEnvs();
});

function open(language = "en", id = "user-002") {
  const token = issueToken(readDb().users.find(user => user.id === id)!).token;
  setTokenProvider(() => token);
  render(<NonActivityTrainingScoresView language={language} />);
}

async function choose(label: string, value: string) {
  fireEvent.change(await screen.findByRole("combobox", { name: label }), { target: { value } });
}

async function selectScope() {
  await choose("Faculty", "120");
  await choose("Semester", "20261");
  await choose("Criterion", "SERVICE");
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name: string, container: Pick<typeof screen, "getByRole"> = screen) {
  fireEvent.click(container.getByRole("button", { name }));
}

it("shows Vietnamese loading, retry and unavailable policy states", async () => {
  let attempts = 0;
  server.use(http.get(`${url}/non-activity-scores/faculties`, () => {
    if (++attempts === 1) return HttpResponse.json({ success: false, code: "UNKNOWN" }, { status: 500 });
  }));
  open("vi");
  expect(screen.getByRole("status")).toHaveTextContent("Đang tải");
  const error = await screen.findByRole("alert");
  click("Thử lại", within(error));
  await choose("Khoa", "120");
  await choose("Học kỳ", "20251");
  expect(await screen.findByText("Học kỳ này chưa có tiêu chí được phê duyệt.")).toBeVisible();
  await choose("Học kỳ", "20261");
  await choose("Tiêu chí", "CONDUCT");
  type("Mã số sinh viên", "23127004");
  type("Số lần đề xuất", "3");
  click("Xem trước dữ liệu nhập");
  expect(await screen.findByText("-3,75")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Chọn dòng 1" }));
  click("Xem lại trước khi xác nhận");
  const dialog = within(screen.getByRole("dialog", { name: "Xem lại trước khi xác nhận" }));
  expect(dialog.getByLabelText("Lý do")).toBeVisible();
  expect(dialog.getByRole("button", { name: "Áp dụng các thay đổi đã chọn" })).toBeDisabled();
});

it("shows the unavailable state from the real-mode entry point without loading mock controls", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "real");
  render(await NonActivityTrainingScoresPage({ searchParams: Promise.resolve({}) }));
  expect(screen.getByText("Hiện chưa thể nhập điểm rèn luyện ngoài hoạt động.")).toBeVisible();
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("shows the empty assigned faculty state", async () => {
  updateDb(db => db.users.push({ ...db.users.find(user => user.id === "user-002")!, id: "uc22-no-faculty" }));
  open("en", "uc22-no-faculty");
  expect(await screen.findByText("You have no assigned faculties.")).toBeVisible();
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("reviews CSV conflicts, repairs a row, selects the group and explicitly approves a reduction to zero", async () => {
  open();
  await selectScope();
  const file = new File(["studentNumber,criterionId,occurrenceCount\n23127001,SERVICE,0\n23127001,SERVICE,3\nunknown,SERVICE,8"], "demo.csv");
  fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [file] } });
  click("Preview CSV");
  const region = await screen.findByRole("region", { name: "Count preview" });
  expect(within(region).getAllByText("Conflicting counts")).toHaveLength(2);
  expect(within(region).queryByRole("checkbox")).toBeNull();
  click("Repair row 2", within(region));
  const repair = within(screen.getByRole("dialog"));
  fireEvent.change(repair.getByLabelText("Submitted count"), { target: { value: "0" } });
  click("Save repair", repair);
  expect(await within(region).findByRole("checkbox", { name: "Select rows 1, 2" })).toBeVisible();
  click("Exclude row 3", within(region));
  expect(await within(region).findByText("Excluded")).toBeVisible();
  expect(within(region).getByText("-5")).toBeVisible();
  fireEvent.click(within(region).getByRole("checkbox", { name: "Select rows 1, 2" }));
  click("Review confirmation", within(region));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Reason"), { target: { value: "Corrected count" } });
  expect(dialog.getByRole("button", { name: "Apply selected updates" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("checkbox", { name: /23127001.*2.*0/ }));
  click("Apply selected updates", dialog);
  const receipt = within(await screen.findByRole("region", { name: "Updates confirmed" }));
  expect(receipt.getByRole("status")).toHaveTextContent("Updates confirmed");
  expect(receipt.getByText("Confirmed at")).toBeVisible();
  expect(receipt.getByText("Audit reference")).toBeVisible();
  type("Student number", "23127001");
  type("Submitted count", "1");
  click("Preview manual entries");
  const updated = await screen.findByRole("region", { name: "Count preview" });
  expect(within(updated).getByText("+2.5")).toBeVisible();
  click("Cancel preview", within(updated));
  expect(await screen.findByText("Preview cancelled")).toBeVisible();
});

it.each([
  ["STALE_PREVIEW", "Counts changed since this preview. Refresh before confirming.", "Refresh preview"],
  ["IMPORT_EXPIRED", "This preview expired. Create a new preview to continue.", "Return to entry"],
])("clears confirmation when the preview returns %s", async (code, message, action) => {
  let calls = 0;
  server.use(http.post(`${url}/non-activity-score-previews/:id/confirm`, async () => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 25));
    return HttpResponse.json({ success: false, code }, { status: 409 });
  }));
  open();
  await selectScope();
  type("Student number", "23127004");
  type("Submitted count", "2");
  click("Preview manual entries");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select row 1" }));
  click("Review confirmation");
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Reason"), { target: { value: "Fixture" } });
  click("Apply selected updates", dialog);
  click("Apply selected updates", dialog);
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(calls).toBe(1);
  click(action);
  if (code === "STALE_PREVIEW") {
    expect(await screen.findByRole("checkbox", { name: "Select row 1" })).not.toBeChecked();
  } else {
    expect(screen.queryByRole("region", { name: "Count preview" })).toBeNull();
  }
});
