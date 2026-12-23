import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getToken } from "@/lib/api";
import { track } from "@/lib/analytics";
import { API_URL } from "@/lib/env";

export type FlightLogRole = "student" | "renter" | "instructor";
export type FlightLogCsvFormat = "foreflight" | "myflightbook";
export type FlightLogSource =
  | "reservation"
  | "manual"
  | "foreflight"
  | "myflightbook"
  | "logten"
  | "garmin"
  | "generic";
export type FlightLogScope = "all" | "org";

export type FlightCategoryClass =
  | "ASEL"
  | "AMEL"
  | "ASES"
  | "AMES"
  | "RH"
  | "RG"
  | "GLIDER"
  | "ATD"
  | "FTD"
  | "FFS"
  | "OTHER";

export const FLIGHT_CATEGORY_CLASSES: Array<{ value: FlightCategoryClass; label: string }> = [
  { value: "ASEL", label: "Airplane Single-Engine Land (ASEL)" },
  { value: "AMEL", label: "Airplane Multi-Engine Land (AMEL)" },
  { value: "ASES", label: "Airplane Single-Engine Sea (ASES)" },
  { value: "AMES", label: "Airplane Multi-Engine Sea (AMES)" },
  { value: "RH", label: "Rotorcraft Helicopter (RH)" },
  { value: "RG", label: "Rotorcraft Gyroplane (RG)" },
  { value: "GLIDER", label: "Glider" },
  { value: "ATD", label: "Aviation Training Device (ATD)" },
  { value: "FTD", label: "Flight Training Device (FTD)" },
  { value: "FFS", label: "Full Flight Simulator (FFS)" },
  { value: "OTHER", label: "Other" },
];

export interface FlightLogApproach {
  count: number;
  type: string;
  runway?: string | null;
  airport?: string | null;
  notes?: string | null;
}

export interface FlightLogSignature {
  requestedAt: string | null;
  signedAt: string | null;
  signedByUserId: number | null;
  signerName: string | null;
  signerCertificateNumber: string | null;
  signerCertificateExpiry: string | null;
  instructorRemarks: string | null;
}

export interface FlightLogEntry {
  entryKey: string;
  logEntryId: number | null;
  reservationId: number | null;
  source: FlightLogSource;
  date: string;
  start: string;
  end: string;
  type: string;
  roleOnFlight: FlightLogRole;
  tailNumber: string | null;
  makeModel: string | null;
  categoryClass: FlightCategoryClass;
  resourceId: number | null;
  organizationId: number | null;
  organizationName: string | null;
  locationName: string | null;
  locationIcao: string | null;
  departureIcao: string | null;
  destinationIcao: string | null;
  route: string | null;
  instructorName: string | null;
  studentName: string | null;
  hobbsOut: number | null;
  hobbsIn: number | null;
  tachOut: number | null;
  tachIn: number | null;
  flightTenths: number;
  picTenths: number;
  sicTenths: number;
  dualTenths: number;
  dualReceivedTenths: number;
  dualGivenTenths: number;
  soloTenths: number;
  nightTenths: number;
  crossCountryTenths: number;
  actualInstrumentTenths: number;
  simulatedInstrumentTenths: number;
  simTenths: number;
  groundTenths: number;
  dayTakeoffs: number;
  dayLandingsFullStop: number;
  nightTakeoffs: number;
  nightLandingsFullStop: number;
  holds: number;
  approachCount: number;
  approaches: FlightLogApproach[];
  isFlightReview: boolean;
  isIpc: boolean;
  isCheckride: boolean;
  notes: string | null;
  signature: FlightLogSignature | null;
  invoiceId: number | null;
  invoiceTotalCents: number | null;
  invoicePaid: boolean | null;
  lessonName: string | null;
  lessonGrade: string | null;
}

export interface FlightLogSummary {
  totalTenths: number;
  picTenths: number;
  sicTenths: number;
  dualTenths: number;
  dualReceivedTenths: number;
  dualGivenTenths: number;
  soloTenths: number;
  nightTenths: number;
  crossCountryTenths: number;
  actualInstrumentTenths: number;
  simulatedInstrumentTenths: number;
  instrumentTenths: number;
  simTenths: number;
  groundTenths: number;
  dayLandings: number;
  nightLandings: number;
  approaches: number;
  holds: number;
  signedCount: number;
  last30DaysTenths: number;
  last90DaysTenths: number;
  flightCount: number;
}

