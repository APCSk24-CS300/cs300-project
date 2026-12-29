import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RegistrationProposal } from "@/features/assistant/components/RegistrationProposal";
import { ASSISTANT_CONTENT } from "@/features/assistant/config/content";
import type { AssistantActivity } from "@/features/assistant/types/assistant";
import type { RegistrationService } from "@/features/registrations/services/registration.service";
import { ApiError } from "@/libs/api-client";
import { expectNoA11yViolations, renderWithProviders } from "../../../../tests/test-utils";

const act = (id: string, title: string): AssistantActivity => ({
  id, title, category: "Volunteering", organization: "Union", seatsLeft: 5,
  registrationClosesAt: null, startsAt: new Date("2026-12-06T01:00:00Z"), location: null, sessions: [],
});
const activities = [act("A1", "Green Summer"), act("A2", "Book Fair"), act("A3", "Chess Night")];
const serviceWith = (register: RegistrationService["register"]) => ({ register }) as unknown as RegistrationService;

describe("RegistrationProposal", () => {
  it("registers nothing until confirmed; untick to edit; reports each result and hands them back", async () => {
    const register = vi.fn()
      .mockResolvedValueOnce({ registration: { status: "confirmed" }, warnings: [] })
      .mockRejectedValueOnce(new ApiError({ status: 409, code: "INVALID_STATE", message: "This activity is full",
        details: [{ field: "activity", code: "ACTIVITY_FULL", message: "Full" }] }));
    const onDone = vi.fn();
    const { container } = renderWithProviders(<RegistrationProposal activities={activities} preselected={["A1", "A2", "A3"]} onDone={onDone} service={serviceWith(register)} />);
    const card = screen.getByRole("region", { name: ASSISTANT_CONTENT.proposalTitle });
    expect(register).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);

    await userEvent.click(within(card).getByRole("checkbox", { name: /Book Fair/ }));
    await userEvent.click(within(card).getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(2) }));

    expect(register.mock.calls.map((c) => c[0])).toEqual(["A1", "A3"]);
    expect(await within(card).findByText("Registered")).toBeInTheDocument();
    expect(within(card).getByText(/This activity is full\./)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: ASSISTANT_CONTENT.openActivityLabel })).toHaveAttribute("href", "/student/activities/A3");
    expect(onDone).toHaveBeenCalledWith([
      { activityId: "A1", title: "Green Summer", outcome: "confirmed" },
      { activityId: "A3", title: "Chess Night", outcome: "failed", reason: "This activity is full." },
    ]);
    expect(within(card).queryByRole("button", { name: /Register for/ })).not.toBeInTheDocument();
  });

  it("shows why each recommended activity was picked, and nothing for plain search results", async () => {
    const recommended: AssistantActivity[] = [
      { ...act("R1", "Campus Clean-Up"), recommendation: { kind: "missing_points", section: 2 } },
      { ...act("R2", "Chess Night"), recommendation: { kind: "preference" } },
      { ...act("R3", "Pottery Class"), recommendation: { kind: "suggestion" } },
      act("R4", "Book Fair"),
    ];
    const { container } = renderWithProviders(<RegistrationProposal activities={recommended} onDone={vi.fn()} service={serviceWith(vi.fn())} />);
    expect(screen.getByText("Based on your missing points in Section 2")).toBeInTheDocument();
    expect(screen.getByText("Based on your preference")).toBeInTheDocument();
    expect(screen.getByText("Suggested to try something new")).toBeInTheDocument();
    expect(screen.queryAllByText(/^Based on your|^Suggested to/)).toHaveLength(3);
    await expectNoA11yViolations(container);
  });

  it("marks alternatives that do not count toward the section the student asked about", async () => {
    const cards: AssistantActivity[] = [{ ...act("N1", "Campus Clean-Up"), notCountingTowardSection: "2" }, act("N2", "Book Fair")];
    const { container } = renderWithProviders(<RegistrationProposal activities={cards} onDone={vi.fn()} service={serviceWith(vi.fn())} />);
    expect(screen.getByText("Does not count toward Section 2")).toBeInTheDocument();
    expect(screen.queryAllByText(/^Does not count toward/)).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it("Not now registers nothing and sends nothing", async () => {
    const register = vi.fn();
    const onDone = vi.fn();
    renderWithProviders(<RegistrationProposal activities={activities} preselected={["A1", "A2", "A3"]} onDone={onDone} service={serviceWith(register)} />);
    await userEvent.click(screen.getByRole("button", { name: ASSISTANT_CONTENT.proposalDismissLabel }));
    expect(screen.getByText(ASSISTANT_CONTENT.proposalDismissed)).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("cannot confirm with nothing ticked or while another answer is on its way", async () => {
    const { rerender } = renderWithProviders(<RegistrationProposal activities={[activities[0]!]} preselected={["A1"]} onDone={vi.fn()} disabled />);
    expect(screen.getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(1) })).toBeDisabled();
    rerender(<RegistrationProposal activities={[activities[0]!]} preselected={["A1"]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(0) })).toBeDisabled();
  });

  it("a plain list starts with nothing ticked, has View links, no Not now, and full or closed activities cannot be ticked", async () => {
    const register = vi.fn().mockResolvedValue({ registration: { status: "confirmed" }, warnings: [] });
    const now = new Date("2026-12-04T00:00:00Z").getTime();
    const list = [
      act("A1", "Green Summer"),
      { ...act("A2", "Book Fair"), seatsLeft: 0 },
      { ...act("A3", "Chess Night"), registrationClosesAt: new Date("2026-12-01T00:00:00Z") },
    ];
    const { container } = renderWithProviders(
      <RegistrationProposal activities={list} onDone={vi.fn()} service={serviceWith(register)} now={now} />,
    );
    const card = screen.getByRole("region", { name: ASSISTANT_CONTENT.pickTitle });
    await expectNoA11yViolations(container);
    expect(within(card).getAllByRole("checkbox").map((b) => (b as HTMLInputElement).checked)).toEqual([false, false, false]);
    expect(within(card).getByRole("checkbox", { name: /Book Fair/ })).toBeDisabled();
    expect(within(card).getByRole("checkbox", { name: /Chess Night/ })).toBeDisabled();
    expect(within(card).getByText(ASSISTANT_CONTENT.fullLabel)).toBeInTheDocument();
    expect(within(card).getByText(ASSISTANT_CONTENT.closedLabel)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /View Green Summer/ })).toHaveAttribute("href", "/student/activities/A1");
    expect(within(card).queryByRole("button", { name: ASSISTANT_CONTENT.proposalDismissLabel })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(0) })).toBeDisabled();

    await userEvent.click(within(card).getByRole("checkbox", { name: /Green Summer/ }));
    await userEvent.click(within(card).getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(1) }));
    expect(register.mock.calls.map((c) => c[0])).toEqual(["A1"]);
  });

  it("shows earlier results instead of the checkboxes when the student comes back to the chat", () => {
    renderWithProviders(
      <RegistrationProposal
        activities={activities}
        preselected={["A1"]}
        onDone={vi.fn()}
        initialOutcomes={[{ activityId: "A1", title: "Green Summer", outcome: "confirmed" }]}
      />,
    );
    expect(screen.getByText("Registered")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Register for/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox").every((b) => (b as HTMLInputElement).disabled)).toBe(true);
  });

  it("will not tick two activities that overlap each other, so the second registration cannot fail on it", async () => {
    const at = (from: string, to: string) => [{ startsAt: new Date(from), endsAt: new Date(to) }];
    const list = [
      { ...act("A1", "Morning Talk"), sessions: at("2026-12-12T02:00:00Z", "2026-12-12T03:00:00Z") },
      { ...act("A2", "Late Morning Lab"), sessions: at("2026-12-12T02:30:00Z", "2026-12-12T04:00:00Z") },
      { ...act("A3", "Right After"), sessions: at("2026-12-12T03:00:00Z", "2026-12-12T04:00:00Z") },
    ];
    renderWithProviders(<RegistrationProposal activities={list} preselected={["A1", "A2"]} onDone={vi.fn()} />);
    expect((screen.getByRole("checkbox", { name: /^Morning Talk/ }) as HTMLInputElement).checked).toBe(true);
    const lab = screen.getByRole("checkbox", { name: /Late Morning Lab/ });
    expect(lab).not.toBeChecked();
    expect(lab).toBeDisabled();
    const warning = screen.getByText('Overlaps with "Morning Talk"');
    expect(warning).toHaveTextContent(ASSISTANT_CONTENT.overlapLabel("Morning Talk"));
    expect(warning).toHaveClass("text-warning");
    expect(screen.getByRole("checkbox", { name: /Right After/ })).toBeEnabled();

    await userEvent.click(screen.getByRole("checkbox", { name: /^Morning Talk/ }));
    expect(lab).toBeEnabled();
  });
});
