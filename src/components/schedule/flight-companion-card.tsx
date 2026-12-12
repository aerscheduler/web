import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  Gauge,
  Receipt,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  downloadForeFlightCsv,
  estimateSummary,
  fileCategoryLabel,
  formatDurationTenths,
  formatTenths,
  hasCompanionContent,
  readinessStatus,
  useFlightCompanion,
  type AircraftReadiness,
  type CompanionFile,
  type FlightCostEstimate,
  type FlightDebrief,
  type LessonPrep,
} from "@/lib/flight-companion";
import { cn, formatMoney } from "@/lib/utils";

type FlightCompanionCardProps = {
  reservationId: number;
  variant?: "sheet" | "page";
  onBookNext?: () => void;
};

/**
 * Calm pre-flight briefing and post-flight debrief companion card.
 * Renders inside the narrow ReservationDetailSheet column or the full booking page.
 * Returns null cleanly when the flight is cancelled or has no companion sections.
 */
export function FlightCompanionCard({
  reservationId,
  variant = "sheet",
  onBookNext,
}: FlightCompanionCardProps) {
  const { data, isPending, isError } = useFlightCompanion(reservationId);

  if (isPending || isError || !hasCompanionContent(data)) {
    return null;
  }

  const companion = data!;
  const isSheet = variant === "sheet";

  return (
    <section
      aria-label={companion.phase === "postflight" ? "Flight debrief" : "Pre-flight briefing"}
      data-doc-shot="flight-companion-card"
      className={cn(
        "rounded-lg border border-border bg-card text-card-foreground",
        isSheet ? "divide-y divide-border" : "divide-y divide-border shadow-xs"
      )}
    >
      {companion.phase === "postflight" && companion.debrief ? (
        <PostflightSection
          debrief={companion.debrief}
          compact={isSheet}
          onBookNext={onBookNext}
        />
      ) : (
        <>
          {companion.aircraftReadiness && (
            <AircraftReadinessSection
              readiness={companion.aircraftReadiness}
              inFlight={companion.phase === "in_flight"}
              compact={isSheet}
            />
          )}
          {companion.lessonPrep && (
            <LessonPrepSection lessonPrep={companion.lessonPrep} compact={isSheet} />
          )}
          {companion.costEstimate && (
            <CostEstimateSection estimate={companion.costEstimate} compact={isSheet} />
          )}
        </>
      )}
    </section>
  );
}

