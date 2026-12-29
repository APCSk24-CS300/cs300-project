import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { OrganizationSelect, SemesterSelect } from "@/features/admin-lookups/components/LookupSelect";
import { server } from "@/mocks/node";
import { setMockFailures } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

const BASE = "http://localhost:8080/api/v1";

function Harness({ kind }: { kind: "semester" | "organization" }) {
  const [value, setValue] = useState("");
  return (
    <>
      {kind === "semester" ? (
        <SemesterSelect hideRequirementBadge allLabel="All semesters" value={value} onChange={setValue} />
      ) : (
        <OrganizationSelect hideRequirementBadge allLabel="All organizations" value={value} onChange={setValue} />
      )}
      <output data-testid="picked">{value}</output>
    </>
  );
}

function setup(kind: "semester" | "organization", as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<Harness kind={kind} />, { route: "/admin/reports" });
}

describe("SemesterSelect", () => {
  it("loading, then the semesters newest first with the current one marked, and a pick returns the id", async () => {
    const { container } = setup("semester");
    const select = screen.getByLabelText("Semester");
    expect(select).toBeDisabled();
    expect(select).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("option", { name: "Loading semesters…" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Semester")).toBeEnabled());
    const labels = screen.getAllByRole("option").map((o) => o.textContent);
    expect(labels[0]).toBe("All semesters");
    expect(labels).toHaveLength(3);
    expect(labels[1]).toContain("Q1/2027");
    expect(labels[2]).toContain("Q3/2026");
    await userEvent.selectOptions(screen.getByLabelText("Semester"), "20261");
    expect(screen.getByTestId("picked")).toHaveTextContent("20261");
    await expectNoA11yViolations(container);
  });

  it("SemesterSelect empty: a disabled select that says there are none", async () => {
    server.use(http.get(`${BASE}/admin/semesters`, () => HttpResponse.json({ success: true, data: [] })));
    const { container } = setup("semester");
    expect(await screen.findByRole("option", { name: "No semesters available" })).toBeInTheDocument();
    expect(screen.getByLabelText("Semester")).toBeDisabled();
    await expectNoA11yViolations(container);
  });

  it("SemesterSelect error: says so, offers a retry, and has no typed fallback", async () => {
    setMockFailures(["listLookups"]);
    const { container } = setup("semester");
    expect(await screen.findByRole("alert")).toHaveTextContent("The semesters could not be loaded");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByLabelText("Semester")).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("403: says the person may not load it, with no retry", async () => {
    server.use(http.get(`${BASE}/admin/semesters`, () => HttpResponse.json({ success: false, code: "FORBIDDEN", message: "x" }, { status: 403 })));
    setup("semester");
    expect(await screen.findByRole("alert")).toHaveTextContent("You do not have permission to load the semesters.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("SemesterSelect 401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<Harness kind="semester" />, { route: "/admin/reports" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});

describe("OrganizationSelect", () => {
  it("loading, then every organization by name with inactive ones marked", async () => {
    const { container } = setup("organization");
    expect(screen.getByLabelText("Organization")).toBeDisabled();
    expect(screen.getByRole("option", { name: "Loading organizations…" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Organization")).toBeEnabled());
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "All organizations", "Chess club", "Faculty of IT", "Old Debate Club (inactive)", "Student Affairs Office",
    ]);
    await userEvent.selectOptions(screen.getByLabelText("Organization"), "2");
    expect(screen.getByTestId("picked")).toHaveTextContent("2");
    await expectNoA11yViolations(container);
  });

  it("reads every page of the list", async () => {
    const calls: string[] = [];
    server.use(
      http.get(`${BASE}/admin/organizations`, ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        calls.push(`page=${page}`);
        const items = page === 1 ? [{ id: "1", name: "Alpha", type: "club", isActive: true }] : [{ id: "2", name: "Beta", type: "club", isActive: true }];
        return HttpResponse.json({ success: true, data: { items, pagination: { page, limit: 100, totalItems: 2, totalPages: 2 } } });
      }),
    );
    setup("organization");
    expect(await screen.findByRole("option", { name: "Beta" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Alpha" })).toBeInTheDocument();
    expect(calls).toEqual(["page=1", "page=2"]);
  });

  it("OrganizationSelect empty: a disabled select that says there are none", async () => {
    server.use(http.get(`${BASE}/admin/organizations`, () => HttpResponse.json({ success: true, data: { items: [], pagination: { page: 1, limit: 100, totalItems: 0, totalPages: 1 } } })));
    const { container } = setup("organization");
    expect(await screen.findByRole("option", { name: "No organizations available" })).toBeInTheDocument();
    expect(screen.getByLabelText("Organization")).toBeDisabled();
    await expectNoA11yViolations(container);
  });

  it("OrganizationSelect error: says so, offers a retry, and has no typed fallback", async () => {
    setMockFailures(["listLookups"]);
    const { container } = setup("organization");
    expect(await screen.findByRole("alert")).toHaveTextContent("The organizations could not be loaded");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByLabelText("Organization")).toBeEnabled());
  });

  it("403: says the person may not load it", async () => {
    server.use(http.get(`${BASE}/admin/organizations`, () => HttpResponse.json({ success: false, code: "FORBIDDEN", message: "x" }, { status: 403 })));
    setup("organization");
    expect(await screen.findByRole("alert")).toHaveTextContent("You do not have permission to load the organizations.");
  });

  it("OrganizationSelect 401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<Harness kind="organization" />, { route: "/admin/reports" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
