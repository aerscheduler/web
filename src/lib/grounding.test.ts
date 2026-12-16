import { describe, expect, it } from "vitest";
import {
  INCOMPLETE_FLIGHT_GROUNDED_REASON,
  UNPAID_INVOICES_GROUNDED_REASON,
  isIncompleteFlightGroundedReason,
  isUnpaidInvoicesGroundedReason,
  staffGroundedReasonLabel,
} from "./grounding";

describe("grounding reasons", () => {
  it("matches the exact server contract for incomplete flight grounding", () => {
    expect(INCOMPLETE_FLIGHT_GROUNDED_REASON).toBe(
      "You have an incomplete flight awaiting close-out."
    );
    expect(isIncompleteFlightGroundedReason(INCOMPLETE_FLIGHT_GROUNDED_REASON)).toBe(true);
    expect(
      isIncompleteFlightGroundedReason(`  ${INCOMPLETE_FLIGHT_GROUNDED_REASON}  `)
    ).toBe(true);
    expect(isIncompleteFlightGroundedReason(UNPAID_INVOICES_GROUNDED_REASON)).toBe(false);
    expect(isIncompleteFlightGroundedReason("Medical expired")).toBe(false);
    expect(isIncompleteFlightGroundedReason(null)).toBe(false);
    expect(isIncompleteFlightGroundedReason(undefined)).toBe(false);
  });

  it("matches unpaid invoices grounding reason", () => {
    expect(isUnpaidInvoicesGroundedReason(UNPAID_INVOICES_GROUNDED_REASON)).toBe(true);
    expect(isUnpaidInvoicesGroundedReason(` ${UNPAID_INVOICES_GROUNDED_REASON} `)).toBe(true);
    expect(isUnpaidInvoicesGroundedReason(INCOMPLETE_FLIGHT_GROUNDED_REASON)).toBe(false);
    expect(isUnpaidInvoicesGroundedReason(null)).toBe(false);
  });

  it("maps system grounding reasons into third-person staff copy", () => {
    expect(staffGroundedReasonLabel(INCOMPLETE_FLIGHT_GROUNDED_REASON)).toBe(
      "Incomplete flight awaiting close-out"
    );
    expect(staffGroundedReasonLabel(UNPAID_INVOICES_GROUNDED_REASON)).toBe("Unpaid invoices");
    expect(staffGroundedReasonLabel("  Expired medical certificate  ")).toBe(
      "Expired medical certificate"
    );
    expect(staffGroundedReasonLabel("   ")).toBeNull();
    expect(staffGroundedReasonLabel(null)).toBeNull();
    expect(staffGroundedReasonLabel(undefined)).toBeNull();
  });
});