export interface FlightLogAircraftSummary {
  resourceId: number | null;
  tailNumber: string;
  makeModel: string | null;
  categoryClass: FlightCategoryClass;
  totalTenths: number;
  flightCount: number;
}

export type FaaCurrencyStatus = "current" | "expiring_soon" | "expired" | "grace";

export interface FaaCurrencySnapshot {
  passengerClasses?: Array<{
    categoryClass: string;
    label: string;
    dayVfr: FaaCurrencySnapshot["dayVfr"];
    nightVfr: FaaCurrencySnapshot["nightVfr"];
  }>;
  dayVfr: {
    status: "current" | "expiring_soon" | "expired";
    count: number;
    required: number;
    remaining: number;
    expiresAt: string | null;
    citation: string;
  };
  nightVfr: {
    status: "current" | "expiring_soon" | "expired";
    count: number;
    required: number;
    remaining: number;
    expiresAt: string | null;
    citation: string;
  };
  ifr: {
    status: FaaCurrencyStatus;
    approaches: number;
    holds: number;
    requiredApproaches: number;
    requiredHolds: number;
    expiresAt: string | null;
    graceExpiresAt: string | null;
    lastIpcDate: string | null;
    citation: string;
  };
  flightReview: {
    status: "current" | "expiring_soon" | "expired";
    lastDate: string | null;
    expiresAt: string | null;
    citation: string;
  };
}

export interface Iacra8710Row {
  categoryClass: FlightCategoryClass;
  label: string;
  totalTenths: number;
  instructionReceivedTenths: number;
  soloTenths: number;
  picTenths: number;
  xcInstructionReceivedTenths: number;
  xcSoloTenths: number;
  xcPicTenths: number;
  instrumentTenths: number;
  nightInstructionReceivedTenths: number;
  nightTakeoffsLandings: number;
  nightPicTenths: number;
  nightPicTakeoffsLandings: number;
  picTakeoffsLandings: number;
}

export interface Iacra8710Matrix {
  rows: Iacra8710Row[];
  totals: Iacra8710Row;
}

export interface FlightLogEndorsementSummary {
  id: number;
  templateCode: string | null;
  title: string;
  renderedText: string;
  signedAt: string;
  expiresAt: string | null;
  signerName: string | null;
  signerCertificateNumber: string | null;
  signerCertificateExpiry: string | null;
}

export type DpeAuditSeverity = "error" | "warning" | "info";

export interface DpeAuditIssue {
  code:
    | "MATH_EXCEEDS_TOTAL"
    | "SOLO_AND_DUAL_CONFLICT"
    | "UNSIGNED_DUAL"
    | "DUAL_MISSING_REMARKS"
    | "XC_UNDER_50NM"
    | "LANDINGS_WITHOUT_TAKEOFFS";
  severity: DpeAuditSeverity;
  title: string;
  detail: string;
  entryId: string;
  logEntryId: number | null;
  reservationId: number | null;
  date: string;
  tailNumber: string | null;
}

export interface DpeAuditSummary {
  status: "ready" | "attention" | "issues";
  checkedFlights: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: DpeAuditIssue[];
}

export interface RouteMapAirport {
  ident: string;
  name: string;
  lat: number;
  lon: number;
  region: string | null;
  country: string | null;
  visits: number;
}

export interface RouteMapLeg {
  from: string;
  to: string;
  count: number;
  distanceNm: number;
}

export interface FlightLogRouteMap {
  airports: RouteMapAirport[];
  legs: RouteMapLeg[];
  stats: {
    uniqueAirports: number;
    uniqueRegions: number;
    totalDistanceNm: number;
    longestLegNm: number;
    longestLeg: { from: string; to: string; distanceNm: number } | null;
  };
}

export interface AirportDistanceResult {
  from: { ident: string; name: string; lat: number; lon: number; region: string | null } | null;
  to: { ident: string; name: string; lat: number; lon: number; region: string | null } | null;
  distanceNm: number | null;
  qualifiesFor50NmXc: boolean;
}

export interface ExternalSignLinkResult {
  url: string;
  expiresAt: string;
}

