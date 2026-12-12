import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { DEVICE_TIME_ZONE } from "./timezone";
import { formatMoney } from "./utils";
import type { CreateReservationInput, Reservation, ReservationType } from "@/types/api";

export type OpenSlotType = "dual" | "solo" | "sim" | "ground";
export type OpenSlotDuration = 60 | 90 | 120 | 180;

export interface OpenFlightSlot {
  start: string;
  end: string;
  durationMinutes: number;
  type: OpenSlotType;
  resourceId: number | null;
  tailNumber: string | null;
  makeModel: string | null;
  instructorOrgUserId: number | null;
  instructorName: string | null;
  isAssignedInstructor: boolean;
  locationId: number | null;
  locationName: string | null;
  timeZone: string;
  estimatedCostCents: number | null;
}

export interface OpenSlotPersonSummary {
  orgUserId: number;
  name: string;
}

export interface OpenSlotAircraftSummary {
  resourceId: number;
  tailNumber: string;
  makeModel: string | null;
  rateCents: number | null;
}

export interface OpenSlotsMeta {
  type: OpenSlotType;
  durationMinutes: number;
  days: number;
  timeZone: string;
  assignedInstructors: OpenSlotPersonSummary[];
  approvedAircraft: OpenSlotAircraftSummary[];
  emptyReason: string | null;
}

export interface OpenSlotsResponse {
  slots: OpenFlightSlot[];
  meta: OpenSlotsMeta;
}

export interface OpenSlotsQuery {
  type?: OpenSlotType;
  durationMinutes?: OpenSlotDuration;
  days?: number;
  instructorOrgUserId?: number;
  resourceId?: number;
}

export interface OpenSlotDayGroup {
  dateKey: string;
  label: string;
  slots: OpenFlightSlot[];
}

function dateKeyForZone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value ?? "0000";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatDayGroupLabel(date: Date, timeZone: string, now: Date = new Date()): string {
  const slotKey = dateKeyForZone(date, timeZone);
  const todayKey = dateKeyForZone(now, timeZone);
  if (slotKey === todayKey) return "Today";

  const tomorrow = new Date(now.getTime() + 86_400_000);
  const tomorrowKey = dateKeyForZone(tomorrow, timeZone);
  if (slotKey === tomorrowKey) return "Tomorrow";

  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone,
    }).format(date);
  } catch {
    return slotKey;
  }
}

export function groupOpenSlotsByDay(
  slots: OpenFlightSlot[],
  now: Date = new Date()
): OpenSlotDayGroup[] {
  const groups = new Map<string, OpenSlotDayGroup>();
  for (const slot of slots) {
    const startDate = new Date(slot.start);
    const zone = slot.timeZone || DEVICE_TIME_ZONE || "UTC";
    const key = dateKeyForZone(startDate, zone);
    const existing = groups.get(key);
    if (existing) {
      existing.slots.push(slot);
    } else {
      groups.set(key, {
        dateKey: key,
        label: formatDayGroupLabel(startDate, zone, now),
        slots: [slot],
      });
    }
  }
  return Array.from(groups.values());
}

export function formatSlotTimeRange(
  slot: Pick<OpenFlightSlot, "start" | "end" | "timeZone">
): string {
  const zone = slot.timeZone || DEVICE_TIME_ZONE || "UTC";
  const startDate = new Date(slot.start);
  const endDate = new Date(slot.end);
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
    });
    const tzShort = new Intl.DateTimeFormat("en-US", {
      timeZoneName: "short",
      timeZone: zone,
    })
      .formatToParts(startDate)
      .find((p) => p.type === "timeZoneName")?.value;
    return tzShort
      ? `${fmt.format(startDate)} - ${fmt.format(endDate)} ${tzShort}`
      : `${fmt.format(startDate)} - ${fmt.format(endDate)}`;
  } catch {
    return `${startDate.toISOString()} - ${endDate.toISOString()}`;
  }
}

export function formatEstimatedCost(
  cents: number | null | undefined,
  currency?: string | null
): string | null {
  if (cents == null || cents <= 0) return null;
  const hasRemainderCents = cents % 100 !== 0;
  return `Est. ${formatMoney(cents, { cents: hasRemainderCents, currency })}`;
}

