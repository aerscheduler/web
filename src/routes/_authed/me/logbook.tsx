import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BookOpen,
  Building2,
  CalendarDays,
  Clock,
  Download,
  GraduationCap,
  Loader2,
  Plane,
  Receipt,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  downloadFlightLogCsv,
  filterFlightLogEntries,
  formatTenthsHours,
  useMyFlightLog,
  type FlightLogCsvFormat,
  type FlightLogEntry,
} from "@/lib/flight-log";
import { formatDate, formatMoney } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { TableView } from "@/components/table-view";
import {
  EmptyState,
  ErrorState,
  TableSkeleton,
  emptyFillClass,
} from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authed/me/logbook")({
  component: MyFlightLogPage,
});

function typeLabel(type: string): string {
  switch (type.toLowerCase()) {
    case "dual":
      return "Dual";
    case "instructor":
      return "Instruction";
    case "solo":
      return "Solo";
    case "rental":
      return "Rental";
    case "shared":
      return "Shared";
    case "sim":
      return "Simulator";
    case "ground":
      return "Ground";
    default:
      return type.charAt(0).toUpperCase() + type.slice(1);
  }
}

function entryPrimaryTenths(entry: FlightLogEntry): { label: string; value: string } {
  if (entry.flightTenths > 0) {
    return { label: "Flight", value: `${formatTenthsHours(entry.flightTenths)} hr` };
  }
  if (entry.simTenths > 0) {
    return { label: "Sim", value: `${formatTenthsHours(entry.simTenths)} hr` };
  }
  if (entry.groundTenths > 0) {
    return { label: "Ground", value: `${formatTenthsHours(entry.groundTenths)} hr` };
  }
  return { label: "Logged", value: "0.0 hr" };
}

function meterSummary(entry: FlightLogEntry): string | null {
  if (entry.hobbsOut != null && entry.hobbsIn != null) {
    return `Hobbs ${formatTenthsHours(entry.hobbsOut)} -> ${formatTenthsHours(entry.hobbsIn)}`;
  }
  if (entry.tachOut != null && entry.tachIn != null) {
    return `Tach ${formatTenthsHours(entry.tachOut)} -> ${formatTenthsHours(entry.tachIn)}`;
  }
  return null;
}

