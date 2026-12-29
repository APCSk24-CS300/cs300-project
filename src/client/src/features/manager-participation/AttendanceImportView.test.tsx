import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor, within, configure } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { resetAttendanceListMock } from "@/mocks/handlers/function7-attendance-lists";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { AttendanceSessionView } from "./AttendanceSessionView";
import { AttendanceActivityView } from "./AttendanceResultView";
import { attendanceApi } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";
import { readAttendanceQuery } from "./attendance-navigation";


// These files render large pages and type through many fields; inside the full parallel suite they need more time.
vi.setConfig({ testTimeout: 60_000 });
configure({ asyncUtilTimeout: 15_000 });

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const activity = "UC21-B2-OUTREACH";
const session = "810";
const verified = "UC21-B3-VERIFIED";
const navigation = readAttendanceQuery({}, "en");
const en = attendanceB2.en;
const viCopy = attendanceB2.vi;
const root = "http://localhost:8080/api/v1/manager/attendance-result";
const csv = (...students: string[]) => new File([["studentNumber", ...students].join("\r\n")], "attendance.csv");
const workbook = () => new File([new Uint8Array(readFileSync("public/templates/attendance-import-template.xlsx"))], "template.xlsx");
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const count = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling;
const roster = async (id = activity, sid = session) => (await attendanceApi.snapshot(id, sid)).data.items.map(row => row.student.studentNumber);

beforeEach(() => {
  resetAttendanceListMock();
  setTokenProvider(() => issueToken(readDb().users.find(user => user.id === "user-002")!).token);
});
afterEach(() => setTokenProvider(null));

async function upload(file: File, m = en) {
  fireEvent.click(await screen.findByRole("button", { name: m.import }));
  const dialog = within(screen.getByRole("dialog", { name: m.import }));
  await userEvent.upload(dialog.getByLabelText(m.uploadFile), file);
  expect(dialog.getByRole("button", { name: m.uploadAction })).toBeEnabled();
  fireEvent.submit(dialog.getByLabelText(m.uploadFile).closest("form")!);
}

async function selectOperation(label: string, m = en) {
  const candidate = await screen.findByRole("button", { name: label });
  expect(candidate).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(candidate);
  await waitFor(() => expect(button(label)).toHaveAttribute("aria-pressed", "true"));
  await screen.findByRole("table", { name: m.reviewList });
}

async function saveFile(m = en) {
  click(m.final);
  await waitFor(() => expect(button(m.confirm)).toBeEnabled());
  click(m.confirm);
  await screen.findByText(m.saved);
}

it("uploads before operation selection, repairs and excludes invalid CSV rows, and saves the reviewed final list", async () => {
  const requests: string[] = [];
  const onRequest = ({ request }: { request: Request }) => { if (request.method !== "GET") requests.push(new URL(request.url).pathname); };
  server.events.on("request:start", onRequest);
  try {
    render(<AttendanceSessionView activityId={activity} sessionId={session} navigation={navigation} />);
    await upload(csv("23127001", "23127001", "incorrect", "unknown"));
    await screen.findByRole("heading", { name: en.review });
    expect(count(en.submittedRows)).toHaveTextContent("4");
    expect(count(en.duplicateRows)).toHaveTextContent("1");
    expect(count(en.invalidRows)).toHaveTextContent("2");
    expect(screen.queryByRole("button", { name: en.confirm })).toBeNull();
    expect(screen.queryByRole("button", { name: en.operations.replace })).toBeNull();
    expect(await roster()).toEqual([]);
    await selectOperation(en.operations.create);
    expect(button(en.confirm)).toBeDisabled();
    const invalid = screen.getByRole("row", { name: /incorrect/ });
    fireEvent.change(within(invalid).getByRole("textbox"), { target: { value: "23127002" } });
    fireEvent.click(within(invalid).getByRole("button", { name: en.repair }));
    await waitFor(() => expect(count(en.invalidRows)).toHaveTextContent("1"));
    const unknown = await screen.findByRole("row", { name: /unknown/ });
    fireEvent.click(within(unknown).getByRole("button", { name: en.exclude }));
    await waitFor(() => expect(count(en.excludedRows)).toHaveTextContent("1"));
    expect(button(en.confirm)).toBeDisabled();
    await saveFile();
    expect(await roster()).toEqual(["23127001", "23127002"]);
    expect(requests.every(path => path.startsWith("/api/v1/manager/attendance-result/"))).toBe(true);
  } finally {
    server.events.removeListener("request:start", onRequest);
  }
});

