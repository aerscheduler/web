import { AlertCircle, AlertTriangle, ArrowUpRight, Info } from "lucide-react";
import type { DpeAuditIssue, DpeAuditSummary } from "@/lib/flight-log";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface DpeAuditPanelProps {
  audit: DpeAuditSummary | undefined;
  onFixEntry: (issue: DpeAuditIssue) => void;
}

export function DpeAuditPanel({ audit, onFixEntry }: DpeAuditPanelProps) {
  if (!audit) {
    return null;
  }

  const allClear = audit.issues.length === 0;
  const statusLabel =
    audit.status === "ready"
      ? "Checkride ready"
      : audit.status === "attention"
        ? `${audit.warningCount} ${audit.warningCount === 1 ? "warning" : "warnings"}`
        : `${audit.errorCount} ${audit.errorCount === 1 ? "error" : "errors"}`;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">DPE Pre-Checkride Audit</h2>
          <p className="text-xs text-muted-foreground">
            Scanned {audit.checkedFlights}{" "}
            {audit.checkedFlights === 1 ? "flight" : "flights"} against FAA 14 CFR §61.51,
            §61.57, and §61.1(b) rules examiners check before a practical test.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={allClear ? "success" : audit.errorCount > 0 ? "danger" : "outline"}>
            {statusLabel}
          </Badge>
          {audit.errorCount > 0 && audit.warningCount > 0 ? (
            <Badge variant="outline" className="tabular-nums">
              {audit.warningCount} {audit.warningCount === 1 ? "warning" : "warnings"}
            </Badge>
          ) : null}
          {audit.infoCount > 0 ? (
            <Badge variant="outline" className="tabular-nums">
              {audit.infoCount} {audit.infoCount === 1 ? "tip" : "tips"}
            </Badge>
          ) : null}
        </div>
      </div>

      {allClear ? (
        <div className="px-5 py-6 text-sm text-muted-foreground">
          No hour math conflicts, unsigned dual training, missing §61.51 training remarks, or
          sub-50 NM cross-country flags found across your career logbook.
        </div>
      ) : (
        <ul className="divide-y">
          {audit.issues.map((issue, idx) => (
            <li
              key={`${issue.entryId}-${issue.code}-${idx}`}
              className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3">
                {issue.severity === "error" ? (
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                ) : issue.severity === "warning" ? (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                ) : (
                  <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm font-medium text-foreground">{issue.title}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {issue.date}
                      {issue.tailNumber ? ` · ${issue.tailNumber}` : ""}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{issue.detail}</p>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0 self-start text-xs sm:self-center"
                onClick={() => onFixEntry(issue)}
              >
                Review entry
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
