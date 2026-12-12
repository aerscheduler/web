import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Compass,
  Download,
  FileCheck2,
  GraduationCap,
  Loader2,
  MapPin,
  Plane,
  Plus,
  Receipt,
  ShieldCheck,
  Upload,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useRealtime } from "@/lib/realtime";
import {
  aircraftFilterKey,
  buildForeFlightCsv,
  buildMyFlightbookCsv,
  downloadFlightLogCsv,
  entryTotalTenths,
  filterFlightLogEntries,
  formatTenthsHours,
  sortFlightLogEntries,
  triggerCsvDownload,
  useMyFlightLog,
  usePendingFlightLogSignatures,
  type FlightLogCsvFormat,
  type FlightLogEntry,
  type FlightLogScope,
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
import { RAIL_ROW, SectionRail, type RailItem, type RailSection } from "@/components/section-rail";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FlightLogEntryDialog } from "@/components/logbook/flight-log-entry-dialog";
import { FlightLogImportDialog } from "@/components/logbook/flight-log-import-dialog";
import { FaaCurrencyPanel } from "@/components/logbook/faa-currency-panel";
import { Iacra8710Panel } from "@/components/logbook/iacra-8710-panel";
import { PendingSignaturesPanel } from "@/components/logbook/pending-signatures-panel";
import { DpeAuditPanel } from "@/components/logbook/dpe-audit-panel";
import { RouteMapPanel } from "@/components/logbook/route-map-panel";

export const FACET_KEYS = ["type", "resourceId", "source", "signed", "dateRange"] as const;

type LogbookTab = "flights" | "map" | "currency" | "8710" | "audit" | "signatures";

export const Route = createFileRoute("/_authed/me/logbook")({
  validateSearch: (s) => {
    const base = validateListSearch(s, [...FACET_KEYS]);
    const rawTab = typeof s.tab === "string" ? s.tab : undefined;
    const tab: LogbookTab | undefined =
      rawTab === "flights" ||
      rawTab === "map" ||
      rawTab === "currency" ||
      rawTab === "8710" ||
      rawTab === "audit" ||
      rawTab === "signatures"
        ? rawTab
        : undefined;
    return { ...base, ...(tab ? { tab } : {}) };
  },
  component: MyFlightLogPage,
});

type LogGroupBy = "month" | "aircraft" | "category" | "type" | "none";

const GROUP_BY_OPTIONS: { value: LogGroupBy; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "aircraft", label: "Aircraft" },
  { value: "category", label: "Category / Class" },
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

const SOURCE_OPTIONS = [
  { value: "reservation", label: "AerScheduler" },
  { value: "manual", label: "Manual" },
  { value: "imported", label: "Imported CSV" },
];

const SIGNED_OPTIONS = [
  { value: "signed", label: "CFI signed" },
  { value: "pending", label: "Signature requested" },
  { value: "unsigned", label: "Unsigned" },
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
  { id: "route", header: "Route / Details", width: "11rem", sortable: true },
  { id: "hours", header: "Time", width: "8rem", align: "end", narrow: "keep", sortable: true },
  { id: "invoice", header: "Status", width: "7rem", align: "end", sortable: true },
];