function MyFlightLogPage() {
  const { organization } = useAuth();
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [aircraftFilter, setAircraftFilter] = useState<string>("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [exporting, setExporting] = useState<FlightLogCsvFormat | null>(null);

  const logQ = useMyFlightLog(undefined, { enabled: organization != null });

  const entries = useMemo(() => logQ.data?.entries ?? [], [logQ.data?.entries]);
  const summary = logQ.data?.summary;
  const byAircraft = useMemo(() => logQ.data?.byAircraft ?? [], [logQ.data?.byAircraft]);

  const filteredEntries = useMemo(
    () =>
      filterFlightLogEntries(entries, {
        type: typeFilter,
        resourceId: aircraftFilter,
        from: fromDate || undefined,
        to: toDate || undefined,
      }),
    [entries, typeFilter, aircraftFilter, fromDate, toDate]
  );

  const hasActiveFilters =
    typeFilter !== "all" || aircraftFilter !== "all" || Boolean(fromDate) || Boolean(toDate);

  async function handleExport(format: FlightLogCsvFormat) {
    setExporting(format);
    try {
      await downloadFlightLogCsv(
        format,
        {
          from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
          to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
          resourceId: aircraftFilter !== "all" ? Number(aircraftFilter) : undefined,
        },
        filteredEntries
      );
      toast.success(
        format === "foreflight"
          ? "ForeFlight Logbook CSV downloaded."
          : "MyFlightbook CSV downloaded."
      );
    } catch {
      toast.error("Could not download the flight log CSV.");
    } finally {
      setExporting(null);
    }
  }

  if (!organization) {
    return (
      <TableView>
        <TableView.Header>
          <PageHeader
            title="Flight log"
            subtitle="Your completed flights, hours summary, and digital logbook exports."
          />
        </TableView.Header>
        <Card className={`${emptyFillClass} p-0`}>
          <EmptyState
            icon={Building2}
            title="No active organization"
            body="Join or select a flight school to see your completed flights and export them to ForeFlight or MyFlightbook."
            docs="join-a-school"
          />
        </Card>
      </TableView>
    );
  }

  const isEmpty = !logQ.isPending && !logQ.isError && entries.length === 0;

  return (
    <TableView data-doc-shot="me-logbook">
      <TableView.Header>
        <PageHeader
          title="Flight log"
          subtitle="Completed flights, hours by aircraft, and one-click ForeFlight or MyFlightbook CSV export."
          actions={
            !isEmpty && !logQ.isPending ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={exporting !== null}
                  onClick={() => void handleExport("foreflight")}
                >
                  {exporting === "foreflight" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  Export ForeFlight CSV
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exporting !== null}
                  onClick={() => void handleExport("myflightbook")}
                >
                  {exporting === "myflightbook" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  Export MyFlightbook CSV
                </Button>
              </div>
            ) : undefined
          }
        />

        {!logQ.isError && !isEmpty && (
          <StatGrid>
            <StatCard
              label="Total flight hours"
              value={summary ? `${formatTenthsHours(summary.totalTenths)} hr` : "0.0 hr"}
              hint={
                summary
                  ? `${summary.flightCount} logged ${summary.flightCount === 1 ? "session" : "sessions"}`
                  : undefined
              }
              icon={Clock}
              loading={logQ.isPending}
            />
            <StatCard
              label="Dual"
              value={summary ? `${formatTenthsHours(summary.dualTenths)} hr` : "0.0 hr"}
              hint={
                summary && summary.groundTenths > 0
                  ? `${formatTenthsHours(summary.groundTenths)} hr ground`
                  : "Dual instruction"
              }
              icon={GraduationCap}
              loading={logQ.isPending}
            />
            <StatCard
              label="Solo / PIC"
              value={summary ? `${formatTenthsHours(summary.soloTenths)} hr` : "0.0 hr"}
              hint={
                summary && summary.simTenths > 0
                  ? `${formatTenthsHours(summary.simTenths)} hr simulator`
                  : "Solo and rental flights"
              }
              icon={UserCheck}
              loading={logQ.isPending}
            />
            <StatCard
              label="Last 30 days"
              value={summary ? `${formatTenthsHours(summary.last30DaysTenths)} hr` : "0.0 hr"}
              hint={
                summary
                  ? `${formatTenthsHours(summary.last90DaysTenths)} hr in last 90 days`
                  : undefined
              }
              icon={CalendarDays}
              accent="success"
              loading={logQ.isPending}
            />
          </StatGrid>
        )}

        {!logQ.isPending && !logQ.isError && byAircraft.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Plane className="size-3.5" aria-hidden /> Hours by aircraft:
            </span>
            {byAircraft.map((ac) => {
              const active = aircraftFilter === String(ac.resourceId);
              return (
                <button
                  key={ac.resourceId}
                  type="button"
                  onClick={() =>
                    setAircraftFilter((prev) =>
                      prev === String(ac.resourceId) ? "all" : String(ac.resourceId)
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "bg-card text-foreground hover:bg-muted/50"
                  }`}
                >
                  <span>{ac.tailNumber}</span>
                  {ac.makeModel && (
                    <span className="hidden text-muted-foreground sm:inline">{ac.makeModel}</span>
                  )}
                  <span className="tabular-nums font-semibold">
                    {formatTenthsHours(ac.totalTenths)} hr
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!logQ.isPending && !logQ.isError && !isEmpty && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Flight type
              </label>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="All types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  <SelectItem value="dual">Dual</SelectItem>
                  <SelectItem value="solo">Solo / Rental</SelectItem>
                  <SelectItem value="sim">Simulator</SelectItem>
                  <SelectItem value="ground">Ground</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="w-48">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Aircraft
              </label>
              <Select value={aircraftFilter} onValueChange={setAircraftFilter}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="All aircraft" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All aircraft</SelectItem>
                  {byAircraft.map((ac) => (
                    <SelectItem key={ac.resourceId} value={String(ac.resourceId)}>
                      {ac.tailNumber}
                      {ac.makeModel ? ` (${ac.makeModel})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-40">
              <label
                htmlFor="logbook-from"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                From date
              </label>
              <Input
                id="logbook-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9"
              />
            </div>

            <div className="w-40">
              <label
                htmlFor="logbook-to"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                To date
              </label>
              <Input
                id="logbook-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9"
              />
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTypeFilter("all");
                  setAircraftFilter("all");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        )}
      </TableView.Header>

      {logQ.isPending ? (
        <Card className={`${emptyFillClass} overflow-hidden`}>
          <TableSkeleton rows={8} cols={6} />
        </Card>
      ) : logQ.isError ? (
        <Card className={emptyFillClass}>
          <ErrorState error={logQ.error} onRetry={() => void logQ.refetch()} />
        </Card>
      ) : isEmpty ? (
        <Card className={emptyFillClass}>
          <EmptyState
            icon={BookOpen}
            title="No completed flights logged yet"
            body="After you complete a flight and close out its Hobbs or tach times, it appears here with your rolling totals and one-click exports for ForeFlight and MyFlightbook."
            action={
              <Button asChild variant="outline">
                <Link to="/me/book">Book a flight</Link>
              </Button>
            }
          />
        </Card>
      ) : filteredEntries.length === 0 ? (
        <Card className={emptyFillClass}>
          <EmptyState
            icon={BookOpen}
            title="No flights match these filters"
            body="Try widening your date range or clearing the aircraft and flight type filters."
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setTypeFilter("all");
                  setAircraftFilter("all");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Reset filters
              </Button>
            }
          />
        </Card>
      ) : (
        <TableView.Body>
          {/* Desktop table */}
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <THead>
                <TR>
                  <TH>Date</TH>
                  <TH>Aircraft / Airport</TH>
                  <TH>Type</TH>
                  <TH>Crew</TH>
                  <TH>Time &amp; Meters</TH>
                  <TH>Lesson &amp; Notes</TH>
                  <TH className="text-right">Invoice</TH>
                </TR>
              </THead>
              <TBody>
                {filteredEntries.map((entry) => {
                  const primary = entryPrimaryTenths(entry);
                  const meters = meterSummary(entry);
                  return (
                    <TR key={entry.reservationId}>
                      <TD className="whitespace-nowrap align-top">
                        <div className="font-medium tabular-nums">
                          {formatDate(entry.start, "MMM d, yyyy")}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {entry.date}
                        </div>
                      </TD>
                      <TD className="align-top">
                        <div className="font-medium">
                          {entry.tailNumber ?? "Ground / No aircraft"}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {[entry.makeModel, entry.locationIcao ?? entry.locationName]
                            .filter(Boolean)
                            .join(" · ") || "No location"}
                        </div>
                      </TD>
                      <TD className="align-top">
                        <Badge variant="secondary">{typeLabel(entry.type)}</Badge>
                        {entry.roleOnFlight === "instructor" && (
                          <div className="mt-1 text-[11px] text-muted-foreground">Instructor</div>
                        )}
                      </TD>
                      <TD className="align-top text-sm">
                        {entry.instructorName && (
                          <div className="truncate">CFI: {entry.instructorName}</div>
                        )}
                        {entry.studentName && entry.roleOnFlight === "instructor" && (
                          <div className="truncate text-xs text-muted-foreground">
                            Student: {entry.studentName}
                          </div>
                        )}
                        {!entry.instructorName && entry.roleOnFlight !== "instructor" && (
                          <span className="text-xs text-muted-foreground">PIC / Solo</span>
                        )}
                      </TD>
                      <TD className="align-top tabular-nums">
                        <div className="font-semibold">
                          {primary.value}
                          {entry.flightTenths > 0 && entry.groundTenths > 0 && (
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              + {formatTenthsHours(entry.groundTenths)} gnd
                            </span>
                          )}
                        </div>
                        {meters && (
                          <div className="text-xs text-muted-foreground">{meters}</div>
                        )}
                      </TD>
                      <TD className="max-w-xs align-top">
                        {entry.lessonName && (
                          <div className="mb-1 flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium">{entry.lessonName}</span>
                            {entry.lessonGrade && (
                              <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                                {entry.lessonGrade}
                              </Badge>
                            )}
                          </div>
                        )}
                        {entry.notes ? (
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {entry.notes}
                          </p>
                        ) : !entry.lessonName ? (
                          <span className="text-xs text-muted-foreground">-</span>
                        ) : null}
                      </TD>
                      <TD className="whitespace-nowrap text-right align-top">
                        {entry.invoiceId != null ? (
                          <Link
                            to="/me/invoices"
                            search={{ tab: "invoices", invoice: entry.invoiceId }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline tabular-nums"
                          >
                            <Receipt className="size-3.5" aria-hidden />
                            {entry.invoiceTotalCents != null
                              ? formatMoney(entry.invoiceTotalCents)
                              : "Invoice"}
                          </Link>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>

          {/* Mobile card list */}
          <div className="space-y-3 md:hidden">
            {filteredEntries.map((entry) => {
              const primary = entryPrimaryTenths(entry);
              const meters = meterSummary(entry);
              return (
                <Card key={entry.reservationId}>
                  <CardContent className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold">
                          {entry.tailNumber ?? "Ground session"}
                          {entry.locationIcao ? ` · ${entry.locationIcao}` : ""}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatDate(entry.start, "EEE, MMM d, yyyy")}
                          {entry.makeModel ? ` · ${entry.makeModel}` : ""}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-semibold tabular-nums">{primary.value}</div>
                        <Badge variant="secondary" className="mt-1">
                          {typeLabel(entry.type)}
                        </Badge>
                      </div>
                    </div>

                    {meters && (
                      <div className="text-xs text-muted-foreground tabular-nums">{meters}</div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {entry.instructorName && <span>CFI: {entry.instructorName}</span>}
                      {entry.lessonName && (
                        <span className="inline-flex items-center gap-1 text-foreground">
                          {entry.lessonName}
                          {entry.lessonGrade && (
                            <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                              {entry.lessonGrade}
                            </Badge>
                          )}
                        </span>
                      )}
                    </div>

                    {entry.notes && (
                      <p className="text-xs text-muted-foreground">{entry.notes}</p>
                    )}

                    {entry.invoiceId != null && (
                      <div className="pt-1">
                        <Link
                          to="/me/invoices"
                          search={{ tab: "invoices", invoice: entry.invoiceId }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          <Receipt className="size-3.5" aria-hidden />
                          {entry.invoiceTotalCents != null
                            ? `View invoice (${formatMoney(entry.invoiceTotalCents)})`
                            : "View invoice"}
                        </Link>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TableView.Body>
      )}
    </TableView>
  );
}
