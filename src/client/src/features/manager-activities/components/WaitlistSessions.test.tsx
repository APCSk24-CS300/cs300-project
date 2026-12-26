import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";
import { activityFormSchema, EMPTY_SESSION, emptyForm } from "@/features/manager-activities/mappers/activity-form";
import { renderWithProviders, screen, signInAs } from "../../../../tests/test-utils";

// UI-020: a waiting list must not block saving once a second session is added (BR-REG-26).
describe("waiting list and the number of sessions", () => {
  it("adding a second session clears the waiting list, and removing it lets the manager turn it back on", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<CreateActivityView />, { route: "/manager/activities/new" });
    const box = await screen.findByRole("checkbox", { name: /Enable a waiting list/ });
    const add = screen.getByRole("button", { name: "Add a session" });
    await userEvent.click(add);
    await userEvent.click(box);
    expect(box).toBeChecked();

    await userEvent.click(add);
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("The waiting list was turned off");

    await userEvent.click(screen.getByRole("button", { name: /Remove session 2/i }));
    expect(box).toBeEnabled();
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(box).toBeChecked();
  });

  it("the form refuses a waiting list with several sessions before sending", () => {
    const values = { ...emptyForm("ORG-1"), title: "Two days", waitlistEnabled: true, sessions: [{ ...EMPTY_SESSION }, { ...EMPTY_SESSION }] };
    const result = activityFormSchema.safeParse(values);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path[0] === "waitlistEnabled")).toBe(true);
    const single = activityFormSchema.safeParse({ ...values, sessions: [{ ...EMPTY_SESSION }] });
    expect(single.error?.issues.some((issue) => issue.path[0] === "waitlistEnabled") ?? false).toBe(false);
  });
});
