import { describe, expect, it } from "vitest";
import { weekBlockSubtitle } from "./week-time-grid";

describe("weekBlockSubtitle", () => {
  it("strips a redundant leading aircraft tail separated by middot, dash, colon, or space", () => {
    expect(weekBlockSubtitle("N172SP", "N172SP · Dual")).toBe("Dual");
    expect(weekBlockSubtitle("N172SP", "N172SP - Checkride")).toBe("Checkride");
    expect(weekBlockSubtitle("N172SP", "N172SP: Maintenance")).toBe("Maintenance");
    expect(weekBlockSubtitle("Room 1", "Room 1 Ground")).toBe("Ground");
    expect(weekBlockSubtitle("N172SP", "N172SP")).toBe("");
  });

  it("does not mangle titles that merely share a prefix without a separator boundary", () => {
    expect(weekBlockSubtitle("Room 1", "Room 10 Ground")).toBe("Room 10 Ground");
    expect(weekBlockSubtitle("N172", "N172SP Dual")).toBe("N172SP Dual");
  });

  it("keeps the full title when there is no resource or no matching prefix", () => {
    expect(weekBlockSubtitle(null, "Ground Lesson")).toBe("Ground Lesson");
    expect(weekBlockSubtitle("N172SP", "Cross Country")).toBe("Cross Country");
  });
});