function AircraftReadinessSection({
  readiness,
  inFlight,
  compact,
}: {
  readiness: AircraftReadiness;
  inFlight: boolean;
  compact: boolean;
}) {
  const [squawksExpanded, setSquawksExpanded] = React.useState(false);
  const [openingFileId, setOpeningFileId] = React.useState<number | null>(null);
  const status = readinessStatus(readiness);

  const visibleSquawks = squawksExpanded
    ? readiness.openSquawks
    : readiness.openSquawks.slice(0, 2);
  const hasMoreSquawks = readiness.openSquawks.length > 2;

  const openFile = async (file: CompanionFile) => {
    if (file.url) {
      window.open(file.url, "_blank", "noopener,noreferrer");
      return;
    }
    setOpeningFileId(file.id);
    try {
      const files = await api<Array<{ id: number; fileUrls?: string[] }>>(file.downloadPath);
      const match = files.find((item) => item.id === file.id);
      const signed = match?.fileUrls?.[0];
      if (signed) {
        window.open(signed, "_blank", "noopener,noreferrer");
      } else {
        toast.info("No downloadable file is attached to this aircraft paper yet.");
      }
    } catch {
      toast.error("Could not open aircraft document.");
    } finally {
      setOpeningFileId(null);
    }
  };

  const statusDotClass =
    status.tone === "ready"
      ? "bg-emerald-600"
      : status.tone === "grounded"
        ? "bg-foreground"
        : "bg-muted-foreground";

  return (
    <div className={cn("space-y-3", compact ? "p-3.5" : "p-4")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {inFlight ? "Aircraft status" : "Aircraft readiness"}
          </p>
          <p className="mt-0.5 truncate text-sm font-medium text-foreground">
            {readiness.tailNumber}
            {readiness.makeModel ? (
              <span className="ml-1.5 font-normal text-muted-foreground">
                {readiness.makeModel}
              </span>
            ) : null}
          </p>
        </div>
        <Badge
          variant="outline"
          className="shrink-0 gap-1.5 font-normal text-foreground"
        >
          <span className={cn("size-1.5 rounded-full", statusDotClass)} aria-hidden />
          {status.label}
        </Badge>
      </div>

      {readiness.grounded && readiness.groundedReason && (
        <p className="text-xs text-muted-foreground">
          Grounded: {readiness.groundedReason}
        </p>
      )}

      {(readiness.lastHobbsTenths != null || readiness.lastTachTenths != null) &&
        readiness.meterMode !== "none" && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Gauge className="size-3.5 shrink-0" aria-hidden />
              {readiness.lastHobbsTenths != null && (
                <span className="tabular-nums">
                  Hobbs <strong className="font-medium text-foreground">{formatTenths(readiness.lastHobbsTenths)}</strong>
                </span>
              )}
              {readiness.lastTachTenths != null && (
                <span className="ml-2 tabular-nums">
                  Tach <strong className="font-medium text-foreground">{formatTenths(readiness.lastTachTenths)}</strong>
                </span>
              )}
            </span>
          </div>
        )}

      {readiness.openSquawks.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-border/80 bg-muted/30 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Wrench className="size-3.5 text-muted-foreground" aria-hidden />
              Open squawks
            </span>
            {hasMoreSquawks && (
              <button
                type="button"
                onClick={() => setSquawksExpanded((prev) => !prev)}
                className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground"
              >
                {squawksExpanded ? (
                  <>
                    Show less <ChevronUp className="size-3.5" />
                  </>
                ) : (
                  <>
                    Show all ({readiness.openSquawks.length}) <ChevronDown className="size-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {visibleSquawks.map((sq) => (
              <li key={sq.id} className="flex items-baseline justify-between gap-2">
                <span className="truncate text-foreground">{sq.title}</span>
                {sq.grounding && (
                  <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
                    Grounding
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {readiness.files.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {readiness.files.map((file) => (
            <button
              key={file.id}
              type="button"
              disabled={openingFileId === file.id}
              onClick={() => openFile(file)}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors hover:bg-muted disabled:opacity-60"
            >
              <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{file.name || fileCategoryLabel(file.category)}</span>
              <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LessonPrepSection({
  lessonPrep,
  compact,
}: {
  lessonPrep: LessonPrep;
  compact: boolean;
}) {
  const topTasks = lessonPrep.tasks.slice(0, 4);
  const remainingCount = Math.max(0, lessonPrep.tasks.length - topTasks.length);

  return (
    <div className={cn("space-y-2.5", compact ? "p-3.5" : "p-4")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            <BookOpen className="size-3.5" aria-hidden />
            Today's lesson
          </p>
          <p className="mt-0.5 text-sm font-medium text-foreground">
            {lessonPrep.lessonName}
          </p>
          <p className="text-xs text-muted-foreground">
            {lessonPrep.courseName}
            {lessonPrep.stageName ? ` · ${lessonPrep.stageName}` : ""}
          </p>
        </div>
        <Badge variant="outline" className="shrink-0 capitalize font-normal">
          {lessonPrep.lessonKind}
        </Badge>
      </div>

      {lessonPrep.objectives && (
        <p className="line-clamp-2 text-xs text-muted-foreground">
          {lessonPrep.objectives}
        </p>
      )}

      {topTasks.length > 0 && (
        <ul className="space-y-1 text-xs">
          {topTasks.map((task, idx) => (
            <li key={`${task.code ?? "task"}-${idx}`} className="flex items-baseline gap-2">
              {task.code && (
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {task.code}
                </span>
              )}
              <span className="text-foreground">{task.name}</span>
            </li>
          ))}
          {remainingCount > 0 && (
            <li className="text-muted-foreground">
              +{remainingCount} more syllabus {remainingCount === 1 ? "task" : "tasks"}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function CostEstimateSection({
  estimate,
  compact,
}: {
  estimate: FlightCostEstimate;
  compact: boolean;
}) {
  return (
    <div className={cn("space-y-1", compact ? "p-3.5" : "p-4")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">Estimated cost</span>
        <span className="text-sm font-semibold tabular-nums text-foreground">
          {formatMoney(estimate.estimatedTotalCents, { currency: estimate.currency })}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{estimateSummary(estimate)}</p>
      <p className="text-[11px] text-muted-foreground">Estimate from scheduled time.</p>
    </div>
  );
}

function PostflightSection({
  debrief,
  compact,
  onBookNext,
}: {
  debrief: FlightDebrief;
  compact: boolean;
  onBookNext?: () => void;
}) {
  const [exporting, setExporting] = React.useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const ok = await downloadForeFlightCsv();
      if (!ok) {
        toast.error("Could not download ForeFlight CSV right now.");
      }
    } catch {
      toast.error("Could not download ForeFlight CSV right now.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={cn("space-y-3.5", compact ? "p-3.5" : "p-4")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Flight debrief &amp; receipt
        </p>
        {debrief.lessonRecorded?.grade && (
          <Badge variant="secondary" className="font-medium">
            Grade: {debrief.lessonRecorded.grade}
          </Badge>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-md border border-border/80 bg-muted/30 p-2.5 text-xs">
        <div>
          <span className="block text-[11px] text-muted-foreground">Flight time</span>
          <span className="font-medium tabular-nums text-foreground">
            {debrief.flightTenths != null ? formatDurationTenths(debrief.flightTenths) : "Not recorded"}
          </span>
          {debrief.hobbsOut != null && debrief.hobbsIn != null && (
            <span className="block text-[11px] tabular-nums text-muted-foreground">
              Hobbs {formatTenths(debrief.hobbsOut)} to {formatTenths(debrief.hobbsIn)}
            </span>
          )}
        </div>

        <div>
          <span className="block text-[11px] text-muted-foreground">Briefing</span>
          <span className="font-medium tabular-nums text-foreground">
            {debrief.briefingTenths != null
              ? formatDurationTenths(debrief.briefingTenths)
              : "None recorded"}
          </span>
        </div>
      </div>

      {debrief.invoiceTotalCents != null && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Receipt className="size-3.5 shrink-0" aria-hidden />
            <span>Total charged</span>
            <strong className="font-medium tabular-nums text-foreground">
              {formatMoney(debrief.invoiceTotalCents, { currency: debrief.currency })}
            </strong>
            {debrief.invoicePaid != null && (
              <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                {debrief.invoicePaid ? "Paid" : "Open"}
              </Badge>
            )}
          </div>
          <Link
            to="/me/invoices"
            className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            View invoices
          </Link>
        </div>
      )}

      {debrief.lessonRecorded && (
        <div className="space-y-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              {debrief.lessonRecorded.lessonName}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {debrief.lessonRecorded.signed ? "Signed" : "Draft"}
            </span>
          </div>
        </div>
      )}

      {debrief.instructorNotes && (
        <div className="space-y-1 rounded-md border border-border/80 bg-muted/20 px-2.5 py-2 text-xs">
          <span className="block text-[11px] font-medium text-muted-foreground">
            Instructor notes
          </span>
          <p className="whitespace-pre-wrap text-foreground">{debrief.instructorNotes}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={handleExport}
          className="h-8 gap-1.5 text-xs"
        >
          <Download className="size-3.5" aria-hidden />
          {exporting ? "Exporting..." : "Export ForeFlight CSV"}
        </Button>

        {onBookNext ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onBookNext}
            className="h-8 gap-1.5 text-xs"
          >
            <CalendarPlus className="size-3.5" aria-hidden />
            Book next flight
          </Button>
        ) : (
          <Button asChild variant="secondary" size="sm" className="h-8 gap-1.5 text-xs">
            <Link to="/me/book">
              <CalendarPlus className="size-3.5" aria-hidden />
              Book next flight
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
