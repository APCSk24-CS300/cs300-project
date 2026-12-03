import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoA11yViolations, renderWithProviders, signInAs } from "../../../../tests/test-utils";
import { STORAGE_KEY } from "../preferences";
import { resetPreferences } from "../store";
import { setSystemTheme } from "../test-utils";
import { SettingsPage } from "./SettingsPage";

const ACCOUNTS = ["student1@example.invalid", "manager1@example.invalid", "admin@example.invalid"];

function setup(email = ACCOUNTS[0]) {
  signInAs(email);
  return renderWithProviders(<SettingsPage />, { route: "/settings" });
}

const group = (name: RegExp) => screen.getByRole("group", { name });
const radio = (groupName: RegExp, name: RegExp) => within(group(groupName)).getByRole("radio", { name });
const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetPreferences();
});

describe("SettingsPage: access and theme (US1)", () => {
  it.each(ACCOUNTS)("shows the same sections and theme choice for %s (FR-003, FR-004)", async (email) => {
    const { container } = setup(email);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Appearance" })).toBeInTheDocument();
    expect(radio(/^theme/i, /^system/i)).toBeChecked();
    expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("applies a theme at once and announces it without moving focus (FR-005, FR-011)", async () => {
    setup();
    const dark = radio(/^theme/i, /^dark/i);
    await userEvent.click(dark);
    expect(dark).toBeChecked();
    expect(dark).toHaveFocus();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(stored().theme).toBe("dark");
    expect(screen.getByText("Theme set to Dark.").closest('[role="status"]')).not.toBeNull();
  });

  it("removes the confirmation after a moment", () => {
    vi.useFakeTimers();
    setup();
    fireEvent.click(radio(/^theme/i, /^dark/i));
    expect(screen.getByText("Theme set to Dark.")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByText("Theme set to Dark.")).not.toBeInTheDocument();
  });

  it("shows the stored choice, not the default (screen state: loading)", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: "light" }));
    setup();
    expect(radio(/^theme/i, /^light/i)).toBeChecked();
  });

  it("follows the operating system while System is chosen (FR-005)", () => {
    const system = setSystemTheme("light");
    setup();
    act(() => system.change("dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("explains that choices will not be remembered when storage refuses them (FR-016)", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    setup();
    await userEvent.click(radio(/^theme/i, /^dark/i));
    expect(radio(/^theme/i, /^dark/i)).toBeChecked();
    expect(screen.getByText(/will not be remembered/i)).toBeInTheDocument();
  });
});
