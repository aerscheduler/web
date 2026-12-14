import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertCircle, AlertTriangle, ArrowUpRight, Info } from "lucide-react";
import type { DpeAuditIssue, DpeAuditSummary } from "@/lib/flight-log";
import { useClientPage, usePaging } from "@/lib/paging";
import { DataTable } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface DpeAuditPanelProps {
  audit: DpeAuditSummary | undefined;
  onFixEntry: (issue: DpeAuditIssue) => void;
}

function severityBadge(severity: DpeAuditIssue["severity"]) {
  if (severity === "error") {
    return (
      <Badge variant="danger">
        <AlertCircle className="size-3" aria-hidden />
        Error
      </Badge>
    );
  }
  if (severity === "warning") {
    return (
      <Badge variant="warning">
        <AlertTriangle className="size-3" aria-hidden />
        Warning
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      <Info className="size-3" aria-hidden />
      Tip
    </Badge>
  );
}

export function DpeAuditPanel({ audit, onFixEntry }: DpeAuditPanelProps) {
  const issues = useMemo(() => audit?.issues ?? [], [audit?.issues]);
  const paging = usePaging({ pageSize: 25 });
  const paged = useClientPage(issues, paging);

  const columns = useMemo<ColumnDef<DpeAuditIssue, unknown>[]>(
    () => [
      {
        id: "severity",
        header: "Severity",
        cell: ({ row }) => severityBadge(row.original.severity),
      },
      {
        id: "issue",
        header: "Finding",
        cell: ({ row }) => {
          const issue = row.original;
          return (
            <div className="min-w-0 max-w-[28rem] space-y-0.5">
              <div className="text-[13px] font-medium text-foreground">{issue.title}</div>
              <p className="text-xs leading-relaxed text-muted-foreground">{issue.detail}</p>
            </div>
          );
        },
      },
      {
        id: "flight",
        header: "Flight",
        cell: ({ row }) => {
          const issue = row.original;
          return (
            <span className="tnum whitespace-nowrap text-xs text-muted-foreground">
              {issue.date}
              {issue.tailNumber ? ` · ${issue.tailNumber}` : ""}
            </span>
          );
        },
      },
      {
        id: "action",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="shrink-0 text-xs"
              onClick={() => onFixEntry(row.original)}
            >
              Review entry
              <ArrowUpRight className="size-3.5" aria-hidden />
            </Button>
          </div>
        ),
      },
    ],
    [onFixEntry]
  );

  if (!audit) {
    return null;
  }

  const allClear = issues.length === 0;
  const statusLabel =
    audit.status === "ready"
      ? "Checkride ready"
      : audit.status === "attention"
        ? `${audit.warningCount} ${audit.warningCount === 1 ? "warning" : "warnings"}`
        : `${audit.errorCount} ${audit.errorCount === 1 ? "error" : "errors"}`;

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-foreground">DPE Pre-Checkride Audit</h2>
            <p className="text-xs text-muted-foreground">
              Scanned {audit.checkedFlights}{" "}
              {audit.checkedFlights === 1 ? "flight" : "flights"} against FAA 14 CFR §61.51,
              §61.57, and §61.1(b) rules examiners check before a practical test.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={allClear ? "success" : audit.errorCount > 0 ? "danger" : "warning"}>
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
          <div className="border-t px-5 py-6 text-sm text-muted-foreground">
            No hour math conflicts, unsigned dual training, missing §61.51 training remarks, or
            sub-50 NM cross-country flags found across your career logbook.
          </div>
        ) : null}
      </Card>

      {!allClear ? (
        <DataTable
          columns={columns}
          data={paged.rows}
          paging={paging}
          total={paged.total}
          emptyMessage="No audit findings."
          onRowClick={(issue) => onFixEntry(issue)}
          mobileCard={(issue) => (
            <Card className="cursor-pointer p-3" onClick={() => onFixEntry(issue)}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {severityBadge(issue.severity)}
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {issue.date}
                      {issue.tailNumber ? ` · ${issue.tailNumber}` : ""}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-foreground">{issue.title}</div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{issue.detail}</p>
                </div>
              </div>
              <div className="mt-2 flex justify-end" onClick={(e) => e.stopPropagation()}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-xs"
                  onClick={() => onFixEntry(issue)}
                >
                  Review entry
                  <ArrowUpRight className="size-3.5" aria-hidden />
                </Button>
              </div>
            </Card>
          )}
        />
      ) : null}
    </div>
  );
}