export interface ExternalSignPreview {
  pilotName: string;
  date: string;
  flightType: string;
  tailNumber: string | null;
  makeModel: string | null;
  categoryClass: FlightCategoryClass;
  departureIcao: string | null;
  destinationIcao: string | null;
  route: string | null;
  totalTenths: number;
  dualReceivedTenths: number;
  nightTenths: number;
  crossCountryTenths: number;
  actualInstrumentTenths: number;
  simulatedInstrumentTenths: number;
  simTenths: number;
  groundTenths: number;
  dayTakeoffs: number;
  dayLandingsFullStop: number;
  nightTakeoffs: number;
  nightLandingsFullStop: number;
  holds: number;
  approachCount: number;
  approaches: FlightLogApproach[];
  isFlightReview: boolean;
  isIpc: boolean;
  isCheckride: boolean;
  remarks: string | null;
  expiresAt: string;
}

export interface MyFlightLogResponse {
  summary: FlightLogSummary;
  byAircraft: FlightLogAircraftSummary[];
  entries: FlightLogEntry[];
  currency: FaaCurrencySnapshot;
  iacra8710: Iacra8710Matrix;
  endorsements: FlightLogEndorsementSummary[];
  audit?: DpeAuditSummary;
  routeMap?: FlightLogRouteMap;
}

export interface PendingFlightLogSignatureItem {
  logEntryId: number;
  reservationId: number | null;
  studentUserId: number;
  studentName: string;
  organizationId: number | null;
  organizationName: string | null;
  date: string;
  tailNumber: string | null;
  makeModel: string | null;
  route: string | null;
  totalTenths: number;
  dualReceivedTenths: number;
  nightTenths: number;
  crossCountryTenths: number;
  actualInstrumentTenths: number;
  simulatedInstrumentTenths: number;
  simTenths: number;
  groundTenths: number;
  dayLandingsFullStop: number;
  nightLandingsFullStop: number;
  approachCount: number;
  holds: number;
  isFlightReview: boolean;
  isIpc: boolean;
  isCheckride: boolean;
  remarks: string | null;
  requestedAt: string;
}

export interface FlightLogEntryMutationInput {
  reservationId?: number | null;
  date?: string;
  flightType?: string;
  roleOnFlight?: FlightLogRole;
  tailNumber?: string | null;
  makeModel?: string | null;
  categoryClass?: FlightCategoryClass;
  departureIcao?: string | null;
  destinationIcao?: string | null;
  route?: string | null;
  hobbsOut?: number | null;
  hobbsIn?: number | null;
  tachOut?: number | null;
  tachIn?: number | null;
  totalTenths?: number;
  picTenths?: number;
  sicTenths?: number;
  dualReceivedTenths?: number;
  dualGivenTenths?: number;
  soloTenths?: number;
  nightTenths?: number;
  crossCountryTenths?: number;
  actualInstrumentTenths?: number;
  simulatedInstrumentTenths?: number;
  simTenths?: number;
  groundTenths?: number;
  dayTakeoffs?: number;
  dayLandingsFullStop?: number;
  nightTakeoffs?: number;
  nightLandingsFullStop?: number;
  holds?: number;
  approaches?: FlightLogApproach[];
  isFlightReview?: boolean;
  isIpc?: boolean;
  isCheckride?: boolean;
  instructorName?: string | null;
  studentName?: string | null;
  remarks?: string | null;
}

interface ImportFlight {
  tailNumber: string | null;
  route: string | null;
  totalTenths: number;
}

export type ImportDecisions = Record<number, "skip" | "import">;

export interface FlightLogImportSummary {
  reviewId?: string;
  skippedMatches: number;
  matches: Array<ImportFlight & {
    date: string;
    rowNumber: number;
    existing: Array<ImportFlight & { source: string }>;
    existingCount: number;
  }>;
  detectedFormat: "foreflight" | "myflightbook" | "logten" | "garmin" | "generic";
  dryRun: boolean;
  totalRowsParsed: number;
  importedCount: number;
  skippedDuplicates: number;
  errorCount: number;
  errors: Array<{ rowNumber: number; message: string }>;
  preview: Array<{
    rowNumber: number;
    date: string;
    tailNumber: string | null;
    route: string | null;
    totalTenths: number;
    nightTenths: number;
    crossCountryTenths: number;
    approachCount: number;
    isDuplicate: boolean;
  }>;
}

