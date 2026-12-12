import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type FaaCertificateId = "private_pilot" | "instrument_rating" | "commercial_pilot";

export type FaaRequirementKey =
  | "total"
  | "dual"
  | "solo"
  | "sim"
  | "ground"
  | "night"
  | "cross_country"
  | "instrument";

export interface FaaGoalRequirement {
  key: FaaRequirementKey;
  label: string;
  targetTenths: number;
  schoolTenths: number;
  priorTenths: number;
  combinedTenths: number;
  remainingTenths: number;
  percentComplete: number;
  met: boolean;
  informational: boolean;
}

export interface FaaGoalResponse {
  certificate: FaaCertificateId;
  certificateName: string;
  shortLabel: string;
  citation: string;
  overallPercent: number;
  flightsCount: number;
  requirements: FaaGoalRequirement[];
  logged: {
    totalTenths: number;
    dualTenths: number;
    soloTenths: number;
    simTenths: number;
    groundTenths: number;
    nightTenths?: number;
    crossCountryTenths?: number;
    instrumentTenths?: number;
  };
  prior: {
    totalTenths: number;
    dualTenths: number;
    soloTenths: number;
  };
  endorsements: {
    activeCount: number;
    expiringSoonCount: number;
    expiredCount: number;
  };
  currency: {
    totalCount: number;
    currentCount: number;
    expiringSoonCount: number;
    expiredCount: number;
    status: "current" | "expiring_soon" | "expired" | "none";
  };
  availableCertificates: Array<{
    id: FaaCertificateId;
    name: string;
    shortLabel: string;
    citation: string;
  }>;
  disclaimer: string;
}

export interface PriorHoursInput {
  priorTotalTenths: number;
  priorDualTenths: number;
  priorSoloTenths: number;
}

