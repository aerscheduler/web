import { describe, expect, it } from "vitest";
import type { Reservation } from "@/types/api";
import { DASHBOARD_RAMPED_OUT_MAX_AGE_MS, isVisibleOnDashboard } from "./close-out";

const BASE_NOW = new Date("2026-09-10T18:00:00.000Z");

function minutesFrom(base: Date, deltaMin: number): string {
  return new Date(base.getTime() + deltaMin * 60_000).toISOString();
}

function makeFlight(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 1,
    title: "N172SP · Solo",
    type: "solo",
    start: minutesFrom(BASE_NOW, -120),
    end: minutesFrom(BASE_NOW, -15),
    cancelledAt: null,
    resource: { id: 10, type: { plane: { id: 10, tailNumber: "N172SP" } } },
    personnel: {
      instructors: [],
      students: [{ id: 42, user: { id: 142, name: "Alex Pilot" } }],
      renters: [],
    },
    review: null,
    invoices: [],
    payers: [],
    ...overrides,
  } as unknown as Reservation;
}

describe("isVisibleOnDashboard", () => {
  it("shows upcoming reservations", () => {
    const r = makeFlight({
      start: minutesFrom(BASE_NOW, 60),
      end: minutesFrom(BASE_NOW, 120),
    });
    expect(isVisibleOnDashboard(r, BASE_NOW)).toBe(true);
  });

  it("shows ongoing reservations", () => {
    const r = makeFlight({
      start: minutesFrom(BASE_NOW, -30),
      end: minutesFrom(BASE_NOW, 30),
    });
    expect(isVisibleOnDashboard(r, BASE_NOW)).toBe(true);
  });

  it("keeps an uncompleted reservation visible 15 minutes after scheduled end", () => {
    const r = makeFlight({
      start: minutesFrom(BASE_NOW, -75),
      end: minutesFrom(BASE_NOW, -15),
      review: null,
    });
    expect(isVisibleOnDashboard(r, BASE_NOW)).toBe(true);
  });

  it("hides an already completed reservation 15 minutes after scheduled end", () => {
    const reviewed = makeFlight({
      start: minutesFrom(BASE_NOW, -75),
      end: minutesFrom(BASE_NOW, -15),
      review: {
        id: 1,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        tachTimeOut: 900,
        tachTimeIn: 910,
        reviewConfirmations: [{ id: 1, reviewedBy: { id: 42 } }],
      } as unknown as Reservation["review"],
    });
    expect(isVisibleOnDashboard(reviewed, BASE_NOW)).toBe(false);

    const invoiced = makeFlight({
      start: minutesFrom(BASE_NOW, -75),
      end: minutesFrom(BASE_NOW, -15),
      invoices: [{ id: 7, voidedAt: null }] as unknown as Reservation["invoices"],
    });
    expect(isVisibleOnDashboard(invoiced, BASE_NOW)).toBe(false);
  });

  it("hides an unstarted reservation 45 minutes after scheduled end", () => {
    const r = makeFlight({
      start: minutesFrom(BASE_NOW, -105),
      end: minutesFrom(BASE_NOW, -45),
      review: null,
    });
    expect(isVisibleOnDashboard(r, BASE_NOW)).toBe(false);
  });

  it("keeps a ramped-out or awaiting-close-out reservation visible 45 minutes after scheduled end", () => {
    const rampedOut = makeFlight({
      start: minutesFrom(BASE_NOW, -105),
      end: minutesFrom(BASE_NOW, -45),
      review: {
        id: 1,
        hobbsTimeOut: 1000,
        tachTimeOut: 900,
        rampedOutAt: minutesFrom(BASE_NOW, -100),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(isVisibleOnDashboard(rampedOut, BASE_NOW)).toBe(true);

    const awaitingSignOff = makeFlight({
      start: minutesFrom(BASE_NOW, -105),
      end: minutesFrom(BASE_NOW, -45),
      review: {
        id: 1,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        tachTimeOut: 900,
        tachTimeIn: 910,
        rampedOutAt: minutesFrom(BASE_NOW, -100),
        rampedInAt: minutesFrom(BASE_NOW, -40),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(isVisibleOnDashboard(awaitingSignOff, BASE_NOW)).toBe(true);
  });

  it("respects the exact 30-minute boundary and hides cancelled reservations", () => {
    const atExact30 = makeFlight({
      start: minutesFrom(BASE_NOW, -90),
      end: minutesFrom(BASE_NOW, -30),
    });
    expect(isVisibleOnDashboard(atExact30, BASE_NOW)).toBe(true);

    const past30 = makeFlight({
      start: minutesFrom(BASE_NOW, -90),
      end: new Date(BASE_NOW.getTime() - 30 * 60_000 - 1).toISOString(),
    });
    expect(isVisibleOnDashboard(past30, BASE_NOW)).toBe(false);

    const cancelled = makeFlight({
      start: minutesFrom(BASE_NOW, 30),
      end: minutesFrom(BASE_NOW, 90),
      cancelledAt: minutesFrom(BASE_NOW, -5),
    });
    expect(isVisibleOnDashboard(cancelled, BASE_NOW)).toBe(false);
  });

  it("hides unstarted ground lessons without an instructor after the 30-minute grace window", () => {
    const ground = makeFlight({
      type: "ground",
      resource: { id: 20, type: { room: { id: 20, name: "Briefing Room 1" } } } as unknown as Reservation["resource"],
      personnel: {
        instructors: [],
        students: [{ id: 42, user: { id: 142, name: "Alex Pilot" } }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: null,
      start: minutesFrom(BASE_NOW, -105),
      end: minutesFrom(BASE_NOW, -45),
    });
    expect(isVisibleOnDashboard(ground, BASE_NOW)).toBe(false);

    const recentGround = {
      ...ground,
      start: minutesFrom(BASE_NOW, -75),
      end: minutesFrom(BASE_NOW, -15),
    } as Reservation;
    expect(isVisibleOnDashboard(recentGround, BASE_NOW)).toBe(true);
  });

  it("caps stale ramped-out reservations at 7 days past scheduled end", () => {
    const sixDaysAgoEnd = new Date(BASE_NOW.getTime() - 6 * 24 * 60 * 60_000).toISOString();
    const exactSevenDaysEnd = new Date(BASE_NOW.getTime() - DASHBOARD_RAMPED_OUT_MAX_AGE_MS).toISOString();
    const pastSevenDaysEnd = new Date(BASE_NOW.getTime() - DASHBOARD_RAMPED_OUT_MAX_AGE_MS - 1).toISOString();

    const rampedOutReview = {
      id: 1,
      hobbsTimeOut: 1000,
      tachTimeOut: 900,
      rampedOutAt: new Date(BASE_NOW.getTime() - 8 * 24 * 60 * 60_000).toISOString(),
      reviewConfirmations: [],
    } as unknown as Reservation["review"];

    expect(isVisibleOnDashboard(makeFlight({ end: sixDaysAgoEnd, review: rampedOutReview }), BASE_NOW)).toBe(true);
    expect(isVisibleOnDashboard(makeFlight({ end: exactSevenDaysEnd, review: rampedOutReview }), BASE_NOW)).toBe(true);
    expect(isVisibleOnDashboard(makeFlight({ end: pastSevenDaysEnd, review: rampedOutReview }), BASE_NOW)).toBe(false);
  });
});
