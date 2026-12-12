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
  RefreshCw,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { selfBookableTypes } from "@/lib/permissions";
import { useMyBookingApprovalPolicy } from "@/features/booking-requests";
import {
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
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DURATION_OPTIONS: { value: OpenSlotDuration; label: string }[] = [
  { value: 60, label: "1 hr" },
  { value: 90, label: "1.5 hr" },
  { value: 120, label: "2 hr" },
  { value: 180, label: "3 hr" },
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
    return ALL_TYPE_OPTIONS.filter((opt) => bookable.includes(opt.value));
  }, [bookable, isRenterOnly]);

  const initialType: OpenSlotType = React.useMemo(() => {
    if (defaultType && availableTypes.some((t) => t.value === defaultType)) {
      return defaultType;
    }
    if (isRenterOnly) return "solo";
    if (availableTypes.some((t) => t.value === "dual")) return "dual";
    return availableTypes[0]?.value ?? "solo";
  }, [defaultType, availableTypes, isRenterOnly]);

  const [type, setType] = React.useState<OpenSlotType>(initialType);
  const [durationMinutes, setDurationMinutes] = React.useState<OpenSlotDuration>(120);
  const [days, setDays] = React.useState<number>(7);
  const [instructorFilter, setInstructorFilter] = React.useState<string>("all");
  const [resourceFilter, setResourceFilter] = React.useState<string>("all");
  const [bookingKey, setBookingKey] = React.useState<string | null>(null);
  const [bookedKey, setBookedKey] = React.useState<string | null>(null);
  const [conflictError, setConflictError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!availableTypes.some((t) => t.value === type) && availableTypes[0]) {
      setType(availableTypes[0].value);
    }
  }, [availableTypes, type]);

  const canUseFinder = Boolean(organization && orgUserId != null && availableTypes.length > 0);
  const approvalPolicyQ = useMyBookingApprovalPolicy(canUseFinder);
  const requiresApproval = approvalPolicyQ.data?.requiresApproval ?? false;

  const queryParams = React.useMemo(
    () => ({
      type: compact ? defaultType : type,
      durationMinutes,
      days,
      ...(instructorFilter !== "all"
        ? { instructorOrgUserId: Number(instructorFilter) }
        : {}),
      ...(resourceFilter !== "all" ? { resourceId: Number(resourceFilter) } : {}),
    }),
    [compact, defaultType, type, durationMinutes, days, instructorFilter, resourceFilter]
  );

  const openSlotsQ = useMyOpenSlots(queryParams, { enabled: canUseFinder });
  const quickBook = useQuickBookOpenSlot();

  if (!canUseFinder) return null;

  const slots = openSlotsQ.data?.slots ?? [];
  const meta = openSlotsQ.data?.meta;
  const visibleSlots = compact ? slots.slice(0, 3) : slots;
  const grouped = groupOpenSlotsByDay(visibleSlots);

  const handleTypeChange = (next: OpenSlotType) => {
    setType(next);
    setResourceFilter("all");
    if (next === "solo") setInstructorFilter("all");
    setConflictError(null);
  };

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
          : "That slot is no longer available. Refreshing open times.";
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
          ) : visibleSlots.length === 0 ? (
            <div className="rounded-md bg-muted/40 px-3 py-3 text-sm text-muted-foreground">
              {meta?.emptyReason ?? "No open flight slots found in the next 7 days."}
            </div>
          ) : (
            <div className="divide-y rounded-md border">
              {visibleSlots.map((slot) => {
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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void openSlotsQ.refetch()}
            disabled={openSlotsQ.isFetching}
          >
            <RefreshCw
              className={cn("mr-1.5 size-3.5", openSlotsQ.isFetching && "animate-spin")}
            />
            Refresh
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Shows times when you, your instructor, and your checked-out aircraft are all free.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border bg-muted/40 p-0.5"
              role="group"
              aria-label="Flight type"
            >
              {availableTypes.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleTypeChange(opt.value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    type === opt.value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div
              className="inline-flex rounded-lg border bg-muted/40 p-0.5"
              role="group"
              aria-label="Duration"
            >
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setDurationMinutes(opt.value);
                    setConflictError(null);
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                    durationMinutes === opt.value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {type !== "solo" && (meta?.assignedInstructors.length ?? 0) > 0 ? (
              <Select value={instructorFilter} onValueChange={setInstructorFilter}>
                <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Instructor filter">
                  <SelectValue placeholder="All instructors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All instructors</SelectItem>
                  {meta?.assignedInstructors.map((inst) => (
                    <SelectItem key={inst.orgUserId} value={String(inst.orgUserId)}>
                      {inst.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {type !== "ground" && (meta?.approvedAircraft.length ?? 0) > 0 ? (
              <Select value={resourceFilter} onValueChange={setResourceFilter}>
                <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Aircraft filter">
                  <SelectValue
                    placeholder={type === "sim" ? "All simulators" : "All aircraft"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {type === "sim" ? "All simulators" : "All aircraft"}
                  </SelectItem>
                  {meta?.approvedAircraft.map((ac) => (
                    <SelectItem key={ac.resourceId} value={String(ac.resourceId)}>
                      {ac.tailNumber}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <Select value={String(days)} onValueChange={(val) => setDays(Number(val))}>
              <SelectTrigger className="h-8 w-[120px] text-xs" aria-label="Search window">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="3">Next 3 days</SelectItem>
                <SelectItem value="7">Next 7 days</SelectItem>
                <SelectItem value="14">Next 14 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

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
              {meta?.emptyReason ??
                `No open ${type} slots of ${formatDurationLabel(durationMinutes)} found in the next ${days} days.`}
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
