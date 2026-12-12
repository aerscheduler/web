import { useQuery } from "@tanstack/react-query";
import { api, getToken } from "./api";
import { API_URL } from "./env";
import { formatMoney } from "./utils";

export type FlightPhase = "preflight" | "in_flight" | "postflight" | "cancelled";

export type CompanionSquawk = {
  id: number;
  title: string;
  grounding: boolean;
  severity: string;
  createdAt: string;
};

export type CompanionFile = {
  id: number;
  name: string;
  category: string;
  downloadPath: string;
  url: string | null;
};

export type AircraftReadiness = {
  resourceId: number;
  tailNumber: string;
  makeModel: string | null;
  grounded: boolean;
  groundedReason: string | null;
  lastHobbsTenths: number | null;
  lastTachTenths: number | null;
  meterMode: string;
  openSquawks: CompanionSquawk[];
  files: CompanionFile[];
};

export type LessonPrepTask = {
  code: string | null;
  name: string;
};

export type LessonPrep = {
  enrollmentId: number;
  courseName: string;
  stageName: string | null;
  lessonId: number;
  lessonName: string;
  lessonKind: string;
  objectives: string | null;
  tasks: LessonPrepTask[];
};

export type FlightCostEstimate = {
  durationTenths: number;
  aircraftRateCents: number;
  instructorRateCents: number;
  estimatedTotalCents: number;
  currency: string;
  note: string;
};

export type LessonRecordedSummary = {
  lessonName: string;
  grade: string | null;
  notes: string | null;
  signed: boolean;
};

export type FlightDebrief = {
  hobbsOut: number | null;
  hobbsIn: number | null;
  tachOut: number | null;
  tachIn: number | null;
  flightTenths: number | null;
  briefingTenths: number | null;
  invoiceId: number | null;
  invoiceTotalCents: number | null;
  invoicePaid: boolean | null;
  currency: string;
  instructorNotes: string | null;
  lessonRecorded: LessonRecordedSummary | null;
  nextWeekStart: string;
  nextWeekEnd: string;
};

export type FlightCompanionData = {
  reservationId: number;
  reservationType: string;
  phase: FlightPhase;
  aircraftReadiness: AircraftReadiness | null;
  lessonPrep: LessonPrep | null;
  costEstimate: FlightCostEstimate | null;
  debrief: FlightDebrief | null;
};

export const FLIGHT_COMPANION_KEY = (reservationId: number) =>
  ["reservation-companion", reservationId] as const;

export function useFlightCompanion(reservationId: number | null, enabled = true) {
  return useQuery({
    queryKey: FLIGHT_COMPANION_KEY(reservationId ?? 0),
    queryFn: () => api<FlightCompanionData>(`/reservations/${reservationId}/companion`),
    enabled: enabled && reservationId != null && reservationId > 0,
    retry: false,
    staleTime: 30_000,
  });
}

/** Format integer tenths of an hour (e.g. 25064 -> "2506.4", 15 -> "1.5"). */
export function formatTenths(tenths: number | null | undefined): string {
  if (tenths == null || !Number.isFinite(tenths)) return "-";
  return (tenths / 10).toFixed(1);
}

/** Format integer tenths as a readable duration ("1.0 hr", "1.5 hrs"). */
export function formatDurationTenths(tenths: number | null | undefined): string {
  if (tenths == null || !Number.isFinite(tenths)) return "-";
  const value = (tenths / 10).toFixed(1);
  return value === "1.0" ? "1.0 hr" : `${value} hrs`;
}

/** One-line summary of the scheduled cost estimate. */
export function estimateSummary(estimate: FlightCostEstimate): string {
  const parts: string[] = [formatDurationTenths(estimate.durationTenths)];
  if (estimate.aircraftRateCents > 0) {
    parts.push(`Aircraft ${formatMoney(estimate.aircraftRateCents, { currency: estimate.currency })}/hr`);
  }
  if (estimate.instructorRateCents > 0) {
    parts.push(`Instructor ${formatMoney(estimate.instructorRateCents, { currency: estimate.currency })}/hr`);
  }
  return parts.join(" · ");
}

export type ReadinessStatus = {
  label: string;
  tone: "ready" | "squawks" | "grounded";
};

/** Calm status summary for the aircraft readiness header pill. */
export function readinessStatus(readiness: AircraftReadiness): ReadinessStatus {
  const hasGroundingSquawk = readiness.openSquawks.some((sq) => sq.grounding);
  if (readiness.grounded || hasGroundingSquawk) {
    return { label: "Grounded", tone: "grounded" };
  }
  const count = readiness.openSquawks.length;
  if (count > 0) {
    return {
      label: count === 1 ? "1 open squawk" : `${count} open squawks`,
      tone: "squawks",
    };
  }
  return { label: "Ready to fly", tone: "ready" };
}

export function fileCategoryLabel(category: string): string {
  switch (category) {
    case "poh":
      return "POH";
    case "weight_and_balance":
      return "W&B";
    case "operating_limitations":
      return "Ops limits";
    case "airworthiness_certificate":
      return "Airworthiness";
    case "registration":
      return "Registration";
    default:
      return "Document";
  }
}

export function hasCompanionContent(data: FlightCompanionData | null | undefined): boolean {
  if (!data || data.phase === "cancelled") return false;
  if (data.phase === "postflight") return data.debrief != null;
  return Boolean(data.aircraftReadiness || data.lessonPrep || data.costEstimate);
}

export const FOREFLIGHT_EXPORT_PATH = "/me/flight-log/export?format=foreflight";

/** Download the caller's ForeFlight CSV export using their active bearer session. */
export async function downloadForeFlightCsv(): Promise<boolean> {
  const token = getToken();
  const headers = new Headers({ Accept: "text/csv" });
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(`${API_URL}${FOREFLIGHT_EXPORT_PATH}`, { headers });
  if (!res.ok) return false;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "aerscheduler-foreflight-logbook.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}