export interface FlightLogQueryParams {
  scope?: FlightLogScope;
  from?: string;
  to?: string;
  resourceId?: number;
}

export interface FlightLogClientFilters {
  q?: string;
  type?: string;
  types?: string[];
  resourceId?: string;
  resourceIds?: string[];
  tails?: string[];
  sources?: string[];
  signed?: string[];
  from?: string;
  to?: string;
}

export interface FlightLogSort {
  id: string;
  desc: boolean;
}

/** Format integer tenths of an hour into a fixed 1-decimal string (14 -> "1.4"). */
export function formatTenthsHours(tenths: number | null | undefined): string {
  const safe = typeof tenths === "number" && Number.isFinite(tenths) ? Math.round(tenths) : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 10);
  const frac = abs % 10;
  return `${sign}${whole}.${frac}`;
}

/** Parse a decimal hour string ("1.4") into non-negative integer tenths (14). */
export function parseHoursInputToTenths(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(50000, Math.round(num * 10));
}

function matchesFlightType(entryType: string, filterType: string): boolean {
  const lower = entryType.toLowerCase();
  if (filterType === "dual") {
    return lower === "dual" || lower === "instructor";
  }
  if (filterType === "solo") {
    return lower === "solo" || lower === "rental" || lower === "shared";
  }
  return lower === filterType;
}

function normalizeDateKey(isoOrYmd: string | undefined): string | undefined {
  if (!isoOrYmd) return undefined;
  return isoOrYmd.length >= 10 ? isoOrYmd.slice(0, 10) : isoOrYmd;
}

/** Primary logged tenths for display and sorting (flight -> sim -> ground). */
export function entryTotalTenths(entry: FlightLogEntry): number {
  if (entry.flightTenths > 0) return entry.flightTenths;
  if (entry.simTenths > 0) return entry.simTenths;
  if (entry.groundTenths > 0) return entry.groundTenths;
  return 0;
}

/** Stable aircraft filter key supporting both school resource IDs and personal tails. */
export function aircraftFilterKey(ac: { resourceId: number | null; tailNumber: string | null }): string {
  if (ac.resourceId != null) return `res:${ac.resourceId}`;
  return `tail:${(ac.tailNumber ?? "").toUpperCase()}`;
}

