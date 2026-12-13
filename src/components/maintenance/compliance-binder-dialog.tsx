import { Printer, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ComplianceExportBundle, MaintenanceComplianceRecord } from "@/types/api";
import { resourceLabel } from "@/types/api";
import { formatDate } from "@/lib/utils";
import { fromDeciHours, SOURCE_TYPE_LABELS, sourceLabel } from "@/lib/maintenance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function integrityBadge(record: MaintenanceComplianceRecord) {
  if (record.integrityVerified === true) {
    return (
      <Badge variant="success">
        <ShieldCheck className="size-3" />
        Verified
      </Badge>
    );
  }
  if (record.integrityVerified === false) {
    return (
      <Badge variant="danger">
        <ShieldAlert className="size-3" />
        Mismatch
      </Badge>
    );
  }
  return <Badge variant="outline">Legacy</Badge>;
}

/**
 * Printable FAA 14 CFR 91.417 / AC 120-78B maintenance compliance binder.
 * Uses `data-print-binder` and `data-print-binder-dialog` so `window.print()`
 * prints only the binder across as many pages as needed.
 */
export function ComplianceBinderDialog({
  bundle,
  loading,
  error,
  filteredAircraftCount = 0,
  searchQuery,
  open,
  onOpenChange,
  onRetry,
}: {
  bundle: ComplianceExportBundle | null;
  loading: boolean;
  error: string | null;
  filteredAircraftCount?: number;
  searchQuery?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
}) {
  const aircraftTitle = bundle?.aircraft
    ? [
        bundle.aircraft.tailNumber,
        [bundle.aircraft.make, bundle.aircraft.model].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join(" / ")
    : filteredAircraftCount > 1
      ? `${filteredAircraftCount} selected aircraft`
      : filteredAircraftCount === 1
        ? "Selected aircraft"
        : searchQuery
          ? "Filtered fleet records"
          : "All fleet aircraft";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-print-binder-dialog
        className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-4xl"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4 print:hidden">
          <DialogHeader className="text-left">
            <DialogTitle>14 CFR §91.417 Maintenance Compliance Binder</DialogTitle>
            <DialogDescription>
              Print or save as PDF for FAA inspections, annual logbook audits, or independent
              backups.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 pr-6">
            <Button
              type="button"
              size="sm"
              disabled={!bundle || loading}
              onClick={() => window.print()}
            >
              <Printer className="size-4" />
              Print / Save PDF
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 print:overflow-visible print:p-0">
          {loading && (
            <div className="space-y-3 py-6">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-muted" />
              ))}
            </div>
          )}

          {!loading && error && (
            <div className="rounded-lg border border-border p-4 text-sm">
              <p className="font-medium text-destructive">Could not load compliance binder.</p>
              <p className="mt-1 text-xs text-muted-foreground">{error}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>
                Try again
              </Button>
            </div>
          )}

          {!loading && !error && bundle && (
            <div data-print-binder className="space-y-5 text-sm">
              <header className="rounded-lg border border-border bg-muted/30 p-4 print:border-black/20 print:bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {bundle.standard || "FAA AC 120-78B / 14 CFR 91.417"}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">
                      {bundle.organization.name}
                    </h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      Scope: <span className="font-medium text-foreground">{aircraftTitle}</span>
                    </p>
                    {searchQuery && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Search filter: <span className="font-medium text-foreground">&ldquo;{searchQuery}&rdquo;</span>
                      </p>
                    )}
                  </div>
                  <div className="text-left text-xs text-muted-foreground sm:text-right">
                    <div className="tnum">
                      Generated {formatDate(bundle.generatedAt, "MMM d, yyyy 'at' h:mm a", "")}
                    </div>
                    <div className="tnum mt-1 font-medium text-foreground">
                      {bundle.recordCount} {bundle.recordCount === 1 ? "record" : "records"} ·{" "}
                      {bundle.verifiedCount} SHA-256 verified
                    </div>
                  </div>
                </div>
              </header>

              {bundle.records.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No signed compliance records match the current filter.
                </p>
              ) : (
                <div className="space-y-3">
                  {bundle.records.map((record) => {
                    const tail = record.resource ? resourceLabel(record.resource).name : "";
                    const ruleRef = sourceLabel(record);
                    const certLine = [
                      record.mechanicCertificateType,
                      record.mechanicCertificateNumber,
                    ]
                      .filter(Boolean)
                      .join(" ");

                    return (
                      <article
                        key={record.id}
                        className="break-inside-avoid rounded-lg border border-border p-3.5 print:border-black/20"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {tail && (
                                <span className="font-mono text-xs font-semibold">{tail}</span>
                              )}
                              <h3 className="text-sm font-semibold text-foreground">
                                {record.templateName}
                              </h3>
                              {record.sourceType && (
                                <Badge variant="outline">
                                  {SOURCE_TYPE_LABELS[record.sourceType] ?? record.sourceType}
                                </Badge>
                              )}
                            </div>
                            {ruleRef && (
                              <p className="mt-0.5 text-xs text-muted-foreground">{ruleRef}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="tnum text-xs font-medium text-muted-foreground">
                              {formatDate(record.complianceDate, "MMM d, yyyy", "")}
                            </span>
                            {integrityBadge(record)}
                          </div>
                        </div>

                        <p className="mt-2 whitespace-pre-wrap text-[13px] text-foreground">
                          {record.methodOfCompliance}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
                          <span>
                            Certified by:{" "}
                            <span className="font-medium text-foreground">
                              {record.mechanicName}
                            </span>
                            {certLine ? <span className="font-mono"> ({certLine})</span> : null}
                          </span>
                          {record.tachAtCompliance != null && (
                            <span className="tnum">
                              Tach: {fromDeciHours(record.tachAtCompliance)}
                            </span>
                          )}
                          {record.hobbsAtCompliance != null && (
                            <span className="tnum">
                              Hobbs: {fromDeciHours(record.hobbsAtCompliance)}
                            </span>
                          )}
                          {record.nextDueAt && (
                            <span className="tnum">
                              Next due: {formatDate(record.nextDueAt, "MMM d, yyyy", "")}
                            </span>
                          )}
                          {record.nextDueAtHours != null && (
                            <span className="tnum">
                              Next due hrs: {fromDeciHours(record.nextDueAtHours)}
                            </span>
                          )}
                        </div>

                        {record.recordHash && (
                          <div className="mt-1.5 break-all font-mono text-[10px] text-muted-foreground">
                            SHA-256: {record.recordHash}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
