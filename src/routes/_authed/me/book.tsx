import { Link, createFileRoute } from "@tanstack/react-router";
import { Building2, CalendarPlus, PlaneTakeoff } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { useRealtime } from "@/lib/realtime";
import type { ReservationType } from "@/types/api";
import { isAdmin, isStaff, isTechnician, selfBookableTypes } from "@/lib/permissions";
import { usePlanes, useRooms, useSimulators } from "@/features/queries";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BookingForm } from "@/components/book/booking-form";
import { FindOpenSlotCard } from "@/components/book/find-open-slot-card";
import { OpenSlotsCard } from "@/components/slot-offers/open-slots-card";

type BookSearch = { lesson?: string; kind?: string };

export const Route = createFileRoute("/_authed/me/book")({
  validateSearch: (s: Record<string, unknown>): BookSearch => ({
    lesson: typeof s.lesson === "string" ? s.lesson.slice(0, 120) : undefined,
    kind: typeof s.kind === "string" ? s.kind : undefined,
  }),
  component: Book,
});

/** A syllabus lesson's kind, as the booking type that flies it. */
const TYPE_FOR_KIND: Record<string, ReservationType> = { flight: "dual", ground: "ground", sim: "sim" };

function Book() {
  const { organization, roles, orgUserId, userId } = useAuth();
  useRealtime({
    enabled: organization?.id != null,
    channels: ["schedule"],
    orgId: organization?.id ?? null,
  });
  const { lesson, kind } = Route.useSearch();
  const lessonDraft = lesson ? { name: lesson, type: kind ? TYPE_FOR_KIND[kind] : undefined } : undefined;
  const planes = usePlanes();
  const simulators = useSimulators();
  const rooms = useRooms();

  // Staff-only accounts land here with nothing to book, and that is correct: this
  // page seats YOU on a flight, and billing, currency, approved aircraft and
  // training all key off the seated person. An owner who only runs the school has
  // no rate and no currency to check.
  //
  // The copy has to be precise about WHY, because the obvious phrasings are both
  // wrong. "Your account doesn't have a role that can book" is false, staff book
  // constantly, from the board. But "book yourself from the board instead" is also
  // false: the board's pickers are role-filtered rosters, so a staff-only account
  // is on none of them and cannot be seated there either. The Flutter app reaches
  // the same place by a different route, its staff branch always picks somebody
  // else and offers no "for myself" checkbox. So on every surface the honest answer
  // is the same, a seat needs a flying role, and the fix is to grant yourself one.
  const staffOnly = isStaff(roles);

  // Only the roles that seat you on a flight count here, see `selfBookableTypes`.
  const bookable = selfBookableTypes(roles);
  const canBook = bookable.length > 0;
  const fleetCount =
    (planes.data?.length ?? 0) +
    (simulators.data?.length ?? 0) +
    (rooms.data?.length ?? 0);
  const hasFleet = fleetCount > 0;
  const fleetFetching =
    planes.isFetching || simulators.isFetching || rooms.isFetching;
  const fleetPending =
    !hasFleet &&
    (fleetFetching || planes.isPending || simulators.isPending || rooms.isPending);
  const fleetError = !hasFleet && (planes.isError || simulators.isError || rooms.isError);
  const noFleet = !hasFleet && !fleetPending && !fleetError;
  const fleetErrorObj = planes.error ?? simulators.error ?? rooms.error;
  const admin = isAdmin(roles);
  // A technician's only booking is taking an aircraft off the line, so the page
  // shouldn't call it "reserving an aircraft for yourself".
  const maintenanceOnly = isTechnician(roles) && bookable.length === 1;

  return (
    <div data-doc-shot={maintenanceOnly ? "me-book-maintenance" : undefined}>
      <PageHeader
        title="Book"
        subtitle={
          maintenanceOnly
            ? "Schedule maintenance and take an aircraft off the line."
            : "Reserve an aircraft for yourself."
        }
      />

      {!organization || orgUserId == null || userId == null ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={Building2}
              title="No active organization"
              body="Join or pick a flight school to book a reservation."
              docs="join-a-school"
            />
          </CardContent>
        </Card>
      ) : !canBook ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={CalendarPlus}
              graphic="book"
              title={staffOnly ? "Add a flying role to book yourself" : "Nothing to book yet"}
              body={
                staffOnly
                  ? "Booking yourself puts you in the seat, which needs a flying role. Add renter, student or instructor to your own account, then book here. Until then you can book other people from the schedule board."
                  : "Your account doesn't have a role that can book. Ask your organization to add one so you can book yourself."
              }
              docs="what-you-can-book"
              action={
                staffOnly ? (
                  <Button asChild>
                    <Link to="/people">Add a role to your account</Link>
                  </Button>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      ) : fleetPending ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">Loading aircraft...</CardContent>
        </Card>
      ) : fleetError ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState error={fleetErrorObj} onRetry={() => {
              void planes.refetch();
              void simulators.refetch();
              void rooms.refetch();
            }} />
          </CardContent>
        </Card>
      ) : noFleet ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={PlaneTakeoff}
              title="Add an aircraft first"
              body={
                admin
                  ? "Nothing is bookable until a tail is on the fleet. Add one, then come back here."
                  : "Nothing is bookable until your organization adds an aircraft."
              }
              docs="add-an-aircraft"
              action={
                admin ? (
                  <Button asChild>
                    <Link to="/aircraft">Add aircraft</Link>
                  </Button>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          <OpenSlotsCard />
          {!maintenanceOnly && <FindOpenSlotCard />}
          <BookingForm orgUserId={orgUserId} userId={userId} lesson={lessonDraft} />
        </div>
      )}
    </div>
  );
}
