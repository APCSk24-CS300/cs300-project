import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoA11yViolations, renderWithProviders, signInAs } from "../../../../tests/test-utils";
import { prefersReducedMotion } from "@/hooks/useReducedMotion";
import { getToken } from "@/libs/token-store";
import { LOCALE_COOKIE } from "@/i18n/config";
import { refreshTestLocale } from "../../../../tests/intl";
import { STORAGE_KEY } from "../preferences";
import { resetPreferences } from "../store";
import { setSystemTheme } from "../test-utils";
import { SettingsPage } from "./SettingsPage";
import { PreferencesSync } from "./PreferencesSync";

const ACCOUNTS = ["student1@example.invalid", "manager1@example.invalid", "admin@example.invalid"];

function setup(email = ACCOUNTS[0]) {
  signInAs(email);
  return renderWithProviders(<SettingsPage />, { route: "/settings" });
}

const group = (name: RegExp) => screen.getByRole("group", { name });
const radio = (groupName: RegExp, name: RegExp) => within(group(groupName)).getByRole("radio", { name });
const themeSelect = () => screen.getByRole("combobox", { name: "Theme" });
const motionSwitch = () => screen.getByRole("switch", { name: "Reduce motion" });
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
    expect(themeSelect()).toHaveValue("system");
    expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("applies a theme at once and announces it without moving focus (FR-005, FR-011)", async () => {
    setup();
    const select = themeSelect();
    await userEvent.selectOptions(select, "dark");
    expect(select).toHaveValue("dark");
    expect(select).toHaveFocus();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(stored().theme).toBe("dark");
    expect(screen.getByText("Theme set to Dark.").closest('[role="status"]')).not.toBeNull();
  });

  it.each(["Blossom", "Mint"])("applies the pastel theme %s at once", async (name) => {
    setup();
    await userEvent.selectOptions(themeSelect(), name.toLowerCase());
    expect(document.documentElement.dataset.theme).toBe(name.toLowerCase());
    expect(stored().theme).toBe(name.toLowerCase());
  });

  it("removes the confirmation after a moment", () => {
    vi.useFakeTimers();
    setup();
    fireEvent.change(themeSelect(), { target: { value: "dark" } });
    expect(screen.getByText("Theme set to Dark.")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByText("Theme set to Dark.")).not.toBeInTheDocument();
  });

  it.each(["light", "dark", "blossom", "mint"])("shows the stored %s choice, not the default", (theme) => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme }));
    setup();
    expect(themeSelect()).toHaveValue(theme);
  });

  it("offers all five themes in a single accessible dropdown", () => {
    setup();
    expect(within(themeSelect()).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Light", "Dark", "Blossom", "Mint", "System",
    ]);
    expect(screen.queryByRole("group", { name: /^theme/i })).not.toBeInTheDocument();
  });

  it("localizes the theme selector without changing the selected theme", async () => {
    setup();
    await userEvent.selectOptions(themeSelect(), "mint");
    act(() => { document.cookie = `${LOCALE_COOKIE}=vi; Path=/`; refreshTestLocale(); });
    const select = screen.getByRole("combobox", { name: "Chủ đề màu" });
    expect(select).toHaveValue("mint");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Sáng", "Tối", "Hoa anh đào", "Bạc hà", "Theo hệ thống",
    ]);
    expect(select).toHaveAccessibleDescription("Xanh lá dịu nhẹ.");
    expect(stored().theme).toBe("mint");
  });

  it("defaults to System and follows device changes only while System is selected (FR-005, FR-012)", async () => {
    const system = setSystemTheme("dark");
    signInAs(ACCOUNTS[0]);

    renderWithProviders(
      <>
        <PreferencesSync />
        <SettingsPage />
      </>,
      { route: "/settings" },
    );
    expect(themeSelect()).toHaveValue("system");
    expect(themeSelect()).toHaveAccessibleDescription("Follows your device.");
    expect(document.documentElement.dataset.theme).toBe("dark");
    act(() => system.change("light"));
    expect(document.documentElement.dataset.theme).toBe("light");
    await userEvent.selectOptions(themeSelect(), "light");
    act(() => system.change("dark"));
    expect(document.documentElement.dataset.theme).toBe("light");
    await userEvent.selectOptions(themeSelect(), "system");
    expect(themeSelect()).toHaveValue("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(stored().theme).toBe("system");
  });

  it("explains that choices will not be remembered when storage refuses them (FR-016)", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    setup();
    await userEvent.selectOptions(themeSelect(), "dark");
    expect(themeSelect()).toHaveValue("dark");
    expect(screen.getByText(/will not be remembered/i)).toBeInTheDocument();
  });
});

