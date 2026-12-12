import { useQuery } from "@tanstack/react-query";
import { api, getToken } from "@/lib/api";
import { API_URL } from "@/lib/env";

export type FlightLogRole = "student" | "renter" | "instructor";
export type FlightLogCsvFormat = "foreflight" | "myflightbook";

export interface FlightLogEntry {
  reservationId: number;
  date: string;
  start: string;
  end: string;
  type: string;
  roleOnFlight: FlightLogRole;
  tailNumber: string | null;
  makeModel: string | null;
  resourceId: number | null;
  locationName: string | null;
  locationIcao: string | null;
  instructorName: string | null;
  studentName: string | null;
  hobbsOut: number | null;
  hobbsIn: number | null;
  tachOut: number | null;
  tachIn: number | null;
  flightTenths: number;
  dualTenths: number;
  soloTenths: number;
  simTenths: number;
  groundTenths: number;
  notes: string | null;
  invoiceId: number | null;
  invoiceTotalCents: number | null;
  invoicePaid: boolean | null;
  lessonName: string | null;
  lessonGrade: string | null;
}

export interface FlightLogSummary {
  totalTenths: number;
  dualTenths: number;
  dualReceivedTenths: number;
  dualGivenTenths: number;
  soloTenths: number;
  simTenths: number;
  groundTenths: number;
  last30DaysTenths: number;
  last90DaysTenths: number;
  flightCount: number;
}

export interface FlightLogAircraftSummary {
  resourceId: number;
  tailNumber: string;
  makeModel: string | null;
  totalTenths: number;
  flightCount: number;
}

export interface MyFlightLogResponse {
  summary: FlightLogSummary;
  byAircraft: FlightLogAircraftSummary[];
  entries: FlightLogEntry[];
}

export interface FlightLogQueryParams {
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

function matchesFlightType(entryType: string, filterType: string): boolean {
  if (filterType === "dual") {
    return entryType === "dual" || entryType === "instructor";
  }
  if (filterType === "solo") {
    return entryType === "solo" || entryType === "rental" || entryType === "shared";
  }
  return entryType === filterType;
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
  const fromKey = normalizeDateKey(filters.from);
  const toKey = normalizeDateKey(filters.to);

  return entries.filter((entry) => {
    if (typeList.length > 0 && !typeList.some((t) => matchesFlightType(entry.type, t))) {
      return false;
    }

    if (resourceList.length > 0 && !resourceList.includes(String(entry.resourceId ?? ""))) {
      return false;
    }

    if (fromKey && entry.date < fromKey) return false;
    if (toKey && entry.date > toKey) return false;

    if (needle) {
      const haystack = [
        entry.tailNumber,
        entry.makeModel,
        entry.locationIcao,
        entry.locationName,
        entry.instructorName,
        entry.studentName,
        entry.lessonName,
        entry.lessonGrade,
        entry.notes,
        entry.type,
        entry.date,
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
  const byNewest = (a: FlightLogEntry, b: FlightLogEntry) => b.start.localeCompare(a.start);
  if (!sort) return [...entries].sort(byNewest);

  const keyFor = (e: FlightLogEntry): string | number | null => {
    switch (sort.id) {
      case "title":
      case "date":
        return e.start;
      case "aircraft":
        return e.tailNumber?.toLowerCase() ?? null;
      case "crew":
        return (e.instructorName ?? e.studentName)?.toLowerCase() ?? null;
      case "hours":
        return entryTotalTenths(e);
      case "invoice":
        return e.invoiceTotalCents ?? null;
      default:
        return e.start;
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
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(",");
}

function nonZeroTenths(tenths: number): string {
  return tenths > 0 ? formatTenthsHours(tenths) : "";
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

/** Client-side ForeFlight CSV builder (mirrors server exportForeFlightCsv). */
export function buildForeFlightCsv(entries: FlightLogEntry[]): string {
  const lines: string[] = [
    "ForeFlight Logbook Import",
    "Flights Table",
    csvRow([...FOREFLIGHT_HEADERS]),
  ];

  for (const e of entries) {
    const picTenths = e.roleOnFlight === "instructor" ? e.flightTenths : e.soloTenths;
    const soloColTenths = e.roleOnFlight !== "instructor" && e.type === "solo" ? e.soloTenths : 0;
    const dualGiven = e.roleOnFlight === "instructor" ? e.dualTenths : 0;
    const dualReceived = e.roleOnFlight !== "instructor" ? e.dualTenths : 0;

    lines.push(
      csvRow([
        e.date,
        e.tailNumber ?? "",
        e.locationIcao ?? "",
        e.locationIcao ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        nonZeroTenths(e.flightTenths),
        nonZeroTenths(picTenths),
        "",
        "",
        nonZeroTenths(soloColTenths),
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        e.hobbsOut != null ? formatTenthsHours(e.hobbsOut) : "",
        e.hobbsIn != null ? formatTenthsHours(e.hobbsIn) : "",
        e.tachOut != null ? formatTenthsHours(e.tachOut) : "",
        e.tachIn != null ? formatTenthsHours(e.tachIn) : "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        nonZeroTenths(dualGiven),
        nonZeroTenths(dualReceived),
        nonZeroTenths(e.simTenths),
        nonZeroTenths(e.groundTenths),
        e.instructorName ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        combinedComments(e),
      ])
    );
  }

  return lines.join("\r\n");
}

/** Client-side MyFlightbook CSV builder (mirrors server exportMyFlightbookCsv). */
export function buildMyFlightbookCsv(entries: FlightLogEntry[]): string {
  const lines: string[] = [csvRow([...MYFLIGHTBOOK_HEADERS])];

  for (const e of entries) {
    const picTenths = e.roleOnFlight === "instructor" ? e.flightTenths : e.soloTenths;
    const dualGiven = e.roleOnFlight === "instructor" ? e.dualTenths : 0;
    const dualReceived = e.roleOnFlight !== "instructor" ? e.dualTenths : 0;

    lines.push(
      csvRow([
        e.date,
        e.tailNumber ?? "",
        e.makeModel ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        nonZeroTenths(e.simTenths),
        nonZeroTenths(dualReceived),
        nonZeroTenths(e.groundTenths),
        nonZeroTenths(dualGiven),
        nonZeroTenths(picTenths),
        "",
        nonZeroTenths(e.flightTenths),
        e.locationIcao ?? "",
        combinedComments(e),
      ])
    );
  }

  return lines.join("\r\n");
}

function triggerCsvDownload(filename: string, csvText: string): void {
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

/** React Query hook for GET /me/flight-log. */
export function useMyFlightLog(params?: FlightLogQueryParams, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["flight-log", "me", params?.from ?? "", params?.to ?? "", params?.resourceId ?? ""],
    enabled: opts?.enabled ?? true,
    queryFn: () =>
      api<MyFlightLogResponse>("/me/flight-log", {
        query: {
          from: params?.from || undefined,
          to: params?.to || undefined,
          resourceId: params?.resourceId,
        },
      }),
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
