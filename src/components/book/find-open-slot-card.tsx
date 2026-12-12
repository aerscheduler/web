import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Plane,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { selfBookableTypes } from "@/lib/permissions";
import { useMyBookingApprovalPolicy } from "@/features/booking-requests";
import {
  filterOpenSlotsByQuery,
  formatDurationLabel,
  formatEstimatedCost,
  formatSlotTimeRange,
  groupOpenSlotsByDay,
  useMyOpenSlots,
  useQuickBookOpenSlot,
  type OpenFlightSlot,
  type OpenSlotDuration,
  type OpenSlotType,
} from "@/lib/open-slots";
import {
  ListSearchBar,
  type FacetDef,
  type ListFilterValues,
} from "@/components/list-filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// First option in each required facet is the default (ListSearchBar shows no chip while default).
const DURATION_OPTIONS: { value: string; minutes: OpenSlotDuration; label: string }[] = [
  { value: "120", minutes: 120, label: "2 hr" },
  { value: "60", minutes: 60, label: "1 hr" },
  { value: "90", minutes: 90, label: "1.5 hr" },
  { value: "180", minutes: 180, label: "3 hr" },
];

const WINDOW_OPTIONS: { value: string; days: number; label: string }[] = [
  { value: "7", days: 7, label: "Next 7 days" },
  { value: "3", days: 3, label: "Next 3 days" },
  { value: "14", days: 14, label: "Next 14 days" },
];

const ALL_TYPE_OPTIONS: { value: OpenSlotType; label: string }[] = [
  { value: "dual", label: "Dual" },
  { value: "solo", label: "Solo" },
  { value: "sim", label: "Sim" },
  { value: "ground", label: "Ground" },
];

function slotKey(slot: OpenFlightSlot): string {
  return `${slot.start}|${slot.resourceId ?? "none"}|${slot.instructorOrgUserId ?? "none"}`;
}

