import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { http } from "msw";
import { afterEach, expect, it } from "vitest";
import { setTokenProvider } from "@/libs/api-client";
import { readDb, updateDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { issueToken } from "@/mocks/utils/token";
import { ParticipationHistoryView } from "./ParticipationHistoryView";
import { refreshTestLocale } from "../../../tests/intl";
import { LOCALE_COOKIE, type Locale } from "@/i18n/config";

function asStudent(id = "user-001") {
  const user = readDb().users.find(item => item.id === id)!;
  const token = issueToken(user).token;
  setTokenProvider(() => token);
}

afterEach(() => setTokenProvider(null));

function setLanguage(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/`;
  act(() => refreshTestLocale());
}

it("shows only verification states, activity links and scheduled times, and searches owned records", async () => {
 asStudent();setLanguage("en");render(<ParticipationHistoryView/>);
 const table=await screen.findByRole("table",{name:"Participation History"});
 expect(within(table).getAllByText("Not verified")).toHaveLength(3);
 expect(within(table).getByText("Verified")).toBeVisible();
 expect(within(table).queryByText("Overdue")).toBeNull();
 expect(within(table).queryByText("Participation details")).toBeNull();
 expect(within(table).getByRole("link",{name:/Community service day/})).toHaveAttribute("href","/student/activities/HISTORY-104");
 expect(within(table).getByRole("columnheader",{name:"Time"})).toBeVisible();
 expect(screen.queryByText("Private second-student activity")).toBeNull();
 fireEvent.change(screen.getByLabelText("Activity name or code"),{target:{value:"sinh hoat"}});
 fireEvent.click(screen.getByRole("button",{name:"Filter by activity"}));
 expect(await screen.findByText(/Community service day/)).toBeVisible();
 await screen.findByRole("link",{name:/Community service day/});
 await waitFor(()=>expect(screen.queryByText("Mentoring programme")).toBeNull());
 fireEvent.change(screen.getByLabelText("Activity name or code"),{target:{value:"HISTORY-101"}});
 fireEvent.click(screen.getByRole("button",{name:"Filter by activity"}));
 expect(await screen.findByText("Open participation week")).toBeVisible();
 fireEvent.change(screen.getByLabelText("Semester"),{target:{value:"20262"}});
 expect(await screen.findByText("Open participation week")).toBeVisible();
 fireEvent.change(screen.getByLabelText("Activity name or code"),{target:{value:"UNKNOWN"}});
 fireEvent.click(screen.getByRole("button",{name:"Filter by activity"}));
 expect(await screen.findByText("No matching participation records")).toBeVisible();
});
it("shows only the authorized student's record in Vietnamese",async()=>{
 updateDb(db=>{db.users.find(user=>user.id==="user-004")!.status="active";});
 asStudent("user-004");setLanguage("vi");render(<ParticipationHistoryView/>);
 expect(await screen.findByText("Private second-student activity")).toBeVisible();
 expect(screen.getByText("Đã xác minh")).toBeVisible();
 expect(screen.queryByText("Mentoring programme")).toBeNull();
});

it("retries a failed list request and displays an empty history", async () => {
  asStudent();
  server.use(http.get("http://localhost:8080/api/v1/participation/me", () => Response.json(
    { success: false, code: "SERVICE_UNAVAILABLE", message: "Unavailable" }, { status: 503 }), { once: true }));
  setLanguage("en");
  render(<ParticipationHistoryView />);
  expect(await screen.findByText("Unable to load the data")).toBeVisible();
  server.use(http.get("http://localhost:8080/api/v1/participation/me", () => Response.json({
    success: true, data: { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } },
  })));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No participation history yet")).toBeVisible();
});

it("follows the global locale while preserving the filter draft", async () => {
  asStudent();
  setLanguage("en");
  render(<ParticipationHistoryView />);
  await screen.findByRole("table", { name: "Participation History" });
  fireEvent.change(screen.getByLabelText("Activity name or code"), { target: { value: "ACT-DRAFT" } });

  setLanguage("vi");
  expect(screen.getByRole("heading", { name: "Lịch sử tham gia" })).toBeVisible();
  expect(screen.getByRole("table", { name: "Lịch sử tham gia" })).toBeVisible();
  expect(screen.getByLabelText("Tên hoặc mã hoạt động")).toHaveValue("ACT-DRAFT");
  expect(screen.getByRole("button", { name: "Lọc theo hoạt động" })).toBeEnabled();

  setLanguage("en");
  expect(screen.getByRole("heading", { name: "Participation History" })).toBeVisible();
  expect(screen.getByLabelText("Activity name or code")).toHaveValue("ACT-DRAFT");
});
