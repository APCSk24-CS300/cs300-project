import { describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/layout/AppShell";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { BRANDING } from "@/config/branding";
import { AuthLayout } from "@/features/auth/components/AuthLayout";
import { FOOTER_CONTENT } from "@/features/landing/config/footer";
import { NAVIGATION } from "@/libs/navigation";
import { render, screen, within } from "../../../tests/test-utils";

const shell = (
  <AppShell user={{ fullName: "T", email: "t@example.invalid", role: "student" }} homeHref="/student/dashboard" navItems={NAVIGATION.student} currentPath="/student/dashboard" onLogout={vi.fn()}>
    <p>content</p>
  </AppShell>
);

describe("group credit and school logo", () => {
  it.each([
    ["public footer", <SiteFooter key="public" content={FOOTER_CONTENT} />],
    ["signed-in shell", shell],
    ["sign-in layout", <AuthLayout key="auth" title="Log in">form</AuthLayout>],
  ])("%s shows the credit once, outside print, with the school logo described", (_, element) => {
    render(element);
    const credit = screen.getByText(BRANDING.creditLine);
    expect(credit).toHaveClass("print:hidden");
    expect(credit.closest("dialog")).toBeNull();
    expect(screen.getByRole("img", { name: BRANDING.school.logo.alt })).toHaveAttribute("src", expect.stringContaining("hcmus-logo.svg"));
  });

  it("links to About Us from the signed-in footer", () => {
    render(shell);
    expect(within(screen.getByRole("contentinfo")).getByRole("link", { name: "About Us" })).toHaveAttribute("href", "/about");
  });
});
