import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { server } from "@/mocks/node";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { resetAttendanceListMock } from "@/mocks/handlers/function7-attendance-lists";
import { issueToken } from "@/mocks/utils/token";
import { AttendanceActivityView, AttendanceResultView } from "./AttendanceResultView";
import { AttendanceSessionView } from "./AttendanceSessionView";
import { attendanceApi } from "./attendance-api";
import { readAttendanceQuery } from "./attendance-navigation";
import { attendanceB2 } from "./attendance-b2-messages";

const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const activityId = "UC21-B2-OUTREACH";
const sessionId = "810";
const navigation = readAttendanceQuery({ lang: "en" });
const m = attendanceB2.en;
const api = "http://localhost:8080/api/v1/manager/attendance-result";
const names = () => ["Student One", "Student Two"];
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const openEditor = () => render(<AttendanceSessionView activityId={activityId} sessionId={sessionId} navigation={navigation} />);
async function pick(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: m.pickStudent + " " + name }));
}
async function review() {
  click(m.save);
  await screen.findByRole("heading", { name: m.review });
}
async function submit() {
  const save = await screen.findByRole("button", { name: m.confirm });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  expect(await screen.findByText(m.saved)).toBeVisible();
}

beforeEach(() => {
  resetAttendanceListMock();
  router.push.mockClear();
  setTokenProvider(() => issueToken(readDb().users.find(user => user.id === "user-002")!).token);
});
afterEach(() => setTokenProvider(null));

it("renders the server queue in completion order and preserves applied filters in navigation", async () => {
  const { rerender } = render(<AttendanceResultView navigation={navigation} />);
  expect(screen.getByText(m.load)).toBeVisible();
  const links = await screen.findAllByRole("link", { name: /Community outreach|Lab workshop|Legacy activity/ });
  expect(links.map(link => link.textContent)).toEqual(["Community outreach", "Lab workshop", "Legacy activity"]);
  expect(screen.getByText(m.overdue)).toBeVisible();
  expect(screen.getByText(m.timingUnavailable)).toBeVisible();
  expect(screen.queryByText("Restricted workshop")).toBeNull();
  fireEvent.change(screen.getByLabelText(m.search), { target: { value: "Lab" } });
  fireEvent.change(screen.getByLabelText(m.category), { target: { value: "1" } });
  click(m.apply);
  expect(router.push).toHaveBeenLastCalledWith(expect.stringContaining("q=Lab&categoryId=1"), { scroll: false });
  const filtered = readAttendanceQuery({ lang: "en", q: "Lab", categoryId: "1", view: "list" });
  rerender(<AttendanceResultView navigation={filtered} />);
  expect(await screen.findByRole("link", { name: "Lab workshop" })).toHaveAttribute("href", expect.stringContaining("q=Lab&categoryId=1&view=list"));
  await waitFor(() => expect(screen.queryByRole("link", { name: "Community outreach" })).toBeNull());
});

it("uses server pagination, supports retry, and passes the selected page to the API", async () => {
  const pages: (string | null)[] = [];
  server.use(http.get(api + "/activities", async ({ request }) => {
    const page = new URL(request.url).searchParams.get("page");
    pages.push(page);
    if (pages.length === 1) return Response.json({ success: false, code: "UNAVAILABLE" }, { status: 503 });
    return Response.json({ success: true, data: { items: [], pagination: { page: Number(page), limit: 12, total: 24, totalPages: 2 } } });
  }));
  const { rerender } = render(<AttendanceResultView navigation={navigation} />);
  expect(await screen.findByText(m.failure)).toBeVisible();
  click(m.retry);
  await screen.findByText(m.noActivities);
  const next = screen.getByRole("button", { name: "Next" });
  fireEvent.click(next);
  expect(router.push).toHaveBeenLastCalledWith(expect.stringContaining("page=2"), { scroll: false });
  rerender(<AttendanceResultView navigation={readAttendanceQuery({ lang: "en", page: "2" })} />);
  await waitFor(() => expect(pages).toEqual(["1", "1", "2"]));
});