describe("SettingsPage: text size, motion and density (US2)", () => {
  it.each([
    [/^text size/i, /^large/i, "textSize", "large", "Text size set to Large."],
    [/^text size/i, /^small/i, "textSize", "small", "Text size set to Small."],
    [/^density/i, /^compact/i, "density", "compact", "Density set to Compact."],
  ])("applies %s %s at once and stores it (FR-006 to FR-008)", async (groupName, option, field, value, message) => {
    setup();
    await userEvent.click(radio(groupName, option));
    expect(document.documentElement.dataset[field]).toBe(value);
    expect(stored()[field]).toBe(value);
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it("starts from the defaults (FR-012)", () => {
    setup();
    expect(radio(/^text size/i, /^default/i)).toBeChecked();
    expect(motionSwitch()).toHaveAttribute("aria-checked", "false");
    expect(radio(/^density/i, /^comfortable/i)).toBeChecked();
  });
});

describe("SettingsPage: reduce motion switch", () => {
  it("turns reduction on and off with the mouse, Space and Enter", async () => {
    setup();
    expect(motionSwitch()).toHaveAccessibleDescription("When off, follows your device setting.");
    await userEvent.click(motionSwitch());
    expect(motionSwitch()).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.dataset.motion).toBe("reduce");
    expect(stored().motion).toBe("reduce");
    expect(screen.getByText("Reduce motion turned on.")).toBeInTheDocument();
    // Turning it on cancels every `translate` (globals.css), so the knob must move with `left`.
    const knob = motionSwitch().querySelector("span > span");
    expect(knob).toHaveClass("left-5.5");
    expect(knob?.className).not.toContain("translate");
    motionSwitch().focus();
    await userEvent.keyboard(" ");
    expect(stored().motion).toBe("system");
    await userEvent.keyboard("{Enter}");
    expect(stored().motion).toBe("reduce");
  });

  it.each([
    ["reduce", "true"],
    ["system", "false"],
    ["follow", "false"],
    [true, "false"],
  ])("reads the stored value %s as checked=%s", (motion, checked) => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ motion }));
    setup();
    expect(motionSwitch()).toHaveAttribute("aria-checked", checked);
  });

  it("still follows the device setting when off", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    setup();
    expect(motionSwitch()).toHaveAttribute("aria-checked", "false");
    expect(prefersReducedMotion()).toBe(true);
  });
});

describe("SettingsPage: date and time (US3)", () => {
  it("shows both formats as unavailable, with nothing to operate (FR-009, FR-021)", () => {
    setup();
    const section = screen.getByRole("region", { name: "Date and time" });
    expect(section).toHaveTextContent("In use: dd/MM/yyyy.");
    expect(section).toHaveTextContent("In use: 24-hour.");
    for (const name of ["Date format", "Time format"]) {
      const item = within(section).getByText(name).closest("li")!;
      expect(item).toHaveTextContent(/coming soon, unavailable/i);
      expect(item.querySelectorAll("a, button, input, select, [tabindex]")).toHaveLength(0);
    }
  });

  it("keeps the first day of week (FR-010)", async () => {
    setup();
    expect(radio(/^first day of week/i, /^monday/i)).toBeChecked();
    await userEvent.click(radio(/^first day of week/i, /^sunday/i));
    expect(stored().weekStart).toBe("sunday");
    expect(screen.getByText(/no screen uses it yet/i)).toBeInTheDocument();
  });
});

describe("SettingsPage: security and restore (US4)", () => {
  it("shows the account and role read-only and links to the password form (FR-018, FR-019)", async () => {
    setup("manager1@example.invalid");
    const section = await screen.findByRole("region", { name: "Security" });
    expect(section).toHaveTextContent("manager1@example.invalid");
    expect(section).toHaveTextContent("Manager");
    expect(section.querySelectorAll("input, select, textarea")).toHaveLength(0);
    expect(within(section).getByRole("link", { name: "Change password" })).toHaveAttribute("href", "/profile#change-password");
  });

  it("restores nothing when cancelled and everything when confirmed (FR-020)", async () => {
    const token = signInAs(ACCOUNTS[0]);
    renderWithProviders(<SettingsPage />, { route: "/settings" });
    await userEvent.selectOptions(themeSelect(), "dark");
    await userEvent.click(radio(/^first day of week/i, /^sunday/i));

    await userEvent.click(screen.getByRole("button", { name: "Restore defaults" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(stored()).toMatchObject({ theme: "dark", weekStart: "sunday" });

    await userEvent.click(screen.getByRole("button", { name: "Restore defaults" }));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(stored()).toBeNull();
    expect(themeSelect()).toHaveValue("system");
    expect(radio(/^first day of week/i, /^monday/i)).toBeChecked();
    expect(screen.getByText("Default settings restored.")).toBeInTheDocument();
    expect(getToken()).toBe(token);
  });
});

describe("SettingsPage: planned items (US5)", () => {
  it("lists them as unavailable, with nothing to focus (FR-021, FR-022)", async () => {
    const { container } = setup();
    const section = screen.getByRole("region", { name: "Planned" });
    for (const name of ["Activity preferences", "AI Assistant history", "Active sessions"]) {
      expect(within(section).getByText(name).closest("li")).toHaveTextContent(/coming soon, unavailable/i);
    }
    expect(section.querySelectorAll("a, button, input, select, [tabindex]")).toHaveLength(0);
    await expectNoA11yViolations(container);
  });

  it("offers a link to every section (FR-004)", async () => {
    setup();
    await screen.findByRole("region", { name: "Notifications" });
    const links = within(screen.getByRole("navigation", { name: "Settings sections" })).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["#appearance", "#language", "#date-time", "#notifications", "#security", "#restore", "#planned"]);
  });

  it("hides every coming-soon item from the administrator's settings", async () => {
    setup("admin@example.invalid");
    await screen.findByRole("region", { name: "Security" });
    expect(screen.queryByRole("region", { name: "Planned" })).not.toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
    const dateTime = screen.getByRole("region", { name: "Date and time" });
    expect(within(dateTime).queryByText("Date format")).not.toBeInTheDocument();
    expect(within(dateTime).queryByText("Time format")).not.toBeInTheDocument();
    expect(dateTime).toHaveTextContent("First day of week");
    const links = within(screen.getByRole("navigation", { name: "Settings sections" })).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).not.toContain("#planned");
  });
});