/** Pure client-side search & filter for flight log entries. */
export function filterFlightLogEntries(
  entries: FlightLogEntry[],
  filters: FlightLogClientFilters
): FlightLogEntry[] {
  const needle = filters.q?.trim().toLowerCase() ?? "";
  const typeList =
    filters.types && filters.types.length > 0
      ? filters.types
      : filters.type && filters.type !== "all"
        ? [filters.type]
        : [];
  const resourceList =
    filters.resourceIds && filters.resourceIds.length > 0
      ? filters.resourceIds
      : filters.resourceId && filters.resourceId !== "all"
        ? [filters.resourceId]
        : [];
  const tailList = filters.tails ?? [];
  const sourceList = filters.sources ?? [];
  const signedList = filters.signed ?? [];
  const fromKey = normalizeDateKey(filters.from);
  const toKey = normalizeDateKey(filters.to);

  return entries.filter((entry) => {
    if (typeList.length > 0 && !typeList.some((t) => matchesFlightType(entry.type, t))) {
      return false;
    }

    if (resourceList.length > 0) {
      const key = aircraftFilterKey(entry);
      const legacyId = String(entry.resourceId ?? "");
      if (!resourceList.includes(key) && !resourceList.includes(legacyId)) {
        return false;
      }
    }

    if (tailList.length > 0) {
      const upper = (entry.tailNumber ?? "").toUpperCase();
      if (!tailList.includes(upper)) return false;
    }

    if (sourceList.length > 0) {
      const normalizedSource =
        entry.source === "foreflight" ||
        entry.source === "myflightbook" ||
        entry.source === "logten" ||
        entry.source === "garmin" ||
        entry.source === "generic"
          ? "imported"
          : entry.source;
      if (!sourceList.includes(normalizedSource) && !sourceList.includes(entry.source)) {
        return false;
      }
    }

    if (signedList.length > 0) {
      const state = entry.signature?.signedAt
        ? "signed"
        : entry.signature?.requestedAt
          ? "pending"
          : "unsigned";
      if (!signedList.includes(state)) return false;
    }

    if (fromKey && entry.date < fromKey) return false;
    if (toKey && entry.date > toKey) return false;

    if (needle) {
      const haystack = [
        entry.tailNumber,
        entry.makeModel,
        entry.categoryClass,
        entry.departureIcao,
        entry.destinationIcao,
        entry.route,
        entry.locationIcao,
        entry.locationName,
        entry.organizationName,
        entry.instructorName,
        entry.studentName,
        entry.lessonName,
        entry.lessonGrade,
        entry.notes,
        entry.type,
        entry.date,
        entry.signature?.signerName,
        entry.signature?.signerCertificateNumber,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }

    return true;
  });
}

/** Pure client-side sort matching ListTableSort headers. */
export function sortFlightLogEntries(
  entries: FlightLogEntry[],
  sort: FlightLogSort | null
): FlightLogEntry[] {
  const byNewest = (a: FlightLogEntry, b: FlightLogEntry) =>
    b.date.localeCompare(a.date) || b.start.localeCompare(a.start);
  if (!sort) return [...entries].sort(byNewest);

  const keyFor = (e: FlightLogEntry): string | number | null => {
    switch (sort.id) {
      case "title":
      case "date":
        return e.date + "T" + e.start;
      case "aircraft":
        return e.tailNumber?.toLowerCase() ?? null;
      case "route":
        return (e.route ?? e.locationIcao)?.toLowerCase() ?? null;
      case "crew":
        return (e.instructorName ?? e.studentName)?.toLowerCase() ?? null;
      case "hours":
        return entryTotalTenths(e);
      case "invoice":
        return e.invoiceTotalCents ?? null;
      default:
        return e.date;
    }
  };

  return [...entries].sort((a, b) => {
    const x = keyFor(a);
    const y = keyFor(b);
    if (x == null || y == null) {
      return x == null && y == null ? byNewest(a, b) : x == null ? 1 : -1;
    }
    const cmp =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y));
    if (cmp === 0) return byNewest(a, b);
    return sort.desc ? -cmp : cmp;
  });
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value == null) return "";
  let s = String(value);
  // Neutralize spreadsheet formula injection (CWE-1236) on non-numeric string cells.
  if (
    typeof value === "string" &&
    (/^\s*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) &&
    !/^-?\d+(\.\d+)?$/.test(s.trim())
  ) {
    s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(",");
}

function nonZeroTenths(tenths: number | undefined): string {
  return tenths && tenths > 0 ? formatTenthsHours(tenths) : "";
}

function nonZeroCount(count: number | undefined): string {
  return count && count > 0 ? String(count) : "";
}

function formatForeFlightApproach(a: FlightLogApproach | undefined): string {
  if (!a) return "";
  return [String(a.count), a.type, a.runway ?? "", a.airport ?? "", a.notes ?? ""].join(";");
}

function combinedComments(entry: FlightLogEntry): string {
  const parts: string[] = [];
  if (entry.lessonName) {
    parts.push(entry.lessonGrade ? `${entry.lessonName} (${entry.lessonGrade})` : entry.lessonName);
  }
  if (entry.notes) {
    parts.push(entry.notes);
  }
  return parts.join(" - ");
}

function instructorCommentsCell(entry: FlightLogEntry): string {
  const parts: string[] = [];
  if (entry.signature?.instructorRemarks) parts.push(entry.signature.instructorRemarks);
  if (entry.signature?.signedAt && entry.signature.signerCertificateNumber) {
    const exp = entry.signature.signerCertificateExpiry
      ? ` Exp ${entry.signature.signerCertificateExpiry}`
      : "";
    parts.push(
      `Signed ${entry.signature.signerName ?? ""} CFI #${entry.signature.signerCertificateNumber}${exp}`.trim()
    );
  }
  return parts.join(" | ");
}

