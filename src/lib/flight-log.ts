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
  type?: string;
  resourceId?: string;
  from?: string;
  to?: string;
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

/** Pure client-side filter for flight log entries. */
export function filterFlightLogEntries(
  entries: FlightLogEntry[],
  filters: FlightLogClientFilters
): FlightLogEntry[] {
  return entries.filter((entry) => {
    if (filters.type && filters.type !== "all") {
      if (filters.type === "dual") {
        if (entry.type !== "dual" && entry.type !== "instructor") return false;
      } else if (filters.type === "solo") {
        if (entry.type !== "solo" && entry.type !== "rental" && entry.type !== "shared") {
          return false;
        }
      } else if (entry.type !== filters.type) {
        return false;
      }
    }

    if (filters.resourceId && filters.resourceId !== "all") {
      if (String(entry.resourceId ?? "") !== filters.resourceId) return false;
    }

    if (filters.from && entry.date < filters.from) return false;
    if (filters.to && entry.date > filters.to) return false;

    return true;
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
    queryKey: ["me", "flight-log", params?.from ?? "", params?.to ?? "", params?.resourceId ?? ""],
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
