import { Badge } from "@/components/ui/badge";
import { billingStatusBadgeVariant } from "@/lib/report-format";

/** Semantic status pill for the Flights report `billingStatus` column. */
export function ReportBillingStatusBadge({ status }: { status: string }) {
  return <Badge variant={billingStatusBadgeVariant(status)}>{status}</Badge>;
}
