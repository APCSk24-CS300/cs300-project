import { fireEvent, render, screen, waitFor, within, configure } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { server } from "@/mocks/node";
import { setTokenProvider } from "@/libs/api-client";
import { readDb, updateDb } from "@/mocks/db/store";
import { resetAttendanceListMock } from "@/mocks/handlers/function7-attendance-lists";
import { issueToken } from "@/mocks/utils/token";
import { AttendanceActivityView, AttendanceResultView } from "./AttendanceResultView";
import { AttendanceSessionView } from "./AttendanceSessionView";
import { attendanceApi } from "./attendance-api";
import { attendanceHref, readAttendanceQuery } from "./attendance-navigation";
import { attendanceB2 } from "./attendance-b2-messages";


// These files render large pages and type through many fields; inside the full parallel suite they need more time.
vi.setConfig({ testTimeout: 60_000 });
configure({ asyncUtilTimeout: 15_000 });

const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const activityId = "UC21-B2-OUTREACH";
const sessionId = "810";
const navigation = readAttendanceQuery({}, "en");
const m = attendanceB2.en;
const api = "http://localhost:8080/api/v1/manager/attendance-result";
const scoringPath = (id: string) => `http://localhost:8080/api/v1/manager/activities/${id}/training-policy`;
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
afterEach(() => { setTokenProvider(null); vi.unstubAllEnvs(); });

it("renders the server queue in completion order and preserves applied filters in navigation", async () => {
  const { rerender } = render(<AttendanceResultView navigation={navigation} />);
  expect(screen.getByText(m.load)).toBeVisible();
  const links = await screen.findAllByRole("link", { name: /Community outreach|Lab workshop|Legacy activity/ });
  expect(links.map(link => link.textContent)).toEqual(["Community outreach", "Lab workshop", "Legacy activity"]);
  expect(screen.getByRole("button", { name: m.grid })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: m.list })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: m.grid })).toHaveTextContent(/^$/);
  click(m.list);
  expect(router.push).toHaveBeenLastCalledWith(expect.stringContaining("view=list"), { scroll: false });
  expect(screen.getByText(m.overdue)).toBeVisible();
  expect(screen.getByText(m.timingUnavailable)).toBeVisible();
  expect(screen.queryByText("Restricted workshop")).toBeNull();
  fireEvent.change(screen.getByLabelText(m.search), { target: { value: "Lab" } });
  fireEvent.change(screen.getByLabelText(m.category), { target: { value: "1" } });
  click(m.apply);
  expect(router.push).toHaveBeenLastCalledWith(expect.stringContaining("q=Lab&categoryId=1"), { scroll: false });
  const filtered = readAttendanceQuery({ q: "Lab", categoryId: "1", view: "list" }, "en");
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
  rerender(<AttendanceResultView navigation={readAttendanceQuery({ page: "2" }, "en")} />);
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
  const attendanceSection=screen.getByRole("region",{name:viCopy.sessions});
  const resultSection=screen.getByRole("region",{name:viCopy.results});
  expect(attendanceSection).toContainElement(create);
  expect(attendanceSection).not.toContainElement(resultSection);
  expect(within(attendanceSection).getByRole("button",{name:viCopy.history})).toBeVisible();
  expect(screen.getByRole("button",{name:"Điểm danh"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByText(viCopy.resultsUnavailable)).toBeVisible();
  expect(await screen.findByText("Chưa có đề xuất tham gia")).toBeVisible();
  expect(screen.getByText("Hãy lưu danh sách điểm danh cho tất cả các buổi đã thiết lập.")).toBeVisible();
  expect(await screen.findByRole("button", { name: "Xác nhận tham gia" })).toBeDisabled();
  click("Điểm cộng thêm");
  expect(screen.getByText("Xác nhận danh sách tham gia trước khi ghi nhận điểm cộng thêm.")).toBeVisible();
  expect(screen.queryByRole("link", { name: viCopy.create + " · " + viCopy.session + " 810" })).toBeNull();
  click("Điểm danh");
  expect(create).toBeVisible();
});

it("shows unconfirmed eligibility and confirmation blockers from the revised proposal", async () => {
  for (const [id, registrationIds] of [["810", ["1"]], ["811", []]] as const) {
    const draft = await attendanceApi.create(activityId, id, { operation: "create", registrationIds: [...registrationIds] });
    await attendanceApi.confirm(draft, { confirmed: true });
  }
  render(<AttendanceActivityView activityId={activityId} navigation={navigation} />);
  const table = within(await screen.findByRole("table", { name: "Unconfirmed participation proposal" }));
  expect(table.getByRole("row", { name: /Student One 1 Eligible Added/ })).toBeVisible();
  expect(table.getByRole("row", { name: /Student Two 0 Not eligible/ })).toBeVisible();
  expect(screen.getByText("Confirmation requires the activity’s approved historical scoring policy.")).toBeVisible();
  expect(screen.getByText("Confirmation requires the shared activity award integration.")).toBeVisible();
  expect(screen.getByText(m.deadline)).toBeVisible();
  expect(screen.getByText(m.overdue)).toBeVisible();
  expect(button("Confirm participation")).toBeDisabled();
});