export function FindOpenSlotCard({
  compact = false,
  defaultType,
  onBooked,
}: {
  compact?: boolean;
  defaultType?: OpenSlotType;
  onBooked?: (reservationId?: number) => void;
}) {
  const { organization, roles, orgUserId } = useAuth();
  const bookable = selfBookableTypes(roles);
  const lowerRoles = roles.map((r) => r.toLowerCase());
  const isRenterOnly =
    lowerRoles.includes("renter") &&
    !lowerRoles.includes("student") &&
    !lowerRoles.includes("instructor");

  const availableTypes = React.useMemo(() => {
    if (isRenterOnly) {
      return [{ value: "solo" as OpenSlotType, label: "Rental" }];
    }
    const base = ALL_TYPE_OPTIONS.filter((opt) => bookable.includes(opt.value));
    if (defaultType && base.some((t) => t.value === defaultType)) {
      return [
        ...base.filter((t) => t.value === defaultType),
        ...base.filter((t) => t.value !== defaultType),
      ];
    }
    return base;
  }, [bookable, isRenterOnly, defaultType]);

  const initialType: OpenSlotType = React.useMemo(() => {
    if (defaultType && availableTypes.some((t) => t.value === defaultType)) {
      return defaultType;
    }
    if (isRenterOnly) return "solo";
    if (availableTypes.some((t) => t.value === "dual")) return "dual";
    return availableTypes[0]?.value ?? "solo";
  }, [defaultType, availableTypes, isRenterOnly]);

  const [search, setSearch] = React.useState("");
  const [filterValues, setFilterValues] = React.useState<ListFilterValues>(() => ({
    type: initialType,
    durationMinutes: "120",
    days: "7",
  }));
  const [bookingKey, setBookingKey] = React.useState<string | null>(null);
  const [bookedKey, setBookedKey] = React.useState<string | null>(null);
  const [conflictError, setConflictError] = React.useState<string | null>(null);

  const rawType = typeof filterValues.type === "string" ? (filterValues.type as OpenSlotType) : initialType;
  const type: OpenSlotType = availableTypes.some((t) => t.value === rawType)
    ? rawType
    : (availableTypes[0]?.value ?? initialType);
  const durationMinutes: OpenSlotDuration =
    DURATION_OPTIONS.find((d) => d.value === String(filterValues.durationMinutes))?.minutes ?? 120;
  const days: number =
    WINDOW_OPTIONS.find((w) => w.value === String(filterValues.days))?.days ?? 7;
  const instructorFilter =
    typeof filterValues.instructorOrgUserId === "string" && filterValues.instructorOrgUserId
      ? filterValues.instructorOrgUserId
      : undefined;
  const resourceFilter =
    typeof filterValues.resourceId === "string" && filterValues.resourceId
      ? filterValues.resourceId
      : undefined;

  const handleFilterChange = React.useCallback(
    (next: ListFilterValues) => {
      const nextType =
        typeof next.type === "string" && availableTypes.some((t) => t.value === next.type)
          ? (next.type as OpenSlotType)
          : initialType;
      const cleaned: ListFilterValues = {
        ...next,
        type: nextType,
        durationMinutes: next.durationMinutes ?? "120",
        days: next.days ?? "7",
      };
      if (nextType !== type) {
        cleaned.resourceId = undefined;
        if (nextType === "solo") cleaned.instructorOrgUserId = undefined;
      }
      setFilterValues(cleaned);
      setConflictError(null);
    },
    [availableTypes, initialType, type]
  );

  const canUseFinder = Boolean(organization && orgUserId != null && availableTypes.length > 0);
  const approvalPolicyQ = useMyBookingApprovalPolicy(canUseFinder);
  const requiresApproval = approvalPolicyQ.data?.requiresApproval ?? false;

  const queryParams = React.useMemo(
    () => ({
      type: compact ? defaultType : type,
      durationMinutes,
      days,
      ...(instructorFilter ? { instructorOrgUserId: Number(instructorFilter) } : {}),
      ...(resourceFilter ? { resourceId: Number(resourceFilter) } : {}),
    }),
    [compact, defaultType, type, durationMinutes, days, instructorFilter, resourceFilter]
  );

  const openSlotsQ = useMyOpenSlots(queryParams, { enabled: canUseFinder });
  const quickBook = useQuickBookOpenSlot();

  const meta = openSlotsQ.data?.meta;

  const facetDefs = React.useMemo<FacetDef[]>(() => {
    const list: FacetDef[] = [];
    if (availableTypes.length > 1) {
      list.push({
        kind: "select",
        key: "type",
        label: "Flight type",
        required: true,
        options: availableTypes.map((opt) => ({ value: opt.value, label: opt.label })),
      });
    }
    list.push({
      kind: "select",
      key: "durationMinutes",
      label: "Duration",
      required: true,
      options: DURATION_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
    });
    if (type !== "solo" && (meta?.assignedInstructors.length ?? 0) > 0) {
      list.push({
        kind: "select",
        key: "instructorOrgUserId",
        label: "Instructor",
        allLabel: "All instructors",
        options: (meta?.assignedInstructors ?? []).map((inst) => ({
          value: String(inst.orgUserId),
          label: inst.name,
        })),
      });
    }
    if (type !== "ground" && (meta?.approvedAircraft.length ?? 0) > 0) {
      list.push({
        kind: "select",
        key: "resourceId",
        label: type === "sim" ? "Simulator" : "Aircraft",
        allLabel: type === "sim" ? "All simulators" : "All aircraft",
        options: (meta?.approvedAircraft ?? []).map((ac) => ({
          value: String(ac.resourceId),
          label: ac.tailNumber,
          hint: ac.makeModel ?? undefined,
        })),
      });
    }
    list.push({
      kind: "select",
      key: "days",
      label: "Window",
      required: true,
      options: WINDOW_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
    });
    return list;
  }, [availableTypes, type, meta?.assignedInstructors, meta?.approvedAircraft]);

  if (!canUseFinder) return null;

  const slots = openSlotsQ.data?.slots ?? [];
  const filteredSlots = compact ? slots.slice(0, 3) : filterOpenSlotsByQuery(slots, search);
  const grouped = groupOpenSlotsByDay(filteredSlots);
  const activeTypeLabel = availableTypes.find((t) => t.value === type)?.label ?? type;

  const handleBook = async (slot: OpenFlightSlot) => {
    if (orgUserId == null) return;
    const key = slotKey(slot);
    setBookingKey(key);
    setConflictError(null);
    try {
      const result = await quickBook.mutateAsync({
        slot,
        orgUserId,
        roles,
        requiresApproval,
      });
      setBookedKey(key);
      toast.success(
        result.requiresApproval
          ? "Booking request sent to the desk for approval."
          : `Booked ${slot.tailNumber ? `${slot.tailNumber} ` : ""}on your schedule.`
      );
      onBooked?.(result.reservationId);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "That slot is no longer available. Updating open times.";
      setConflictError(msg);
      toast.error(msg);
      void openSlotsQ.refetch();
    } finally {
      setBookingKey(null);
    }
  };

  if (compact) {
    return (
      <Card data-testid="find-open-slot-card-compact">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
          <div className="space-y-0.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" />
              Next open flights
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Matched to your schedule, instructor, and checked-out aircraft.
            </p>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/me/book">See more open slots</Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {conflictError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{conflictError}</span>
            </div>
          ) : null}

          {openSlotsQ.isPending ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Finding your next open slots...
            </div>
          ) : openSlotsQ.isError ? (
            <div className="flex items-center justify-between gap-2 py-2 text-sm text-muted-foreground">
              <span>Could not load open slots right now.</span>
              <Button variant="outline" size="sm" onClick={() => void openSlotsQ.refetch()}>
                Retry
              </Button>
            </div>
          ) : filteredSlots.length === 0 ? (
            <div className="rounded-md bg-muted/40 px-3 py-3 text-sm text-muted-foreground">
              {meta?.emptyReason ?? "No open flight slots found in the next 7 days."}
            </div>
          ) : (
            <div className="divide-y rounded-md border">
              {filteredSlots.map((slot) => {
                const key = slotKey(slot);
                const cost = formatEstimatedCost(
                  slot.estimatedCostCents,
                  organization?.billingCurrency
                );
                const isThisBooking = bookingKey === key;
                const isJustBooked = bookedKey === key;
                const dayLabel = groupOpenSlotsByDay([slot])[0]?.label ?? "";
                return (
                  <div
                    key={key}
                    className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">
                          {dayLabel}, {formatSlotTimeRange(slot)}
                        </span>
                        {cost ? (
                          <Badge variant="secondary" className="text-xs font-normal">
                            {cost}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {slot.tailNumber ? (
                          <span className="inline-flex items-center gap-1">
                            <Plane className="size-3" />
                            {slot.tailNumber}
                            {slot.makeModel ? ` (${slot.makeModel})` : ""}
                          </span>
                        ) : null}
                        {slot.instructorName ? (
                          <span className="inline-flex items-center gap-1">
                            <UserCheck className="size-3" />
                            {slot.instructorName}
                            {slot.isAssignedInstructor ? " (Your CFI)" : ""}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      disabled={bookingKey != null || isJustBooked}
                      onClick={() => void handleBook(slot)}
                      className="shrink-0"
                    >
                      {isThisBooking ? (
                        <>
                          <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                          Booking...
                        </>
                      ) : isJustBooked ? (
                        <>
                          <CheckCircle2 className="mr-1.5 size-3.5" />
                          Booked
                        </>
                      ) : requiresApproval ? (
                        "Request"
                      ) : (
                        "Book"
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card data-testid="find-open-slot-card">
      <CardHeader className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="size-4 text-primary" />
            Find next open flight
          </CardTitle>
          <span className="text-xs text-muted-foreground tabular-nums">
            {activeTypeLabel} · {formatDurationLabel(durationMinutes)} · Next {days} days
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Shows times when you, your instructor, and your checked-out aircraft are all free. Updates live.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <ListSearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search aircraft, instructor, airport, or day..."
          aria-label="Search open flight slots"
          facets={facetDefs}
          filterValues={{
            ...filterValues,
            type,
            durationMinutes: String(durationMinutes),
            days: String(days),
          }}
          onFilterChange={handleFilterChange}
        />

        {conflictError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{conflictError}</span>
          </div>
        ) : null}

        {openSlotsQ.isPending ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Checking instructor, aircraft, and schedule availability...
          </div>
        ) : openSlotsQ.isError ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {openSlotsQ.error instanceof ApiError
                ? openSlotsQ.error.message
                : "Could not load open slots."}
            </p>
            <Button variant="outline" size="sm" onClick={() => void openSlotsQ.refetch()}>
              Try again
            </Button>
          </div>
        ) : grouped.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center">
            <p className="text-sm font-medium">No matching open slots</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {search.trim()
                ? `No open slots match "${search.trim()}". Try clearing your search.`
                : (meta?.emptyReason ??
                  `No open ${type} slots of ${formatDurationLabel(durationMinutes)} found in the next ${days} days.`)}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {grouped.map((group) => (
              <div key={group.dateKey} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.label}
                </h3>
                <div className="divide-y rounded-lg border">
                  {group.slots.map((slot) => {
                    const key = slotKey(slot);
                    const cost = formatEstimatedCost(
                      slot.estimatedCostCents,
                      organization?.billingCurrency
                    );
                    const isThisBooking = bookingKey === key;
                    const isJustBooked = bookedKey === key;

                    return (
                      <div
                        key={key}
                        className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                              <Clock className="size-3.5 text-muted-foreground" />
                              {formatSlotTimeRange(slot)}
                            </span>
                            <Badge variant="outline" className="text-xs font-normal">
                              {formatDurationLabel(slot.durationMinutes)}
                            </Badge>
                            {cost ? (
                              <Badge variant="secondary" className="text-xs font-normal">
                                {cost}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            {slot.tailNumber ? (
                              <span className="inline-flex items-center gap-1">
                                <Plane className="size-3.5" />
                                <span className="font-medium text-foreground">
                                  {slot.tailNumber}
                                </span>
                                {slot.makeModel ? <span>{slot.makeModel}</span> : null}
                              </span>
                            ) : null}

                            {slot.instructorName ? (
                              <span className="inline-flex items-center gap-1">
                                <UserCheck className="size-3.5" />
                                <span>{slot.instructorName}</span>
                                {slot.isAssignedInstructor ? (
                                  <Badge
                                    variant="secondary"
                                    className="px-1.5 py-0 text-[10px]"
                                  >
                                    Your CFI
                                  </Badge>
                                ) : null}
                              </span>
                            ) : null}

                            {slot.locationName ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="size-3.5" />
                                {slot.locationName}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <Button
                          size="sm"
                          disabled={bookingKey != null || isJustBooked}
                          onClick={() => void handleBook(slot)}
                          className="shrink-0"
                        >
                          {isThisBooking ? (
                            <>
                              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                              Booking...
                            </>
                          ) : isJustBooked ? (
                            <>
                              <CheckCircle2 className="mr-1.5 size-3.5" />
                              Booked
                            </>
                          ) : requiresApproval ? (
                            "Request this slot"
                          ) : (
                            "Book this slot"
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
