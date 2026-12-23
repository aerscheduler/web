import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  FileSignature,
  PlaneLanding,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  entryTotalTenths,
  formatTenthsHours,
  useRequestFlightLogSignature,
  type FlightLogEntry,
  type MyFlightLogResponse,
} from "@/lib/flight-log";
import { logbookActions, needsSignature } from "@/lib/logbook-actions";
import { Button } from "@/components/ui/button";
import { DocsHint } from "@/components/docs-hint";
import { FlightLogEntryDialog } from "./flight-log-entry-dialog";
import { FlightLogImportDialog } from "./flight-log-import-dialog";

const shortDate = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const describe = (e: FlightLogEntry) =>
  [e.tailNumber, shortDate(e.date), formatTenthsHours(entryTotalTenths(e)) + " hr"]
    .filter(Boolean)
    .join(" · ");

export function LogbookActions({
  log,
  home = false,
  schoolOnly = false,
}: {
  log: MyFlightLogResponse;
  home?: boolean;
  schoolOnly?: boolean;
}) {
  const { organization, isDemo } = useAuth();
  const { review, unsigned, upcoming, showImport } = logbookActions(
    log,
    organization?.id ?? null,
  );
  const [editing, setEditing] = useState<FlightLogEntry | null>(null);
  const [importing, setImporting] = useState(false);
  const request = useRequestFlightLogSignature();
  const row =
    "flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0";
  const icon = "size-4 shrink-0 text-primary";
  const detail = "text-xs text-muted-foreground";
  const pending = request.isPending;
  return (
    <>
      <div className="divide-y empty:hidden text-sm">
        {review && (
          <div className={row}>
            <PlaneLanding className={icon} aria-hidden />
            <div className="min-w-40 flex-1">
              <div className="font-medium">Flight added automatically</div>
              <div className={detail}>
                {describe(review)}
                {needsSignature(review) && " · Needs CFI signature"}
              </div>
            </div>
            <Button size="sm" onClick={() => setEditing(review)}>
              Review flight
            </Button>
          </div>
        )}
        {unsigned?.logEntryId != null && (
          <div className={row}>
            <FileSignature className={icon} aria-hidden />
            <div className="min-w-40 flex-1">
              <button
                className="font-medium hover:underline"
                onClick={() => setEditing(unsigned)}
              >
                Unsigned dual instruction
              </button>
              <div className={detail}>
                {describe(unsigned)} · {unsigned.organizationName}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                request.mutate(unsigned.logEntryId!, {
                  onSuccess: () =>
                    toast.success("Added to the school’s signature queue."),
                  onError: () =>
                    toast.error(
                      "Could not request a signature. Please try again.",
                    ),
                })
              }
            >
              {pending ? "Request pending" : "Request CFI signature"}
            </Button>
          </div>
        )}
        {home && upcoming.length > 0 && (
          <div className={row}>
            <CalendarClock className="size-4 text-amber-600" aria-hidden />
            <div className="min-w-40 flex-1">
              <div className="flex items-center gap-1 font-medium">
                Currency expiring soon <DocsHint topic="logbook-currency" />
              </div>
              {upcoming.map((item) => (
                <div key={item.label} className={detail}>
                  {item.label} · {shortDate(item.date)}
                </div>
              ))}
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/me/logbook" search={{ tab: "currency" }}>
                View currency
              </Link>
            </Button>
          </div>
        )}
        {showImport && !schoolOnly && !isDemo && (
          <div className={row}>
            <Upload className={icon} aria-hidden />
            <div className="min-w-40 flex-1">
              <div className="font-medium">Bring in earlier flights</div>
              <div className={detail}>
                Preview a ForeFlight, LogTen Pro, Garmin Pilot or MyFlightbook
                file.
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImporting(true)}
            >
              Import history
            </Button>
          </div>
        )}
      </div>
      {editing && (
        <FlightLogEntryDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          entry={editing}
          recentEntries={log.entries}
        />
      )}
      {importing && <FlightLogImportDialog open onOpenChange={setImporting} />}
    </>
  );
}
