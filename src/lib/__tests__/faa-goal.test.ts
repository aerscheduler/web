import { describe, expect, it } from "vitest";
import {
  EMPTY_PRIOR_HOURS,
  MAX_PRIOR_TENTHS,
  clampPriorTenths,
  faaGoalStorageKey,
  formatRemainingHours,
  formatTenths,
  hasAnyPriorHours,
  hoursStringToTenths,
  loadFaaGoalPrefs,
  saveFaaGoalPrefs,
  tenthsToHoursString,
  type StorageLike,
} from "@/lib/faa-goal";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("faa-goal helpers", () => {
  it("formats tenths into one-decimal hour strings", () => {
    expect(formatTenths(0)).toBe("0.0");
    expect(formatTenths(15)).toBe("1.5");
    expect(formatTenths(400)).toBe("40.0");
    expect(formatTenths(2500)).toBe("250.0");
    expect(formatTenths(-12)).toBe("0.0");
  });

  it("converts user hour strings to clamped tenths and back", () => {
    expect(hoursStringToTenths("")).toBe(0);
    expect(hoursStringToTenths("12.5")).toBe(125);
    expect(hoursStringToTenths("12,5")).toBe(125);
    expect(hoursStringToTenths("-4")).toBe(0);
    expect(hoursStringToTenths("not-a-number")).toBe(0);
    expect(hoursStringToTenths("99999")).toBe(MAX_PRIOR_TENTHS);

    expect(tenthsToHoursString(0)).toBe("");
    expect(tenthsToHoursString(125)).toBe("12.5");
    expect(tenthsToHoursString(400)).toBe("40.0");
  });

  it("formats remaining hours cleanly", () => {
    expect(formatRemainingHours(0)).toBe("Minimum met");
    expect(formatRemainingHours(-5)).toBe("Minimum met");
    expect(formatRemainingHours(150)).toBe("15.0 hr to go");
  });

  it("detects whether any prior hours are set", () => {
    expect(hasAnyPriorHours(EMPTY_PRIOR_HOURS)).toBe(false);
    expect(hasAnyPriorHours({ priorTotalTenths: 10, priorDualTenths: 0, priorSoloTenths: 0 })).toBe(true);
    expect(clampPriorTenths(Number.NaN)).toBe(0);
  });

  it("persists and isolates preferences per orgUserId in storage", () => {
    const storage = createMemoryStorage();

    saveFaaGoalPrefs(
      101,
      {
        certificate: "instrument_rating",
        prior: { priorTotalTenths: 185, priorDualTenths: 95, priorSoloTenths: 40 },
      },
      storage
    );

    expect(loadFaaGoalPrefs(101, storage)).toEqual({
      certificate: "instrument_rating",
      prior: { priorTotalTenths: 185, priorDualTenths: 95, priorSoloTenths: 40 },
    });

    // Different orgUserId gets clean defaults
    expect(loadFaaGoalPrefs(202, storage)).toEqual({
      certificate: "private_pilot",
      prior: EMPTY_PRIOR_HOURS,
    });
  });

  it("recovers gracefully from corrupt JSON or unknown certificate values", () => {
    const storage = createMemoryStorage();
    storage.setItem(faaGoalStorageKey(7), "{not valid json");
    expect(loadFaaGoalPrefs(7, storage)).toEqual({
      certificate: "private_pilot",
      prior: EMPTY_PRIOR_HOURS,
    });

    storage.setItem(
      faaGoalStorageKey(8),
      JSON.stringify({
        certificate: "space_shuttle",
        prior: { priorTotalTenths: -50, priorDualTenths: 999999, priorSoloTenths: 25 },
      })
    );
    expect(loadFaaGoalPrefs(8, storage)).toEqual({
      certificate: "private_pilot",
      prior: { priorTotalTenths: 0, priorDualTenths: MAX_PRIOR_TENTHS, priorSoloTenths: 25 },
    });
  });
});
