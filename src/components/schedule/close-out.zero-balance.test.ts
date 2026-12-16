import { describe, expect, it } from "vitest";
import type { Reservation, Role } from "@/types/api";
import { billingStatus } from "./board-filters";
import {
  adminCompletedByName,
  canCompleteZeroBalance,
  canCorrectReviewTimes,
  canCreateReservationInvoice,
  canReopenCloseOut,
  closeOutStep,
  erasesAnotherSignOff,
  findPendingCloseOutFlight,
  hasZeroBillableTime,
  isAllPayersWaived,
  isCompleted,
  isSignedOff,
  isVisibleOnDashboard,
  isZeroPricedOrWaived,
} from "./close-out";

const BASE_NOW = new Date("2026-12-16T18:00:00.000Z");

function minutesFrom(base: Date, deltaMin: number): string {
  return new Date(base.getTime() + deltaMin * 60_000).toISOString();
}

function makeReservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 101,
    title: "N172SP · Solo",
    type: "solo",
    start: minutesFrom(BASE_NOW, -120),
    end: minutesFrom(BASE_NOW, -45),
    cancelledAt: null,
    adminCompletedAt: null,
    adminCompletedNote: null,
    adminCompletedBy: null,
    resource: {
      id: 10,
      type: {
        plane: { id: 10, tailNumber: "N172SP", meterMode: "hobbs_and_tach" },
      },
    },
    personnel: {
      id: 1,
      instructors: [],
      students: [{ id: 42, user: { id: 142, name: "Alex Pilot" } }],
      renters: [],
    },
    review: {
      id: 1,
      briefing: null,
      hobbsTimeOut: 1000,
      hobbsTimeIn: 1000,
      tachTimeOut: 900,
      tachTimeIn: 900,
      rampedOutAt: minutesFrom(BASE_NOW, -115),
      rampedInAt: minutesFrom(BASE_NOW, -50),
      reviewConfirmations: [],
    },
    invoices: [],
    payers: [],
    ...overrides,
  } as unknown as Reservation;
}