it("imports the actual XLSX template in Vietnamese and preserves leading zeros", async () => {
  const { rerender } = render(<AttendanceSessionView activityId={verified} sessionId="850" navigation={readAttendanceQuery({})} />);
  await upload(workbook(), viCopy);
  expect(await screen.findByText("00127001", { selector: "td" })).toBeVisible();
  await selectOperation(viCopy.operations.create, viCopy);
  await saveFile(viCopy);
  expect(await roster(verified, "850")).toEqual(["00127001"]);
  rerender(<AttendanceSessionView activityId={verified} sessionId="850" navigation={navigation} />);
  expect(await screen.findByText(en.saved_nonempty)).toBeVisible();
});

it("displays Add and Remove outcomes, guards invalid-only Replace, and requires acknowledgement and a reason", async () => {
  const first = await attendanceApi.create(verified, "850", { operation: "create", registrationIds: ["31"] });
  await attendanceApi.confirm(first, { confirmed: true });
  const screenState = render(<AttendanceSessionView activityId={verified} sessionId="850" navigation={navigation} />);
  await upload(csv("00127001", "00127002"));
  await selectOperation(en.operations.add);
  expect(count(en.existingRows)).toHaveTextContent("1");
  await saveFile();

  await upload(csv("irrelevant"));
  await selectOperation(en.operations.replace);
  expect(screen.getByText(en.replaceWarning)).toBeVisible();
  click(en.exclude);
  await screen.findByText(en.noUsableRows);
  click(en.final);
  expect(button(en.confirm)).toBeDisabled();
  click(en.cancel);
  await screen.findByText(en.cancelled);
  expect(await roster(verified, "850")).toEqual(["00127001", "00127002"]);

  await upload(csv("00127001"));
  await selectOperation(en.operations.remove);
  expect(count(en.nonmatchingRows)).toHaveTextContent("0");
  click(en.final);
  expect(button(en.confirm)).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: en.acknowledge }));
  expect(button(en.confirm)).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: en.reason }), { target: { value: "Student left early" } });
  await waitFor(() => expect(button(en.confirm)).toBeEnabled());
  click(en.confirm);
  await screen.findByText(en.saved);
  expect(await roster(verified, "850")).toEqual(["00127002"]);

  await upload(csv("00127001"));
  await selectOperation(en.operations.remove);
  expect(count(en.nonmatchingRows)).toHaveTextContent("1");
  click(en.final);
  await waitFor(() => expect(button(en.confirm)).toBeEnabled());
  click(en.confirm);
  await screen.findByText(en.noChanges);
  const events = (await attendanceApi.history(verified, 1)).items;
  expect(events).toHaveLength(3);
  expect(events[0].change).toMatchObject({ operation: "remove", sessionId: "850", removedRegistrationIds: ["31"] });

  screenState.unmount();
  render(<AttendanceActivityView activityId={verified} navigation={navigation} />);
  fireEvent.click(await screen.findByRole("button", { name: en.history }));
  const history = within(screen.getByRole("region", { name: en.history }));
  expect((await history.findAllByRole("heading")).map(item => item.textContent)).toEqual([
    "Remove · Session 850", "Add · Session 850", "Create · Session 850",
  ]);
  expect(history.getByText("Student left early")).toBeVisible();
  const removal = within(history.getByRole("heading", { name: "Remove · Session 850" }).closest("li")!);
  await userEvent.click(removal.getByText(en.historyDetails));
  expect(removal.getByText("31", { selector: "dd" })).toBeVisible();
  await expect(attendanceApi.history("UC21-B2-OTHER", 1)).rejects.toMatchObject({ status: 404 });
});

