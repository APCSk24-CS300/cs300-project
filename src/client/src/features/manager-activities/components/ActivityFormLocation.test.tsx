import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { ActivityDetailView } from "./ActivityDetailView";
import { ActivityForm } from "./ActivityForm";
import { referenceState } from "@/mocks/db/reference-data";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { server } from "@/mocks/node";
import { apiUrl } from "@/mocks/utils/shape";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

it("filters rooms by campus, groups buildings, searches room name or code, and previews and saves the chosen room", async () => {
  signInAs("manager1@example.invalid");
  const onSaved = vi.fn();
  const user = userEvent.setup();
  const { container } = renderWithProviders(<ActivityForm onSaved={onSaved} />, { route: "/manager/activities/new" });

  await user.type(await screen.findByLabelText(/^Title/), "Room tour");
  await user.click(screen.getByRole("button", { name: "Add a session" }));
  await user.type(screen.getByLabelText(/^Starts/), "2026-12-20T09:00");
  await user.type(screen.getByLabelText(/^Ends/), "2026-12-20T10:00");
  expect(screen.queryByLabelText(/^Access link/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/^Location/)).not.toBeInTheDocument();

  const campus = screen.getByLabelText("Campus");
  const room = () => screen.getByLabelText("Room");
  await user.selectOptions(campus, "1");
  await user.click(room());
  expect(screen.getByText("Building A").tagName).toBe("SUMMARY");
  expect(screen.queryByText("Building B")).not.toBeInTheDocument();
  const search = screen.getByRole("searchbox");
  expect(search).toHaveFocus();
  await user.type(search, "B02");
  expect(screen.getByText("No matching rooms.")).toBeVisible();
  await user.clear(search);
  await user.type(search, "room a01");
  expect(screen.getByRole("button", { name: "A01 · Room A01" })).toBeVisible();
  await expectNoA11yViolations(container);
  await user.keyboard("{Escape}");
  expect(room()).toHaveFocus();
  expect(room()).toHaveAttribute("aria-expanded", "false");

  await user.click(room());
  await user.click(screen.getByText("Building A"));
  await user.click(screen.getByRole("button", { name: "A01 · Room A01" }));
  expect(room()).toHaveTextContent("A01");
  await user.selectOptions(campus, "2");
  expect(room()).toHaveTextContent("Choose a room");
  await user.click(room());
  await user.type(screen.getByRole("searchbox"), "b02");
  await user.click(screen.getByRole("button", { name: "B02 · Room B02" }));
  await user.click(screen.getByRole("tab", { name: "Preview page" }));
  expect(screen.getAllByText(/Room B02 · Building B · Linh Trung Campus/).length).toBeGreaterThan(0);

  await user.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(onSaved.mock.calls[0]?.[0].activity.sessions[0]).toMatchObject({ roomId: "2", accessMode: "offline", accessLink: null, room: { campusId: "2" } });
});

it("offers Other without a room catalog and applies the physical and online rules as access mode changes", async () => {
  server.use(http.get(apiUrl("/lookups/locations"), () => HttpResponse.json({}, { status: 500 })));
  signInAs("manager1@example.invalid");
  const user = userEvent.setup();
  let requestBody: unknown;
  server.use(http.post(apiUrl("/manager/activities"), async ({ request }) => {
    requestBody = await request.json();
    return HttpResponse.json({ success: false, code: "VALIDATION_FAILED", message: "Saved request" }, { status: 400 });
  }));
  renderWithProviders(<ActivityForm onSaved={() => undefined} />, { route: "/manager/activities/new" });
  await user.type(await screen.findByLabelText(/^Title/), "Remote tour");
  await user.click(screen.getByRole("button", { name: "Add a session" }));
  await user.type(screen.getByLabelText(/^Starts/), "2026-12-20T09:00");
  await user.type(screen.getByLabelText(/^Ends/), "2026-12-20T10:00");
  await user.click(screen.getByLabelText("Room"));
  await user.click(screen.getByRole("button", { name: "Other" }));
  const access = screen.getByRole("combobox", { name: /^Access/ });
  await user.selectOptions(access, "hybrid");
  await user.click(screen.getByRole("button", { name: "Save draft" }));
  expect(await screen.findByText("Enter a location for this session.")).toBeInTheDocument();
  expect(screen.getByText("Enter an access link for this session.")).toBeInTheDocument();
  expect(requestBody).toBeUndefined();
  await user.type(screen.getByLabelText(/^Location/), "An external venue");
  await user.type(screen.getByLabelText(/^Access link/), "https://example.edu/meet");
  await user.selectOptions(access, "online");
  expect(screen.queryByLabelText("Campus")).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/^Location/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(requestBody).toMatchObject({ sessions: [{ accessMode: "online", roomId: null, location: null, accessLink: "https://example.edu/meet" }] }));
  expect((requestBody as { sessions: object[] }).sessions[0]).not.toHaveProperty("campusId");
  expect((requestBody as { sessions: object[] }).sessions[0]).not.toHaveProperty("locationMode");
});

it("retains a saved inactive room and a legacy free-text location when editing", async () => {
  referenceState().rooms.find((r) => r.roomId === "1")!.isActive = false;
  signInAs("manager1@example.invalid");
  updateDb((db) => {
    const draft = ensureManager(db).activities.find((a) => a.activityId === "ACT-DRAFT")!;
    draft.waitlistEnabled = false;
    draft.sessions = [
      { sessionId: "old-room", startsAt: "2026-12-19T02:00:00.000Z", endsAt: "2026-12-19T03:00:00.000Z", accessMode: "offline", roomId: "1", location: "Saved room label", accessLink: null, capacity: null },
      { sessionId: "old-text", startsAt: "2026-12-20T02:00:00.000Z", endsAt: "2026-12-20T03:00:00.000Z", accessMode: "hybrid", location: "Legacy hall", accessLink: "https://example.edu/meet", capacity: null },
    ];
  });
  const user = userEvent.setup();
  renderWithProviders(<ActivityDetailView activityId="ACT-DRAFT" />, { route: "/manager/activities/ACT-DRAFT" });
  const rooms = await screen.findAllByLabelText("Room");
  expect(screen.getAllByLabelText("Campus")[0]).toHaveValue("1");
  expect(rooms[0]).toHaveTextContent("saved room, not in the current list");
  expect(rooms[1]).toHaveTextContent("Other");
  expect(screen.getByLabelText(/^Location/)).toHaveValue("Legacy hall");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => {
    const saved = ensureManager(readDb()).activities.find((a) => a.activityId === "ACT-DRAFT")!;
    expect(saved.version).toBeGreaterThan(1);
    expect(saved.sessions).toMatchObject([
      { sessionId: "old-room", roomId: "1" },
      { sessionId: "old-text", roomId: null, location: "Legacy hall", accessLink: "https://example.edu/meet" },
    ]);
  });
});
