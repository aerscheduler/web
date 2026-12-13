import { describe, expect, it } from "vitest";
import {
  defaultCostTypeForCategory,
  EXPENSE_CATEGORY_ORDER,
  expenseCategoryLabel,
  expenseRangeWindow,
  formatExpenseDate,
  formatPerHourMoney,
  formatTenthsValue,
  parseDecimalToTenths,
  parseDollarsToCents,
} from "./resource-expenses";
import { formatPaperExpiryDate, paperExpiryPresentation } from "./resource-papers";

describe("aircraft expense category defaults", () => {
  it("classifies fixed vs variable categories to match the server", () => {
    expect(defaultCostTypeForCategory("hangar")).toBe("fixed");
    expect(defaultCostTypeForCategory("insurance")).toBe("fixed");
    expect(defaultCostTypeForCategory("annual")).toBe("fixed");
    expect(defaultCostTypeForCategory("tie_down")).toBe("fixed");
    expect(defaultCostTypeForCategory("financing")).toBe("fixed");
    expect(defaultCostTypeForCategory("taxes_registration")).toBe("fixed");

    expect(defaultCostTypeForCategory("fuel")).toBe("variable");
    expect(defaultCostTypeForCategory("maintenance")).toBe("variable");
    expect(defaultCostTypeForCategory("avionics")).toBe("variable");
    expect(defaultCostTypeForCategory("oil_supplies")).toBe("variable");
    expect(defaultCostTypeForCategory("other")).toBe("variable");
  });

  it("provides labels for every defined expense category and formats unknown fallbacks", () => {
    expect(EXPENSE_CATEGORY_ORDER).toHaveLength(11);
    for (const cat of EXPENSE_CATEGORY_ORDER) {
      expect(expenseCategoryLabel(cat).length).toBeGreaterThan(0);
    }
    expect(expenseCategoryLabel("oil_supplies")).toBe("Oil & supplies");
    expect(expenseCategoryLabel("custom_line_item")).toBe("custom line item");
  });
});

describe("aircraft expense parsing and formatting helpers", () => {
  it("parses dollar strings to integer cents and rejects invalid values", () => {
    expect(parseDollarsToCents("245.50")).toBe(24550);
    expect(parseDollarsToCents("$1,250")).toBe(125000);
    expect(parseDollarsToCents("0.01")).toBe(1);
    expect(parseDollarsToCents("0")).toBeNull();
    expect(parseDollarsToCents("-10")).toBeNull();
    expect(parseDollarsToCents("12.345")).toBeNull();
    expect(parseDollarsToCents("")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
  });

  it("parses decimal meters and gallons into integer tenths", () => {
    expect(parseDecimalToTenths("1234.5")).toBe(12345);
    expect(parseDecimalToTenths("32")).toBe(320);
    expect(parseDecimalToTenths("0")).toBe(0);
    expect(parseDecimalToTenths("")).toBeNull();
    expect(parseDecimalToTenths("-1.5")).toBeNull();
    expect(parseDecimalToTenths("not-a-number")).toBeNull();
  });

  it("formats tenths, per-hour money, and calendar dates", () => {
    expect(formatTenthsValue(324, "gal")).toBe("32.4 gal");
    expect(formatTenthsValue(12345)).toBe("1234.5");
    expect(formatTenthsValue(null)).toBe("");

    expect(formatPerHourMoney(14500)).toBe("$145.00/hr");
    expect(formatPerHourMoney(null)).toBe("–");

    expect(formatExpenseDate("2026-08-15T00:00:00.000Z")).toBe("Aug 15, 2026");
    expect(formatExpenseDate(null)).toBe("–");
  });

  it("computes UTC calendar-day bounds for presets so Jan 1 UTC midnight is always inside YTD", () => {
    const anchor = new Date(2026, 5, 15, 12, 0, 0);
    expect(expenseRangeWindow("all", anchor)).toEqual({});

    const ytd = expenseRangeWindow("ytd", anchor);
    expect(ytd.startDate).toBe("2026-01-01T00:00:00.000Z");
    expect(ytd.endDate).toBe("2026-06-15T23:59:59.999Z");

    const jan1Utc = new Date("2026-01-01T00:00:00.000Z").getTime();
    expect(jan1Utc).toBeGreaterThanOrEqual(new Date(ytd.startDate!).getTime());
    expect(jan1Utc).toBeLessThanOrEqual(new Date(ytd.endDate!).getTime());

    const last30 = expenseRangeWindow("30d", anchor);
    expect(last30.startDate).toBe("2026-05-17T00:00:00.000Z");
    expect(last30.endDate).toBe("2026-06-15T23:59:59.999Z");

    const last12m = expenseRangeWindow("12m", anchor);
    expect(last12m.startDate?.endsWith("T00:00:00.000Z")).toBe(true);
    expect(last12m.endDate?.endsWith("T23:59:59.999Z")).toBe(true);
  });
});

describe("aircraft paper expiry badge logic", () => {
  it("returns null when no expiration date is set", () => {
    expect(paperExpiryPresentation({ expiresAt: null, expiryStatus: null })).toBeNull();
    expect(paperExpiryPresentation({})).toBeNull();
  });

  it("renders destructive badge for expired papers", () => {
    const res = paperExpiryPresentation({
      expiresAt: "2026-01-10T00:00:00.000Z",
      expiryStatus: "expired",
    });
    expect(res).toEqual({
      status: "expired",
      badgeVariant: "danger",
      label: "Expired Jan 10, 2026",
      dateText: "Jan 10, 2026",
    });
  });

  it("renders warning badge for expiring soon papers", () => {
    const res = paperExpiryPresentation({
      expiresAt: "2026-07-04T00:00:00.000Z",
      expiryStatus: "expiring_soon",
    });
    expect(res).toEqual({
      status: "expiring_soon",
      badgeVariant: "warning",
      label: "Expiring soon (Jul 4, 2026)",
      dateText: "Jul 4, 2026",
    });
  });

  it("renders subtle muted text without badge for current papers", () => {
    const res = paperExpiryPresentation({
      expiresAt: "2028-11-30T00:00:00.000Z",
      expiryStatus: "current",
    });
    expect(res).toEqual({
      status: "current",
      badgeVariant: null,
      label: "Expires Nov 30, 2028",
      dateText: "Nov 30, 2028",
    });
    expect(formatPaperExpiryDate("2028-11-30T00:00:00.000Z")).toBe("Nov 30, 2028");
  });
});