describe("hasZeroBillableTime", () => {
  it("returns true for a metered flight ramped in with zero elapsed time and no briefing", () => {
    expect(hasZeroBillableTime(makeReservation())).toBe(true);
  });

  it("returns false for a metered flight with billable flight time", () => {
    const r = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1015,
        tachTimeOut: 900,
        tachTimeIn: 912,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(hasZeroBillableTime(r)).toBe(false);
  });

  it("returns false for a dual flight with 0 Hobbs but positive instruction briefing", () => {
    const r = makeReservation({
      type: "dual",
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: {
        id: 1,
        briefing: 5,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1000,
        tachTimeOut: 900,
        tachTimeIn: 900,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(hasZeroBillableTime(r)).toBe(false);
  });

  it("returns false for a metered flight not ramped in yet", () => {
    const r = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: null,
        tachTimeOut: 900,
        tachTimeIn: null,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(hasZeroBillableTime(r)).toBe(false);
  });

  it("returns true for briefing-only ground/room lessons with no instruction or zero briefing", () => {
    const roomNoInstructor = makeReservation({
      type: "ground",
      resource: { id: 20, type: { room: { id: 20, roomNumber: "101" } } } as unknown as Reservation["resource"],
      personnel: {
        id: 1,
        instructors: [],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: { id: 1, briefing: null, reviewConfirmations: [] } as unknown as Reservation["review"],
    });
    expect(hasZeroBillableTime(roomNoInstructor)).toBe(true);

    const groundZeroBriefing = makeReservation({
      type: "ground",
      resource: { id: 20, type: { room: { id: 20, roomNumber: "101" } } } as unknown as Reservation["resource"],
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: { id: 1, briefing: 0, reviewConfirmations: [] } as unknown as Reservation["review"],
    });
    expect(hasZeroBillableTime(groundZeroBriefing)).toBe(true);
  });

  it("returns false for a ground lesson with positive instruction briefing", () => {
    const groundBilled = makeReservation({
      type: "ground",
      resource: { id: 20, type: { room: { id: 20, roomNumber: "101" } } } as unknown as Reservation["resource"],
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: { id: 1, briefing: 10, reviewConfirmations: [] } as unknown as Reservation["review"],
    });
    expect(hasZeroBillableTime(groundBilled)).toBe(false);
  });

  it("returns true for type === 'other'", () => {
    const otherBooking = makeReservation({
      type: "other" as unknown as Reservation["type"],
      review: null,
    });
    expect(hasZeroBillableTime(otherBooking)).toBe(true);
  });
});

describe("adminCompletedAt lifecycle state", () => {
  it("treats adminCompletedAt as signed off, reviewed, hidden from dashboard, and non-billable", () => {
    const completed = makeReservation({
      adminCompletedAt: minutesFrom(BASE_NOW, -10),
      adminCompletedNote: "Weather scrub",
      adminCompletedBy: {
        id: 7,
        user: { firstName: "Dana", lastName: "Whitfield" },
      },
    });

    expect(isSignedOff(completed)).toBe(true);
    expect(isCompleted(completed)).toBe(true);
    expect(closeOutStep(completed)).toBe("reviewed");
    expect(isVisibleOnDashboard(completed, BASE_NOW)).toBe(false);
    expect(
      canCreateReservationInvoice(completed, ["admin"], { enabled: true, stripeEnabled: true })
    ).toBe(false);
    expect(billingStatus(completed)).toBe("nothingToBill");
    expect(adminCompletedByName(completed)).toBe("Dana Whitfield");
  });

  it("also resolves adminCompletedBy.user.name when provided", () => {
    const completed = makeReservation({
      adminCompletedAt: minutesFrom(BASE_NOW, -10),
      adminCompletedBy: { id: 7, user: { name: "Chief Dispatcher" } },
    });
    expect(adminCompletedByName(completed)).toBe("Chief Dispatcher");
  });

  it("blocks canCorrectReviewTimes and treats adminCompletedAt as erasing another sign-off", () => {
    const completed = makeReservation({
      adminCompletedAt: minutesFrom(BASE_NOW, -10),
      adminCompletedBy: { id: 7, user: { name: "Admin" } },
    });

    expect(erasesAnotherSignOff(completed, 42)).toBe(true);
    expect(erasesAnotherSignOff(completed, 7)).toBe(true);
    expect(canCorrectReviewTimes(completed, ["student"], 42)).toBe(false);
    expect(canCorrectReviewTimes(completed, ["admin"], 7)).toBe(false);
    expect(canCorrectReviewTimes(completed, ["dispatcher"], 9)).toBe(false);
  });

  it("allows staff and the booking instructor to reopen an adminCompletedAt reservation", () => {
    const completed = makeReservation({
      type: "dual",
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      adminCompletedAt: minutesFrom(BASE_NOW, -10),
    });

    expect(canReopenCloseOut(completed, ["owner"], 1)).toBe(true);
    expect(canReopenCloseOut(completed, ["admin"], 2)).toBe(true);
    expect(canReopenCloseOut(completed, ["dispatcher"], 3)).toBe(true);
    expect(canReopenCloseOut(completed, ["instructor"], 11)).toBe(true);
    expect(canReopenCloseOut(completed, ["instructor"], 99)).toBe(false);
    expect(canReopenCloseOut(completed, ["student"], 42)).toBe(false);

    const billedCompleted = makeReservation({
      adminCompletedAt: minutesFrom(BASE_NOW, -10),
      invoices: [{ id: 5, voidedAt: null }] as unknown as Reservation["invoices"],
    });
    expect(canReopenCloseOut(billedCompleted, ["admin"], 2)).toBe(false);
  });
});

describe("canCompleteZeroBalance", () => {
  it.each<Role>(["owner", "admin", "dispatcher"])(
    "allows staff role %s on a ramped-in zero-time flight awaiting sign-off",
    (role) => {
      expect(canCompleteZeroBalance(makeReservation(), [role])).toBe(true);
    }
  );

  it.each<Role>(["instructor", "student", "renter", "technician"])(
    "refuses non-staff role %s",
    (role) => {
      expect(canCompleteZeroBalance(makeReservation(), [role])).toBe(false);
    }
  );

  it("refuses billable flights with nonzero flight time", () => {
    const flown = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        tachTimeOut: 900,
        tachTimeIn: 908,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(canCompleteZeroBalance(flown, ["admin"])).toBe(false);
  });

  it("allows flights priced at $0 via rate overrides or waived payers", () => {
    const zeroOverride = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        tachTimeOut: 900,
        tachTimeIn: 908,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
      paymentOverrides: {
        id: 1,
        resourceRateOverride: 0,
        instructorRateOverride: null,
        instructorPriceOverride: null,
        resourcePriceOverride: null,
        totalPriceOverride: null,
      },
    });
    expect(canCompleteZeroBalance(zeroOverride, ["admin"])).toBe(true);

    const allWaived = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        tachTimeOut: 900,
        tachTimeIn: 908,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
      payers: [{ id: 1, orgUserId: 42, waived: true }],
    });
    expect(canCompleteZeroBalance(allWaived, ["dispatcher"])).toBe(true);
  });

  it("refuses already signed-off, already admin-completed, cancelled, maintenance, or not-ramped-in bookings", () => {
    const signedOff = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1000,
        tachTimeOut: 900,
        tachTimeIn: 900,
        reviewConfirmations: [{ id: 1, reviewedBy: { id: 42 } }],
      } as unknown as Reservation["review"],
    });
    expect(canCompleteZeroBalance(signedOff, ["admin"])).toBe(false);

    const alreadyAdminCompleted = makeReservation({
      adminCompletedAt: minutesFrom(BASE_NOW, -5),
    });
    expect(canCompleteZeroBalance(alreadyAdminCompleted, ["admin"])).toBe(false);

    const cancelled = makeReservation({
      cancelledAt: minutesFrom(BASE_NOW, -30),
    });
    expect(canCompleteZeroBalance(cancelled, ["admin"])).toBe(false);

    const maintenance = makeReservation({
      type: "maintenance",
    });
    expect(canCompleteZeroBalance(maintenance, ["admin"])).toBe(false);

    const notRampedIn = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: null,
        tachTimeOut: 900,
        tachTimeIn: null,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    expect(canCompleteZeroBalance(notRampedIn, ["admin"])).toBe(false);
  });

  it("requires briefing to be recorded (as 0) on instructed ground lessons before zero-balance completion", () => {
    const unrecordedGround = makeReservation({
      type: "ground",
      resource: { id: 20, type: { room: { id: 20, roomNumber: "101" } } } as unknown as Reservation["resource"],
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: { id: 1, briefing: null, reviewConfirmations: [] } as unknown as Reservation["review"],
    });
    expect(canCompleteZeroBalance(unrecordedGround, ["admin"])).toBe(false);

    const zeroGround = makeReservation({
      type: "ground",
      resource: { id: 20, type: { room: { id: 20, roomNumber: "101" } } } as unknown as Reservation["resource"],
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: { id: 1, briefing: 0, reviewConfirmations: [] } as unknown as Reservation["review"],
    });
    expect(canCompleteZeroBalance(zeroGround, ["admin"])).toBe(true);
  });

  it("requires crewOnBooking > 0 before treating coverage.expected === 0 as all-waived", () => {
    const zeroCrew = makeReservation({
      personnel: {
        id: 1,
        instructors: [],
        students: [],
        renters: [],
        guests: [],
      } as unknown as Reservation["personnel"],
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1015,
        tachTimeOut: 900,
        tachTimeIn: 912,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
      coverage: { expected: 0, billed: 0, complete: true },
    });

    expect(isAllPayersWaived(zeroCrew)).toBe(false);
    expect(isZeroPricedOrWaived(zeroCrew)).toBe(false);
    expect(canCompleteZeroBalance(zeroCrew, ["admin"])).toBe(false);
  });

  it("refuses meterless aircraft (gliders/balloons) unless all payers are waived", () => {
    const gliderZeroRate = makeReservation({
      resource: {
        id: 30,
        type: { plane: { id: 30, tailNumber: "N1GLD", meterMode: "none" } },
      } as unknown as Reservation["resource"],
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: null,
        hobbsTimeIn: null,
        tachTimeOut: null,
        tachTimeIn: null,
        rampedOutAt: minutesFrom(BASE_NOW, -90),
        rampedInAt: minutesFrom(BASE_NOW, -30),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
      paymentOverrides: {
        id: 1,
        resourceRateOverride: 0,
        instructorRateOverride: null,
        instructorPriceOverride: null,
        resourcePriceOverride: null,
        totalPriceOverride: null,
      },
    });
    expect(isZeroPricedOrWaived(gliderZeroRate)).toBe(false);
    expect(canCompleteZeroBalance(gliderZeroRate, ["admin"])).toBe(false);

    const gliderWaived = makeReservation({
      resource: {
        id: 30,
        type: { plane: { id: 30, tailNumber: "N1GLD", meterMode: "none" } },
      } as unknown as Reservation["resource"],
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: null,
        hobbsTimeIn: null,
        tachTimeOut: null,
        tachTimeIn: null,
        rampedOutAt: minutesFrom(BASE_NOW, -90),
        rampedInAt: minutesFrom(BASE_NOW, -30),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
      coverage: { expected: 0, billed: 0, complete: true },
    });
    expect(isAllPayersWaived(gliderWaived)).toBe(true);
    expect(canCompleteZeroBalance(gliderWaived, ["admin"])).toBe(true);
  });

  it("does not treat a metered dual flight with 1.5 Hobbs and 0 briefing as zero-priced unless instructor rate is also overridden to 0", () => {
    const dualMissingInstructorZero = makeReservation({
      type: "dual",
      personnel: {
        id: 1,
        instructors: [{ id: 11 }],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: {
        id: 1,
        briefing: 0,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1015,
        tachTimeOut: 900,
        tachTimeIn: 912,
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
      paymentOverrides: {
        id: 1,
        resourceRateOverride: 0,
        instructorRateOverride: null,
        instructorPriceOverride: null,
        resourcePriceOverride: null,
        totalPriceOverride: null,
      },
    });
    expect(isZeroPricedOrWaived(dualMissingInstructorZero)).toBe(false);
    expect(canCompleteZeroBalance(dualMissingInstructorZero, ["admin"])).toBe(false);

    const dualBothZero = makeReservation({
      ...dualMissingInstructorZero,
      paymentOverrides: {
        id: 1,
        resourceRateOverride: 0,
        instructorRateOverride: 0,
        instructorPriceOverride: null,
        resourcePriceOverride: null,
        totalPriceOverride: null,
      },
    });
    expect(isZeroPricedOrWaived(dualBothZero)).toBe(true);
    expect(canCompleteZeroBalance(dualBothZero, ["admin"])).toBe(true);
  });

  it("allows already-signed-off $0 override bookings when unbilled and not prepaid, and refuses prepaid", () => {
    const signedOffZeroOverride = makeReservation({
      review: {
        id: 1,
        briefing: null,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        tachTimeOut: 900,
        tachTimeIn: 908,
        reviewConfirmations: [{ id: 1, reviewedBy: { id: 42 } }],
      } as unknown as Reservation["review"],
      paymentOverrides: {
        id: 1,
        resourceRateOverride: 0,
        instructorRateOverride: null,
        instructorPriceOverride: null,
        resourcePriceOverride: null,
        totalPriceOverride: null,
      },
    });
    expect(canCompleteZeroBalance(signedOffZeroOverride, ["admin"])).toBe(true);

    const signedOffPrepaid = makeReservation({
      ...signedOffZeroOverride,
      prepaidInvoice: { id: 77, total: 19900, voidedAt: null, paidAt: minutesFrom(BASE_NOW, -200) } as unknown as Reservation["prepaidInvoice"],
    });
    expect(canCompleteZeroBalance(signedOffPrepaid, ["admin"])).toBe(false);
  });
});

