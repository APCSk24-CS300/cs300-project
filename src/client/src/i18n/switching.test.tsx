import { describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SettingsPage } from "@/features/settings/components/SettingsPage";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, within } from "../../tests/test-utils";

const cookie = () => document.cookie;

function WithDraft() {
  const [draft, setDraft] = useState("");
  return (
    <>
      <input aria-label="draft" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <SettingsPage />
    </>
  );
}

describe("switching the language in Settings (US1)", () => {
  it("changes the text and the page language at once, keeps typed input and stores the choice (FR-004, FR-005, FR-011)", async () => {
    signInAs("student1@example.invalid");
    renderWithProviders(<WithDraft />, { route: "/settings" });
    await userEvent.type(screen.getByRole("textbox", { name: "draft" }), "half typed");

    const group = screen.getByRole("group", { name: "Language" });
    await userEvent.click(within(group).getByRole("radio", { name: "Tiếng Việt" }));

    expect(screen.getByRole("heading", { level: 1, name: "Cài đặt" })).toBeInTheDocument();
    expect(screen.getByText("Đã chuyển ngôn ngữ sang Tiếng Việt.")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("vi");
    expect(cookie()).toContain("locale=vi");
    expect(screen.getByRole("textbox", { name: "draft" })).toHaveValue("half typed");

    await userEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
  });

  it("starts in the stored language and has no accessibility violation in Vietnamese (SC-006)", async () => {
    document.cookie = "locale=vi; Path=/";
    signInAs("student1@example.invalid");
    const { container } = renderWithProviders(<SettingsPage />, { route: "/settings" });
    expect(await screen.findByRole("region", { name: "Bảo mật" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

describe("the public header switcher (US2)", () => {
  it("switches a guest's language with the keyboard (FR-003)", async () => {
    const { container } = renderWithProviders(<SiteHeader links={[]} />, { route: "/" });
    const vietnamese = screen.getByRole("button", { name: "Tiếng Việt (VI)" });
    expect(vietnamese).toHaveAttribute("aria-pressed", "false");
    vietnamese.focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Tiếng Việt (VI)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Chọn ngôn ngữ" })).toBeInTheDocument();
    expect(cookie()).toContain("locale=vi");
    await expectNoA11yViolations(container);
  });
});