it("reads the UC18 binding without publishing and refreshes the proposal before confirmation", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "real");
  const id = "UC21-B2-WORKSHOP";
  const activity = (await attendanceApi.activity(id)).activity;
  const publications: unknown[] = [];
  const activityWrites: string[] = [];
  const confirmations: (string | null)[] = [];
  let published = false;
  let releaseProposal!: () => void;
  const refreshed = new Promise<void>(resolve => { releaseProposal = resolve; });
  server.use(
    http.post(scoringPath(id), async ({ request }) => {
      publications.push(await request.json());
      return Response.json({ success: false }, { status: 409 });
    }),
    http.post("http://localhost:8080/api/v1/manager/activities", () => { activityWrites.push("create"); return Response.error(); }),
    http.patch(`http://localhost:8080/api/v1/manager/activities/${id}`, () => { activityWrites.push("edit"); return Response.error(); }),
    http.post(`http://localhost:8080/api/v1/manager/activities/${id}/publish`, () => { activityWrites.push("publish"); return Response.error(); }),
    http.get(scoringPath(id), () => Response.json({ success: true, data: published ? {
      state: "bound", criterionCode: "3.1", ruleDisplay: {en:{label:"Workshop participation",description:null},vi:{label:"Tham gia hội thảo",description:null}}, binding: { semesterId: "20261", mode: "required_numeric_base", ruleKey: "3.1.workshop",
        publicationRef: "fixture-receipt", publishedAt: "2026-12-01T00:00:00Z" },
    } : { state: "closed" } })),
    http.get(api + `/activities/${id}/proposal`, async () => {
      const bound = published;
      if (bound) await refreshed;
      return Response.json({ success: true, data: { activity, hasProposal: true, canConfirm: bound,
        blockers: bound ? [] : ["SCORING_CONFIGURATION_REQUIRED"], participantCount: 0, addedCount: 0, removedCount: 0,
        unchangedCount: 0, items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 },
      } }, { headers: { ETag: bound ? '"after-scoring"' : '"before-scoring"' } });
    }),
    http.post(api + `/activities/${id}/versions`, ({ request }) => {
      confirmations.push(request.headers.get("If-Match"));
      return Response.json({ success: false }, { status: 409 });
    }),
  );
  render(<AttendanceActivityView activityId={id} navigation={navigation} />);
  const policy = within(await screen.findByRole("region", { name: "Activity scoring policy" }));
  expect(await policy.findByText(/Scoring is configured when the Activity is published/)).toBeVisible();
  expect(policy.queryByLabelText("Scoring mode")).toBeNull();
  expect(policy.queryByRole("button", { name: "Publish scoring policy" })).toBeNull();
  expect(await screen.findByRole("button", { name: "Confirm participation" })).toBeDisabled();
  // Simulate the owner completing publication, not a UC21 write.
  published = true;
  fireEvent.click(policy.getByRole("button"));
  try {
    expect(await policy.findByText("3.1 – Workshop participation")).toBeVisible();
    expect(policy.queryByText(/fixture-receipt|3\.1\.workshop|20261/)).toBeNull();
    expect(screen.queryByRole<HTMLButtonElement>("button", { name: "Confirm participation" })?.disabled ?? true).toBe(true);
    expect(confirmations).toEqual([]);
  } finally { releaseProposal(); }
  await waitFor(() => expect(button("Confirm participation")).toBeEnabled());
  click("Confirm participation");
  click("Publish official result");
  await waitFor(() => expect(confirmations).toEqual(['"after-scoring"']));
  expect(publications).toEqual([]);
  expect(activityWrites).toEqual([]);
});

it.each(["available", "closed", "save_required", "unavailable"])("does not offer publication for an unbound %s policy", async state => {
  server.use(http.get(scoringPath(activityId), () => Response.json({ success: true, data: {
    state, semesterId: "20261", semesterName: "Q3/2026", policyKey: "fixture",
    interpretationRevision: "fixture", suggestedRuleKeys: ["3.1.a"], tuples: [],
    rules: [{ ruleKey: "3.1.a", points: 5 }],
  } })));
  render(<AttendanceActivityView activityId={activityId} navigation={navigation} />);
  const policy = within(await screen.findByRole("region", { name: "Activity scoring policy" }));
  expect(await policy.findByText(/Scoring is configured when the Activity is published/)).toBeVisible();
  expect(policy.queryByRole("combobox")).toBeNull();
  expect(policy.queryByRole("button", { name: "Publish scoring policy" })).toBeNull();
});

