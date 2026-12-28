import { act } from "@testing-library/react";
import { refreshTestLocale } from "../../../../tests/intl";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { trainingSectionService } from "@/features/manager-activities/services/training-section.service";
import { MANUAL_SECTION_REASON, TrainingSectionField } from "@/features/manager-activities/components/TrainingSectionField";
import { emptyForm, toPayload, type ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import { setMockFailures } from "@/mocks/db/store";
import { textToDoc } from "@/libs/rich-document";
import type { ActivityTrainingSection, TrainingSectionSuggestionResult } from "@/features/manager-activities/types/manager-activities";
import { ApiError } from "@/libs/api-client";
import { renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const BLOOD = "Ngày hội hiến máu tình nguyện cho sinh viên toàn trường, đăng ký hiến máu tại sảnh nhà I.";

/** The field inside a real form, with a button that reads what would be sent. */
function Harness({ description, onValues, saved }: { description: string; onValues?: (v: ActivityFormValues) => void; saved?: ActivityTrainingSection }) {
  const form = useForm<ActivityFormValues>({
    defaultValues: {
      ...emptyForm(), title: "Blood day", descriptionDoc: description ? textToDoc(description) : null,
      ...(saved ? { trainingPolicyKey: saved.policyKey, trainingSectionKey: saved.sectionKey, trainingSectionReason: saved.reason } : {}),
    },
  });
  return (
    <form>
      <TrainingSectionField control={form.control} setValue={form.setValue} readOnly={false} saved={saved ?? null} />
      <button type="button" onClick={() => onValues?.(form.getValues())}>Read values</button>
    </form>
  );
}

const trigger = () => screen.getByLabelText(/^Training policy section/);
async function openList() {
  await userEvent.click(trigger());
  return screen.findByRole("dialog", { name: "Choose a training policy section" });
}
async function listReady(panel: HTMLElement) {
  return within(panel).findByRole("button", { name: /^4\.1 · Voluntary blood donation/ });
}

describe("training policy section drop-down on the activity form (spec 010)", { timeout: 20_000 }, () => {
  it("lists every section below the AI line; the AI line waits for 20 characters of description", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<Harness description="Too short" />);
    expect(trigger()).toHaveTextContent("Choose a section");
    const panel = await openList();
    await listReady(panel);
    expect(within(panel).getByRole("button", { name: "Suggestion by AI" })).toBeDisabled();
    expect(within(panel).getByText(/Type at least 20 characters/)).toBeInTheDocument();
  });

  it("updates the open policy selector when the global locale changes", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<Harness description="Too short" />);
    const panel = await openList();
    await listReady(panel);
    act(() => { document.cookie = "locale=vi; Path=/"; refreshTestLocale(); });
    expect(screen.getByRole("dialog", { name: "Chọn mục quy định tính điểm rèn luyện" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Đề xuất bằng AI" })).toBeDisabled();
    expect(within(panel).getByText("Nhập ít nhất 20 ký tự mô tả trước.")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /^4\.1 · Voluntary blood donation/ })).toBeInTheDocument();
  });

  it("a section picked from the list is saved with the fixed reason", async () => {
    signInAs("manager1@example.invalid");
    let values: ActivityFormValues | null = null;
    renderWithProviders(<Harness description={BLOOD} onValues={(v) => { values = v; }} />);
    const panel = await openList();
    await userEvent.click(await within(panel).findByRole("button", { name: /^3\.3 · / }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent(/^3\.3 · /);
    await userEvent.click(screen.getByRole("button", { name: "Read values" }));
    expect(toPayload(values!).trainingSection).toEqual({ policyKey: "hcmus-1028-2020-v1", sectionKey: "3.3", reason: MANUAL_SECTION_REASON });
  });

  it("switches a Handbook selection's text without changing the saved policy, section or reason", async () => {
    const policyKey="hcmus-1028-2020-handbook-v1";
    const display={en:{label:"Seminar",description:"Academic seminar"},vi:{label:"Hội thảo",description:"Hội thảo học thuật"}};
    const list=vi.spyOn(trainingSectionService,"list").mockResolvedValue({policyKey,items:[
      {policyKey,sectionKey:"1.9",category:1,title:"English fallback",summary:"English summary",display},
    ]});
    let values: ActivityFormValues | null = null;
    try {
      renderWithProviders(<Harness description={BLOOD} onValues={v=>{ values=v; }} />);
      const panel=await openList();
      await userEvent.click(await within(panel).findByRole("button",{name:/1\.9 · Seminar/}));
      act(()=>{ document.cookie="locale=vi; Path=/"; refreshTestLocale(); });
      expect(screen.getByText("1.9 · Hội thảo")).toBeVisible();
      expect(screen.getByText("Hội thảo học thuật")).toBeVisible();
      await userEvent.click(screen.getByRole("button",{name:"Read values"}));
      expect(toPayload(values!).trainingSection).toEqual({policyKey,sectionKey:"1.9",reason:MANUAL_SECTION_REASON});
      expect(list).toHaveBeenCalledTimes(1);
    } finally {
      list.mockRestore();
    }
  });

  it("keeps a saved historical caption when the current policy reuses its section identifier", async () => {
    const policyKey="hcmus-1028-2020-handbook-v1";
    const list=vi.spyOn(trainingSectionService,"list").mockResolvedValue({policyKey,items:[
      {policyKey,sectionKey:"1.9",category:1,title:"Current section",summary:"Current summary"},
    ]});
    try {
      renderWithProviders(<Harness description={BLOOD} saved={{policyKey:"hcmus-1028-2020-v1",
        sectionKey:"1.9",title:"Saved section",classification:"confirmed",reason:"Original reason"}} />);
      const panel=await openList();
      const current=await within(panel).findByRole("button",{name:/Current section/});
      expect(current).toHaveAttribute("aria-pressed","false");
      expect(trigger()).toHaveTextContent("1.9 · Saved section");
    } finally {
      list.mockRestore();
    }
  });

  it("Suggestion by AI puts up to three sections above the line and goes away; picking one keeps the AI reason", async () => {
    signInAs("manager1@example.invalid");
    let values: ActivityFormValues | null = null;
    renderWithProviders(<Harness description={BLOOD} onValues={(v) => { values = v; }} />);
    const panel = await openList();
    await listReady(panel);
    await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
    const group = await within(panel).findByRole("group", { name: "Suggested sections" });
    expect(within(panel).queryByRole("button", { name: "Suggestion by AI" })).not.toBeInTheDocument();
    const picks = within(group).getAllByRole("button", { pressed: false });
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.length).toBeLessThanOrEqual(3);
    expect(picks[0]).toHaveTextContent("4.1 · Voluntary blood donation");
    expect(picks[0]).toHaveTextContent(/Strong match|Possible match/);

    await userEvent.click(picks[0]!);
    expect(trigger()).toHaveTextContent("4.1 · Voluntary blood donation");
    await userEvent.click(screen.getByRole("button", { name: "Read values" }));
    const sent = toPayload(values!).trainingSection!;
    expect(sent).toMatchObject({ policyKey: "hcmus-1028-2020-v1", sectionKey: "4.1" });
    expect(sent.reason).not.toBe(MANUAL_SECTION_REASON);

    // reopening keeps the suggestions above the line
    const again = await openList();
    expect(within(again).getByRole("group", { name: "Suggested sections" })).toBeInTheDocument();
  });

  it("shows a working animation while the AI thinks, then says it is done, also under the closed field", async () => {
    signInAs("manager1@example.invalid");
    let resolve: (r: TrainingSectionSuggestionResult) => void = () => {};
    const suggest = vi.spyOn(trainingSectionService, "suggest").mockImplementation(() => new Promise((r) => { resolve = r; }));
    try {
      renderWithProviders(<Harness description={BLOOD} />);
      const panel = await openList();
      await listReady(panel);
      await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
      expect(await within(panel).findByText(/The AI is reading your description/)).toBeInTheDocument();
      expect(within(panel).getByRole("progressbar")).toBeInTheDocument();
      act(() => resolve({
        requestId: "r1", status: "ok", grounded: true, notice: "server text",
        suggestions: [{ policyKey: "hcmus-1028-2020-v1", sectionKey: "4.1", category: 4, title: "Voluntary blood donation",
          reason: "A blood donation day.", distance: 0.1, confidence: "high" }],
      }));
      expect(await within(panel).findByText(/Done\. The AI found 1 section that may fit\./)).toBeInTheDocument();
      expect(within(panel).queryByText("server text")).not.toBeInTheDocument();
      expect(within(panel).queryByRole("progressbar")).not.toBeInTheDocument();

      await userEvent.click(document.body);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByText("AI suggestions are ready. Open the list to see them.")).toBeInTheDocument();
    } finally {
      suggest.mockRestore();
    }
  });

  it("explains a failed request in plain words and lets the manager ask again after an answer", async () => {
    signInAs("manager1@example.invalid");
    const suggest = vi.spyOn(trainingSectionService, "suggest")
      .mockRejectedValueOnce(new ApiError({ status: 0, code: "NETWORK_ERROR" }))
      .mockResolvedValue({ requestId: "r2", status: "no_match", grounded: false, notice: "", suggestions: [] });
    try {
      renderWithProviders(<Harness description={BLOOD} />);
      const panel = await openList();
      await listReady(panel);
      await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
      expect(await within(panel).findByText(/Could not reach the server/)).toBeInTheDocument();
      await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
      expect(await within(panel).findByText(/No section matches this description/)).toBeInTheDocument();
      await userEvent.click(within(panel).getByRole("button", { name: "Ask the AI again" }));
      await waitFor(() => expect(suggest).toHaveBeenCalledTimes(3));
    } finally {
      suggest.mockRestore();
    }
  });

  it("an unrelated description gets the closest sections marked as weak, with a warning", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<Harness description="Zzzz qqqq xxxx wwww yyyy vvvv" />);
    const panel = await openList();
    await listReady(panel);
    await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
    expect(await within(panel).findByText(/No section matches well/)).toBeInTheDocument();
    expect(within(panel).getAllByText("Weak match").length).toBeGreaterThan(0);
  });

  it("when the AI is unavailable the list still works", async () => {
    signInAs("manager1@example.invalid");
    setMockFailures(["suggestTrainingSections:unavailable"]);
    renderWithProviders(<Harness description={BLOOD} />);
    const panel = await openList();
    await listReady(panel);
    await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
    expect(await within(panel).findByText(/AI suggestions are not available right now/)).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: /^4\.2 · / }));
    expect(trigger()).toHaveTextContent(/^4\.2 · /);
  });

  it("when the AI is busy the AI line counts down the seconds the server gave", async () => {
    signInAs("manager1@example.invalid");
    setMockFailures(["suggestTrainingSections:rate-limited"]);
    renderWithProviders(<Harness description={BLOOD} />);
    const panel = await openList();
    await listReady(panel);
    await userEvent.click(within(panel).getByRole("button", { name: "Suggestion by AI" }));
    const busy = await within(panel).findByRole("button", { name: /^Suggestion by AI \(try again in \d+s\)$/ });
    expect(busy).toBeDisabled();
    expect(busy).toHaveTextContent(/try again in (42|41)s/);
    await waitFor(() => expect(within(panel).getByText(/The AI is busy/)).toBeInTheDocument());
  });

  it("No section clears the choice and sends null", async () => {
    signInAs("manager1@example.invalid");
    let values: ActivityFormValues | null = null;
    renderWithProviders(<Harness description={BLOOD} onValues={(v) => { values = v; }} />);
    let panel = await openList();
    await userEvent.click(await within(panel).findByRole("button", { name: /^3\.3 · / }));
    panel = await openList();
    await userEvent.click(within(panel).getByRole("button", { name: "No section" }));
    expect(trigger()).toHaveTextContent("Choose a section");
    await userEvent.click(screen.getByRole("button", { name: "Read values" }));
    expect(toPayload(values!).trainingSection).toBeNull();
  });

  it("Escape closes the list and gives focus back to the field", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<Harness description={BLOOD} />);
    const panel = await openList();
    await listReady(panel);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });

  it("the arrow keys move between the entries of the open list and wrap around", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<Harness description={BLOOD} />);
    const panel = await openList();
    await listReady(panel);
    const ai = within(panel).getByRole("button", { name: "Suggestion by AI" });
    const entries = within(panel).getAllByRole("button");
    await userEvent.keyboard("{ArrowDown}");
    expect(ai).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(within(panel).getByRole("button", { name: "No section" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(ai).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(entries[entries.length - 1]).toHaveFocus();
  });

  it("choosing the saved section again keeps its saved reason", async () => {
    signInAs("manager1@example.invalid");
    const saved: ActivityTrainingSection = { policyKey: "hcmus-1028-2020-v1", sectionKey: "4.1", title: "Voluntary blood donation", classification: "proposed", reason: "Saved AI reason about blood donation." };
    let values: ActivityFormValues | null = null;
    renderWithProviders(<Harness description={BLOOD} saved={saved} onValues={(v) => { values = v; }} />);
    expect(trigger()).toHaveTextContent("4.1 · Voluntary blood donation");
    let panel = await openList();
    await userEvent.click(await within(panel).findByRole("button", { name: /^3\.3 · / }));
    await userEvent.click(screen.getByRole("button", { name: "Read values" }));
    expect(toPayload(values!).trainingSection?.reason).toBe(MANUAL_SECTION_REASON);
    panel = await openList();
    await userEvent.click(within(panel).getByRole("button", { name: /^4\.1 · / }));
    await userEvent.click(screen.getByRole("button", { name: "Read values" }));
    expect(toPayload(values!).trainingSection).toEqual({ policyKey: "hcmus-1028-2020-v1", sectionKey: "4.1", reason: saved.reason });
  });

  it("loads the section list only when the manager reaches for the field, not when the form opens", async () => {
    signInAs("manager1@example.invalid");
    const spy = vi.spyOn(trainingSectionService, "list");
    try {
      renderWithProviders(<Harness description={BLOOD} />);
      await new Promise((r) => setTimeout(r, 50));
      expect(spy).not.toHaveBeenCalled();
      const panel = await openList();
      await listReady(panel);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("the mapper trims the reason", () => {
    expect(toPayload({ ...emptyForm(), trainingPolicyKey: "p", trainingSectionKey: "3.3", trainingSectionReason: "  A workshop  " }).trainingSection)
      .toEqual({ policyKey: "p", sectionKey: "3.3", reason: "A workshop" });
  });
});
