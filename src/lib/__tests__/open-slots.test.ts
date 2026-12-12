import { describe, expect, it } from "vitest";
import {
  buildQuickBookPayload,
  filterOpenSlotsByQuery,
  formatDurationLabel,
  formatEstimatedCost,
  formatSlotTimeRange,
  groupOpenSlotsByDay,
  type OpenFlightSlot,
} from "../open-slots";

const sampleDualSlot: OpenFlightSlot = {
  start: "2026-12-15T16:00:00.000Z",
  end: "2026-12-15T18:00:00.000Z",
  durationMinutes: 120,
  type: "dual",
  resourceId: 12,
  tailNumber: "N172TS",
  makeModel: "Cessna 172S",
  instructorOrgUserId: 7,
  instructorName: "Jane CFI",
  isAssignedInstructor: true,
  locationId: 3,
  locationName: "KTEST",
  timeZone: "UTC",
  estimatedCostCents: 48000,
};

describe("open-slots web helpers", () => {
  it("groups open slots by day in the slot time zone with Today and Tomorrow labels", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    const slots: OpenFlightSlot[] = [
      sampleDualSlot,
      {
        ...sampleDualSlot,
        start: "2026-12-15T19:00:00.000Z",
        end: "2026-12-15T21:00:00.000Z",
      },
      {
        ...sampleDualSlot,
        start: "2026-12-16T15:00:00.000Z",
        end: "2026-12-16T17:00:00.000Z",
      },
      {
        ...sampleDualSlot,
        start: "2026-12-18T15:00:00.000Z",
        end: "2026-12-18T17:00:00.000Z",
      },
    ];

    const grouped = groupOpenSlotsByDay(slots, now);
    expect(grouped).toHaveLength(3);
    expect(grouped[0].label).toBe("Today");
    expect(grouped[0].slots).toHaveLength(2);
    expect(grouped[1].label).toBe("Tomorrow");
    expect(grouped[1].slots).toHaveLength(1);
    expect(grouped[2].dateKey).toBe("2026-12-18");
    expect(grouped[2].label).toContain("Dec 18");
  });

  it("formats estimated costs in integer cents cleanly", () => {
    expect(formatEstimatedCost(48000, "usd")).toBe("Est. $480");
    expect(formatEstimatedCost(24750, "usd")).toBe("Est. $247.50");
    expect(formatEstimatedCost(30000, "gbp")).toBe("Est. £300");
    expect(formatEstimatedCost(0, "usd")).toBeNull();
    expect(formatEstimatedCost(null, "usd")).toBeNull();
  });

  it("formats durations and time ranges", () => {
    expect(formatDurationLabel(60)).toBe("1 hr");
    expect(formatDurationLabel(90)).toBe("1.5 hr");
    expect(formatDurationLabel(120)).toBe("2 hr");
    expect(formatDurationLabel(180)).toBe("3 hr");

    const range = formatSlotTimeRange(sampleDualSlot);
    expect(range).toContain("4:00 PM");
    expect(range).toContain("6:00 PM");
  });

  it("constructs POST /reservations payload for student dual flights", () => {
    const payload = buildQuickBookPayload({
      slot: sampleDualSlot,
      orgUserId: 42,
      roles: ["student"],
    });

    expect(payload).toEqual({
      title: "Dual flight - N172TS",
      type: "dual",
      start: "2026-12-15T16:00:00.000Z",
      end: "2026-12-15T18:00:00.000Z",
      timeZoneName: "UTC",
      resource: { id: 12 },
      location: { id: 3 },
      personnel: {
        students: [{ id: 42 }],
        instructors: [{ id: 7 }],
      },
    });
  });

  it("maps solo slot to rental reservation for renter-only members", () => {
    const soloSlot: OpenFlightSlot = {
      ...sampleDualSlot,
      type: "solo",
      instructorOrgUserId: null,
      instructorName: null,
      isAssignedInstructor: false,
    };

    const renterPayload = buildQuickBookPayload({
      slot: soloSlot,
      orgUserId: 99,
      roles: ["renter"],
    });
    expect(renterPayload.type).toBe("rental");
    expect(renterPayload.title).toBe("Rental flight - N172TS");
    expect(renterPayload.personnel).toEqual({ renters: [{ id: 99 }] });

    const studentPayload = buildQuickBookPayload({
      slot: soloSlot,
      orgUserId: 42,
      roles: ["student"],
    });
    expect(studentPayload.type).toBe("solo");
    expect(studentPayload.personnel).toEqual({ students: [{ id: 42 }] });
  });

  it("handles resourceless ground slots cleanly", () => {
    const groundSlot: OpenFlightSlot = {
      ...sampleDualSlot,
      type: "ground",
      resourceId: null,
      tailNumber: null,
      makeModel: null,
      estimatedCostCents: 7500,
    };

    const payload = buildQuickBookPayload({
      slot: groundSlot,
      orgUserId: 42,
      roles: ["student"],
    });

    expect(payload.type).toBe("ground");
    expect(payload.title).toBe("Ground lesson - Jane CFI");
    expect(payload.resource).toBeUndefined();
    expect(payload.personnel).toEqual({
      students: [{ id: 42 }],
      instructors: [{ id: 7 }],
    });
  });

  it("filters open slots by free-text search across aircraft, instructor, airport, and day", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    const slots: OpenFlightSlot[] = [
      sampleDualSlot,
      {
        ...sampleDualSlot,
        start: "2026-12-16T16:00:00.000Z",
        end: "2026-12-16T18:00:00.000Z",
        tailNumber: "N182RG",
        makeModel: "Cessna 182",
        instructorName: "Alex CFI",
        locationName: "KBJC",
      },
    ];
    expect(filterOpenSlotsByQuery(slots, "n182", now)).toHaveLength(1);
    expect(filterOpenSlotsByQuery(slots, "jane", now)).toHaveLength(1);
    expect(filterOpenSlotsByQuery(slots, "tomorrow", now)).toHaveLength(1);
    expect(filterOpenSlotsByQuery(slots, "kbjc", now)).toHaveLength(1);
    expect(filterOpenSlotsByQuery(slots, "   ", now)).toHaveLength(2);
  });
});
