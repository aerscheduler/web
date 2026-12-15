import { describe, expect, it } from "vitest";
import type { Reservation, Role } from "@/types/api";
import { canEditReservation } from "./close-out";
import { dragAbility } from "./drag-rules";

const NOW = new Date("2026-09-10T12:00:00.000Z");

function maintenanceBooking(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 50,
    type: "maintenance",
    title: "N172SP · 100-hour inspection",
    start: "2026-09-10T14:00:00.000Z",
    end: "2026-09-12T18:00:00.000Z",
    cancelledAt: null,
    createdBy: { id: 1 },
    resource: { id: 7, type: { plane: { id: 7, tailNumber: "N172SP" } } },
    personnel: { instructors: [], students: [], renters: [] },
    technicians: [],
    review: null,
    invoices: [],
    payers: [],
    ...overrides,
  } as unknown as Reservation;
}

function dualBooking(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 51,
    type: "dual",
    title: "N172SP · Dual",
    start: "2026-09-10T14:00:00.000Z",
    end: "2026-09-10T16:00:00.000Z",
    cancelledAt: null,
    createdBy: { id: 1 },
    resource: { id: 7, type: { plane: { id: 7, tailNumber: "N172SP" } } },
    personnel: {
      instructors: [{ id: 2 }],
      students: [{ id: 3 }],
      renters: [],
    },
    review: null,
    invoices: [],
    payers: [],
    ...overrides,
  } as unknown as Reservation;
}

const TECH_ROLES: Role[] = ["technician"];
const STUDENT_ROLES: Role[] = ["student"];

describe("technician maintenance edit and drag permissions", () => {
  it("allows any technician role to edit and drag upcoming maintenance reservations", () => {
    const r = maintenanceBooking();
    expect(canEditReservation(r, TECH_ROLES, 99, NOW)).toBe(true);

    const ability = dragAbility(r, TECH_ROLES, 99, NOW);
    expect(ability).toEqual({
      move: true,
      resizeStart: true,
      resizeEnd: true,
      reason: null,
    });
  });

  it("rejects a revoked technician even if still listed on r.technicians", () => {
    const r = maintenanceBooking({
      technicians: [{ id: 77, user: { id: 177, name: "Morgan Wrench" } }],
    });
    expect(canEditReservation(r, STUDENT_ROLES, 77, NOW)).toBe(false);

    const ability = dragAbility(r, STUDENT_ROLES, 77, NOW);
    expect(ability.move).toBe(false);
    expect(ability.resizeStart).toBe(false);
    expect(ability.resizeEnd).toBe(false);
  });

  it("blocks editing once started, cancelled, or past", () => {
    const started = maintenanceBooking({
      review: { id: 1, hobbsTimeOut: 1000, tachTimeOut: 900 } as unknown as Reservation["review"],
    });
    expect(canEditReservation(started, TECH_ROLES, 99, NOW)).toBe(false);
    // Once started, drag restricts to trailing-edge resize only
    const startedDrag = dragAbility(started, TECH_ROLES, 99, NOW);
    expect(startedDrag.move).toBe(false);
    expect(startedDrag.resizeStart).toBe(false);
    expect(startedDrag.resizeEnd).toBe(true);

    const cancelled = maintenanceBooking({ cancelledAt: "2026-09-10T10:00:00.000Z" });
    expect(canEditReservation(cancelled, TECH_ROLES, 99, NOW)).toBe(false);
    expect(dragAbility(cancelled, TECH_ROLES, 99, NOW).move).toBe(false);

    const past = maintenanceBooking({
      start: "2026-09-09T08:00:00.000Z",
      end: "2026-09-09T10:00:00.000Z",
    });
    expect(canEditReservation(past, TECH_ROLES, 99, NOW)).toBe(false);
    expect(dragAbility(past, TECH_ROLES, 99, NOW).move).toBe(false);
  });

  it("does not grant technicians edit or drag access to unrelated non-maintenance flights", () => {
    const dual = dualBooking();
    expect(canEditReservation(dual, TECH_ROLES, 99, NOW)).toBe(false);

    const ability = dragAbility(dual, TECH_ROLES, 99, NOW);
    expect(ability.move).toBe(false);
    expect(ability.resizeStart).toBe(false);
    expect(ability.resizeEnd).toBe(false);
  });
});