const FOREFLIGHT_HEADERS = [
  "Date",
  "AircraftID",
  "From",
  "To",
  "Route",
  "TimeOut",
  "TimeOff",
  "TimeOn",
  "TimeIn",
  "OnDuty",
  "OffDuty",
  "TotalTime",
  "PIC",
  "SIC",
  "Night",
  "Solo",
  "CrossCountry",
  "NVG",
  "NVGOps",
  "Distance",
  "DayTakeoffs",
  "DayLandingsFullStop",
  "NightTakeoffs",
  "NightLandingsFullStop",
  "AllLandings",
  "ActualInstrument",
  "SimulatedInstrument",
  "HobbsStart",
  "HobbsEnd",
  "TachStart",
  "TachEnd",
  "Holds",
  "Approach1",
  "Approach2",
  "Approach3",
  "Approach4",
  "Approach5",
  "Approach6",
  "DualGiven",
  "DualReceived",
  "SimulatedFlight",
  "GroundTraining",
  "InstructorName",
  "InstructorComments",
  "Person1",
  "Person2",
  "Person3",
  "Person4",
  "Person5",
  "Person6",
  "FlightReview",
  "IPC",
  "Checkride",
  "FAA6158",
  "NVGProficiency",
  "PilotComments",
] as const;

const MYFLIGHTBOOK_HEADERS = [
  "Date",
  "Tail Number",
  "Model",
  "Approaches",
  "Hold",
  "Landings",
  "FS Night Landings",
  "FS Day Landings",
  "X-Country",
  "Night",
  "IMC",
  "Simulated Instrument",
  "Ground Simulator",
  "Dual Received",
  "Ground Training",
  "Dual Given",
  "PIC",
  "SIC",
  "Total Flight Time",
  "Route",
  "Comments",
] as const;

/** Client-side 56-column ForeFlight CSV builder (mirrors server exportForeFlightCsv). */
export function buildForeFlightCsv(entries: FlightLogEntry[]): string {
  const lines: string[] = [
    "ForeFlight Logbook Import",
    "Flights Table",
    csvRow([...FOREFLIGHT_HEADERS]),
  ];

  for (const e of entries) {
    const pic = e.picTenths ?? (e.roleOnFlight === "instructor" ? e.flightTenths : e.soloTenths);
    const soloColTenths = e.roleOnFlight !== "instructor" ? e.soloTenths : 0;
    const dualGiven = e.dualGivenTenths ?? (e.roleOnFlight === "instructor" ? e.dualTenths : 0);
    const dualReceived = e.dualReceivedTenths ?? (e.roleOnFlight !== "instructor" ? e.dualTenths : 0);
    const allLandings = (e.dayLandingsFullStop ?? 0) + (e.nightLandingsFullStop ?? 0);
    const approaches = e.approaches ?? [];

    lines.push(
      csvRow([
        e.date,
        e.tailNumber ?? "",
        e.departureIcao ?? e.locationIcao ?? "",
        e.destinationIcao ?? e.locationIcao ?? "",
        e.route ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        nonZeroTenths(e.flightTenths),
        nonZeroTenths(pic),
        nonZeroTenths(e.sicTenths),
        nonZeroTenths(e.nightTenths),
        nonZeroTenths(soloColTenths),
        nonZeroTenths(e.crossCountryTenths),
        "",
        "",
        "",
        nonZeroCount(e.dayTakeoffs),
        nonZeroCount(e.dayLandingsFullStop),
        nonZeroCount(e.nightTakeoffs),
        nonZeroCount(e.nightLandingsFullStop),
        nonZeroCount(allLandings),
        nonZeroTenths(e.actualInstrumentTenths),
        nonZeroTenths(e.simulatedInstrumentTenths),
        e.hobbsOut != null ? formatTenthsHours(e.hobbsOut) : "",
        e.hobbsIn != null ? formatTenthsHours(e.hobbsIn) : "",
        e.tachOut != null ? formatTenthsHours(e.tachOut) : "",
        e.tachIn != null ? formatTenthsHours(e.tachIn) : "",
        nonZeroCount(e.holds),
        formatForeFlightApproach(approaches[0]),
        formatForeFlightApproach(approaches[1]),
        formatForeFlightApproach(approaches[2]),
        formatForeFlightApproach(approaches[3]),
        formatForeFlightApproach(approaches[4]),
        formatForeFlightApproach(approaches[5]),
        nonZeroTenths(dualGiven),
        nonZeroTenths(dualReceived),
        nonZeroTenths(e.simTenths),
        nonZeroTenths(e.groundTenths),
        e.signature?.signerName ?? e.instructorName ?? "",
        instructorCommentsCell(e),
        "",
        "",
        "",
        "",
        "",
        "",
        e.isFlightReview ? "TRUE" : "",
        e.isIpc ? "TRUE" : "",
        e.isCheckride ? "TRUE" : "",
        "",
        "",
        combinedComments(e),
      ])
    );
  }

  return lines.join("\r\n");
}

