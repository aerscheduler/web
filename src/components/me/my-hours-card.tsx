import { LogbookActions } from "@/components/logbook/logbook-actions";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Download, Loader2, Plane } from "lucide-react";
import { toast } from "sonner";
import {
  downloadFlightLogCsv,
  formatTenthsHours,
  useMyFlightLog,
} from "@/lib/flight-log";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function MyHoursCard({ className }: { className?: string }) {
  const q = useMyFlightLog();
  const [exporting, setExporting] = useState(false);

  const summary = q.data?.summary;
  const hoursByTail = new Map<string, number>();
  for (const ac of q.data?.byAircraft ?? []) {
    hoursByTail.set(ac.tailNumber, (hoursByTail.get(ac.tailNumber) ?? 0) + ac.totalTenths);
  }
  const byAircraft = [...hoursByTail].sort((a,b) => b[1] - a[1]);
  const entries = q.data?.entries ?? [];

  async function handleExportForeFlight() {
    setExporting(true);
    try {
      await downloadFlightLogCsv("foreflight", undefined, entries);
      toast.success("ForeFlight CSV downloaded.");
    } catch {
      toast.error("Could not export your flight log right now.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <BookOpen className="size-4 text-primary" aria-hidden />
          My hours
        </CardTitle>
        <Link
          to="/me/logbook"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          View flight log
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        {q.data && !q.isError && <LogbookActions log={q.data} home />}
        {q.isPending ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="rounded-lg border p-3">
                  <Skeleton className="h-3 w-14" />
                  <Skeleton className="mt-2 h-6 w-12" />
                </div>
              ))}
            </div>
            <Skeleton className="h-9 w-44" />
          </div>
        ) : q.isError ? (
          <p className="text-sm text-muted-foreground">
            Could not load your flight log summary right now.
          </p>
        ) : !summary || summary.flightCount === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/30 p-4">
            <p className="text-sm font-medium">School flights appear automatically</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Once a flight is closed out with Hobbs or tach times, your total hours, aircraft
              breakdown, and one-click ForeFlight CSV export will appear here automatically.
            </p>
            <div className="mt-3">
              <Button asChild variant="outline" size="sm">
                <Link to="/me/book">Book a flight</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs font-medium text-muted-foreground">Total hours</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {formatTenthsHours(summary.totalTenths)}
                </div>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs font-medium text-muted-foreground">Dual</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {formatTenthsHours(summary.dualTenths)}
                </div>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs font-medium text-muted-foreground">Solo</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {formatTenthsHours(summary.soloTenths)}
                </div>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs font-medium text-muted-foreground">Last 30 days</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {formatTenthsHours(summary.last30DaysTenths)}
                </div>
              </div>
            </div>

            {byAircraft.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <Plane className="size-3.5" aria-hidden /> Top aircraft:
                </span>
                {byAircraft.slice(0, 3).map(([tail, total]) => (
                  <span
                    key={tail}
                    className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs font-medium tabular-nums"
                  >
                    <span>{tail}</span>
                    <span className="text-muted-foreground">
                      {formatTenthsHours(total)} hr
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={exporting}
                onClick={() => void handleExportForeFlight()}
              >
                {exporting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Download className="size-4" />
                )}
                Export ForeFlight CSV
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link to="/me/logbook">Open full logbook</Link>
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
