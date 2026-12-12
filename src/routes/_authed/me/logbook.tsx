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
import { useRealtime } from "@/lib/realtime";
import {
  downloadFlightLogCsv,
  entryTotalTenths,
  filterFlightLogEntries,
  formatTenthsHours,
  sortFlightLogEntries,
  useMyFlightLog,
  type FlightLogCsvFormat,
  type FlightLogEntry,
} from "@/lib/flight-log";
import {
  asFacetStrings,
  useListQueryState,
  validateListSearch,
} from "@/lib/list-query-state";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { formatDate, formatMoney } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { StatCard, StatGrid } from "@/components/stat-card";
import { TableView } from "@/components/table-view";
import { ListSearchBar, type FacetDef } from "@/components/list-filters";
import {
  GroupByMenu,
  ListTable,
  ListTableSkeleton,
  ListTag,
  type ListTableColumn,
  type ListTableGroup,
  type ListTableRow,
  type ListTableSort,
} from "@/components/list-table";
import { EmptyState, ErrorState, emptyFillClass } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const FACET_KEYS = ["type", "resourceId", "dateRange"] as const;

export const Route = createFileRoute("/_authed/me/logbook")({
  validateSearch: (s) => validateListSearch(s, [...FACET_KEYS]),
  component: MyFlightLogPage,
});

type LogGroupBy = "month" | "aircraft" | "type" | "none";

const GROUP_BY_OPTIONS: { value: LogGroupBy; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "aircraft", label: "Aircraft" },
  { value: "type", label: "Type" },
  { value: "none", label: "None" },
];

function asGroupBy(v: unknown): LogGroupBy {
  return GROUP_BY_OPTIONS.some((o) => o.value === v) ? (v as LogGroupBy) : "month";
}

const TYPE_OPTIONS = [
  { value: "dual", label: "Dual" },
  { value: "solo", label: "Solo / Rental" },
  { value: "sim", label: "Simulator" },
  { value: "ground", label: "Ground" },
];

const TYPE_HUE: Record<string, string> = {
  dual: "var(--res-dual)",
  instructor: "var(--res-dual)",
  solo: "var(--res-solo)",
  rental: "var(--res-rental)",
  shared: "var(--res-rental)",
  sim: "var(--res-sim)",
  ground: "var(--res-ground)",
};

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

function meterSummary(entry: FlightLogEntry): string | null {
  if (entry.hobbsOut != null && entry.hobbsIn != null) {
    return `Hobbs ${formatTenthsHours(entry.hobbsOut)} -> ${formatTenthsHours(entry.hobbsIn)}`;
  }
  if (entry.tachOut != null && entry.tachIn != null) {
    return `Tach ${formatTenthsHours(entry.tachOut)} -> ${formatTenthsHours(entry.tachIn)}`;
  }
  return null;
}

const COLUMNS: ListTableColumn[] = [
  { id: "aircraft", header: "Aircraft", width: "11rem", sortable: true },
  { id: "crew", header: "Crew", width: "10rem", sortable: true },
  { id: "hours", header: "Time", width: "7.5rem", align: "end", narrow: "keep", sortable: true },
  { id: "invoice", header: "Invoice", width: "6.5rem", align: "end", sortable: true },
];