export function formatDurationLabel(minutes: number): string {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} hr` : `${hours.toFixed(1)} hr`;
}

/** Pure client-side search across open slots (tail, model, instructor, airport, day, time). */
export function filterOpenSlotsByQuery(
  slots: OpenFlightSlot[],
  q: string | undefined,
  now: Date = new Date()
): OpenFlightSlot[] {
  const needle = q?.trim().toLowerCase() ?? "";
  if (!needle) return slots;
  return slots.filter((slot) => {
    const zone = slot.timeZone || DEVICE_TIME_ZONE || "UTC";
    const dayLabel = formatDayGroupLabel(new Date(slot.start), zone, now);
    const timeRange = formatSlotTimeRange(slot);
    const haystack = [
      slot.tailNumber,
      slot.makeModel,
      slot.instructorName,
      slot.locationName,
      slot.type,
      dayLabel,
      timeRange,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

/**
 * Builds the exact `POST /reservations` payload expected by ReservationService.create.
 * Renters without a student/instructor role book "solo" open slots as "rental".
 */
export function buildQuickBookPayload(args: {
  slot: OpenFlightSlot;
  orgUserId: number;
  roles: readonly string[];
}): CreateReservationInput {
  const { slot, orgUserId } = args;
  const lowerRoles = args.roles.map((r) => r.toLowerCase());
  const isStudent = lowerRoles.includes("student");
  const isInstructor = lowerRoles.includes("instructor");
  const isRenter = lowerRoles.includes("renter");

  let reservationType: ReservationType = slot.type;
  const personnel: NonNullable<CreateReservationInput["personnel"]> = {};

  if (slot.type === "solo") {
    if (!isStudent && !isInstructor && isRenter) {
      reservationType = "rental";
      personnel.renters = [{ id: orgUserId }];
    } else if (isStudent) {
      personnel.students = [{ id: orgUserId }];
    } else if (isInstructor) {
      personnel.instructors = [{ id: orgUserId }];
    } else {
      personnel.students = [{ id: orgUserId }];
    }
  } else if (slot.type === "dual") {
    personnel.students = [{ id: orgUserId }];
    if (slot.instructorOrgUserId != null) {
      personnel.instructors = [{ id: slot.instructorOrgUserId }];
    }
  } else {
    // sim or ground
    if (isStudent || slot.instructorOrgUserId != null) {
      personnel.students = [{ id: orgUserId }];
      if (slot.instructorOrgUserId != null) {
        personnel.instructors = [{ id: slot.instructorOrgUserId }];
      }
    } else if (isInstructor) {
      personnel.instructors = [{ id: orgUserId }];
    } else {
      personnel.students = [{ id: orgUserId }];
    }
  }

  const typeTitles: Record<ReservationType, string> = {
    dual: "Dual flight",
    solo: "Solo flight",
    rental: "Rental flight",
    sim: "Simulator session",
    ground: "Ground lesson",
    shared: "Shared flight",
    guest: "Guest flight",
    maintenance: "Maintenance",
    instructor: "Instruction",
  };

  const titleParts = [typeTitles[reservationType] ?? "Flight"];
  if (slot.tailNumber) {
    titleParts.push(slot.tailNumber);
  } else if (slot.instructorName) {
    titleParts.push(slot.instructorName);
  }

  const payload: CreateReservationInput = {
    title: titleParts.join(" - "),
    type: reservationType,
    start: slot.start,
    end: slot.end,
    timeZoneName: slot.timeZone || DEVICE_TIME_ZONE || "UTC",
    personnel,
  };

  if (slot.resourceId != null) {
    payload.resource = { id: slot.resourceId };
  }
  if (slot.locationId != null) {
    payload.location = { id: slot.locationId };
  }

  return payload;
}

export function useMyOpenSlots(
  query: OpenSlotsQuery = {},
  options?: { enabled?: boolean }
) {
  return useQuery({
    queryKey: ["open-slots", "me", query],
    queryFn: () =>
      api<OpenSlotsResponse>("/me/open-slots", {
        query: {
          ...(query.type ? { type: query.type } : {}),
          ...(query.durationMinutes ? { durationMinutes: query.durationMinutes } : {}),
          ...(query.days ? { days: query.days } : {}),
          ...(query.instructorOrgUserId != null
            ? { instructorOrgUserId: query.instructorOrgUserId }
            : {}),
          ...(query.resourceId != null ? { resourceId: query.resourceId } : {}),
        },
      }),
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
  });
}

export function useQuickBookOpenSlot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: {
      slot: OpenFlightSlot;
      orgUserId: number;
      roles: readonly string[];
      requiresApproval?: boolean;
    }): Promise<{ reservationId?: number; requiresApproval: boolean }> => {
      const payload = buildQuickBookPayload({
        slot: args.slot,
        orgUserId: args.orgUserId,
        roles: args.roles,
      });

      if (args.requiresApproval) {
        const createdReq = await api<{ id?: number }>("/booking-requests", {
          method: "POST",
          body: {
            start: payload.start,
            end: payload.end,
            type: payload.type,
            title: payload.title,
            timeZoneName: payload.timeZoneName,
            resource: payload.resource ?? undefined,
            location: payload.location,
            personnel: payload.personnel,
          },
        });
        return { reservationId: createdReq?.id, requiresApproval: true };
      }

      const created = await api<Reservation>("/reservations", {
        method: "POST",
        body: payload,
      });
      return { reservationId: created?.id, requiresApproval: false };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["open-slots"] });
      void qc.invalidateQueries({ queryKey: ["availability"] });
      void qc.invalidateQueries({ queryKey: ["booking-requests"] });
    },
  });
}