it("keeps a file draft separate from unsaved manual edits and requires a fresh review after a concurrent write", async () => {
  render(<AttendanceSessionView activityId={activity} sessionId={session} navigation={navigation} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add Student One" }));
  expect(button(en.import)).toBeDisabled();
  expect(screen.getByText(en.importDirty)).toBeVisible();
  click(en.cancel);

  await upload(csv("23127001"));
  await selectOperation(en.operations.create);
  const current = await attendanceApi.create(activity, session, { operation: "create", registrationIds: ["2"] });
  await attendanceApi.confirm(current, { confirmed: true });
  click(en.final);
  await waitFor(() => expect(button(en.confirm)).toBeEnabled());
  click(en.confirm);
  await screen.findByText(en.stale);
  expect(await roster()).toEqual(["23127002"]);
  click(en.refreshReview);
  await screen.findByText(en.refreshed);
  await upload(csv("23127001"));
  await selectOperation(en.operations.add);
  await saveFile();
  expect(await roster()).toEqual(["23127001", "23127002"]);
});

it("keeps parse errors in the upload dialog and expires a staged draft without a save", async () => {
  render(<AttendanceSessionView activityId={activity} sessionId={session} navigation={navigation} />);
  await upload(new File(["invalid binary structure"], "wrong.xlsx"));
  const dialog = within(screen.getByRole("dialog", { name: en.import }));
  expect(await dialog.findByRole("alert")).toHaveTextContent(en.unsupportedFile);
  fireEvent.click(dialog.getByRole("button", { name: en.cancel }));
  const draft = await attendanceApi.upload(activity, session, csv("23127001"));
  server.use(http.get(root + "/previews/:id", ({ params }) => Response.json({ success: true, data: {
    ...draft.data, previewId: params.id, state: "expired", canSave: false,
  } }, { headers: { ETag: draft.etag } })));
  await upload(csv("23127001"));
  expect(await screen.findByText(en.expiredDraft)).toBeVisible();
  expect(button(en.operations.create)).toBeDisabled();
  expect(await roster()).toEqual([]);
});


it("returns the same file confirmation receipt on replay and pages the scoped history newest first", async () => {
  const raw = await attendanceApi.upload(activity, session, csv("23127001"));
  const draft = await attendanceApi.repair(raw, { operation: "create" });
  const receipt = await attendanceApi.confirm(draft, { confirmed: true });
  expect(await attendanceApi.confirm(draft, { confirmed: true })).toEqual(receipt);
  await expect(attendanceApi.upload(activity, session, csv())).rejects.toMatchObject({ status: 400 });
  for (let i = 0; i < 10; i++) {
    const change = await attendanceApi.create(activity, session, {
      operation: i % 2 ? "add" : "remove", registrationIds: ["1"],
    });
    await attendanceApi.confirm(change, { confirmed: true, acknowledgeDestructive: i % 2 === 0 });
  }
  render(<AttendanceActivityView activityId={activity} navigation={navigation} />);
  fireEvent.click(await screen.findByRole("button", { name: en.history }));
  const history = within(screen.getByRole("region", { name: en.history }));
  const recent = await history.findAllByRole("heading");
  expect(recent).toHaveLength(10);
  expect(recent[0]).toHaveTextContent("Add · Session 810");
  fireEvent.click(history.getByRole("button", { name: "Next" }));
  const older = await history.findAllByRole("heading");
  expect(older).toHaveLength(1);
  expect(older[0]).toHaveTextContent("Create · Session 810");
});