export interface StoredFaaGoalPrefs {
  certificate: FaaCertificateId;
  prior: PriorHoursInput;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const FAA_CERTIFICATE_OPTIONS: Array<{
  id: FaaCertificateId;
  shortLabel: string;
  citation: string;
}> = [
  { id: "private_pilot", shortLabel: "Private Pilot", citation: "14 CFR §61.109" },
  { id: "instrument_rating", shortLabel: "Instrument", citation: "14 CFR §61.65" },
  { id: "commercial_pilot", shortLabel: "Commercial", citation: "14 CFR §61.129" },
];

export const MAX_PRIOR_TENTHS = 50000;

export const EMPTY_PRIOR_HOURS: PriorHoursInput = {
  priorTotalTenths: 0,
  priorDualTenths: 0,
  priorSoloTenths: 0,
};

export const DEFAULT_FAA_GOAL_PREFS: StoredFaaGoalPrefs = {
  certificate: "private_pilot",
  prior: { ...EMPTY_PRIOR_HOURS },
};

const VALID_CERTIFICATES = new Set<string>(FAA_CERTIFICATE_OPTIONS.map((c) => c.id));

export function isFaaCertificateId(value: unknown): value is FaaCertificateId {
  return typeof value === "string" && VALID_CERTIFICATES.has(value);
}

export function clampPriorTenths(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  const n = Math.round(value);
  if (n < 0) return 0;
  if (n > MAX_PRIOR_TENTHS) return MAX_PRIOR_TENTHS;
  return n;
}

/** Formats integer tenths of an hour (e.g. 400 -> "40.0"). */
export function formatTenths(tenths: number): string {
  const safe = Number.isFinite(tenths) ? Math.max(0, Math.round(tenths)) : 0;
  return (safe / 10).toFixed(1);
}

/** Parses user-entered decimal hours ("12.5" or "12,5") into clamped integer tenths. */
export function hoursStringToTenths(raw: string): number {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return 0;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return clampPriorTenths(Math.round(parsed * 10));
}

/** Converts integer tenths back into an editable input string (0 -> ""). */
export function tenthsToHoursString(tenths: number): string {
  const safe = clampPriorTenths(tenths);
  return safe === 0 ? "" : (safe / 10).toFixed(1);
}

export function formatRemainingHours(remainingTenths: number): string {
  const safe = Math.max(0, Math.round(remainingTenths));
  if (safe === 0) return "Minimum met";
  return `${formatTenths(safe)} hr to go`;
}

export function hasAnyPriorHours(prior: PriorHoursInput): boolean {
  return (
    prior.priorTotalTenths > 0 ||
    prior.priorDualTenths > 0 ||
    prior.priorSoloTenths > 0
  );
}

export function faaGoalStorageKey(orgUserId: number): string {
  return `aer.faaGoal.v1.${orgUserId}`;
}

export function faaGoalUserStorageKey(userId: number): string {
  return `aer.faaGoal.v2.user.${userId}`;
}

function defaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadFaaGoalPrefs(
  id: number | null | undefined,
  storage: StorageLike | null = defaultStorage(),
  opts?: { userId?: number | null; legacyOrgUserId?: number | null }
): StoredFaaGoalPrefs {
  if (!storage) {
    return { certificate: "private_pilot", prior: { ...EMPTY_PRIOR_HOURS } };
  }
  const keys: string[] = [];
  if (opts?.userId != null) keys.push(faaGoalUserStorageKey(opts.userId));
  if (opts?.legacyOrgUserId != null) keys.push(faaGoalStorageKey(opts.legacyOrgUserId));
  if (id != null && keys.length === 0) keys.push(faaGoalStorageKey(id));
  if (keys.length === 0) {
    return { certificate: "private_pilot", prior: { ...EMPTY_PRIOR_HOURS } };
  }
  try {
    let raw: string | null = null;
    for (const k of keys) {
      raw = storage.getItem(k);
      if (raw) break;
    }
    if (!raw) return { certificate: "private_pilot", prior: { ...EMPTY_PRIOR_HOURS } };
    const parsed = JSON.parse(raw) as Partial<StoredFaaGoalPrefs> | null;
    if (!parsed || typeof parsed !== "object") {
      return { certificate: "private_pilot", prior: { ...EMPTY_PRIOR_HOURS } };
    }
    const certificate: FaaCertificateId = isFaaCertificateId(parsed.certificate)
      ? parsed.certificate
      : "private_pilot";
    const priorObj = parsed.prior;
    return {
      certificate,
      prior: {
        priorTotalTenths: clampPriorTenths(priorObj?.priorTotalTenths),
        priorDualTenths: clampPriorTenths(priorObj?.priorDualTenths),
        priorSoloTenths: clampPriorTenths(priorObj?.priorSoloTenths),
      },
    };
  } catch {
    return { certificate: "private_pilot", prior: { ...EMPTY_PRIOR_HOURS } };
  }
}

export function saveFaaGoalPrefs(
  id: number | null | undefined,
  prefs: StoredFaaGoalPrefs,
  storage: StorageLike | null = defaultStorage(),
  opts?: { userId?: number | null }
): void {
  const key = opts?.userId != null ? faaGoalUserStorageKey(opts.userId) : id != null ? faaGoalStorageKey(id) : null;
  if (!key || !storage) return;
  const sanitized: StoredFaaGoalPrefs = {
    certificate: isFaaCertificateId(prefs.certificate) ? prefs.certificate : "private_pilot",
    prior: {
      priorTotalTenths: clampPriorTenths(prefs.prior.priorTotalTenths),
      priorDualTenths: clampPriorTenths(prefs.prior.priorDualTenths),
      priorSoloTenths: clampPriorTenths(prefs.prior.priorSoloTenths),
    },
  };
  try {
    storage.setItem(key, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

export function useMyFaaGoal(
  params: {
    certificate: FaaCertificateId;
    prior: PriorHoursInput;
    enabled?: boolean;
  }
) {
  const { certificate, prior, enabled = true } = params;
  return useQuery({
    queryKey: [
      "faa-goal",
      "me",
      certificate,
      prior.priorTotalTenths,
      prior.priorDualTenths,
      prior.priorSoloTenths,
    ],
    queryFn: () =>
      api<FaaGoalResponse>("/me/faa-goal", {
        query: {
          certificate,
          priorTotalTenths: prior.priorTotalTenths,
          priorDualTenths: prior.priorDualTenths,
          priorSoloTenths: prior.priorSoloTenths,
        },
      }),
    enabled,
    staleTime: 60_000,
  });
}
