import { describe, expect, it } from "vitest";
import { FOOTER_CONTENT } from "@/features/landing/config/footer";
import { BRANDING } from "@/config/branding";
import { resolveRouteAccess } from "@/libs/route-access";
import { getDashboardPath } from "@/libs/navigation";
import type { RoleCode } from "@/libs/roles";
import { createAuthContextValue, createSessionUser } from "../../../../tests/fixtures";
import { expectNoA11yViolations, renderWithAuth, screen, within } from "../../../../tests/test-utils";
import { ABOUT_CONTENT } from "../config/content";
import { AboutPage } from "./AboutPage";

const signedOut = () => createAuthContextValue({ user: null, isAuthenticated: false, isLoading: false });

describe("AboutPage", () => {
  it("has one h1, the four sections and every team member, and passes axe", async () => {
    const { container } = renderWithAuth(<AboutPage />, signedOut());
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    for (const name of [ABOUT_CONTENT.purpose.heading, ABOUT_CONTENT.features.heading, ABOUT_CONTENT.team.heading, ABOUT_CONTENT.build.heading]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    const team = screen.getByRole("region", { name: ABOUT_CONTENT.team.heading });
    for (const member of ABOUT_CONTENT.team.members) expect(team).toHaveTextContent(member.name);
    expect(within(team).getByRole("img", { name: BRANDING.school.logo.alt })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b24125\d{3}\b|\b0\d{9}\b/);
    await expectNoA11yViolations(container);
  });

  it("is public and linked from the footer", () => {
    renderWithAuth(<AboutPage />, signedOut());
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "About Us" })).toHaveAttribute("href", "/about");
    expect(within(footer).getByRole("link", { name: "Activities" })).toHaveAttribute("href", "/#activities");
    expect(FOOTER_CONTENT.quickLinks.find((link) => link.id === "about")?.href).toBe("/about");
    expect(resolveRouteAccess("/about", null, 0)).toEqual({ type: "allow", noStore: false });
  });

  it("offers Log In to guests", () => {
    renderWithAuth(<AboutPage />, signedOut());
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Log In" })).toHaveAttribute("href", "/login");
    expect(within(header).queryByRole("link", { name: "Go to my dashboard" })).not.toBeInTheDocument();
  });

  it.each(["student", "manager", "administrator"] satisfies RoleCode[])(
    "sends a signed-in %s back to their dashboard instead of showing Log In (issue #163)",
    (role) => {
      renderWithAuth(
        <AboutPage />,
        createAuthContextValue({ user: createSessionUser(role), isAuthenticated: true, isLoading: false }),
      );
      const header = screen.getByRole("banner");
      expect(within(header).getByRole("link", { name: "Go to my dashboard" })).toHaveAttribute("href", getDashboardPath(role));
      expect(within(header).queryByRole("link", { name: "Log In" })).not.toBeInTheDocument();
    },
  );

  it("shows a placeholder, not Log In, while the session is being checked", () => {
    renderWithAuth(<AboutPage />, createAuthContextValue({ user: null, isAuthenticated: false, isLoading: true }));
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("status", { name: "Checking sign-in status" })).toBeInTheDocument();
    expect(within(header).queryByRole("link", { name: "Log In" })).not.toBeInTheDocument();
  });
});
