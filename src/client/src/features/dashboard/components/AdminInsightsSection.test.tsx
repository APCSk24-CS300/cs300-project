import { afterEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations, render, screen, waitFor, within } from "../../../../tests/test-utils";
import { AdminInsightsSection } from "./AdminInsightsSection";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { AccountPage, AccountSummary, Faculty } from "@/features/admin-users/types/admin-users";

afterEach(() => vi.restoreAllMocks());

function account(id: string, role: AccountSummary["role"], status: AccountSummary["status"] = "active"): AccountSummary {
  return {
    id,
    fullName: `User ${id}`,
    email: `${id}@example.invalid`,
    role,
    status,
    studentNumber: role === "student" ? `231270${id}` : null,
    createdAt: new Date("2026-12-05T03:00:00.000Z"),
  };
}

function page(items: AccountSummary[], totalItems = items.length): AccountPage {
  return { items, page: 1, limit: 20, totalItems, totalPages: 1 };
}

const faculties: Faculty[] = [
  { id: "F1", code: "FIT", name: "Faculty of Information Technology" },
  { id: "F2", code: "MATH", name: "Faculty of Mathematics" },
];

describe("AdminInsightsSection", () => {
  it("shows loading skeletons while directory requests are pending and then renders KPIs, distribution, and recent users", async () => {
    let releaseAll!: (value: AccountPage) => void;
    const listUsers = vi.spyOn(adminUsersService, "listUsers").mockImplementation(({ role }) => {
      if (!role) return new Promise<AccountPage>((resolve) => { releaseAll = resolve; });
      if (role === "student") return Promise.resolve(page([], 6));
      if (role === "manager") return Promise.resolve(page([], 3));
      return Promise.resolve(page([], 1));
    });
    vi.spyOn(adminUsersService, "listFaculties").mockResolvedValue(faculties);

    const { container } = render(<AdminInsightsSection />);
    expect(screen.getByRole("heading", { name: "Directory & Account Insights" })).toBeInTheDocument();
    expect(screen.getAllByText(/Total Accounts|Students|Activity Managers|Faculties/)).toHaveLength(4);
    expect(screen.queryByText("10")).not.toBeInTheDocument();

    releaseAll(
      page([
        account("1", "student", "active"),
        account("2", "manager", "inactive"),
        account("3", null, "active"),
      ], 10),
    );

    const region = screen.getByRole("region", { name: "Directory & Account Insights" });
    expect(await within(region).findByText("10")).toBeInTheDocument();
    expect(within(region).getByText("Registered campus accounts").parentElement!).toHaveTextContent("10");
    expect(within(region).getByText("Undergraduate & student accounts").parentElement!).toHaveTextContent("6");
    expect(within(region).getByText("Clubs, departments & organizers").parentElement!).toHaveTextContent("3");
    expect(within(region).getByText("Academic units configured").parentElement!).toHaveTextContent("2");
    expect(within(region).getByRole("link", { name: "Open User Directory" })).toHaveAttribute("href", "/admin/users");
    expect(within(region).getByRole("link", { name: "View all" })).toHaveAttribute("href", "/admin/users");

    expect(within(region).getByText("User 1")).toBeInTheDocument();
    expect(within(region).getByText("Unassigned")).toBeInTheDocument();
    expect(within(region).getAllByText("05/12/2026")).toHaveLength(3);
    expect(within(region).getByText("(60%)")).toBeInTheDocument();
    expect(within(region).getByText("(30%)")).toBeInTheDocument();
    expect(within(region).getByText("(10%)")).toBeInTheDocument();
    expect(listUsers).toHaveBeenCalledTimes(4);
    await expectNoA11yViolations(container);
  });

  it("renders empty-accounts message and current zero-user distribution safely", async () => {
    vi.spyOn(adminUsersService, "listUsers").mockResolvedValue(page([], 0));
    vi.spyOn(adminUsersService, "listFaculties").mockResolvedValue([]);

    render(<AdminInsightsSection />);
    expect(await screen.findByText("No accounts created yet.")).toBeInTheDocument();
    expect(screen.getByText("Administrators")).toBeInTheDocument();
  });

  it("shows an error state with Retry and reloads all directory metrics on retry", async () => {
    const user = userEvent.setup();
    let attempt = 0;
    vi.spyOn(adminUsersService, "listUsers").mockImplementation(async ({ role }) => {
      if (attempt === 0) throw new Error("directory unavailable");
      if (!role) return page([account("1", "student")], 4);
      if (role === "student") return page([], 4);
      return page([], 0);
    });
    vi.spyOn(adminUsersService, "listFaculties").mockResolvedValue(faculties);

    render(<AdminInsightsSection />);
    expect(await screen.findByText("Live account metrics could not be loaded right now.")).toBeInTheDocument();
    attempt = 1;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("User 1")).toBeInTheDocument());
  });
});