it("shows configured session cards, missing versus saved empty, and localized result restrictions", async () => {
  const draft = await attendanceApi.create(activityId, "811", { operation: "create", registrationIds: [] });
  await attendanceApi.confirm(draft, { confirmed: true });
  render(<AttendanceActivityView activityId={activityId} navigation={readAttendanceQuery({ q: "outreach" })} />);
  const viCopy = attendanceB2.vi;
  expect(await screen.findByText(viCopy.missing)).toBeVisible();
  expect(screen.getByText(viCopy.saved_empty)).toBeVisible();
  const create = screen.getByRole("link", { name: viCopy.create + " · " + viCopy.session + " 810" });
  const manage = screen.getByRole("link", { name: viCopy.manage + " · " + viCopy.session + " 811" });
  expect(create).toHaveAttribute("href", expect.stringContaining("/sessions/810?q=outreach"));
  expect(manage).toHaveAttribute("href", expect.stringContaining("/sessions/811?q=outreach"));
  expect(create.compareDocumentPosition(manage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText(viCopy.resultsUnavailable)).toBeVisible();
  expect(screen.queryByRole("button", { name: /xác nhận kết quả/i })).toBeNull();
});

it("creates, adds, removes individually and in bulk, saves empty and deletes via the revised API", async () => {
  const [first, second] = names();
  const paths: string[] = [];
  const onRequest = ({ request }: { request: Request }) => { if (request.method !== "GET") paths.push(new URL(request.url).pathname); };
  server.events.on("request:start", onRequest);
  try {
    openEditor();
    await screen.findByText(m.missing);
    await pick(first);
    expect(screen.getByText(m.draft)).toBeVisible();
    await review();
    await submit();
    await pick(second);
    await review();
    await submit();

    click(m.remove + " " + first);
    await review();
    expect(button(m.confirm)).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: m.acknowledge }));
    await submit();
    await pick(first);
    await review();
    await submit();

    fireEvent.click(screen.getByRole("checkbox", { name: m.selectAll }));
    expect(screen.getByText(m.selectionScope)).toBeVisible();
    expect(screen.getByRole("checkbox", { name: m.select + " " + first })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: m.select + " " + second })).toBeChecked();
    click(m.removeSelected);
    await review();
    fireEvent.click(screen.getByRole("checkbox", { name: m.acknowledge }));
    await submit();
    expect(await screen.findByText(m.saved_empty)).toBeVisible();
    click(m.delete);
    const dialog = screen.getByRole("dialog", { name: m.confirmDelete });
    expect(within(dialog).getByText(m.deleteWarning)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: m.delete }));
    expect(await screen.findByText(m.missing)).toBeVisible();
    expect((await attendanceApi.snapshot(activityId, sessionId)).data.session.listState).toBe("missing");
    expect(paths.length).toBeGreaterThan(8);
    expect(paths.every(path => path.startsWith("/api/v1/manager/attendance-result/"))).toBe(true);
  } finally {
    server.events.removeListener("request:start", onRequest);
  }
});

it("cancels an unsaved draft and requests a new review after a different writer commits", async () => {
  const [first, second] = names();
  openEditor();
  await pick(first);
  const leaveEvent = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaveEvent);
  expect(leaveEvent.defaultPrevented).toBe(true);
  await review();
  click(m.cancel);
  expect(await screen.findByText(m.cancelled)).toBeVisible();
  expect((await attendanceApi.snapshot(activityId, sessionId)).data.session.listState).toBe("missing");
  await pick(first);
  await review();
  const other = await attendanceApi.create(activityId, sessionId, { operation: "create", registrationIds: ["2"] });
  await attendanceApi.confirm(other, { confirmed: true });
  await waitFor(() => expect(button(m.confirm)).toBeEnabled());
  click(m.confirm);
  await screen.findByRole("button", { name: m.refreshReview });
  expect(screen.getByText(m.stale)).toBeVisible();
  click(m.refreshReview);
  expect(await screen.findByText(m.refreshed)).toBeVisible();
  const table = screen.getByRole("table", { name: m.attendees });
  expect(within(table).getByText(first)).toBeVisible();
  expect(within(table).getByText(second)).toBeVisible();
  expect((await attendanceApi.snapshot(activityId, sessionId)).data.items.map(row => row.student.registrationId)).toEqual(["2"]);
  await review();
  await submit();
});