it("preserves the policy read restriction for a manager with attendance permission alone", async () => {
  updateDb(db => {
    db.userPermissions = { ...db.userPermissions, "user-002": ["attendance.record"] };
  });
  expect(await attendanceApi.activity("UC21-B2-WORKSHOP")).toBeDefined();
  await expect(attendanceApi.scoringOptions("UC21-B2-WORKSHOP")).rejects.toMatchObject({ status: 403 });
});

it("retries the same conditional confirmation after an uncertain result and requires a fresh review after 412", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "real");
  const activity = (await attendanceApi.activity(activityId)).activity;
  const requests: { etag: string | null; body: unknown }[] = [];
  let current = '"review-one"';
  let published = false;
  server.use(http.get(api + `/activities/${activityId}/proposal`, () => Response.json({ success: true, data: {
    activity: { ...activity, resultState: published ? "verified" : "pending_verification", latestVersion: published ? 1 : null },
    hasProposal: true, canConfirm: true, blockers: [], participantCount: 0, addedCount: 0, removedCount: 0, unchangedCount: 0,
    items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 0 },
  } }, { headers: { ETag: current } })));
  server.use(http.post(api + `/activities/${activityId}/versions`, async ({ request }) => {
    requests.push({ etag: request.headers.get("If-Match"), body: await request.json() });
    if (requests.length === 1) return Response.json({ success: false, code: "SERVICE_UNAVAILABLE" }, { status: 503 });
    if (requests.length === 2) {
      current = '"review-two"';
      return Response.json({ success: false, code: "PRECONDITION_FAILED" }, { status: 412 });
    }
    published = true;
    return Response.json({ success: true, data: { summary: { version: 1 } } });
  }));
  render(<AttendanceActivityView activityId={activityId} navigation={navigation} />);
  expect(await screen.findByRole("button", { name: "Confirm participation" })).toBeEnabled();
  click("Confirm participation");
  click("Publish official result");
  expect(await screen.findByText(/outcome is uncertain/)).toBeVisible();
  click("Retry the same confirmation");
  expect(await screen.findByText(/reviewed evidence changed/)).toBeVisible();
  await waitFor(() => expect(button("Confirm participation")).toBeEnabled());
  click("Confirm participation");
  click("Publish official result");
  expect(await screen.findByText("Confirmed version 1")).toBeVisible();
  expect(await screen.findByText("Official version 1")).toBeVisible();
  expect(requests).toEqual([
    { etag: '"review-one"', body: { confirmed: true } }, { etag: '"review-one"', body: { confirmed: true } },
    { etag: '"review-two"', body: { confirmed: true } },
  ]);
});

it.each([
  ["required_numeric_base", "en", "Eligible participation earns the approved base award."],
  ["participation_only", "en", "This confirmation records participation without awarding base points."],
  ["outcome_deferred", "vi", "Xác nhận này ghi nhận tham gia. Điểm phụ thuộc vào kết quả được phê duyệt sau."],
])("displays the approved %s scoring mode on the proposal", async (scoringMode, lang, label) => {
  const activity = (await attendanceApi.activity(activityId)).activity;
  server.use(http.get(api + `/activities/${activityId}/proposal`, () => Response.json({ success: true, data: {
    activity, hasProposal: true, canConfirm: true, scoringMode, blockers: [], participantCount: 0,
    addedCount: 0, removedCount: 0, unchangedCount: 0, items: [],
    pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 },
  } }, { headers: { ETag: '"approved"' } })));
  render(<AttendanceActivityView activityId={activityId} navigation={readAttendanceQuery({}, lang)} />);
  expect(await screen.findByText(label)).toBeVisible();
});

it("recovers a proposal read failure and displays a valid empty proposal", async () => {
  const activity = (await attendanceApi.activity(activityId)).activity;
  let calls = 0;
  server.use(http.get(api + `/activities/${activityId}/proposal`, () => {
    if (++calls === 1) return Response.json({ success: false, code: "SERVICE_UNAVAILABLE" }, { status: 503 });
    return Response.json({ success: true, data: { activity, hasProposal: true, canConfirm: false,
      blockers: ["SCORING_CONFIGURATION_REQUIRED", "AWARD_INTEGRATION_UNAVAILABLE"], participantCount: 0,
      addedCount: 0, removedCount: 0, unchangedCount: 0, items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } } },
    { headers: { ETag: '"empty"' } });
  }));
  render(<AttendanceActivityView activityId={activityId} navigation={navigation} />);
  const results = within(await screen.findByRole("region", { name: m.results }));
  expect(await results.findByText(m.failure)).toBeVisible();
  fireEvent.click(results.getByRole("button", { name: m.retry }));
  expect(await results.findByText("No registered students to evaluate")).toBeVisible();
});

