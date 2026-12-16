import { describe, expect, it } from "vitest";
import { billingStatusBadgeVariant } from "@/lib/report-format";

describe("billingStatusBadgeVariant", () => {
  it("maps every Flights report billingStatus value to a semantic Badge variant", () => {
    expect(billingStatusBadgeVariant("Paid")).toBe("success");
    expect(billingStatusBadgeVariant("Unpaid")).toBe("warning");
    expect(billingStatusBadgeVariant("Not Invoiced")).toBe("danger");
    expect(billingStatusBadgeVariant("Awaiting Sign-Off")).toBe("warning");
    expect(billingStatusBadgeVariant("Voided / Canceled")).toBe("outline");
    expect(billingStatusBadgeVariant("Zero-Charge / Incomplete")).toBe("warning");
    expect(billingStatusBadgeVariant("No Charge")).toBe("secondary");
    expect(billingStatusBadgeVariant("Not Closed Out")).toBe("outline");
  });

  it("falls back to outline for unknown statuses", () => {
    expect(billingStatusBadgeVariant("Something Else")).toBe("outline");
  });
});