/** Client-side 21-column MyFlightbook CSV builder (mirrors server exportMyFlightbookCsv). */
export function buildMyFlightbookCsv(entries: FlightLogEntry[]): string {
  const lines: string[] = [csvRow([...MYFLIGHTBOOK_HEADERS])];

  for (const e of entries) {
    const pic = e.picTenths ?? (e.roleOnFlight === "instructor" ? e.flightTenths : e.soloTenths);
    const dualGiven = e.dualGivenTenths ?? (e.roleOnFlight === "instructor" ? e.dualTenths : 0);
    const dualReceived = e.dualReceivedTenths ?? (e.roleOnFlight !== "instructor" ? e.dualTenths : 0);
    const allLandings = (e.dayLandingsFullStop ?? 0) + (e.nightLandingsFullStop ?? 0);

    lines.push(
      csvRow([
        e.date,
        e.tailNumber ?? "",
        e.makeModel ?? "",
        nonZeroCount(e.approachCount),
        e.holds && e.holds > 0 ? "TRUE" : "",
        nonZeroCount(allLandings),
        nonZeroCount(e.nightLandingsFullStop),
        nonZeroCount(e.dayLandingsFullStop),
        nonZeroTenths(e.crossCountryTenths),
        nonZeroTenths(e.nightTenths),
        nonZeroTenths(e.actualInstrumentTenths),
        nonZeroTenths(e.simulatedInstrumentTenths),
        nonZeroTenths(e.simTenths),
        nonZeroTenths(dualReceived),
        nonZeroTenths(e.groundTenths),
        nonZeroTenths(dualGiven),
        nonZeroTenths(pic),
        nonZeroTenths(e.sicTenths),
        nonZeroTenths(e.flightTenths),
        e.route ?? e.locationIcao ?? "",
        combinedComments(e),
      ])
    );
  }

  return lines.join("\r\n");
}

export function triggerCsvDownload(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** React Query hook for GET /me/flight-log (user-owned, works with or without an org). */
export function useMyFlightLog(params?: FlightLogQueryParams, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: [
      "flight-log",
      "me",
      params?.scope ?? "all",
      params?.from ?? "",
      params?.to ?? "",
      params?.resourceId ?? "",
    ],
    enabled: opts?.enabled ?? true,
    queryFn: () =>
      api<MyFlightLogResponse>("/me/flight-log", {
        query: {
          scope: params?.scope,
          from: params?.from || undefined,
          to: params?.to || undefined,
          resourceId: params?.resourceId,
        },
      }),
  });
}

/** React Query hook for GET /me/flight-log/pending-signatures (CFI sign-off queue). */
export function usePendingFlightLogSignatures(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["flight-log", "pending-signatures"],
    enabled: opts?.enabled ?? true,
    queryFn: () => api<PendingFlightLogSignatureItem[]>("/me/flight-log/pending-signatures"),
  });
}

function useInvalidateFlightLog() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["faa-goal"] });
    return qc.invalidateQueries({ queryKey: ["flight-log"] });
  };
}

export function useCreateFlightLogEntry() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: (input: FlightLogEntryMutationInput) =>
      api<FlightLogEntry>("/me/flight-log/entries", { method: "POST", body: input }),
    onSuccess: (entry) => {
      track("logbook_entry_created", { aircraft: entry.flightTenths > 0 });
      return invalidate();
    },
  });
}

export function useUpdateFlightLogEntry() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: FlightLogEntryMutationInput }) =>
      api<FlightLogEntry>(`/me/flight-log/entries/${id}`, { method: "PATCH", body: input }),
    onSuccess: invalidate,
  });
}

export function useUpsertReservationLogEntry() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: ({
      reservationId,
      input,
    }: {
      reservationId: number;
      input: FlightLogEntryMutationInput;
    }) =>
      api<FlightLogEntry>(`/me/flight-log/reservations/${reservationId}`, {
        method: "PATCH",
        body: input,
      }),
    onSuccess: invalidate,
  });
}

