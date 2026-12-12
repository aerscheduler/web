import { describe, expect, it } from "vitest";
import {
  estimateSummary,
  fileCategoryLabel,
  formatDurationTenths,
  formatTenths,
  hasCompanionContent,
  readinessStatus,
  type AircraftReadiness,
  type FlightCompanionData,
  type FlightCostEstimate,
} from "../flight-companion";

describe("flight-companion helpers", () => {
  it("formats tenths and durations cleanly", () => {
    expect(formatTenths(25064)).toBe("2506.4");
    expect(formatTenths(15)).toBe("1.5");
    expect(formatTenths(null)).toBe("-");
    expect(formatDurationTenths(10)).toBe("1.0 hr");
    expect(formatDurationTenths(15)).toBe("1.5 hrs");
    expect(formatDurationTenths(undefined)).toBe("-");
  });

  it("summarizes dual and solo cost estimates", () => {
    const dual: FlightCostEstimate = {
      durationTenths: 15,
      aircraftRateCents: 18500,
      instructorRateCents: 7500,
      estimatedTotalCents: 39000,
      currency: "usd",
      note: "Based on scheduled duration.",
    };
    expect(estimateSummary(dual)).toBe("1.5 hrs · Aircraft $185.00/hr · Instructor $75.00/hr");

    const solo: FlightCostEstimate = {
      durationTenths: 10,
      aircraftRateCents: 15500,
      instructorRateCents: 0,
      estimatedTotalCents: 15500,
      currency: "usd",
      note: "Based on scheduled duration.",
    };
    expect(estimateSummary(solo)).toBe("1.0 hr · Aircraft $155.00/hr");
  });

  it("derives aircraft readiness status pill from grounded flag and squawks", () => {
    const base: AircraftReadiness = {
      resourceId: 5,
      tailNumber: "N172TS",
      makeModel: "Cessna 172S",
      grounded: false,
      groundedReason: null,
      lastHobbsTenths: 25064,
      lastTachTenths: 24831,
      meterMode: "hobbs_and_tach",
      openSquawks: [],
      files: [],
    };
    expect(readinessStatus(base)).toEqual({ label: "Ready to fly", tone: "ready" });

    expect(
      readinessStatus({
        ...base,
        openSquawks: [
          {
            id: 1,
            title: "Cabin light dim",
            grounding: false,
            severity: "low",
            createdAt: "2026-12-12T10:00:00.000Z",
          },
        ],
      })
    ).toEqual({ label: "1 open squawk", tone: "squawks" });

    expect(
      readinessStatus({
        ...base,
        openSquawks: [
          {
            id: 1,
            title: "Left brake leak",
            grounding: true,
            severity: "grounding",
            createdAt: "2026-12-12T10:00:00.000Z",
          },
        ],
      })
    ).toEqual({ label: "Grounded", tone: "grounded" });
  });

  it("maps aircraft file categories to short labels", () => {
    expect(fileCategoryLabel("poh")).toBe("POH");
    expect(fileCategoryLabel("weight_and_balance")).toBe("W&B");
    expect(fileCategoryLabel("operating_limitations")).toBe("Ops limits");
    expect(fileCategoryLabel("other")).toBe("Document");
  });

  it("detects when companion data has visible sections", () => {
    const cancelled: FlightCompanionData = {
      reservationId: 1,
      reservationType: "dual",
      phase: "cancelled",
      aircraftReadiness: null,
      lessonPrep: null,
      costEstimate: null,
      debrief: null,
    };
    expect(hasCompanionContent(cancelled)).toBe(false);

    const emptyPreflight: FlightCompanionData = {
      ...cancelled,
      phase: "preflight",
    };
    expect(hasCompanionContent(emptyPreflight)).toBe(false);

    const withPostflight: FlightCompanionData = {
      ...cancelled,
      phase: "postflight",
      debrief: {
        hobbsOut: 1000,
        hobbsIn: 1012,
        tachOut: null,
        tachIn: null,
        flightTenths: 12,
        briefingTenths: 3,
        invoiceId: 10,
        invoiceTotalCents: 24500,
        invoicePaid: true,
        currency: "usd",
        instructorNotes: "Solid steep turns.",
        lessonRecorded: null,
        nextWeekStart: "2026-12-19T14:00:00.000Z",
        nextWeekEnd: "2026-12-19T15:30:00.000Z",
      },
    };
    expect(hasCompanionContent(withPostflight)).toBe(true);
  });
});