it("requires reviewed replacement acknowledgement and a backend-required delete reason", async () => {
  const draft = await attendanceApi.create(activityId, sessionId, { operation: "create", registrationIds: ["1"] });
  await attendanceApi.confirm(draft, { confirmed: true });
  openEditor();
  fireEvent.click(await screen.findByRole("button", { name: m.replace }));
  const replace = screen.getByRole("dialog", { name: m.replacePrompt });
  fireEvent.click(within(replace).getByRole("button", { name: m.beginReplacement }));
  await pick(names()[1]);
  await review();
  expect(screen.getByText(m.replaceWarning)).toBeVisible();
  expect(button(m.confirm)).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: m.acknowledge }));
  await submit();
  server.use(http.post(api + "/activities/:id/sessions/:sid/delete-list", async ({ request }) => {
    const body = await request.clone().json() as { reason?: string };
    if (!body.reason) return Response.json({ success: false, code: "VALIDATION_ERROR" }, { status: 422 });
    await delay(20);
  }));
  click(m.delete);
  const dialog = screen.getByRole("dialog", { name: m.confirmDelete });
  fireEvent.click(within(dialog).getByRole("button", { name: m.delete }));
  expect(await within(dialog).findByText(m.requiredReason)).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText(m.reason), { target: { value: "Correct historical attendance" } });
  fireEvent.click(within(dialog).getByRole("button", { name: m.delete }));
  expect(await screen.findByText(m.missing)).toBeVisible();
});

it("shows a scoped unavailable state with no editor for an unauthorized session", async () => {
  render(<AttendanceSessionView activityId="UC21-B2-OTHER" sessionId="840" navigation={navigation} />);
  expect(await screen.findByText(m.missingRecord)).toBeVisible();
  expect(screen.queryByRole("button", { name: m.save })).toBeNull();
});


it("clears selected attendees when changing pages and removes only the visible page", async () => {
  const id = "UC21-B2-WORKSHOP";
  const draft = await attendanceApi.create(id, "820", {
    operation: "create", registrationIds: Array.from({ length: 12 }, (_, index) => String(index + 20)),
  });
  await attendanceApi.confirm(draft, { confirmed: true });
  render(<AttendanceSessionView activityId={id} sessionId="820" navigation={navigation} />);
  const heading = await screen.findByRole("heading", { name: m.attendees });
  const tableSection = within(heading.closest("section")!);
  fireEvent.click(tableSection.getByRole("checkbox", { name: m.selectAll }));
  expect(tableSection.getAllByRole("checkbox").slice(1)).toHaveLength(10);
  fireEvent.click(tableSection.getByRole("button", { name: "Next" }));
  expect(tableSection.getByRole("button", { name: m.removeSelected })).toBeDisabled();
  fireEvent.click(tableSection.getByRole("checkbox", { name: m.selectAll }));
  fireEvent.click(tableSection.getByRole("button", { name: m.removeSelected }));
  await review();
  fireEvent.click(screen.getByRole("checkbox", { name: m.acknowledge }));
  await submit();
  expect((await attendanceApi.snapshot(id, "820")).data.items).toHaveLength(10);
});


it("retries confirmation with the same ETag and body and returns the stored receipt for replay", async () => {
  const requests: { tag: string | null; body: unknown }[] = [];
  server.use(http.post(api + "/previews/:draftId/confirm", async ({ request }) => {
    requests.push({ tag: request.headers.get("If-Match"), body: await request.clone().json() });
    if (requests.length === 1) return Response.json({ success: false, code: "UNAVAILABLE" }, { status: 503 });
  }));
  openEditor();
  await pick(names()[0]);
  await review();
  await waitFor(() => expect(button(m.confirm)).toBeEnabled());
  click(m.confirm);
  expect(await screen.findByText(m.failure)).toBeVisible();
  click(m.retry);
  expect(await screen.findByText(m.saved)).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0].tag).toMatch(/^".+"$/);
  const draft = await attendanceApi.create(activityId, sessionId, { operation: "add", registrationIds: ["2"] });
  const first = await attendanceApi.confirm(draft, { confirmed: true });
  expect(await attendanceApi.confirm(draft, { confirmed: true })).toEqual(first);
});


it("offers both template downloads in Vietnamese with file import still disabled", async () => {
  const viCopy = attendanceB2.vi;
  render(<AttendanceSessionView activityId={activityId} sessionId={sessionId} navigation={readAttendanceQuery({})} />);
  expect(await screen.findByRole("button", { name: viCopy.import })).toBeDisabled();
  await userEvent.click(screen.getByText(viCopy.templates, { selector: "summary" }));
  for (const [format, label] of [["csv", viCopy.csv], ["xlsx", viCopy.xlsx]]) {
    const link = screen.getByRole("link", { name: label });
    expect(link).toHaveAttribute("download");
    expect(link).toHaveAttribute("href", "/templates/attendance-import-template." + format);
  }
});
