import { describe, expect, it } from "vitest";
import type { FlightLogEntry, MyFlightLogResponse } from "../flight-log";
import { logbookActions } from "../logbook-actions";

describe("logbook follow-up", () => {
  const now = Date.parse("2026-12-22T10:00Z");
  function select(overrides: Partial<FlightLogEntry> = {}) {
    return logbookActions(
      {
        entries: [
          {
            source: "reservation",
            reservationId: 5,
            organizationId: 3,
            flightTenths: 12,
            dualReceivedTenths: 12,
            start: "2026-12-08T10:00Z",
            ...overrides,
          },
        ],
        currency: {
          dayVfr: { status: "expired" },
          nightVfr: { status: "expiring_soon", expiresAt: "2027-01-10" },
          ifr: { status: "grace" },
          flightReview: { status: "expiring_soon", expiresAt: "2026-12-31" },
        },
      } as MyFlightLogResponse,
      3,
      now,
    );
  }
  it("limits review to the last fourteen days of unsaved flights", () => {
    expect(select().review?.reservationId).toBe(5);
    expect(select({organizationId: 7}).review).toBeUndefined();
    for (const item of [
      { flightTenths: 0 },
      { logEntryId: 12 },
      { start: "2026-12-08T09:59Z" },
      { start: "2026-12-25T09:59Z" },
    ]) {
      expect(select(item).review).toBeUndefined();
    }
  });
  it("keeps current-school requests separate from imports, other schools and pending requests", () => {
    expect(select({ logEntryId: 13 }).unsigned?.logEntryId).toBe(13);
    expect(
      select({ logEntryId: 13, organizationId: 4 }).unsigned,
    ).toBeUndefined();
    expect(
      select({ logEntryId: 13, roleOnFlight: "instructor" }).unsigned,
    ).toBeUndefined();
    expect(
      select({
        logEntryId: 13,
        signature: { requestedAt: "2026-12-20" } as FlightLogEntry["signature"],
      }).unsigned,
    ).toBeUndefined();
    expect(select({ logEntryId: 13, source: "foreflight" })).toMatchObject({
      showImport: false,
      unsigned: undefined,
    });
  });
  it("lists only upcoming currency dates in date order", () => {
    expect(select().upcoming.map((x) => x.label)).toEqual([
      "Flight review",
      "Night passenger",
    ]);
  });
});
