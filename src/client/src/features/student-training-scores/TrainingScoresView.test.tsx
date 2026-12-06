import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { afterEach, expect, it, vi } from "vitest";
import TrainingScoresPage from "@/app/(protected)/student/training-scores/page";
import { setTokenProvider } from "@/libs/api-client";
import { readDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { TrainingScoresView } from "./TrainingScoresView";

const endpoint = "http://localhost:8080/api/v1/training-scores/me";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { fullName: "Signed-in student", studentNumber: "24001234" } }),
}));

function signIn() {
  const user = readDb().users.find(item => item.id === "user-001")!;
  const token = issueToken(user).token;
  setTokenProvider(() => token);
}

afterEach(() => {
  setTokenProvider(null);
  vi.unstubAllEnvs();
});

it("selects a semester and shows capped scores, signed sources and one applied adjustment", async () => {
  signIn();
  const user = userEvent.setup();
  render(<TrainingScoresView language="en" />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading semesters");
  const selector = screen.getByRole("combobox", { name: "Semester" });
  await screen.findByRole("option", { name: "Q3/2026" });
  await user.selectOptions(selector, "20261");
  expect(await screen.findByText("36.50 / 100")).toBeVisible();
  expect(screen.getByText("Signed-in student")).toBeVisible();
  expect(screen.getByText("Student number 24001234")).toBeVisible();
  expect(screen.getByText("Q3/2026", { selector: "header p" })).toBeVisible();
  const table = screen.getByRole("table", { name: "Criterion breakdown" });
  const criterion = within(table).getByRole("button", { name: "Expand contributions — Community service" });
  expect(criterion).toHaveAttribute("aria-expanded", "false");
  criterion.focus();
  await user.keyboard("{Enter}");
  const detail = within(table).getByRole("region", { name: "Community service" });
  expect(detail.closest("tr")?.previousElementSibling).toBe(criterion.closest("tr"));
  expect(criterion).toHaveAttribute("aria-expanded", "true");
  expect(criterion).toHaveAttribute("aria-controls", detail.id);
  await within(detail).findByText("Activity participation");
  for (const title of ["Approved recognition", "Non-activity score", "+19.75", "+29.50", "−18.50", "POL-20261-V1"]) {
    expect(within(detail).getAllByText(title).length).toBeGreaterThan(0);
  }
  expect(within(detail).getAllByText(/Approved adjustment already included/)).toHaveLength(1);
  expect(within(detail).getByText("+1.25")).toBeVisible();
  await user.keyboard(" ");
  expect(criterion).toHaveFocus();
  expect(criterion).toHaveAttribute("aria-expanded", "false");
  expect(within(table).queryByRole("region", { name: "Community service" })).toBeNull();
  await user.keyboard("{Enter}{Escape}");
  expect(criterion).toHaveAttribute("aria-expanded", "false");
  expect(criterion).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Expand contributions — Campus involvement" }));
  const emptyDetail = screen.getByRole("region", { name: "Campus involvement" });
  expect(await within(emptyDetail).findByText("No contributions for this criterion")).toBeVisible();
  await user.selectOptions(selector, "20262");
  expect(await screen.findByText("Semester total unavailable")).toBeVisible();
  expect(screen.getByText("An activity has duplicate awards.")).toBeVisible();
  expect(screen.getByText("An award has an invalid source or semester.")).toBeVisible();
  expect(screen.getByText("Approved policy or a criterion maximum is missing.")).toBeVisible();
  expect(screen.queryByText(/\/ 100/)).toBeNull();
});

it.each([
  ["en", "Semester", "Loading semesters", "Unable to load the scores", "Try again", "No training score records", "0 / 100"],
  ["vi", "Học kỳ", "Đang tải học kỳ", "Không thể tải điểm rèn luyện", "Thử lại", "Chưa có điểm rèn luyện", "0 / 100"],
])("shows loading and retries to an empty semester in %s", async (language, semester, loading, error, retry, empty, zero) => {
  signIn();
  const user = userEvent.setup();
  server.use(http.get(endpoint, () => Response.json(
    { success: false, code: "SERVICE_UNAVAILABLE", message: "Unavailable" }, { status: 503 }), { once: true }));
  render(<TrainingScoresView language={language} />);
  expect(screen.getByRole("status")).toHaveTextContent(loading);
  const selector = screen.getByRole("combobox", { name: semester });
  await screen.findByRole("option", { name: "Q3/2026" });
  await user.selectOptions(selector, "20261");
  expect(await screen.findByRole("alert")).toHaveTextContent(error);
  server.use(http.get(endpoint, () => Response.json({
    success: true,
    data: {
      semester: { semesterId: "20261", academicYear: "2026-2027", name: "Q3/2026", startsOn: "2026-09-01", endsOn: "2027-01-31" },
      state: "no_records", total: "0", blockers: [], integrityIssues: [],
      criteria: { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } },
    },
  })));
  await user.click(screen.getByRole("button", { name: retry }));
  expect(await screen.findByText(empty)).toBeVisible();
  expect(screen.getByText(zero)).toBeVisible();
});

it("localizes Vietnamese success and conceals unavailable student detail", async () => {
  signIn();
  const user = userEvent.setup();
  server.use(http.get(`${endpoint}/criteria/1/contributions`, () => Response.json(
    { success: false, code: "NOT_FOUND", message: "Not found" }, { status: 404 })));
  render(<TrainingScoresView language="unsupported" />);
  await screen.findByRole("option", { name: "Q3/2026" });
  await user.selectOptions(screen.getByRole("combobox", { name: "Học kỳ" }), "20261");
  expect(await screen.findByText("36,50 / 100")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Mở các khoản điểm — Hoạt động cộng đồng" }));
  const detail = screen.getByRole("region", { name: "Hoạt động cộng đồng" });
  expect(await within(detail).findByRole("alert")).toHaveTextContent("Không thể truy cập dữ liệu điểm này");
  expect(within(detail).queryByRole("button", { name: "Thử lại" })).toBeNull();
});

it("gates the route in real mode", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "real");
  render(await TrainingScoresPage({ searchParams: Promise.resolve({}) }));
  expect(screen.getByText("Tính năng điểm rèn luyện chưa khả dụng.")).toBeVisible();
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("retries a contribution read within the expanded row", async () => {
  signIn();
  const user = userEvent.setup();
  server.use(http.get(`${endpoint}/criteria/1/contributions`, () => Response.json(
    { success: false, code: "SERVICE_UNAVAILABLE", message: "Unavailable" }, { status: 503 }), { once: true }));
  render(<TrainingScoresView language="en" />);
  await screen.findByRole("option", { name: "Q3/2026" });
  await user.selectOptions(screen.getByRole("combobox", { name: "Semester" }), "20261");
  await user.click(await screen.findByRole("button", { name: "Expand contributions — Community service" }));
  const detail = within(screen.getByRole("region", { name: "Community service" }));
  await user.click(await detail.findByRole("button", { name: "Try again" }));
  expect(await detail.findByText("Activity participation")).toBeVisible();
});
