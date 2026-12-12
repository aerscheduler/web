import { describe, expect, it } from "vitest";
import {
  buildForeFlightCsv,
  buildMyFlightbookCsv,
  filterFlightLogEntries,
  formatTenthsHours,
  sortFlightLogEntries,
  type FlightLogEntry,
} from "../flight-log";

function sampleEntry(over: Partial<FlightLogEntry> = {}): FlightLogEntry {
  return {
    entryKey: `res-${over.reservationId ?? 1}`,
    logEntryId: null,
    reservationId: 1,
    source: "reservation",
    date: "2026-12-01",
    start: "2026-12-01T15:00:00.000Z",
    end: "2026-12-01T16:30:00.000Z",
    type: "dual",
    roleOnFlight: "student",
    tailNumber: "N172TS",
    makeModel: "Cessna 172S",
    categoryClass: "ASEL",
    resourceId: 101,
    organizationId: 1,
    organizationName: "Centennial Flight Academy",
    locationName: "Centennial Airport",
    locationIcao: "KAPA",
    departureIcao: "KAPA",
    destinationIcao: "KAPA",
    route: "KAPA",
    instructorName: "Sam CFI",
    studentName: "Alex Student",
    hobbsOut: 12000,
    hobbsIn: 12014,
    tachOut: 9500,
    tachIn: 9511,
    flightTenths: 14,
    picTenths: 0,
    sicTenths: 0,
    dualTenths: 14,
    dualReceivedTenths: 14,
    dualGivenTenths: 0,
    soloTenths: 0,
    nightTenths: 0,
    crossCountryTenths: 0,
    actualInstrumentTenths: 0,
    simulatedInstrumentTenths: 0,
    simTenths: 0,
    groundTenths: 5,
    dayTakeoffs: 0,
    dayLandingsFullStop: 0,
    nightTakeoffs: 0,
    nightLandingsFullStop: 0,
    holds: 0,
    approachCount: 0,
    approaches: [],
    isFlightReview: false,
    isIpc: false,
    isCheckride: false,
    notes: 'Steep turns, "great landings"',
    signature: null,
    invoiceId: 500,
    invoiceTotalCents: 32500,
    invoicePaid: true,
    lessonName: "Lesson 4",
    lessonGrade: "S",
    ...over,
  };
}

describe("formatTenthsHours", () => {
  it("formats integer tenths without floating point drift", () => {
    expect(formatTenthsHours(0)).toBe("0.0");
    expect(formatTenthsHours(10)).toBe("1.0");
    expect(formatTenthsHours(14)).toBe("1.4");
    expect(formatTenthsHours(235)).toBe("23.5");
    expect(formatTenthsHours(null)).toBe("0.0");
    expect(formatTenthsHours(undefined)).toBe("0.0");
  });
});

describe("filterFlightLogEntries", () => {
  const entries: FlightLogEntry[] = [
    sampleEntry({ reservationId: 1, date: "2026-11-10", type: "dual", resourceId: 101 }),
    sampleEntry({ reservationId: 2, date: "2026-12-01", type: "solo", resourceId: 102 }),
    sampleEntry({ reservationId: 3, date: "2026-12-05", type: "sim", resourceId: 201 }),
    sampleEntry({ reservationId: 4, date: "2026-12-09", type: "ground", resourceId: null }),
  ];

  it("filters by flight type", () => {
    expect(filterFlightLogEntries(entries, { type: "dual" }).map((e) => e.reservationId)).toEqual([
      1,
    ]);
    expect(filterFlightLogEntries(entries, { type: "solo" }).map((e) => e.reservationId)).toEqual([
      2,
    ]);
    expect(filterFlightLogEntries(entries, { type: "ground" }).map((e) => e.reservationId)).toEqual(
      [4]
    );
  });

  it("filters by aircraft resourceId", () => {
    expect(
      filterFlightLogEntries(entries, { resourceId: "102" }).map((e) => e.reservationId)
    ).toEqual([2]);
  });

  it("filters by inclusive date range (YYYY-MM-DD and ISO)", () => {
    expect(
      filterFlightLogEntries(entries, { from: "2026-12-01", to: "2026-12-05" }).map(
        (e) => e.reservationId
      )
    ).toEqual([2, 3]);
    expect(
      filterFlightLogEntries(entries, {
        from: "2026-12-01T00:00:00.000Z",
        to: "2026-12-05T23:59:59.999Z",
      }).map((e) => e.reservationId)
    ).toEqual([2, 3]);
  });

  it("supports multi-select types, resourceIds, and text search", () => {
    const rich: FlightLogEntry[] = [
      sampleEntry({ reservationId: 1, type: "dual", tailNumber: "N172SP", instructorName: "Taylor CFI", lessonName: "Steep Turns" }),
      sampleEntry({ reservationId: 2, type: "solo", tailNumber: "N182RG", instructorName: null, notes: "Solo XC to KDEN" }),
      sampleEntry({ reservationId: 3, type: "sim", tailNumber: "AATD-1", instructorName: "Jordan CFI" }),
    ];
    expect(
      filterFlightLogEntries(rich, { types: ["dual", "sim"] }).map((e) => e.reservationId)
    ).toEqual([1, 3]);
    expect(filterFlightLogEntries(rich, { q: "kden" }).map((e) => e.reservationId)).toEqual([2]);
    expect(filterFlightLogEntries(rich, { q: "jordan" }).map((e) => e.reservationId)).toEqual([3]);
  });
});