it("publishes the dedicated mock fixture through the Vietnamese and English dialogs", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  const id = "UC21-E1-CONFIRM";
  const save = async (session: string, registrationIds: string[], operation: "create" | "replace" = "create") => {
    const draft = await attendanceApi.create(id, session, { operation, registrationIds });
    return attendanceApi.confirm(draft, { confirmed: true, reason: "Fixture change", acknowledgeDestructive: true });
  };
  await save("860", ["61"]);
  await save("861", []);
  const viView = render(<AttendanceActivityView activityId={id} navigation={readAttendanceQuery({})} />);
  fireEvent.click(await screen.findByRole("button", { name: "Xác nhận tham gia" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Công bố kết quả chính thức" }));
  expect(await screen.findByText("Phiên bản chính thức 1")).toBeVisible();
  viView.unmount();

  await save("860", [], "replace");
  render(<AttendanceActivityView activityId={id} navigation={navigation} />);
  fireEvent.click(await screen.findByRole("button", { name: "Reconfirm participation" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish official result" }));
  expect(await screen.findByText("Official version 2")).toBeVisible();
  expect((await attendanceApi.version(id, 2, 1)).items).toEqual([]);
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
    expect(screen.queryByRole("button",{name:`${m.pickStudent} ${first}`})).toBeNull();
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
    expect(screen.queryByRole("button", {name:m.delete})).toBeNull();
    expect(screen.queryByRole("button", {name:m.replace})).toBeNull();
    expect((await attendanceApi.snapshot(activityId, sessionId)).data.session.listState).toBe("saved_empty");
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

it("requires acknowledgement for mixed additions and removals without whole-list buttons", async () => {
  const draft = await attendanceApi.create(activityId, sessionId, { operation: "create", registrationIds: ["1"] });
  await attendanceApi.confirm(draft, { confirmed: true });
  openEditor();
  const [first,second]=names();
  await screen.findByRole("button", { name: m.remove+" "+first });
  click(m.remove+" "+first);
  await pick(second);
  await review();
  expect(button(m.confirm)).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", {name:m.acknowledge}));
  await submit();
  expect((await attendanceApi.snapshot(activityId,sessionId)).data.items.map(row=>row.student.registrationId)).toEqual(["2"]);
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
  const initial = (await attendanceApi.snapshot(id, "820")).data.items;
  const expectedRemaining = initial.slice(0, 10).map(row => row.student.registrationId).sort();
  expect(expectedRemaining).toHaveLength(10);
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
  const remaining = (await attendanceApi.snapshot(id, "820")).data.items;
  expect(remaining.map(row => row.student.registrationId).sort()).toEqual(expectedRemaining);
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


it("offers both template downloads beside file import in Vietnamese", async () => {
  const viCopy = attendanceB2.vi;
  render(<AttendanceSessionView activityId={activityId} sessionId={sessionId} navigation={readAttendanceQuery({})} />);
  expect(await screen.findByRole("button", { name: viCopy.import })).toBeEnabled();
  await userEvent.click(screen.getByText(viCopy.templates, { selector: "summary" }));
  for (const [format, label] of [["csv", viCopy.csv], ["xlsx", viCopy.xlsx]]) {
    const link = screen.getByRole("link", { name: label });
    expect(link).toHaveAttribute("download");
    expect(link).toHaveAttribute("href", "/templates/attendance-import-template." + format);
  }
});

it("uses the supplied interface locale rather than the URL language", () => {
  const navigation = readAttendanceQuery({ lang: "en", q: "Lab", view: "list" }, "vi");
  expect(navigation.locale).toBe("vi");
  expect(readAttendanceQuery({ lang: "vi" }, "en").locale).toBe("en");
  expect(attendanceHref(navigation)).toBe("/manager/attendance-result?q=Lab&view=list");
  expect(attendanceHref(readAttendanceQuery({}, "en"))).toBe("/manager/attendance-result");
});

it.each([true,false])("uses the explicit official Base capability (%s)", async officialBaseConfirmation => {
  const scoringMode = "required_numeric_base";
  const activity = (await attendanceApi.activity(activityId)).activity;
  server.use(http.get(api + `/activities/${activityId}/proposal`, () => Response.json({ success: true, data: {
    activity, hasProposal: true, canConfirm: true, ruleBoundScoring: true, officialBaseConfirmation, scoringMode, blockers: [], participantCount: 0,
    addedCount: 0, removedCount: 0, unchangedCount: 0, items: [],
    pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 },
  } }, { headers: { ETag: '"approved"' } })));

  render(<AttendanceActivityView activityId={activityId} navigation={readAttendanceQuery({}, "en")} />);
  expect(await screen.findByRole("button",{ name:"Confirm participation" })).toBeVisible();
  expect(Boolean(screen.queryByRole("button",{ name:"Verify participation score conditions" }))).toBe(!officialBaseConfirmation);
});
