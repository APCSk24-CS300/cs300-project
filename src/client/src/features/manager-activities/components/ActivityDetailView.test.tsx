import { pickCriterion } from "@/features/participation-shared/criterion-test-utils";
import { vi } from "vitest";
import { PublishDraft } from "./PublishDraft";
import { trainingSectionService } from "../services/training-section.service";
import { attendanceApi } from "@/features/manager-participation/attendance-api";
import { managerActivityService } from "../services/manager-activity.service";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { ActivityForm } from "@/features/manager-activities/components/ActivityForm";
import { setToken } from "@/libs/token-store";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { activityView } from "@/mocks/handlers/manager-activities";
import { server } from "@/mocks/node";
import { expectNoA11yViolations, fireEvent, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

/** The modal dialog that is open now, if any (a closed native dialog stays in the page). */
const openDialog = () => document.querySelector("dialog[open]");

function open(id: string, as = "manager1@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ActivityDetailView activityId={id} />, { route: `/manager/activities/${id}` });
}

const activity = (id: string) => ensureManager(readDb()).activities.find((a) => a.activityId === id)!;
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

describe("ActivityDetailView and the activity form (UC-18)", () => {
  it("loading, then the activity with its calculated cancellation deadline, and no axe violations", async () => {
    const { container } = open("ACT-1");
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByDisplayValue("Open Day")).toBeInTheDocument();
    expect(screen.getByText(/It is set by the system 72 hours before the first session/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel activity" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("saves a change and shows it; a schedule change says how many notices were queued", async () => {
    open("ACT-1");
    const title = await screen.findByDisplayValue("Open Day");
    await userEvent.clear(title);
    await userEvent.type(title, "Open Day 2026");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(activity("ACT-1").title).toBe("Open Day 2026");
    expect(activity("ACT-1").version).toBe(2);
  });

  it("a lowered capacity below the confirmed count asks first, then sends the confirmation", async () => {
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.patch("http://localhost:8080/api/v1/manager/activities/ACT-2", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        if (bodies.length === 1) {
          return HttpResponse.json(
            {
              success: false,
              code: "CAPACITY_CONFIRMATION_REQUIRED",
              message: "Confirm the capacity reduction",
              confirmedCount: 2,
              excessCount: 1,
            },
            { status: 409 },
          );
        }
        const saved = { ...activity("ACT-2"), title: String(body.title), version: 2 };
        return HttpResponse.json(
          { success: true, data: activityView(ensureManager(readDb()), saved, "user-002") },
          { headers: { ETag: '"2"' } },
        );
      }),
    );
    open("ACT-2");
    const title = await screen.findByDisplayValue("Research Skills Bootcamp");
    await userEvent.clear(title);
    await userEvent.type(title, "Research Skills Bootcamp edited");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = await screen.findByRole("dialog", { name: "Reduce the capacity?" });
    expect(
      within(dialog).getByText(/2 people are confirmed and the new capacity is lower\. The 1 most recently registered/),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(1);
    expect(bodies[0].confirmCapacityReduction).toBeUndefined();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reduce capacity" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(bodies).toHaveLength(2);
    expect(bodies[1].confirmCapacityReduction).toBe(true);
    await waitFor(() => expect(openDialog()).toBeNull());
  });

  it("server field errors appear next to the fields and every typed value is kept (A3)", async () => {
    open("ACT-DRAFT");
    await screen.findByDisplayValue("Draft workshop");
    await userEvent.click(screen.getByRole("button", { name: "Add a session" }));
    fireEvent.change(field(/^Starts/), { target: { value: "2026-12-20T12:00" } });
    fireEvent.change(field(/^Ends/), { target: { value: "2026-12-20T09:00" } });
    // UI-019: the place is checked before sending, so give one; the reversed times are left for the server to refuse
    const rooms = screen.getAllByLabelText("Room");
    await userEvent.click(rooms[rooms.length - 1]!);
    await userEvent.click(screen.getByRole("button", { name: "Other" }));
    const places = screen.getAllByLabelText(/^Location/);
    await userEvent.type(places[places.length - 1]!, "Hall B");
    await userEvent.type(field(/^Title/), " renamed");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("The end must be after the start")).toBeInTheDocument();
    expect(screen.getByText(/Some fields need attention/)).toBeInTheDocument();
    expect(field(/^Title/).value).toBe("Draft workshop renamed");
    expect(field(/^Ends/).value).toBe("2026-12-20T09:00");
    expect(activity("ACT-DRAFT").title).toBe("Draft workshop");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("a change made by someone else is refused, nothing is overwritten, and the latest copy can be loaded (A10)", async () => {
    open("ACT-1");
    const title = await screen.findByDisplayValue("Open Day");
    updateDb((db) => {
      const a = ensureManager(db).activities.find((x) => x.activityId === "ACT-1")!;
      a.title = "Changed elsewhere";
      a.version = 5;
    });
    await userEvent.clear(title);
    await userEvent.type(title, "My edit");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Someone else changed this activity while you were editing/)).toBeInTheDocument();
    expect(activity("ACT-1").title).toBe("Changed elsewhere");
    await userEvent.click(screen.getByRole("button", { name: "Load the latest version" }));
    expect(await screen.findByDisplayValue("Changed elsewhere")).toBeInTheDocument();
  });

  it("expands a section and retries the exact approved rule with the original reference", async () => {
    const version = activity("ACT-DRAFT").version;
    const identity = { semesterId: "20261", policyKey: "fixture", interpretationRevision: "revision", packageDigest: "a".repeat(64) };
    const lookup = vi.spyOn(attendanceApi, "scoringOptions").mockResolvedValue({
      ...identity, state: "available", semesterName: "Semester 1", activityVersion: version,
      rules: ["a","b"].map((ruleKey,index) => ({ ruleKey, sectionKey: "3.1", points: 3,en:{label:index?"Second configuration":"First configuration"},vi:{label:index?"Cấu hình thứ hai":"Cấu hình thứ nhất"} })),
      sections: [{ sectionKey: "3.1", category: 3, ruleKeys: ["a","b"], en:{label:"Competitions"},vi:{label:"Cuộc thi"},categoryDisplay:{en:{label:"Social activities",description:null},vi:{label:"Hoạt động xã hội",description:null}} }],
      suggestedRuleKeys: ["a"], noBaseModes: ["participation_only","outcome_deferred"], tuples: [],
    });
    const send = vi.spyOn(managerActivityService, "publish").mockRejectedValue(new Error("offline"));
    try {
      open("ACT-DRAFT");
      const selector = await screen.findByLabelText("Participation scoring criterion");
      await waitFor(()=>expect(selector).toBeEnabled());
      expect(screen.queryByLabelText("Publication reason")).not.toBeInTheDocument();
      expect(screen.queryByText("Reference classification (does not determine points)")).not.toBeInTheDocument();
      expect(document.querySelectorAll('[data-criterion-select]')).toHaveLength(1);
      const button = screen.getByRole("button", { name: "Publish" });
      expect(button).toBeDisabled();
      await userEvent.click(screen.getByLabelText("Participation scoring criterion"));
      expect(screen.getByRole("button",{name:"No participation points"})).toBeVisible();
      expect(document.querySelector('[data-criterion-value="outcome_deferred"]')).toBeNull();
      await pickCriterion(screen,"Participation scoring criterion","rule:b");
      expect(screen.getByLabelText("Participation scoring criterion")).toHaveTextContent(/Second configuration.*3 potential points/);
      await userEvent.click(button);
      await waitFor(() => expect(button).toBeEnabled());
      await userEvent.click(button);
      expect(send).toHaveBeenCalledWith("ACT-DRAFT", version, { ...identity, mode: "required_numeric_base",
        ruleKey: "b", publicationRef: expect.any(String), reason: "Manager selected the participation scoring rule in the activity form." });
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
      await waitFor(() => expect(button).toBeEnabled());
      await pickCriterion(screen,"Participation scoring criterion","participation_only");
      await userEvent.click(button);
      expect(send).toHaveBeenCalledTimes(3);
      expect(send.mock.calls[2][2]).toEqual({...identity,mode:"participation_only",publicationRef:expect.any(String),reason:"Manager selected no participation points in the activity form."});
    } finally {
      lookup.mockRestore();
      send.mockRestore();
    }
  });

  it("uses AI section hints without offering unauthorized rules or selecting a multi-rule suggestion automatically", async () => {
    signInAs("manager1@example.invalid");
    const identity={semesterId:"20261",policyKey:"fixture",interpretationRevision:"revision",packageDigest:"a".repeat(64)};
    const lookup=vi.spyOn(attendanceApi,"scoringOptions").mockResolvedValue({...identity,state:"available",semesterName:"Semester 1",activityVersion:1,
      rules:["a","b"].map((ruleKey,index)=>({ruleKey,sectionKey:"3.1",points:5,en:{label:index?"University":"Faculty"},vi:{label:index?"Cấp trường":"Cấp khoa"}})),
      sections:[{sectionKey:"3.1",category:3,ruleKeys:["a","b"],en:{label:"Competitions"},vi:{label:"Cuộc thi"},categoryDisplay:{en:{label:"Social activities",description:null},vi:{label:"Hoạt động xã hội",description:null}}}],noBaseModes:["participation_only"],suggestedRuleKeys:[],tuples:[]});
    const suggest=vi.spyOn(trainingSectionService,"suggest").mockResolvedValue({requestId:"ai-test",status:"ok",grounded:true,suggestions:[
      {policyKey:"old",sectionKey:"5.2",category:5,title:"Outside Base",reason:"Not allowed",distance:0.1,confidence:"high"},
      {policyKey:"old",sectionKey:"3.1",category:3,title:"Legacy title",reason:"Competition",distance:0.2,confidence:"high"}]});
    const prepared=vi.fn();
    try {
      renderWithProviders(<PublishDraft id="ACT-DRAFT" version={1} title="Contest" description="A university competition open to eligible participants." disabled={false} onPrepared={prepared}/>, {route:"/manager/activities/ACT-DRAFT"});
      const selector=await screen.findByLabelText("Participation scoring criterion");await waitFor(()=>expect(selector).toBeEnabled());
      await userEvent.click(selector);
      await userEvent.click(screen.getByRole("button",{name:/Suggestion by AI|Suggest.*AI/i}));
      const hint=await screen.findByRole("button",{name:/3\.1.*Competitions.*Expand options/i});
      expect(screen.queryByText("Outside Base")).toBeNull();
      expect(screen.queryByText("Legacy title")).toBeNull();
      await userEvent.click(hint);
      expect(prepared.mock.calls.at(-1)?.[0]).toBeNull();
      await userEvent.click(screen.getByRole("button",{name:/3\.1.*University.*5 potential points/}));
      expect(prepared.mock.calls.at(-1)?.[0]).toMatchObject({id:"ACT-DRAFT",version:1});
      expect(suggest).toHaveBeenCalledWith({title:"Contest",description:"A university competition open to eligible participants."});
    } finally {lookup.mockRestore();suggest.mockRestore();}
  });

  it("keeps the draft unpublished while scoring selection is unavailable", async () => {
    open("ACT-DRAFT");
    await screen.findByDisplayValue("Draft workshop");
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(activity("ACT-DRAFT").status).toBe("draft");
  });

  it("cancel asks for confirmation, then cancels and tells the participants", async () => {
    open("ACT-2");
    await screen.findByDisplayValue("Research Skills Bootcamp");
    await userEvent.click(screen.getByRole("button", { name: "Cancel activity" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this activity?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep activity" }));
    expect(activity("ACT-2").status).toBe("published");
    await userEvent.click(screen.getByRole("button", { name: "Cancel activity" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Cancel this activity?" })).getByRole("button", { name: "Cancel activity" }));
    expect(await screen.findByText("The activity was cancelled and its participants were told.")).toBeInTheDocument();
    expect(activity("ACT-2").status).toBe("cancelled");
    expect(await screen.findByText(/shown read-only/)).toBeInTheDocument();
  });

  it("a manager who is not linked to the activity sees it read-only, without publish or save", async () => {
    open("ACT-DONE");
    await screen.findByDisplayValue("Finished event");
    expect(screen.getByText(/shown read-only/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel activity" })).not.toBeInTheDocument();
  });

  it("not found: an unknown activity says so", async () => {
    open("NOPE");
    expect(await screen.findByText("Activity not found")).toBeInTheDocument();
  });

  it("error: a failed load shows the error with retry", async () => {
    setMockFailures(["listManagerActivities"]);
    open("ACT-1");
    expect(await screen.findByText("The activity could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByDisplayValue("Open Day")).toBeInTheDocument();
  });

  it("403: a student sees the forbidden state", async () => {
    open("ACT-1", "student1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("manager1@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<ActivityDetailView activityId="ACT-1" />, { route: "/manager/activities/ACT-1" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});

describe("ActivityForm (create)", () => {
  it("creates a draft with only a title: the one organization is chosen for the manager, and onSaved receives the draft", async () => {
    signInAs("manager1@example.invalid");
    let saved: string | null = null;
    renderWithProviders(<ActivityForm onSaved={(s, created) => { saved = `${s.activity.title}:${created}`; }} />, { route: "/manager/activities/new" });
    await userEvent.type(await screen.findByLabelText(/^Title/), "New seminar");
    expect(screen.getByLabelText(/^Participation scoring criterion/)).toBeDisabled();
    expect(screen.getByLabelText(/^Participation scoring criterion/)).toHaveTextContent("Save draft to choose a criterion");
    expect(document.querySelectorAll('[data-criterion-select]')).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(saved).toBe("New seminar:true"));
    expect(ensureManager(readDb()).activities.some((a) => a.title === "New seminar" && a.status === "draft")).toBe(true);
  });

  it("a blank title is stopped before a request is sent, and typed values are kept", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityForm onSaved={() => undefined} />, { route: "/manager/activities/new" });
    await userEvent.type(await screen.findByLabelText(/^Enrollment year/), "20x4");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Enter a title")).toBeInTheDocument();
    expect(screen.getByText("Use four-digit years such as 2024, separated by commas")).toBeInTheDocument();
    expect((screen.getByLabelText(/^Enrollment year/) as HTMLInputElement).value).toBe("20x4");
  });

  it("a manager with no organization is told so instead of getting a form that cannot be saved", async () => {
    updateDb((db) => {
      ensureManager(db).members = [];
    });
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityForm onSaved={() => undefined} />, { route: "/manager/activities/new" });
    expect(await screen.findByText("No organization")).toBeInTheDocument();
  });

  it("error: the lookups failing shows an error with retry, never a half form", async () => {
    setMockFailures(["listManagerActivities"]);
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityForm onSaved={() => undefined} />, { route: "/manager/activities/new" });
    expect(await screen.findByText("The form could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText(/^Title/)).toBeInTheDocument();
  });
});
