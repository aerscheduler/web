import { AlertCircle, AlertTriangle, CheckCircle2, Info, Wrench } from "lucide-react";
import type { DpeAuditIssue, DpeAuditSummary } from "@/lib/flight-log";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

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
        ? "Items to review"
        : "Errors found";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              {allClear ? (
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
              ) : audit.errorCount > 0 ? (
                <AlertCircle className="size-4 text-destructive" />
              ) : (
                <AlertTriangle className="size-4 text-primary" />
              )}
              DPE Pre-Checkride Audit
            </CardTitle>
            <CardDescription>
              Scanned {audit.checkedFlights}{" "}
              {audit.checkedFlights === 1 ? "flight" : "flights"} against FAA 14 CFR §61.51,
              §61.57, and §61.1(b) rules examiners check before a practical test.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={allClear ? "secondary" : audit.errorCount > 0 ? "danger" : "outline"}
            >
              {statusLabel}
            </Badge>
            {audit.errorCount > 0 ? (
              <Badge variant="outline" className="tabular-nums">
                {audit.errorCount} {audit.errorCount === 1 ? "error" : "errors"}
              </Badge>
            ) : null}
            {audit.warningCount > 0 ? (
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
        </CardHeader>

        {allClear ? (
          <CardContent className="pt-0">
            <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
              No hour math conflicts, unsigned dual training, missing §61.51 training remarks, or
              sub-50 NM cross-country flags found across your career logbook.
            </div>
          </CardContent>
        ) : (
          <CardContent className="space-y-2.5 pt-0">
            {audit.issues.map((issue, idx) => (
              <div
                key={`${issue.entryId}-${issue.code}-${idx}`}
                className="flex flex-col gap-3 rounded-lg border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  {issue.severity === "error" ? (
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                  ) : issue.severity === "warning" ? (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : (
                    <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{issue.title}</span>
                      <Badge variant="outline" className="tabular-nums text-[11px]">
                        {issue.date}
                      </Badge>
                      {issue.tailNumber ? (
                        <Badge variant="secondary" className="text-[11px]">
                          {issue.tailNumber}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{issue.detail}</p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 self-start sm:self-center"
                  onClick={() => onFixEntry(issue)}
                >
                  <Wrench className="size-3.5" />
                  Review entry
                </Button>
              </div>
            ))}
          </CardContent>
        )}
      </Card>
    </div>
  );
}
