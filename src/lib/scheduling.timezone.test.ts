import { describe, expect, it } from "vitest";
import {
  effectiveEndFloor,
  endOptions,
  endOptionsOnDay,
  filterEndMarks,
  isBookable,
  isEndAllowed,
  lastEndDay,
  nextAvailable,
  shiftedDayStart,
  startOptions,
  windowsForDay,
  withWindowRestored,
  type Window,
} from "./scheduling";
import { dateKeyInZone, formatTimeInZone, zonedWallClockToUtc } from "./timezone";

const at = (iso: string) => new Date(iso);

describe("timezone-aware scheduling windows", () => {
  it("clips a Denver day to Denver midnight instead of browser/UTC midnight", () => {
    const zone = "America/Denver"; // MDT (UTC-6) in September
    // Noon MDT on 2026-09-10 = 18:00Z
    const day = zonedWallClockToUtc(2026, 9, 10, 12, 0, zone);
    // 07:00 MDT = 13:00Z
    const now = zonedWallClockToUtc(2026, 9, 10, 7, 0, zone);
    // Full 48-hour open window covering 2026-09-10 and 2026-09-11 in MDT
    const windows: Window[] = [
      { start: at("2026-09-10T00:00:00Z"), end: at("2026-09-12T06:00:00Z") },
    ];

    const dayWindows = windowsForDay(windows, day, now, zone);
    expect(dayWindows).toHaveLength(1);
    // Starts at now (07:00 MDT = 13:00Z) and runs to next Denver midnight (06:00Z on Sep 11)
    expect(dayWindows[0].start.toISOString()).toBe("2026-09-10T13:00:00.000Z");
    expect(dayWindows[0].end.toISOString()).toBe("2026-09-11T06:00:00.000Z");

    const starts = startOptions(dayWindows, zone);
    // Evening MDT slots (e.g. 7:00 PM MDT = 01:00Z Sep 11, 11:45 PM MDT = 05:45Z Sep 11) are offered
    expect(formatTimeInZone(starts[0], zone)).toBe("7:00 AM");
    expect(formatTimeInZone(starts[starts.length - 1], zone)).toBe("11:45 PM");
    expect(starts.some((s) => s.toISOString() === "2026-09-11T01:00:00.000Z")).toBe(true);
    expect(starts.some((s) => s.toISOString() === "2026-09-11T05:45:00.000Z")).toBe(true);
  });

  it("excludes pre-midnight slots from the previous airport day when browser is ahead of airport TZ", () => {
    const zone = "America/New_York"; // EDT (UTC-4) in July
    // Noon EDT on 2026-07-15 = 16:00Z
    const day = zonedWallClockToUtc(2026, 7, 15, 12, 0, zone);
    // 2026-07-14 20:00 EDT = 2026-07-15 00:00Z (previous day in New York, same UTC date)
    const now = at("2026-07-15T00:00:00Z");

    const dayWindows = windowsForDay(null, day, now, zone);
    expect(dayWindows).toHaveLength(1);
    // Must start at New York midnight (04:00Z), not UTC midnight (00:00Z)
    expect(dayWindows[0].start.toISOString()).toBe("2026-07-15T04:00:00.000Z");
    expect(dayWindows[0].end.toISOString()).toBe("2026-07-16T04:00:00.000Z");

    const starts = startOptions(dayWindows, zone);
    expect(formatTimeInZone(starts[0], zone)).toBe("12:00 AM");
    expect(dateKeyInZone(starts[0], zone)).toBe("2026-07-15");
    expect(formatTimeInZone(starts[starts.length - 1], zone)).toBe("11:45 PM");
    expect(dateKeyInZone(starts[starts.length - 1], zone)).toBe("2026-07-15");
  });

  it("offers late-evening end options past UTC midnight in airport TZ", () => {
    const zone = "America/Denver"; // MDT (UTC-6)
    const day = zonedWallClockToUtc(2026, 9, 10, 12, 0, zone);
    const now = zonedWallClockToUtc(2026, 9, 10, 8, 0, zone);
    const start = zonedWallClockToUtc(2026, 9, 10, 17, 0, zone); // 5:00 PM MDT = 23:00Z

    const dayWindows = windowsForDay(null, day, now, zone);
    const ends = endOptions(dayWindows, start, zone);

    // 7:00 PM MDT (01:00Z next UTC day) and 11:00 PM MDT (05:00Z) must be present
    expect(ends.some((e) => e.toISOString() === "2026-09-11T01:00:00.000Z")).toBe(true);
    expect(ends.some((e) => e.toISOString() === "2026-09-11T05:00:00.000Z")).toBe(true);
    expect(ends[ends.length - 1].toISOString()).toBe("2026-09-11T06:00:00.000Z");
  });

  it("computes multi-day endOptionsOnDay and lastEndDay in airport TZ", () => {
    const zone = "America/Denver"; // MDT (UTC-6)
    const now = zonedWallClockToUtc(2026, 9, 10, 8, 0, zone);
    const start = zonedWallClockToUtc(2026, 9, 10, 14, 0, zone); // Sep 10 2:00 PM MDT
    const endDay = zonedWallClockToUtc(2026, 9, 11, 12, 0, zone); // Sep 11 noon MDT
    // Window ends exactly at Sep 12 00:00 MDT (= Sep 12 06:00Z)
    const windows: Window[] = [
      {
        start: zonedWallClockToUtc(2026, 9, 10, 6, 0, zone),
        end: zonedWallClockToUtc(2026, 9, 12, 0, 0, zone),
      },
    ];

    const ends = endOptionsOnDay(windows, start, endDay, now, zone);
    expect(ends[0].toISOString()).toBe("2026-09-11T06:00:00.000Z"); // Sep 11 00:00 MDT
    expect(ends[ends.length - 1].toISOString()).toBe("2026-09-12T06:00:00.000Z"); // Sep 12 00:00 MDT

    // Window ending exactly at Sep 12 00:00 MDT cannot host a Sep 12 end time, so lastEndDay is Sep 11
    const last = lastEndDay(windows, start, now, zone);
    expect(last).not.toBeNull();
    expect(dateKeyInZone(last!, zone)).toBe("2026-09-11");
  });

  it("handles DST spring-forward and fall-back day boundaries cleanly", () => {
    const zone = "America/Denver";
    // Spring forward: 2026-03-08 (23 hours: 07:00Z -> 06:00Z next day)
    const springNoon = zonedWallClockToUtc(2026, 3, 8, 12, 0, zone);
    const springStart = shiftedDayStart(springNoon, 0, zone);
    const springEnd = shiftedDayStart(springNoon, 1, zone);
    expect(springEnd.getTime() - springStart.getTime()).toBe(23 * 3_600_000);

    // Fall back: 2026-11-01 (25 hours: 06:00Z -> 07:00Z next day)
    const fallNoon = zonedWallClockToUtc(2026, 11, 1, 12, 0, zone);
    const fallStart = shiftedDayStart(fallNoon, 0, zone);
    const fallEnd = shiftedDayStart(fallNoon, 1, zone);
    expect(fallEnd.getTime() - fallStart.getTime()).toBe(25 * 3_600_000);
  });

  it("rounds nextAvailable cleanly in the airport zone", () => {
    const zone = "America/Denver";
    const now = zonedWallClockToUtc(2026, 9, 10, 9, 7, zone);
    const windows: Window[] = [
      {
        start: zonedWallClockToUtc(2026, 9, 10, 9, 7, zone),
        end: zonedWallClockToUtc(2026, 9, 10, 12, 0, zone),
      },
    ];
    const next = nextAvailable(windows, now, now, zone);
    expect(next).not.toBeNull();
    expect(formatTimeInZone(next!, zone)).toBe("9:15 AM");
  });

  it("keeps End options populated and bookable when extending an ongoing same-day reservation", () => {
    const zone = "America/Denver";
    const day = zonedWallClockToUtc(2026, 9, 10, 12, 0, zone);
    const existingStart = zonedWallClockToUtc(2026, 9, 10, 10, 0, zone);
    const existingEnd = zonedWallClockToUtc(2026, 9, 10, 11, 0, zone);
    // Flight started 15 minutes ago
    const now = zonedWallClockToUtc(2026, 9, 10, 10, 15, zone);
    const restoreWindow: Window = { start: existingStart, end: existingEnd };
    const serverWindows: Window[] = [
      { start: existingEnd, end: zonedWallClockToUtc(2026, 9, 10, 14, 0, zone) },
    ];
    const allWindows = withWindowRestored(serverWindows, restoreWindow);

    const endFloor = effectiveEndFloor(now, existingStart, restoreWindow);
    expect(endFloor.getTime()).toBe(existingStart.getTime());

    const endDayWindows = windowsForDay(allWindows, day, endFloor, zone);
    expect(isBookable(endDayWindows, existingStart, existingEnd)).toBe(true);

    const rawEnds = endOptions(endDayWindows, existingStart, zone);
    const offeredEnds = filterEndMarks(rawEnds, existingStart, now, restoreWindow);
    // Past/current 10:15 is excluded; future marks (10:30, 11:00, ..., 14:00) are offered
    expect(formatTimeInZone(offeredEnds[0], zone)).toBe("10:30 AM");
    expect(offeredEnds.some((e) => e.getTime() === existingEnd.getTime())).toBe(true);
    expect(formatTimeInZone(offeredEnds[offeredEnds.length - 1], zone)).toBe("2:00 PM");
  });

  it("enforces minimumNoticeMinutes for new starts while keeping existing start and end editable", () => {
    const zone = "America/Denver";
    const day = zonedWallClockToUtc(2026, 9, 10, 12, 0, zone);
    const now = zonedWallClockToUtc(2026, 9, 10, 10, 0, zone);
    // 2-hour minimum notice -> new starts cannot be before 12:00 PM
    const bookableFrom = zonedWallClockToUtc(2026, 9, 10, 12, 0, zone);
    const existingStart = zonedWallClockToUtc(2026, 9, 10, 10, 15, zone);
    const existingEnd = zonedWallClockToUtc(2026, 9, 10, 11, 15, zone);
    const restoreWindow: Window = { start: existingStart, end: existingEnd };
    const allWindows: Window[] = [
      { start: existingStart, end: zonedWallClockToUtc(2026, 9, 10, 15, 0, zone) },
    ];

    // New start options respect bookableFrom (no unbookable marks between 10:15 and 12:00)
    const startDayWindows = windowsForDay(allWindows, day, bookableFrom, zone);
    const starts = startOptions(startDayWindows, zone);
    expect(formatTimeInZone(starts[0], zone)).toBe("12:00 PM");

    // End options for existingStart still include 10:30..15:00
    const endFloor = effectiveEndFloor(bookableFrom, existingStart, restoreWindow);
    const endDayWindows = windowsForDay(allWindows, day, endFloor, zone);
    const ends = filterEndMarks(
      endOptions(endDayWindows, existingStart, zone),
      existingStart,
      now,
      restoreWindow
    );
    expect(isBookable(endDayWindows, existingStart, existingEnd)).toBe(true);
    expect(formatTimeInZone(ends[0], zone)).toBe("10:30 AM");
    expect(formatTimeInZone(ends[ends.length - 1], zone)).toBe("3:00 PM");
  });

  it("rejects past end times while preserving future or existing ends on ongoing multi-day edits", () => {
    const zone = "America/Denver";
    const existingStart = zonedWallClockToUtc(2026, 9, 10, 14, 0, zone); // Yesterday 2:00 PM
    const existingEnd = zonedWallClockToUtc(2026, 9, 12, 16, 0, zone); // Tomorrow 4:00 PM
    const now = zonedWallClockToUtc(2026, 9, 11, 10, 0, zone); // Today 10:00 AM
    const restoreWindow: Window = { start: existingStart, end: existingEnd };

    const pastSameDayEnd = zonedWallClockToUtc(2026, 9, 10, 18, 0, zone);
    const pastTodayEnd = zonedWallClockToUtc(2026, 9, 11, 9, 45, zone);
    const futureTodayEnd = zonedWallClockToUtc(2026, 9, 11, 10, 15, zone);

    expect(isEndAllowed(pastSameDayEnd, existingStart, now, restoreWindow)).toBe(false);
    expect(isEndAllowed(pastTodayEnd, existingStart, now, restoreWindow)).toBe(false);
    expect(isEndAllowed(futureTodayEnd, existingStart, now, restoreWindow)).toBe(true);
    expect(isEndAllowed(existingEnd, existingStart, now, restoreWindow)).toBe(true);

    // Multi-day endOptionsOnDay on yesterday (all marks in the past) filters to empty
    const yesterdayNoon = zonedWallClockToUtc(2026, 9, 10, 12, 0, zone);
    const endFloor = effectiveEndFloor(now, existingStart, restoreWindow);
    const yesterdayEnds = filterEndMarks(
      endOptionsOnDay(null, existingStart, yesterdayNoon, endFloor, zone),
      existingStart,
      now,
      restoreWindow
    );
    expect(yesterdayEnds).toHaveLength(0);

    // Multi-day endOptionsOnDay on today starts after now (10:15 AM)
    const todayNoon = zonedWallClockToUtc(2026, 9, 11, 12, 0, zone);
    const todayEnds = filterEndMarks(
      endOptionsOnDay(null, existingStart, todayNoon, endFloor, zone),
      existingStart,
      now,
      restoreWindow
    );
    expect(formatTimeInZone(todayEnds[0], zone)).toBe("10:15 AM");
  });
});
