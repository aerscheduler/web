/**
 * System-written grounding reasons shared between server and web.
 *
 * The server writes these in the grounded member's own voice so their own
 * banners read naturally. Staff-facing surfaces translate them into third-person
 * labels via `staffGroundedReasonLabel`.
 */
export const UNPAID_INVOICES_GROUNDED_REASON = "You have unpaid invoices.";
export const INCOMPLETE_FLIGHT_GROUNDED_REASON =
  "You have an incomplete flight awaiting close-out.";

export function isUnpaidInvoicesGroundedReason(reason: string | null | undefined): boolean {
  return reason?.trim() === UNPAID_INVOICES_GROUNDED_REASON;
}

export function isIncompleteFlightGroundedReason(reason: string | null | undefined): boolean {
  return reason?.trim() === INCOMPLETE_FLIGHT_GROUNDED_REASON;
}

const REASON_FOR_STAFF: Record<string, string> = {
  [UNPAID_INVOICES_GROUNDED_REASON]: "Unpaid invoices",
  [INCOMPLETE_FLIGHT_GROUNDED_REASON]: "Incomplete flight awaiting close-out",
};

/**
 * Translate known system grounding reasons from second person to clean
 * third-person staff copy. Custom reasons pass through unchanged.
 */
export function staffGroundedReasonLabel(reason: string | null | undefined): string | null {
  const text = reason?.trim();
  if (!text) return null;
  return REASON_FOR_STAFF[text] ?? text;
}
