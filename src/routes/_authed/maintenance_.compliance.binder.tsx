import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CalendarClock,
  Download,
  FileText,
  PlaneTakeoff,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import type { MaintenanceComplianceRecord } from "@/types/api";
import { resourceLabel } from "@/types/api";
import { fetchComplianceExportBundle } from "@/features/queries";
import { apiBlob } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { canSeeShop, guardRoute } from "@/lib/permissions";
import { useClientPage, usePaging } from "@/lib/paging";
import { formatDate } from "@/lib/utils";
import { fromDeciHours, SOURCE_TYPE_LABELS, sourceBadge } from "@/lib/maintenance";
import { DataTable } from "@/components/data-table";
import { DetailBack, useDetailTitle } from "@/components/detail/detail-page";
import { MetricRow, MetricTile, countValue } from "@/components/detail/metric-tile";
import { DocsHint } from "@/components/docs-hint";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/_authed/maintenance_/compliance/binder")({
  beforeLoad: guardRoute("/maintenance"),
  validateSearch: (s: Record<string, unknown>): { resourceId?: string; q?: string } => ({
    resourceId: typeof s.resourceId === "string" && s.resourceId.trim() ? s.resourceId.trim() : undefined,
    q: typeof s.q === "string" && s.q.trim() ? s.q.trim() : undefined,
  }),
  component: ComplianceBinderPage,
});

function parseResourceIds(raw?: string): number[] | undefined {
  if (!raw) return undefined;
  const ids = raw
    .split(",")
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  return ids.length > 0 ? ids : undefined;
}

function shortHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

const COLUMNS: ColumnDef<MaintenanceComplianceRecord, unknown>[] = [
  {
    id: "complianceDate",
    meta: { sortKey: "complianceDate" },
    header: "Complied",
    accessorFn: (r) => r.complianceDate,
    cell: ({ getValue }) => (
      <span className="tnum whitespace-nowrap text-xs">
        {formatDate(getValue() as string, "MMM d, yyyy", "")}
      </span>
    ),
  },
  {
    id: "aircraft",
    header: "Aircraft",
    accessorFn: (r) => (r.resource ? resourceLabel(r.resource).name : ""),
    cell: ({ getValue }) => (
      <span className="whitespace-nowrap font-mono text-xs font-medium">
        {(getValue() as string) || "–"}
      </span>
    ),
  },
  {
    id: "inspection",
    header: "Inspection / AD",
    accessorFn: (r) => r.templateName,
    cell: ({ row }) => {
      const r = row.original;
      const badge = sourceBadge(r);
      return (
        <div className="min-w-0 max-w-[16rem]">
          <div className="flex flex-wrap items-center gap-1.5">
            {badge && (
              <Badge variant="outline" title={SOURCE_TYPE_LABELS[r.sourceType ?? ""]}>
                {badge}
              </Badge>
            )}
            <span className="text-xs font-medium text-foreground">{r.templateName}</span>
          </div>
          {r.sourceRef && (
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              {r.sourceRef}
              {r.revision ? ` Rev ${r.revision}` : ""}
            </div>
          )}
        </div>
      );
    },
  },
  {
    id: "method",
    header: "Method of compliance",
    accessorFn: (r) => r.methodOfCompliance,
    cell: ({ row }) => (
      <p className="max-w-[22rem] whitespace-pre-wrap text-xs text-foreground">
        {row.original.methodOfCompliance}
      </p>
    ),
  },
  {
    id: "meters",
    header: "Meters & next due",
    cell: ({ row }) => {
      const r = row.original;
      const meters: string[] = [];
      if (r.tachAtCompliance != null) meters.push(`Tach ${fromDeciHours(r.tachAtCompliance)}`);
      if (r.hobbsAtCompliance != null) meters.push(`Hobbs ${fromDeciHours(r.hobbsAtCompliance)}`);
      const next: string[] = [];
      if (r.nextDueAt) next.push(formatDate(r.nextDueAt, "MMM d, yyyy", ""));
      if (r.nextDueAtHours != null) next.push(`${fromDeciHours(r.nextDueAtHours)} h`);
      if (meters.length === 0 && next.length === 0) {
        return <span className="text-xs text-muted-foreground">–</span>;
      }
      return (
        <div className="tnum space-y-0.5 text-xs">
          {meters.length > 0 && <div className="text-foreground">{meters.join(" · ")}</div>}
          {next.length > 0 && (
            <div className="text-[11px] text-muted-foreground">Next: {next.join(" · ")}</div>
          )}
        </div>
      );
    },
  },
  {
    id: "mechanic",
    header: "Certified by",
    accessorFn: (r) => r.mechanicName,
    cell: ({ row }) => {
      const r = row.original;
      const cert = [r.mechanicCertificateType, r.mechanicCertificateNumber]
        .filter(Boolean)
        .join(" ");
      return (
        <div className="min-w-0 text-xs">
          <div className="font-medium text-foreground">{r.mechanicName}</div>
          {cert && <div className="font-mono text-[11px] text-muted-foreground">{cert}</div>}
        </div>
      );
    },
  },
  {
    id: "integrity",
    header: "Integrity",
    cell: ({ row }) => {
      const r = row.original;
      return (
        <div className="space-y-1">
          {r.integrityVerified === true ? (
            <Badge variant="success">
              <ShieldCheck className="size-3" />
              SHA-256 Verified
            </Badge>
          ) : r.integrityVerified === false ? (
            <Badge variant="danger">
              <ShieldAlert className="size-3" />
              Mismatch
            </Badge>
          ) : (
            <Badge variant="outline">Legacy</Badge>
          )}
          {r.recordHash && (
            <div
              className="font-mono text-[10px] text-muted-foreground"
              title={r.recordHash}
            >
              {shortHash(r.recordHash)}
            </div>
          )}
        </div>
      );
    },
  },
];

