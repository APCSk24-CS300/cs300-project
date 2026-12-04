import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ActivityCards } from "@/features/assistant/components/ActivityCards";
import { ASSISTANT_CONTENT } from "@/features/assistant/config/content";
import type { AssistantActivity } from "@/features/assistant/types/assistant";
import type { RegistrationService } from "@/features/registrations/services/registration.service";
import { ApiError } from "@/libs/api-client";
import { expectNoA11yViolations, renderWithProviders } from "../../../../tests/test-utils";

const activity: AssistantActivity = {
  id: "ACT 1",
  title: "Campus Clean-Up Day",
  category: "Community Service",
  organization: "Student Volunteer Network",
  seatsLeft: 100,
  registrationClosesAt: new Date("2026-12-05T01:00:00Z"),
  startsAt: new Date("2026-12-06T01:00:00Z"),
  location: "Main Hall",
};

const serviceWith = (register: RegistrationService["register"]) => ({ register }) as unknown as RegistrationService;

describe("ActivityCards", () => {
  it("shows each activity with its details in Vietnam time and a link to its page", async () => {
    const { container } = renderWithProviders(<ActivityCards activities={[activity]} service={serviceWith(vi.fn())} />);
    const card = within(screen.getByRole("list", { name: ASSISTANT_CONTENT.activitiesLabel })).getByRole("listitem");
    expect(within(card).getByText("Campus Clean-Up Day")).toBeInTheDocument();
    expect(card).toHaveTextContent("100 seats left");
    expect(card).toHaveTextContent("Starts 06/12/2026, 08:00");
    expect(card).toHaveTextContent("Registration closes 05/12/2026, 08:00");
    expect(within(card).getByRole("link", { name: ASSISTANT_CONTENT.viewActivityLabel })).toHaveAttribute("href", "/student/activities/ACT%201");
    await expectNoA11yViolations(container);
  });

  it("registers through the registration service and shows the new status", async () => {
    const register = vi.fn().mockResolvedValue({ registration: { status: "confirmed", queuePosition: null }, warnings: [] });
    renderWithProviders(<ActivityCards activities={[activity]} service={serviceWith(register)} />);
    await userEvent.click(screen.getByRole("button", { name: ASSISTANT_CONTENT.registerLabel }));
    expect(register).toHaveBeenCalledWith("ACT 1", {});
    expect(await screen.findByText("Confirmed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ASSISTANT_CONTENT.registerLabel })).not.toBeInTheDocument();
  });

  it("explains a failed registration and points to the activity page", async () => {
    const register = vi.fn().mockRejectedValue(
      new ApiError({ status: 409, code: "INVALID_STATE", message: "This activity is full.", details: [{ field: "activity", code: "ACTIVITY_FULL", message: "Full" }] }),
    );
    renderWithProviders(<ActivityCards activities={[activity]} service={serviceWith(register)} />);
    await userEvent.click(screen.getByRole("button", { name: ASSISTANT_CONTENT.registerLabel }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This activity is full.");
    expect(within(alert).getByRole("link", { name: ASSISTANT_CONTENT.openActivityLabel })).toHaveAttribute("href", "/student/activities/ACT%201");
    expect(screen.getByRole("button", { name: ASSISTANT_CONTENT.registerLabel })).toBeEnabled();
  });
});