describe("sortFlightLogEntries", () => {
  const entries: FlightLogEntry[] = [
    sampleEntry({ reservationId: 1, start: "2026-12-01T15:00:00.000Z", tailNumber: "N200", flightTenths: 12, invoiceTotalCents: 20000 }),
    sampleEntry({ reservationId: 2, start: "2026-12-05T15:00:00.000Z", tailNumber: "N100", flightTenths: 24, invoiceTotalCents: 45000 }),
    sampleEntry({ reservationId: 3, start: "2026-12-03T15:00:00.000Z", tailNumber: null, flightTenths: 0, groundTenths: 10, invoiceTotalCents: null }),
  ];

  it("defaults to newest first and sorts by column ascending/descending", () => {
    expect(sortFlightLogEntries(entries, null).map((e) => e.reservationId)).toEqual([2, 3, 1]);
    expect(sortFlightLogEntries(entries, { id: "hours", desc: true }).map((e) => e.reservationId)).toEqual([2, 1, 3]);
    expect(sortFlightLogEntries(entries, { id: "hours", desc: false }).map((e) => e.reservationId)).toEqual([3, 1, 2]);
    expect(sortFlightLogEntries(entries, { id: "aircraft", desc: false }).map((e) => e.reservationId)).toEqual([2, 1, 3]);
  });
});

describe("CSV builders", () => {
  it("produces ForeFlight Logbook Import CSV with RFC 4180 escaping", () => {
    const csv = buildForeFlightCsv([sampleEntry()]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("ForeFlight Logbook Import");
    expect(lines[1]).toBe("Flights Table");
    expect(lines[2]).toContain("Date,AircraftID,From,To,");
    expect(lines[3]).toContain("2026-12-01,N172TS,KAPA,KAPA,");
    expect(lines[3]).toContain('"Lesson 4 (S) - Steep turns, ""great landings"""');
  });

  it("produces MyFlightbook CSV with exact columns", () => {
    const csv = buildMyFlightbookCsv([
      sampleEntry({
        type: "solo",
        dualTenths: 0,
        dualReceivedTenths: 0,
        picTenths: 15,
        soloTenths: 15,
        flightTenths: 15,
        groundTenths: 0,
        notes: "Solo pattern",
        lessonName: null,
        lessonGrade: null,
      }),
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Date,Tail Number,Model,Approaches,Hold,Landings,FS Night Landings,FS Day Landings,X-Country,Night,IMC,Simulated Instrument,Ground Simulator,Dual Received,Ground Training,Dual Given,PIC,SIC,Total Flight Time,Route,Comments"
    );
    expect(lines[1]).toContain("2026-12-01,N172TS,Cessna 172S,");
    expect(lines[1]).toContain(",1.5,,1.5,KAPA,Solo pattern");
  });
});
