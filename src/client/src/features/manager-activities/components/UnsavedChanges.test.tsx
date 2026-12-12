import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";
import { fireEvent, mockRouter, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

const openDialog = () => document.querySelector("dialog[open]");

function page(view: "edit" | "create") {
  signInAs("manager1@example.invalid");
  return renderWithProviders(
    <>
      <a href="/manager/dashboard">Dashboard</a>
      {view === "edit" ? <ActivityDetailView activityId="ACT-1" /> : <CreateActivityView />}
    </>,
    { route: view === "edit" ? "/manager/activities/ACT-1" : "/manager/activities/new" },
  );
}
/** Click the link and report whether the page let the navigation go on (the test then stops jsdom from really navigating). */
function clickDashboard(): boolean {
  const link = screen.getByRole("link", { name: "Dashboard" });
  let allowed = false;
  link.addEventListener("click", (event) => {
    allowed = !event.defaultPrevented;
    event.preventDefault();
  }, { once: true });
  fireEvent.click(link);
  return allowed;
}

describe("unsaved changes warning (manager activity form)", () => {
  it("nothing typed: leaving is not held back and no dialog appears", async () => {
    page("edit");
    await screen.findByDisplayValue("Open Day");
    expect(clickDashboard()).toBe(true);
    expect(openDialog()).toBeNull();
  });

  it("after a change, a link is held back; Continue editing keeps the page and the typed text", async () => {
    page("edit");
    const title = await screen.findByDisplayValue("Open Day");
    await userEvent.type(title, " plus");
    expect(clickDashboard()).toBe(false);
    const dialog = openDialog()!;
    expect(dialog).toHaveTextContent("Unsaved changes");
    await userEvent.click(screen.getByRole("button", { name: "Continue editing" }));
    await waitFor(() => expect(openDialog()).toBeNull());
    expect(screen.getByDisplayValue("Open Day plus")).toBeInTheDocument();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it("Cancel changes and leave goes to the link", async () => {
    page("edit");
    await userEvent.type(await screen.findByDisplayValue("Open Day"), " plus");
    expect(clickDashboard()).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Cancel changes and leave" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/manager/dashboard");
  });

  it("closing or reloading the tab shows the browser warning only while there are unsaved changes", async () => {
    page("edit");
    const title = await screen.findByDisplayValue("Open Day");
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await userEvent.type(title, "!");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("after a successful save the warning is gone", async () => {
    page("edit");
    await userEvent.type(await screen.findByDisplayValue("Open Day"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(clickDashboard()).toBe(true);
    expect(openDialog()).toBeNull();
  });

  it("a new activity with typed text is also guarded", async () => {
    page("create");
    await userEvent.type(await screen.findByLabelText(/^Title/), "Draft idea");
    expect(clickDashboard()).toBe(false);
    expect(openDialog()).not.toBeNull();
  });
});
