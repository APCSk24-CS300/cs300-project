import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityForm } from "./ActivityForm";
import { byFloor } from "./SessionLocationFields";
import { referenceState } from "@/mocks/db/reference-data";
import { renderWithProviders, screen, signInAs, within } from "../../../../tests/test-utils";

const room = (roomId: string, code: string, floor: string | null) => ({ roomId, code, name: code, floor, type: "classroom" as const, capacity: null, accessible: false });

describe("room floors (UI-019)", () => {
  it("groups rooms by floor in natural order and keeps rooms without a floor apart", () => {
    const { floors, unplaced } = byFloor([room("1", "I10.1", "10"), room("2", "I1.2", "1"), room("3", "I1.1", "1"), room("4", "HALL", null), room("5", "I2.1", " 2 ")]);
    expect(floors.map((f) => [f.floor, f.rooms.map((r) => r.code)])).toEqual([["1", ["I1.2", "I1.1"]], ["2", ["I2.1"]], ["10", ["I10.1"]]]);
    expect(unplaced.map((r) => r.code)).toEqual(["HALL"]);
  });

  describe("in the activity form", () => {
    const added: string[] = [];
    afterEach(() => {
      const s = referenceState();
      s.rooms = s.rooms.filter((r) => !added.includes(r.roomId));
      added.length = 0;
    });

    it("shows Building → Floor → Room, with a floorless room directly under the building", async () => {
      const s = referenceState();
      const stamp = { version: 1, updatedAt: "2026-12-26T00:00:00.000Z", updatedBy: null };
      for (const [roomId, code, floor] of [["901", "A1.1", "1"], ["902", "A2.1", "2"]] as const) {
        s.rooms.push({ roomId, buildingId: "2", code, nameVi: `Phòng ${code}`, nameEn: `Room ${code}`, floor, type: "classroom", capacity: null, accessible: false, isActive: true, ...stamp } as (typeof s.rooms)[number]);
        added.push(roomId);
      }
      signInAs("manager1@example.invalid");
      const user = userEvent.setup();
      renderWithProviders(<ActivityForm onSaved={() => undefined} />, { route: "/manager/activities/new" });
      await user.click(await screen.findByRole("button", { name: "Add a session" }));
      await user.selectOptions(screen.getByLabelText("Campus"), "1");
      await user.click(screen.getByLabelText("Room"));
      await user.click(screen.getByText("Building A"));
      const building = screen.getByText("Building A").closest("details")!;
      expect(within(building).getByText("Floor 1").tagName).toBe("SUMMARY");
      expect(within(building).getByText("Floor 2").tagName).toBe("SUMMARY");
      expect(within(building).getByRole("button", { name: "A01 · Room A01" }).closest("details")).toBe(building);
      await user.click(within(building).getByText("Floor 2"));
      await user.click(within(building).getByRole("button", { name: "A2.1 · Room A2.1" }));
      expect(screen.getByLabelText("Room")).toHaveTextContent("A2.1");
    });
  });
});