function ComplianceBinderPage() {
  const { roles } = useAuth();
  const canExport = canSeeShop(roles);
  const { resourceId: rawResourceId, q } = Route.useSearch();
  const resourceIds = useMemo(() => parseResourceIds(rawResourceId), [rawResourceId]);
  const [exportingCsv, setExportingCsv] = useState(false);

  useDetailTitle("14 CFR 91.417 Maintenance Binder");

  const binderQ = useQuery({
    queryKey: ["compliance-binder", rawResourceId ?? "", q ?? ""],
    queryFn: () =>
      fetchComplianceExportBundle({
        resourceId: resourceIds,
        q,
      }),
    enabled: canExport,
  });

  const bundle = binderQ.data ?? null;
  const records = useMemo(() => bundle?.records ?? [], [bundle?.records]);
  const paging = usePaging({
    resetKey: { rawResourceId, q },
    defaultSort: { key: "complianceDate", dir: "desc" },
    pageSize: 100,
  });
  const paged = useClientPage(records, paging);

  const scopeValue = useMemo(() => {
    if (bundle?.aircraft) {
      return (
        bundle.aircraft.tailNumber ||
        [bundle.aircraft.make, bundle.aircraft.model].filter(Boolean).join(" ") ||
        "Selected aircraft"
      );
    }
    if (resourceIds && resourceIds.length > 1) {
      return `${resourceIds.length} aircraft`;
    }
    if (resourceIds && resourceIds.length === 1) {
      return "Selected aircraft";
    }
    if (q) {
      return "Filtered fleet";
    }
    return "All fleet";
  }, [bundle?.aircraft, resourceIds, q]);

  const scopeHint = useMemo(() => {
    const parts: string[] = [];
    if (bundle?.organization.name) parts.push(bundle.organization.name);
    if (bundle?.aircraft) {
      const model = [bundle.aircraft.make, bundle.aircraft.model].filter(Boolean).join(" ");
      if (model) parts.push(model);
    }
    if (q) parts.push(`Search: "${q}"`);
    return parts.join(" · ") || "FAA AC 120-78B";
  }, [bundle, q]);

  async function handleExportCsv() {
    setExportingCsv(true);
    try {
      const { blob, contentDisposition } = await apiBlob("/maintenance/compliance/export", {
        query: {
          format: "csv",
          resourceId: resourceIds,
          q,
        },
        accept: "text/csv, text/plain;q=0.9, */*;q=0.8",
      });
      const match = /filename="?([^";]+)"?/.exec(contentDisposition ?? "");
      const filename = match?.[1] ?? "aerscheduler-maintenance-records.csv";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export compliance CSV.");
    } finally {
      setExportingCsv(false);
    }
  }

  return (
    <div className="space-y-4 pb-8">
      <div className="print:hidden">
        <DetailBack
          to="/maintenance"
          search={{ view: "compliance" }}
          label="Compliance log"
        />
      </div>

      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            14 CFR §91.417 Maintenance Binder
            <span className="print:hidden">
              <DocsHint topic="compliance-export" />
            </span>
          </span>
        }
        subtitle="Tamper-evident AC 120-78B inspection compliance log for FAA audits, annual reviews, and independent backups."
        actions={
          canExport ? (
            <div className="flex items-center gap-2 print:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={exportingCsv}
                onClick={() => void handleExportCsv()}
              >
                <Download className="size-4" />
                {exportingCsv ? "Exporting..." : "Export CSV"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!bundle || binderQ.isLoading}
                onClick={() => window.print()}
              >
                <Printer className="size-4" />
                Print / Save PDF
              </Button>
            </div>
          ) : undefined
        }
      />

      {!canExport ? (
        <Card>
          <EmptyState
            icon={ShieldAlert}
            title="Restricted to maintenance and operations staff"
            body="Only owners, admins, dispatchers, and technicians can export the 14 CFR 91.417 maintenance binder."
          />
        </Card>
      ) : binderQ.isLoading ? (
        <Card className="overflow-hidden">
          <TableSkeleton rows={8} cols={7} />
        </Card>
      ) : binderQ.isError ? (
        <Card>
          <ErrorState error={binderQ.error} onRetry={() => void binderQ.refetch()} />
        </Card>
      ) : !bundle ? null : (
        <div data-print-binder className="space-y-4">
          <MetricRow>
            <MetricTile
              label="Records"
              icon={FileText}
              value={countValue(bundle.recordCount)}
              hint={bundle.standard || "FAA AC 120-78B / 14 CFR 91.417"}
            />
            <MetricTile
              label="SHA-256 verified"
              icon={ShieldCheck}
              value={`${bundle.verifiedCount} / ${bundle.recordCount}`}
              tone={
                bundle.recordCount > 0 && bundle.verifiedCount === bundle.recordCount
                  ? "success"
                  : "default"
              }
              hint={
                bundle.verifiedCount === bundle.recordCount
                  ? "All digests verified"
                  : `${bundle.recordCount - bundle.verifiedCount} unhashed or mismatched`
              }
            />
            <MetricTile
              label="Scope"
              icon={PlaneTakeoff}
              value={scopeValue}
              hint={scopeHint}
            />
            <MetricTile
              label="Generated"
              icon={CalendarClock}
              value={formatDate(bundle.generatedAt, "MMM d, yyyy", "–")}
              hint={formatDate(bundle.generatedAt, "h:mm a", "")}
            />
          </MetricRow>

          {records.length === 0 ? (
            <Card>
              <EmptyState
                icon={FileText}
                title="No signed compliance records in this scope"
                body="Widen the aircraft or search filter on the Compliance log, or sign off an inspection to populate the 91.417 binder."
              />
            </Card>
          ) : (
            <DataTable
              columns={COLUMNS}
              data={paged.rows}
              paging={paging}
              total={paged.total}
              emptyMessage="No signed compliance records match this scope."
              docShot="compliance-binder-table"
              mobileCard={(r) => {
                const tail = r.resource ? resourceLabel(r.resource).name : "";
                const cert = [r.mechanicCertificateType, r.mechanicCertificateNumber]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <Card className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {tail && <span className="font-mono text-xs font-semibold">{tail}</span>}
                          <span className="text-sm font-medium">{r.templateName}</span>
                        </div>
                        <div className="tnum mt-0.5 text-xs text-muted-foreground">
                          {formatDate(r.complianceDate, "MMM d, yyyy", "")} · {r.mechanicName}
                          {cert ? ` (${cert})` : ""}
                        </div>
                      </div>
                      {r.integrityVerified === true ? (
                        <Badge variant="success">Verified</Badge>
                      ) : r.integrityVerified === false ? (
                        <Badge variant="danger">Mismatch</Badge>
                      ) : (
                        <Badge variant="outline">Legacy</Badge>
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-xs text-foreground">
                      {r.methodOfCompliance}
                    </p>
                    {r.recordHash && (
                      <div className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                        SHA-256: {shortHash(r.recordHash)}
                      </div>
                    )}
                  </Card>
                );
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