function entryRow(entry: FlightLogEntry): ListTableRow {
  const tenths = entryTotalTenths(entry);
  const meters = meterSummary(entry);
  const hue = TYPE_HUE[entry.type.toLowerCase()] ?? "var(--res-dual)";
  const aircraftLine = entry.tailNumber ?? "Ground session";
  const locationLine = [entry.makeModel, entry.locationIcao ?? entry.locationName]
    .filter(Boolean)
    .join(" · ");

  const subtitleParts: string[] = [];
  if (entry.lessonName) subtitleParts.push(entry.lessonName);
  if (entry.notes) subtitleParts.push(entry.notes);
  if (meters) subtitleParts.push(meters);

  return {
    id: String(entry.reservationId),
    label: `${formatDate(entry.start, "MMM d, yyyy")} ${aircraftLine}`,
    leading: (
      <span
        className="inline-block size-2 shrink-0 rounded-full"
        style={{ backgroundColor: hue }}
        aria-hidden
      />
    ),
    title: (
      <span className="tabular-nums font-medium">
        {formatDate(entry.start, "MMM d, yyyy")}
      </span>
    ),
    tags: (
      <>
        <ListTag>{typeLabel(entry.type)}</ListTag>
        {entry.lessonGrade ? <ListTag>{entry.lessonGrade}</ListTag> : null}
        {entry.roleOnFlight === "instructor" ? <ListTag>Instructor</ListTag> : null}
      </>
    ),
    subtitle: subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined,
    cells: {
      aircraft: (
        <span className="truncate">
          <span className="font-medium text-foreground">{aircraftLine}</span>
          {locationLine ? (
            <span className="text-muted-foreground"> · {locationLine}</span>
          ) : null}
        </span>
      ),
      crew: entry.instructorName ? (
        <span className="truncate">CFI: {entry.instructorName}</span>
      ) : entry.studentName && entry.roleOnFlight === "instructor" ? (
        <span className="truncate">Student: {entry.studentName}</span>
      ) : (
        <span className="text-muted-foreground">PIC / Solo</span>
      ),
      hours: (
        <div className="tabular-nums text-right">
          <div className="font-medium text-foreground">{formatTenthsHours(tenths)} hr</div>
          {entry.flightTenths > 0 && entry.groundTenths > 0 ? (
            <div className="text-[11px] text-muted-foreground">
              +{formatTenthsHours(entry.groundTenths)} gnd
            </div>
          ) : null}
        </div>
      ),
      invoice:
        entry.invoiceId != null ? (
          <Link
            to="/me/invoices"
            search={{ tab: "invoices", invoice: entry.invoiceId }}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline tabular-nums"
          >
            <Receipt className="size-3.5" aria-hidden />
            {entry.invoiceTotalCents != null
              ? formatMoney(entry.invoiceTotalCents)
              : "Invoice"}
          </Link>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
  };
}

function buildGroups(entries: FlightLogEntry[], groupBy: LogGroupBy): ListTableGroup[] {
  if (entries.length === 0) return [];
  if (groupBy === "none") {
    const total = entries.reduce((sum, e) => sum + entryTotalTenths(e), 0);
    return [
      {
        id: "all",
        label: "Completed flights",
        count: entries.length,
        summary: <span className="tabular-nums">{formatTenthsHours(total)} hr</span>,
        rows: entries.map(entryRow),
      },
    ];
  }

  const map = new Map<
    string,
    { label: string; marker?: React.ReactNode; items: FlightLogEntry[] }
  >();
  for (const e of entries) {
    let id: string;
    let label: string;
    let marker: React.ReactNode;
    if (groupBy === "aircraft") {
      id = e.resourceId != null ? `ac-${e.resourceId}` : "ac-none";
      label = e.tailNumber
        ? e.makeModel
          ? `${e.tailNumber} (${e.makeModel})`
          : e.tailNumber
        : "Ground / No aircraft";
    } else if (groupBy === "type") {
      const k = e.type.toLowerCase();
      id = `type-${k}`;
      label = typeLabel(e.type);
      marker = (
        <span
          className="inline-block size-2 rounded-full"
          style={{ backgroundColor: TYPE_HUE[k] ?? "var(--res-dual)" }}
          aria-hidden
        />
      );
    } else {
      id = e.date.slice(0, 7);
      label = formatDate(e.start, "MMMM yyyy");
    }
    const existing = map.get(id);
    if (existing) {
      existing.items.push(e);
    } else {
      map.set(id, { label, marker, items: [e] });
    }
  }

  return Array.from(map.entries()).map(([id, g]) => {
    const total = g.items.reduce((sum, e) => sum + entryTotalTenths(e), 0);
    return {
      id,
      label: g.label,
      marker: g.marker,
      count: g.items.length,
      summary: <span className="tabular-nums">{formatTenthsHours(total)} hr</span>,
      rows: g.items.map(entryRow),
    };
  });
}

function MyFlightLogPage() {
  const { organization } = useAuth();
  useRealtime({
    enabled: organization?.id != null,
    channels: ["schedule"],
    orgId: organization?.id ?? null,
  });

  const routeSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const { search, setSearch, debouncedQ, facets, setFacets } = useListQueryState({
    storageKey: "me-logbook",
    search: routeSearch,
    navigate: navigate as Parameters<typeof useListQueryState>[0]["navigate"],
    facetKeys: [...FACET_KEYS],
  });

  const [groupByRaw, setGroupBy] = usePersistedState<LogGroupBy>(
    "view:me-logbook-group",
    "month"
  );
  const groupBy = asGroupBy(groupByRaw);
  const [sort, setSort] = useState<ListTableSort | null>(null);
  const [exporting, setExporting] = useState<FlightLogCsvFormat | null>(null);

  const logQ = useMyFlightLog(undefined, { enabled: organization != null });

  const entries = useMemo(() => logQ.data?.entries ?? [], [logQ.data?.entries]);
  const summary = logQ.data?.summary;
  const byAircraft = useMemo(() => logQ.data?.byAircraft ?? [], [logQ.data?.byAircraft]);

  const selectedTypes = useMemo(() => asFacetStrings(facets.type), [facets.type]);
  const selectedResources = useMemo(
    () => asFacetStrings(facets.resourceId),
    [facets.resourceId]
  );

  const facetDefs = useMemo<FacetDef[]>(
    () => [
      {
        kind: "select",
        key: "type",
        label: "Flight type",
        allLabel: "All types",
        multiple: true,
        options: TYPE_OPTIONS,
      },
      {
        kind: "select",
        key: "resourceId",
        label: "Aircraft",
        allLabel: "All aircraft",
        multiple: true,
        options: byAircraft.map((ac) => ({
          value: String(ac.resourceId),
          label: ac.tailNumber,
          hint: ac.makeModel ?? undefined,
        })),
      },
      {
        kind: "dateRange",
        key: "dateRange",
        label: "Date",
      },
    ],
    [byAircraft]
  );

  const filteredEntries = useMemo(() => {
    const filtered = filterFlightLogEntries(entries, {
      q: debouncedQ,
      types: selectedTypes,
      resourceIds: selectedResources,
      from: facets.startDate,
      to: facets.endDate,
    });
    return sortFlightLogEntries(filtered, sort);
  }, [entries, debouncedQ, selectedTypes, selectedResources, facets.startDate, facets.endDate, sort]);

  const groups = useMemo(
    () => buildGroups(filteredEntries, groupBy),
    [filteredEntries, groupBy]
  );

  const filteredTotalTenths = useMemo(
    () => filteredEntries.reduce((sum, e) => sum + entryTotalTenths(e), 0),
    [filteredEntries]
  );

  const hasActiveFilters =
    Boolean(debouncedQ) ||
    selectedTypes.length > 0 ||
    selectedResources.length > 0 ||
    Boolean(facets.startDate) ||
    Boolean(facets.endDate);

  function resetAllFilters() {
    setSearch("");
    setFacets({});
  }

  function toggleAircraftPill(resourceId: number) {
    const key = String(resourceId);
    const next = selectedResources.includes(key)
      ? selectedResources.filter((v) => v !== key)
      : [...selectedResources, key];
    setFacets({ ...facets, resourceId: next.length ? next : undefined });
  }

  async function handleExport(format: FlightLogCsvFormat) {
    setExporting(format);
    try {
      await downloadFlightLogCsv(
        format,
        {
          from: facets.startDate,
          to: facets.endDate,
          resourceId:
            selectedResources.length === 1 ? Number(selectedResources[0]) : undefined,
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
              const active = selectedResources.includes(String(ac.resourceId));
              return (
                <button
                  key={ac.resourceId}
                  type="button"
                  onClick={() => toggleAircraftPill(ac.resourceId)}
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
          <ListSearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search tail, instructor, airport, lesson, notes..."
            aria-label="Search flight log"
            facets={facetDefs}
            filterValues={facets}
            onFilterChange={setFacets}
          />
        )}
      </TableView.Header>

      {logQ.isPending ? (
        <ListTableSkeleton columns={COLUMNS} className="min-h-0 flex-1" />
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
      ) : (
        <ListTable
          label="Flight log"
          columns={COLUMNS}
          groups={groups}
          titleHeader="Date"
          titleSortable
          showHeader
          sort={sort}
          onSortChange={setSort}
          narrowAt={680}
          fill
          className="min-h-0 flex-1"
          toolbar={
            <div className="flex w-full items-center justify-between gap-2">
              <GroupByMenu
                value={groupBy}
                options={GROUP_BY_OPTIONS}
                onChange={setGroupBy}
              />
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredEntries.length} {filteredEntries.length === 1 ? "flight" : "flights"}
              </span>
            </div>
          }
          footer={
            filteredEntries.length > 0
              ? {
                  label: hasActiveFilters
                    ? `Filtered total (${filteredEntries.length} ${filteredEntries.length === 1 ? "flight" : "flights"})`
                    : `Total (${filteredEntries.length} ${filteredEntries.length === 1 ? "flight" : "flights"})`,
                  value: (
                    <span className="tabular-nums font-medium">
                      {formatTenthsHours(filteredTotalTenths)} hr
                    </span>
                  ),
                }
              : undefined
          }
          empty={
            <EmptyState
              icon={BookOpen}
              title="No flights match these filters"
              body="Try widening your search or clearing the active filters."
              action={
                <Button type="button" variant="outline" onClick={resetAllFilters}>
                  Reset filters
                </Button>
              }
            />
          }
        />
      )}
    </TableView>
  );
}