export function useDeleteFlightLogEntry() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: (id: number) =>
      api<{ deleted: true; id: number }>(`/me/flight-log/entries/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

export function useImportFlightLogCsv() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: (payload: { csv: string; dryRun?: boolean; reviewId?: string; decisions?: ImportDecisions }) =>
      api<FlightLogImportSummary>("/me/flight-log/import", { method: "POST", body: payload }),
    onSuccess: (res) => {
      // Keep CSV contents and pilot identifiers out of analytics.
      if (res.dryRun) {
        track("logbook_import_previewed", { needs_review: Boolean(res.matches?.length), has_errors: res.errorCount > 0 });
      } else if (res.importedCount > 0) {
        track("logbook_import_completed");
        invalidate();
      }
    },
  });
}

export function useRequestFlightLogSignature() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: (logEntryId: number) =>
      api<FlightLogEntry>(`/me/flight-log/entries/${logEntryId}/request-signature`, {
        method: "POST",
      }),
    onSuccess: () => {
      track("logbook_signature_requested");
      return invalidate();
    },
  });
}

export function useSignFlightLogEntry() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: (payload: {
      logEntryId: number;
      certificateNumber: string;
      certificateExpiry?: string | null;
      instructorRemarks?: string | null;
      pin?: string | null;
    }) =>
      api<FlightLogEntry>(`/me/flight-log/entries/${payload.logEntryId}/sign`, {
        method: "POST",
        body: {
          certificateNumber: payload.certificateNumber,
          certificateExpiry: payload.certificateExpiry,
          instructorRemarks: payload.instructorRemarks,
          pin: payload.pin,
        },
      }),
    onSuccess: invalidate,
  });
}

export function useAirportDistance(from: string, to: string, enabled = true) {
  const f = from.trim().toUpperCase();
  const t = to.trim().toUpperCase();
  const ready = enabled && f.length >= 3 && t.length >= 3;
  return useQuery({
    queryKey: ["me", "flight-log", "distance", f, t],
    queryFn: () =>
      api<AirportDistanceResult>("/me/flight-log/distance", {
        query: { from: f, to: t },
      }),
    enabled: ready,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
}

export function useCreateExternalSignLink() {
  const invalidate = useInvalidateFlightLog();
  return useMutation({
    mutationFn: (logEntryId: number) =>
      api<ExternalSignLinkResult>(`/me/flight-log/entries/${logEntryId}/external-sign-link`, {
        method: "POST",
        body: {},
      }),
    onSuccess: () => {
      track("logbook_signature_link_created");
      return invalidate();
    },
  });
}

export async function fetchExternalSignPreview(token: string): Promise<ExternalSignPreview> {
  return api<ExternalSignPreview>(`/public/flight-log/sign/${encodeURIComponent(token)}`, {
    method: "GET",
  });
}

export async function submitExternalSign(
  token: string,
  payload: {
    signerName: string;
    certificateNumber: string;
    certificateExpiry?: string | null;
    instructorRemarks?: string | null;
  }
): Promise<{ signed: true; date: string; signerName: string; signerCertificateNumber: string }> {
  return api(`/public/flight-log/sign/${encodeURIComponent(token)}`, {
    method: "POST",
    body: payload,
  });
}

/**
 * Download ForeFlight or MyFlightbook CSV from GET /me/flight-log/export.
 * Falls back to client-built CSV from already-fetched entries if the server export cannot be reached.
 */
export async function downloadFlightLogCsv(
  format: FlightLogCsvFormat,
  params?: FlightLogQueryParams,
  fallbackEntries?: FlightLogEntry[]
): Promise<void> {
  const filename = `aerscheduler-flight-log-${format}.csv`;
  const qs = new URLSearchParams({ format });
  if (params?.scope) qs.set("scope", params.scope);
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  if (params?.resourceId != null) qs.set("resourceId", String(params.resourceId));

  const token = getToken();
  try {
    const res = await fetch(`${API_URL}/me/flight-log/export?${qs.toString()}`, {
      method: "GET",
      headers: {
        Accept: "text/csv, text/plain;q=0.9, */*;q=0.8",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(`Export failed (${res.status})`);
    }
    const text = await res.text();
    triggerCsvDownload(filename, text);
  } catch (err) {
    if (fallbackEntries) {
      const csv =
        format === "myflightbook"
          ? buildMyFlightbookCsv(fallbackEntries)
          : buildForeFlightCsv(fallbackEntries);
      triggerCsvDownload(filename, csv);
      return;
    }
    throw err;
  }
}