function entryRow(
  entry: FlightLogEntry,
  onOpen: (e: FlightLogEntry) => void,
  activeOrgId: number | null
): ListTableRow {
  const tenths = entryTotalTenths(entry);
  const meters = meterSummary(entry);
  const hue = TYPE_HUE[entry.type.toLowerCase()] ?? "var(--res-dual)";
  const aircraftLine = entry.tailNumber ?? "Ground session";
  const modelLine = [entry.makeModel, entry.categoryClass].filter(Boolean).join(" · ");

  const subtitleParts: string[] = [];
  if (entry.lessonName) subtitleParts.push(entry.lessonName);
  if (entry.instructorName && entry.roleOnFlight !== "instructor") {
    subtitleParts.push(`CFI: ${entry.instructorName}`);
  } else if (entry.studentName && entry.roleOnFlight === "instructor") {
    subtitleParts.push(`Student: ${entry.studentName}`);
  }
  if (entry.notes) subtitleParts.push(entry.notes);
  if (meters) subtitleParts.push(meters);

  const subMetrics: string[] = [];
  if (entry.nightTenths > 0) subMetrics.push(`${formatTenthsHours(entry.nightTenths)} nt`);
  if (entry.crossCountryTenths > 0) subMetrics.push(`${formatTenthsHours(entry.crossCountryTenths)} xc`);
  const inst = entry.actualInstrumentTenths + entry.simulatedInstrumentTenths;
  if (inst > 0) subMetrics.push(`${formatTenthsHours(inst)} inst`);
  if (entry.approachCount > 0) subMetrics.push(`${entry.approachCount} app`);
  const landings = entry.dayLandingsFullStop + entry.nightLandingsFullStop;
  if (landings > 0) subMetrics.push(`${landings} ldg`);

  return {
    id: entry.entryKey,
    label: `${formatDate(`${entry.date}T12:00:00.000Z`, "MMM d, yyyy")} ${aircraftLine}`,
    onOpen: () => onOpen(entry),
    leading: (
      <span
        className="inline-block size-2 shrink-0 rounded-full"
        style={{ backgroundColor: hue }}
        aria-hidden
      />
    ),
    title: (
      <span className="tabular-nums font-medium">
        {formatDate(`${entry.date}T12:00:00.000Z`, "MMM d, yyyy")}
      </span>
    ),
    tags: (
      <>
        <ListTag>{typeLabel(entry.type)}</ListTag>
        {entry.signature?.signedAt ? (
          <ListTag className="text-emerald-700 dark:text-emerald-400">Signed</ListTag>
        ) : entry.signature?.requestedAt ? (
          <ListTag>Sig pending</ListTag>
        ) : null}
        {entry.isFlightReview ? <ListTag>BFR</ListTag> : null}
        {entry.isIpc ? <ListTag>IPC</ListTag> : null}
        {entry.isCheckride ? <ListTag>Checkride</ListTag> : null}
        {entry.lessonGrade ? <ListTag>{entry.lessonGrade}</ListTag> : null}
        {entry.source === "manual" ? <ListTag>Personal</ListTag> : null}
        {entry.source === "foreflight" ||
        entry.source === "myflightbook" ||
        entry.source === "logten" ||
        entry.source === "garmin" ||
        entry.source === "generic" ? (
          <ListTag>Imported</ListTag>
        ) : null}
      </>
    ),
    subtitle: subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined,
    cells: {
      aircraft: (
        <span className="truncate">
          <span className="font-medium text-foreground">{aircraftLine}</span>
          {modelLine ? <span className="text-muted-foreground"> · {modelLine}</span> : null}
        </span>
      ),
      route: (
        <div className="truncate text-xs">
          <div className="truncate font-medium text-foreground">
            {entry.route ?? entry.locationIcao ?? entry.locationName ?? "-"}
          </div>
          {subMetrics.length > 0 ? (
            <div className="truncate text-[11px] text-muted-foreground tabular-nums">
              {subMetrics.join(" · ")}
            </div>
          ) : null}
        </div>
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
        entry.signature?.signedAt ? (
          <span className="inline-flex items-center justify-end gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="size-3.5" aria-hidden />
            Signed
          </span>
        ) : entry.invoiceId != null &&
          activeOrgId != null &&
          entry.organizationId === activeOrgId ? (
          <Link
            to="/me/invoices"
            search={{ tab: "invoices", invoice: entry.invoiceId }}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center justify-end gap-1 text-xs font-medium text-primary hover:underline tabular-nums"
          >
            <Receipt className="size-3.5" aria-hidden />
            {entry.invoiceTotalCents != null
              ? formatMoney(entry.invoiceTotalCents)
              : "Invoice"}
          </Link>
        ) : (
          <span className="text-xs text-muted-foreground">Edit</span>
        ),
    },
  };
}

function buildGroups(
  entries: FlightLogEntry[],
  groupBy: LogGroupBy,
  onOpen: (e: FlightLogEntry) => void,
  activeOrgId: number | null
): ListTableGroup[] {
  if (entries.length === 0) return [];
  if (groupBy === "none") {
    const total = entries.reduce((sum, e) => sum + entryTotalTenths(e), 0);
    return [
      {
        id: "all",
        label: "Logged flights",
        count: entries.length,
        summary: <span className="tabular-nums">{formatTenthsHours(total)} hr</span>,
        rows: entries.map((e) => entryRow(e, onOpen, activeOrgId)),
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
      id = aircraftFilterKey(e);
      label = e.tailNumber
        ? e.makeModel
          ? `${e.tailNumber} (${e.makeModel})`
          : e.tailNumber
        : "Ground / No aircraft";
    } else if (groupBy === "category") {
      id = `cat-${e.categoryClass}`;
      label = e.categoryClass;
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
      label = formatDate(`${e.date}T12:00:00.000Z`, "MMMM yyyy");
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
      rows: g.items.map((e) => entryRow(e, onOpen, activeOrgId)),
    };
  });
}

function MyFlightLogPage() {
  const { user, organization, roles, isStaff } = useAuth();
  useRealtime({
    enabled: organization?.id != null,
    channels: ["schedule"],
    orgId: organization?.id ?? null,
  });

  const routeSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const activeTab: LogbookTab = routeSearch.tab ?? "flights";

  const { search, setSearch, debouncedQ, facets, setFacets } = useListQueryState({
    storageKey: "me-logbook",
    search: routeSearch,
    navigate: navigate as Parameters<typeof useListQueryState>[0]["navigate"],
    facetKeys: [...FACET_KEYS],
  });

  const [scope, setScope] = useState<FlightLogScope>("all");
  const [groupByRaw, setGroupBy] = usePersistedState<LogGroupBy>(
    "view:me-logbook-group",
    "month"
  );
  const groupBy = asGroupBy(groupByRaw);
  const [sort, setSort] = useState<ListTableSort | null>(null);
  const [exporting, setExporting] = useState<FlightLogCsvFormat | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FlightLogEntry | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const canSignEntries =
    organization != null && (isStaff || roles.includes("instructor"));

  const logQ = useMyFlightLog(
    { scope: organization ? scope : "all" },
    { enabled: user != null }
  );
  const pendingSigQ = usePendingFlightLogSignatures({ enabled: canSignEntries });

  const entries = useMemo(() => logQ.data?.entries ?? [], [logQ.data?.entries]);
  const summary = logQ.data?.summary;
  const byAircraft = useMemo(() => logQ.data?.byAircraft ?? [], [logQ.data?.byAircraft]);
  const pendingSignatures = pendingSigQ.data ?? [];

  const selectedTypes = useMemo(() => asFacetStrings(facets.type), [facets.type]);
  const selectedResources = useMemo(
    () => asFacetStrings(facets.resourceId),
    [facets.resourceId]
  );
  const selectedSources = useMemo(() => asFacetStrings(facets.source), [facets.source]);
  const selectedSigned = useMemo(() => asFacetStrings(facets.signed), [facets.signed]);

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
          value: aircraftFilterKey(ac),
          label: ac.tailNumber,
          hint: ac.makeModel ?? undefined,
        })),
      },
      {
        kind: "select",
        key: "source",
        label: "Source",
        allLabel: "All sources",
        multiple: true,
        options: SOURCE_OPTIONS,
      },
      {
        kind: "select",
        key: "signed",
        label: "Signature",
        allLabel: "Any signature",
        multiple: true,
        options: SIGNED_OPTIONS,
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
      sources: selectedSources,
      signed: selectedSigned,
      from: facets.startDate,
      to: facets.endDate,
    });
    return sortFlightLogEntries(filtered, sort);
  }, [
    entries,
    debouncedQ,
    selectedTypes,
    selectedResources,
    selectedSources,
    selectedSigned,
    facets.startDate,
    facets.endDate,
    sort,
  ]);

  function openNewFlight() {
    setEditingEntry(null);
    setEditorOpen(true);
  }

  function openEditFlight(entry: FlightLogEntry) {
    setEditingEntry(entry);
    setEditorOpen(true);
  }

  const groups = useMemo(
    () => buildGroups(filteredEntries, groupBy, openEditFlight, organization?.id ?? null),
    [filteredEntries, groupBy, organization?.id]
  );

  const filteredTotalTenths = useMemo(
    () => filteredEntries.reduce((sum, e) => sum + entryTotalTenths(e), 0),
    [filteredEntries]
  );

  const hasActiveFilters =
    Boolean(debouncedQ) ||
    selectedTypes.length > 0 ||
    selectedResources.length > 0 ||
    selectedSources.length > 0 ||
    selectedSigned.length > 0 ||
    Boolean(facets.startDate) ||
    Boolean(facets.endDate);

  function resetAllFilters() {
    setSearch("");
    setFacets({});
  }

  function toggleAircraftPill(key: string) {
    const next = selectedResources.includes(key)
      ? selectedResources.filter((v) => v !== key)
      : [...selectedResources, key];
    setFacets({ ...facets, resourceId: next.length ? next : undefined });
  }

  function pickTab(next: string) {
    void navigate({
      search: (prev) => ({ ...prev, tab: next as LogbookTab }),
      replace: true,
    });
  }

  async function handleExport(format: FlightLogCsvFormat) {
    setExporting(format);
    try {
      const hasClientOnlyFilters =
        Boolean(debouncedQ) ||
        selectedTypes.length > 0 ||
        selectedSources.length > 0 ||
        selectedSigned.length > 0 ||
        selectedResources.length > 0;
      if (hasClientOnlyFilters) {
        const csv =
          format === "myflightbook"
            ? buildMyFlightbookCsv(filteredEntries)
            : buildForeFlightCsv(filteredEntries);
        triggerCsvDownload(`aerscheduler-flight-log-${format}.csv`, csv);
      } else {
        await downloadFlightLogCsv(
          format,
          {
            scope: organization ? scope : "all",
            from: facets.startDate,
            to: facets.endDate,
          },
          filteredEntries
        );
      }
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

  const railSections = useMemo<RailSection[]>(() => {
    const auditIssueCount =
      (logQ.data?.audit?.errorCount ?? 0) + (logQ.data?.audit?.warningCount ?? 0);
    const items: RailItem[] = [
      {
        value: "flights",
        label: "Flights",
        icon: BookOpen,
        count: summary && summary.flightCount > 0 ? summary.flightCount : undefined,
      },
      {
        value: "map",
        label: "Route Map",
        icon: MapPin,
        count:
          logQ.data?.routeMap && logQ.data.routeMap.stats.uniqueAirports > 0
            ? logQ.data.routeMap.stats.uniqueAirports
            : undefined,
      },
      {
        value: "currency",
        label: "FAA Currency",
        icon: Compass,
      },
      {
        value: "8710",
        label: "IACRA 8710-1",
        icon: FileCheck2,
      },
      {
        value: "audit",
        label: "DPE Audit",
        icon: ClipboardCheck,
        count: auditIssueCount > 0 ? auditIssueCount : undefined,
      },
    ];
    if (canSignEntries || pendingSignatures.length > 0) {
      items.push({
        value: "signatures",
        label: "CFI Signatures",
        icon: ShieldCheck,
        count: pendingSignatures.length > 0 ? pendingSignatures.length : undefined,
      });
    }
    return [{ label: "Logbook", items }];
  }, [summary, logQ.data?.audit, logQ.data?.routeMap, canSignEntries, pendingSignatures.length]);

  const isEmpty = !logQ.isPending && !logQ.isError && entries.length === 0;

  return (
    <TableView data-doc-shot="me-logbook" className="gap-4 print:block print:h-auto">
      <TableView.Header className="print:hidden">
        <PageHeader
          title="Flight log"
          subtitle={
            organization
              ? "Your career pilot logbook: AerScheduler flights, manual entries, CSV imports, live FAA currency, and IACRA 8710-1."
              : "Your personal pilot logbook: log flights, import ForeFlight or MyFlightbook CSVs, and track live FAA currency and IACRA 8710-1."
          }
          actions={
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {organization ? (
                <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setScope("all")}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      scope === "all"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    All career
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope("org")}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      scope === "org"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    This school
                  </button>
                </div>
              ) : null}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="size-4" />
                Import CSV
              </Button>

              {!isEmpty && !logQ.isPending ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm" disabled={exporting !== null}>
                      {exporting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Download className="size-4" />
                      )}
                      Export
                      <ChevronDown className="size-3.5 opacity-70" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => void handleExport("foreflight")}>
                      ForeFlight Logbook CSV (56 columns)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void handleExport("myflightbook")}>
                      MyFlightbook CSV (21 columns)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              <Button type="button" size="sm" onClick={openNewFlight}>
                <Plus className="size-4" />
                Log flight
              </Button>
            </div>
          }
        />
      </TableView.Header>

      <div className={`${RAIL_ROW} print:block print:h-auto`}>
        <div className="print:hidden">
          <SectionRail
            label="Flight log"
            sections={railSections}
            value={activeTab}
            onChange={pickTab}
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto print:block print:h-auto print:overflow-visible">
          {activeTab === "map" ? (
            logQ.isPending ? (
              <ListTableSkeleton columns={COLUMNS} />
            ) : logQ.isError ? (
              <Card className={emptyFillClass}>
                <ErrorState error={logQ.error} onRetry={() => void logQ.refetch()} />
              </Card>
            ) : (
              <RouteMapPanel
                routeMap={logQ.data?.routeMap}
                onSelectAirport={(ident) => {
                  setSearch(ident);
                  pickTab("flights");
                }}
              />
            )
          ) : activeTab === "currency" ? (
            logQ.isPending ? (
              <ListTableSkeleton columns={COLUMNS} />
            ) : logQ.isError ? (
              <Card className={emptyFillClass}>
                <ErrorState error={logQ.error} onRetry={() => void logQ.refetch()} />
              </Card>
            ) : logQ.data?.currency ? (
              <FaaCurrencyPanel currency={logQ.data.currency} />
            ) : null
          ) : activeTab === "8710" ? (
            logQ.isPending ? (
              <ListTableSkeleton columns={COLUMNS} />
            ) : logQ.isError ? (
              <Card className={emptyFillClass}>
                <ErrorState error={logQ.error} onRetry={() => void logQ.refetch()} />
              </Card>
            ) : logQ.data ? (
              <Iacra8710Panel
                pilotName={user?.name ?? "Pilot"}
                matrix={logQ.data.iacra8710}
                entries={entries}
                endorsements={logQ.data.endorsements}
              />
            ) : null
          ) : activeTab === "audit" ? (
            logQ.isPending ? (
              <ListTableSkeleton columns={COLUMNS} />
            ) : logQ.isError ? (
              <Card className={emptyFillClass}>
                <ErrorState error={logQ.error} onRetry={() => void logQ.refetch()} />
              </Card>
            ) : (
              <DpeAuditPanel
                audit={logQ.data?.audit}
                onFixEntry={(issue) => {
                  const found = entries.find(
                    (e) =>
                      e.entryKey === issue.entryId ||
                      (issue.logEntryId != null && e.logEntryId === issue.logEntryId)
                  );
                  if (found) {
                    openEditFlight(found);
                  }
                }}
              />
            )
          ) : activeTab === "signatures" ? (
            pendingSigQ.isPending ? (
              <ListTableSkeleton columns={COLUMNS} />
            ) : pendingSigQ.isError ? (
              <Card className={emptyFillClass}>
                <ErrorState error={pendingSigQ.error} onRetry={() => void pendingSigQ.refetch()} />
              </Card>
            ) : (
              <PendingSignaturesPanel items={pendingSignatures} />
            )
          ) : (
            /* Default tab: Flights */
            <>
              {!logQ.isError && !isEmpty && (
                <StatGrid>
                  <StatCard
                    label="Total flight hours"
                    value={summary ? `${formatTenthsHours(summary.totalTenths)} hr` : "0.0 hr"}
                    hint={
                      summary
                        ? `${summary.flightCount} ${summary.flightCount === 1 ? "flight" : "flights"}${
                            summary.signedCount > 0 ? ` · ${summary.signedCount} CFI signed` : ""
                          }`
                        : undefined
                    }
                    icon={Clock}
                    loading={logQ.isPending}
                  />
                  <StatCard
                    label="PIC / Solo"
                    value={
                      summary
                        ? `${formatTenthsHours(Math.max(summary.picTenths, summary.soloTenths))} hr`
                        : "0.0 hr"
                    }
                    hint={
                      summary && summary.crossCountryTenths > 0
                        ? `${formatTenthsHours(summary.crossCountryTenths)} hr cross-country`
                        : "PIC and solo hours"
                    }
                    icon={UserCheck}
                    loading={logQ.isPending}
                  />
                  <StatCard
                    label="Dual / Instrument"
                    value={summary ? `${formatTenthsHours(summary.dualTenths)} hr` : "0.0 hr"}
                    hint={
                      summary
                        ? [
                            summary.nightTenths > 0
                              ? `${formatTenthsHours(summary.nightTenths)} nt`
                              : null,
                            summary.instrumentTenths > 0
                              ? `${formatTenthsHours(summary.instrumentTenths)} inst`
                              : null,
                            summary.simTenths > 0
                              ? `${formatTenthsHours(summary.simTenths)} sim`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Dual instruction"
                        : undefined
                    }
                    icon={GraduationCap}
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
                    const key = aircraftFilterKey(ac);
                    const active = selectedResources.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleAircraftPill(key)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "bg-card text-foreground hover:bg-muted/50"
                        }`}
                      >
                        <span>{ac.tailNumber}</span>
                        {ac.makeModel && (
                          <span className="hidden text-muted-foreground sm:inline">
                            {ac.makeModel}
                          </span>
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
                  placeholder="Search tail, route, airport, instructor, lesson, notes..."
                  aria-label="Search flight log"
                  facets={facetDefs}
                  filterValues={facets}
                  onFilterChange={setFacets}
                />
              )}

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
                    title="Your digital flight log is ready"
                    body="Log your first flight manually, import your existing history from ForeFlight or MyFlightbook, or complete a flight at any AerScheduler school and it syncs here automatically."
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button type="button" onClick={openNewFlight}>
                          <Plus className="size-4" />
                          Log first flight
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setImportOpen(true)}
                        >
                          <Upload className="size-4" />
                          Import ForeFlight / MyFlightbook CSV
                        </Button>
                      </div>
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
                        {filteredEntries.length}{" "}
                        {filteredEntries.length === 1 ? "flight" : "flights"} · Click any flight to
                        edit details
                      </span>
                    </div>
                  }
                  footer={
                    filteredEntries.length > 0
                      ? {
                          label: hasActiveFilters
                            ? `Filtered total (${filteredEntries.length} ${
                                filteredEntries.length === 1 ? "flight" : "flights"
                              })`
                            : `Total (${filteredEntries.length} ${
                                filteredEntries.length === 1 ? "flight" : "flights"
                              })`,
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
            </>
          )}
        </div>
      </div>

      <FlightLogEntryDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        entry={editingEntry}
        recentEntries={entries}
      />

      <FlightLogImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </TableView>
  );
}