describe("findPendingCloseOutFlight", () => {
  it("excludes maintenance, other, currently flying rampIn, and future ground lessons, and finds past incomplete flights", () => {
    const maintenancePast = makeReservation({
      id: 1,
      type: "maintenance",
      start: minutesFrom(BASE_NOW, -240),
      end: minutesFrom(BASE_NOW, -120),
      review: {
        id: 1,
        hobbsTimeOut: 1000,
        hobbsTimeIn: null,
        rampedOutAt: minutesFrom(BASE_NOW, -230),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    const otherPast = makeReservation({
      id: 2,
      type: "other" as unknown as Reservation["type"],
      start: minutesFrom(BASE_NOW, -240),
      end: minutesFrom(BASE_NOW, -120),
    });
    const stillFlying = makeReservation({
      id: 3,
      start: minutesFrom(BASE_NOW, -30),
      end: minutesFrom(BASE_NOW, 60),
      review: {
        id: 3,
        hobbsTimeOut: 1000,
        hobbsTimeIn: null,
        rampedOutAt: minutesFrom(BASE_NOW, -25),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    const futureGroundNoInstructor = makeReservation({
      id: 4,
      type: "ground",
      start: minutesFrom(BASE_NOW, 60 * 24 * 5),
      end: minutesFrom(BASE_NOW, 60 * 24 * 5 + 60),
      resource: { id: 20, type: { room: { id: 20, roomNumber: "101" } } } as unknown as Reservation["resource"],
      personnel: { id: 1, instructors: [], students: [{ id: 42 }], renters: [] } as unknown as Reservation["personnel"],
      review: null,
    });
    const oldIncompleteFlight = makeReservation({
      id: 5,
      start: minutesFrom(BASE_NOW, -60 * 24 * 10),
      end: minutesFrom(BASE_NOW, -60 * 24 * 10 + 90),
      review: {
        id: 5,
        hobbsTimeOut: 1000,
        hobbsTimeIn: null,
        rampedOutAt: minutesFrom(BASE_NOW, -60 * 24 * 10),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });

    const found = findPendingCloseOutFlight(
      [maintenancePast, otherPast, stillFlying, futureGroundNoInstructor, oldIncompleteFlight],
      BASE_NOW
    );
    expect(found?.id).toBe(5);
  });

  it("matches only student/renter seats when orgUserId is provided and includes early ramp-ins awaiting sign-off", () => {
    const instructorSeatFlight = makeReservation({
      id: 10,
      type: "dual",
      start: minutesFrom(BASE_NOW, -180),
      end: minutesFrom(BASE_NOW, -60),
      personnel: {
        id: 1,
        instructors: [{ id: 42 }],
        students: [{ id: 99 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: {
        id: 10,
        hobbsTimeOut: 1000,
        hobbsTimeIn: 1010,
        rampedOutAt: minutesFrom(BASE_NOW, -175),
        rampedInAt: minutesFrom(BASE_NOW, -65),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });
    const earlyRampedInStudentFlight = makeReservation({
      id: 11,
      type: "solo",
      start: minutesFrom(BASE_NOW, 30),
      end: minutesFrom(BASE_NOW, 120),
      personnel: {
        id: 2,
        instructors: [],
        students: [{ id: 42 }],
        renters: [],
      } as unknown as Reservation["personnel"],
      review: {
        id: 11,
        hobbsTimeOut: 1010,
        hobbsTimeIn: 1015,
        rampedOutAt: minutesFrom(BASE_NOW, -20),
        rampedInAt: minutesFrom(BASE_NOW, -5),
        reviewConfirmations: [],
      } as unknown as Reservation["review"],
    });

    const found = findPendingCloseOutFlight(
      [instructorSeatFlight, earlyRampedInStudentFlight],
      BASE_NOW,
      42
    );
    expect(found?.id).toBe(11);
  });
});
