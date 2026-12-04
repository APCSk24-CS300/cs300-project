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
  registrationClosesAt: null, startsAt: new Date("2026-12-06T01:00:00Z"), location: null,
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
    const { container } = renderWithProviders(<RegistrationProposal activities={activities} onDone={onDone} service={serviceWith(register)} />);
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

  it("Not now registers nothing and sends nothing", async () => {
    const register = vi.fn();
    const onDone = vi.fn();
    renderWithProviders(<RegistrationProposal activities={activities} onDone={onDone} service={serviceWith(register)} />);
    await userEvent.click(screen.getByRole("button", { name: ASSISTANT_CONTENT.proposalDismissLabel }));
    expect(screen.getByText(ASSISTANT_CONTENT.proposalDismissed)).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("cannot confirm with nothing ticked or while another answer is on its way", async () => {
    const { rerender } = renderWithProviders(<RegistrationProposal activities={[activities[0]!]} onDone={vi.fn()} disabled />);
    expect(screen.getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(1) })).toBeDisabled();
    rerender(<RegistrationProposal activities={[activities[0]!]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: ASSISTANT_CONTENT.proposalConfirmLabel(0) })).toBeDisabled();
  });
});
