import { useState } from "react";
import {
  CalendarClock,
  Check,
  Copy,
  FileText,
  Gauge,
  Lock,
  Paperclip,
  PlaneTakeoff,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import type { MaintenanceComplianceRecord } from "@/types/api";
import { resourceLabel } from "@/types/api";
import { formatDate } from "@/lib/utils";
import { fromDeciHours, SOURCE_TYPE_LABELS, sourceLabel } from "@/lib/maintenance";
import { DetailPanel } from "@/components/detail-panel";
import { SquawkAttachments } from "@/components/maintenance/squawk-attachments";
import { SheetDetailField, SheetDetailFields } from "@/components/sheet-detail-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const STAMP = "MMM d, yyyy 'at' h:mm a";

function truncateHash(hash: string): string {
  if (hash.length <= 24) return hash;
  return `${hash.slice(0, 12)}...${hash.slice(-8)}`;
}

function ComplianceIntegrityBlock({ record }: { record: MaintenanceComplianceRecord }) {
  const [copied, setCopied] = useState(false);

  async function copyDigest() {
    if (!record.recordHash) return;
    try {
      await navigator.clipboard.writeText(record.recordHash);
      setCopied(true);
      toast.success("SHA-256 digest copied.");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy digest to clipboard.");
    }
  }

  return (
    <div
      className="rounded-lg border border-border bg-muted/30 p-3"
      data-testid="compliance-integrity-block"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          FAA AC 120-78B integrity
        </span>
        {record.integrityVerified === true ? (
          <Badge variant="success">
            <ShieldCheck className="size-3" />
            SHA-256 Verified
          </Badge>
        ) : record.integrityVerified === false ? (
          <Badge variant="danger">
            <ShieldAlert className="size-3" />
            Integrity mismatch
          </Badge>
        ) : (
          <Badge variant="outline">Pre-hash legacy record</Badge>
        )}
      </div>
      {record.recordHash ? (
        <div className="mt-2 flex items-center justify-between gap-2">
          <code
            className="min-w-0 truncate font-mono text-[11px] text-muted-foreground"
            title={record.recordHash}
          >
            {truncateHash(record.recordHash)}
          </code>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2 text-xs"
            onClick={() => void copyDigest()}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy hash"}
          </Button>
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Recorded before SHA-256 integrity digests were enabled.
        </p>
      )}
    </div>
  );
}

/**
 * One signed-off inspection, in full.
 *
 * NO ACTIONS, deliberately, and this panel is the one place in the console where that is a
 * feature rather than an omission. Everything else here can be corrected; a compliance
 * record cannot, and offering an edit control that then failed would be worse than offering
 * none. The footer says so instead.
 */
export function ComplianceRecordSheet({
  record,
  loading = false,
  open,
  onOpenChange,
}: {
  record: MaintenanceComplianceRecord | null;
  /** A deep link to a record that is not on the current page has to fetch it first. */
  loading?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const aircraft = record?.resource ? resourceLabel(record.resource).name : null;
  const ref = record ? sourceLabel(record) : null;

  return (
    <DetailPanel
      open={open}
      onOpenChange={onOpenChange}
      title={record?.templateName ?? "Compliance record"}
      description={aircraft ?? undefined}
      badge={
        record?.sourceType ? (
          <Badge variant="outline">{SOURCE_TYPE_LABELS[record.sourceType]}</Badge>
        ) : undefined
      }
      footer={
        record ? (
          <p className="flex w-full items-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-3.5 shrink-0" />
            Signed {formatDate(record.createdAt, STAMP, "")}. Kept as written.
          </p>
        ) : undefined
      }
    >
      {!record && loading && (
        <div className="space-y-3 p-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-4 animate-pulse rounded bg-muted" />
          ))}
        </div>
      )}
      {!record && !loading && (
        <p className="p-1 text-sm text-muted-foreground">
          That record could not be loaded. It may belong to another organization.
        </p>
      )}
      {record && (
        <div data-doc-shot="compliance-record-panel" className="space-y-5 pt-4">
          <SheetDetailFields>
            {/* What was actually done. First, because it is the sentence an inspector reads
                and everything else on this panel is context for it. */}
            <SheetDetailField icon={FileText} label="Method of compliance" stacked>
              <p className="whitespace-pre-wrap">{record.methodOfCompliance}</p>
            </SheetDetailField>

            {ref && (
              <SheetDetailField icon={ShieldCheck} label="Rule complied with" stacked>
                {/* As it stood at signature. The template may have been superseded since,
                    and this record deliberately does not follow it. */}
                <span className="font-medium">{ref}</span>
              </SheetDetailField>
            )}

            {aircraft && (
              <SheetDetailField icon={PlaneTakeoff} label="Aircraft">
                <span className="font-mono">{aircraft}</span>
              </SheetDetailField>
            )}

            <SheetDetailField icon={CalendarClock} label="Complied">
              <span className="tabular-nums">{formatDate(record.complianceDate, "MMM d, yyyy", "")}</span>
            </SheetDetailField>

            {(record.tachAtCompliance != null || record.hobbsAtCompliance != null) && (
              <SheetDetailField icon={Gauge} label="Meter readings at compliance" stacked>
                <span className="tabular-nums">
                  {record.tachAtCompliance != null && `${fromDeciHours(record.tachAtCompliance)} tach`}
                  {record.tachAtCompliance != null && record.hobbsAtCompliance != null && " · "}
                  {record.hobbsAtCompliance != null && `${fromDeciHours(record.hobbsAtCompliance)} hobbs`}
                </span>
              </SheetDetailField>
            )}

            <SheetDetailField icon={ShieldCheck} label="Certified by">
              <div>
                <div className="font-medium">{record.mechanicName}</div>
                {record.mechanicCertificateNumber && (
                  <div className="font-mono text-xs text-muted-foreground">
                    {record.mechanicCertificateType ? `${record.mechanicCertificateType} ` : ""}
                    {record.mechanicCertificateNumber}
                  </div>
                )}
              </div>
            </SheetDetailField>

            {record.fileUrls.length > 0 && (
              <SheetDetailField icon={Paperclip} label="Attached">
                <SquawkAttachments fileUrls={record.fileUrls} />
              </SheetDetailField>
            )}
          </SheetDetailFields>

          <ComplianceIntegrityBlock record={record} />
        </div>
      )}
    </DetailPanel>
  );
}
