import * as React from "react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { addDays, endOfDay, format, parseISO, startOfDay } from "date-fns";
import {
  BadgeCheck,
  CalendarClock,
  CalendarPlus,
  Check,
  CircleDollarSign,
  ClipboardPlus,
  Megaphone,
  PlaneTakeoff,
  Receipt,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  Wallet,
  Wrench,
} from "lucide-react";
import { hasActiveOrg, useAuth } from "@/lib/auth";
import {
  isIncompleteFlightGroundedReason,
  isUnpaidInvoicesGroundedReason,
} from "@/lib/grounding";
import { useRealtime } from "@/lib/realtime";
import { bookActionLabel, bookingNouns } from "@/lib/permissions";
import {
  useAnnouncements,
  useMarkAnnouncementSeen,
  useMember,
  useMemberInvoices,
  useMyBillingSettings,
  useMyCurrencies,
  useUserReservations,
} from "@/features/queries";
import type { Reservation, Role } from "@/types/api";
import { resourceLabel } from "@/types/api";
import { PageHeader } from "@/components/page-header";
import { OpenSlotsCard } from "@/components/slot-offers/open-slots-card";
import { StatCard, StatGrid } from "@/components/stat-card";
import { CalendarGridSkeleton, EmptyState, ErrorState } from "@/components/states";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import { ReservationCard } from "@/components/me/reservation-card";
import { currencyAttention } from "@/components/me/currency";
import { WeatherBadge } from "@/components/weather-badge";
import { ReservationDetailSheet } from "@/components/schedule/reservation-detail-sheet";
import { CancelReservationDialog } from "@/components/schedule/cancel-reservation-dialog";
import { ReservationForm } from "@/components/schedule/reservation-form";
import { findPendingCloseOutFlight, isVisibleOnDashboard } from "@/components/schedule/close-out";
import { InstructionPartnersCard } from "@/components/me/instruction-partners-card";
import { MyHoursCard } from "@/components/me/my-hours-card";
import { FindOpenSlotCard } from "@/components/book/find-open-slot-card";
import { useReservationDetail } from "@/components/schedule/use-reservation-detail";
import { AddFundsDialog } from "@/components/me-money/add-funds-dialog";
import { MemberOwnerSections, OutsideOwnerHome, OwnerActions } from "@/components/owner/owner-home";
import { MaintenanceQueueCard, MyJobsCard, useTechnicianHome } from "@/components/me/technician-home";
import { LogSquawkModal } from "@/components/maintenance/log-squawk-modal";
import { WorkOrderFormModal } from "@/components/maintenance/work-order-form-modal";

export const Route = createFileRoute("/_authed/me/")({
  beforeLoad: () => {
    if (!hasActiveOrg()) {
      throw redirect({ to: "/me/logbook" });
    }
  },
  component: HomePage,
});

/**
 * Everybody's home. A member who also owns an aircraft here gets its sections below their day;
 * an aircraft owner from outside the organization gets only those, in the same layout.
 */
function HomePage() {
  const { outsideOwner } = useAuth();
  return outsideOwner ? <OutsideOwnerHome /> : <MyDayPage />;
}

const HORIZON_DAYS = 30;
const MAX_UPCOMING = 6;

function MyDayPage() {
  const { user, organization, membership, userId, orgUserId, roles } = useAuth();
  useRealtime({
    enabled: organization?.id != null,
    channels: ["schedule"],
    orgId: organization?.id ?? null,
  });
  const [addFundsOpen, setAddFundsOpen] = React.useState(false);
  const [squawkOpen, setSquawkOpen] = React.useState(false);
  const [workOrderOpen, setWorkOrderOpen] = React.useState(false);
  const tech = useTechnicianHome();

  const selfMemberQ = useMember(orgUserId);
  const selfMember = selfMemberQ.data ?? membership;
  const isGrounded = selfMember?.grounded === true;
  const groundedIncompleteFlight =
    isGrounded && isIncompleteFlightGroundedReason(selfMember?.groundedReason);
  const groundedUnpaidInvoices =
    isGrounded && isUnpaidInvoicesGroundedReason(selfMember?.groundedReason);

  const now = new Date();
  const startISO = startOfDay(
    addDays(now, groundedIncompleteFlight ? -60 : -1)
  ).toISOString();
  const endISO = endOfDay(addDays(now, HORIZON_DAYS)).toISOString();

  const reservationsQ = useUserReservations(userId, startISO, endISO);
  // Voided bills are not owed: the unpaid list includes them unless told otherwise.
  const invoicesQ = useMemberInvoices(orgUserId, { paid: false, voided: false });
  const billingQ = useMyBillingSettings();
  const currenciesQ = useMyCurrencies();
  const announcementsQ = useAnnouncements();
  const markSeen = useMarkAnnouncementSeen();

  const reservations = React.useMemo(() => reservationsQ.data ?? [], [reservationsQ.data]);
  const bookLabel = bookActionLabel(roles);
  const bookings = bookingNouns(roles);
  // Same detail sheet the dispatch board opens, cancel and the ramp-out /
  // ramp-in / close-out flow behave identically here.
  // No `onStep` and no URL param: My day is a dashboard, not one ordered list, so
  // there is no "next record" for ↑/↓ to mean and nothing worth linking to.
  const {
    detail,
    open,
    setOpen,
    openDetail,
    cancelReservation,
    editing,
    setEditing,
    startEdit,
    cancelDialog,
    selectedId,
  } = useReservationDetail(reservations);

  if (organization === null) {
    return (
      <div>
        <PageHeader title={`Good ${daypart()}, ${firstName(user?.name)}`} />
        <Card>
          <EmptyState
            icon={UserRound}
            title="You're not in an organization yet"
            body="Accept an invite or ask your organization's admin to add you, and your schedule, invoices and currencies will show up here."
            docs="join-a-school"
          />
        </Card>
      </div>
    );
  }

  const upcoming = reservations
    .filter((r) => isVisibleOnDashboard(r, now))
    .sort((a, b) => a.start.localeCompare(b.start));
  const pendingCloseOutFlight = findPendingCloseOutFlight(reservations, now, orgUserId);
  const next = upcoming[0] as Reservation | undefined;
  const nextResource = next?.resource ? resourceLabel(next.resource).name : undefined;

  const outstanding = (invoicesQ.data ?? []).reduce((sum, i) => sum + (i.total ?? 0), 0);
  const ledgerOn = billingQ.data?.ledgerEnabled === true;
  const accountBalance = billingQ.data?.balanceCents ?? 0;

  // Standing comes from the server's own flags, not a client-side date window.
  const att = currencyAttention(currenciesQ.data);

  const announcements = [...(announcementsQ.data ?? [])]
    .filter((a) => !a.seenAt)
    .filter((a) => !a.expireAt || parseISO(a.expireAt).getTime() >= now.getTime())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 2);

  const owesSomething = outstanding > 0 || (ledgerOn && accountBalance < 0);

  const nextStat = (
    <StatCard
      label={`Next ${bookings.one}`}
      value={next ? format(parseISO(next.start), "EEE h:mm a") : "None"}
      hint={next ? (nextResource ?? "Unassigned") : "Nothing on the books"}
      icon={PlaneTakeoff}
      loading={reservationsQ.isLoading}
      to="/me/schedule"
    />
  );
  const upcomingStat = (
    <StatCard
      label={`Upcoming ${bookings.many}`}
      value={upcoming.length}
      hint={`next ${HORIZON_DAYS} days`}
      icon={CalendarClock}
      loading={reservationsQ.isLoading}
      to="/me/schedule"
    />
  );
  /* An unpaid bill comes first, account or not: a shop work order is billed outside the
     account, and a card reading "Credit on account" while it sat unpaid hid it. */
  const moneyStat =
    ledgerOn && (invoicesQ.data?.length ?? 0) === 0 ? (
      <StatCard
        label="Account balance"
        value={formatMoney(accountBalance)}
        hint={
          accountBalance >= 0
            ? "Credit on account"
            : "Amount owed on account"
        }
        icon={Receipt}
        accent={accountBalance < 0 ? "warning" : "success"}
        loading={billingQ.isLoading}
        to="/me/invoices"
      />
    ) : (
      <StatCard
        label="Outstanding balance"
        // Everything owed: the unpaid bills, and at an account school what the account owes
        // too, so the headline is never less than the member owes.
        value={formatMoney(outstanding + (ledgerOn && accountBalance < 0 ? -accountBalance : 0))}
        hint={`${invoicesQ.data?.length ?? 0} unpaid ${
          (invoicesQ.data?.length ?? 0) === 1 ? "invoice" : "invoices"
        }${
          ledgerOn && accountBalance !== 0
            ? accountBalance > 0
              ? ` · ${formatMoney(accountBalance)} on account`
              : ` + ${formatMoney(-accountBalance)} owed on account`
            : ""
        }`}
        icon={Receipt}
        accent={owesSomething ? "warning" : "success"}
        loading={invoicesQ.isLoading}
        to="/me/invoices"
        search={ledgerOn ? { tab: "invoices" } : undefined}
      />
    );
  const currencyStat = (
    <StatCard
      label="Currency status"
      value={att.attention === 0 ? "All current" : `${att.attention} need attention`}
      hint={
        att.attention === 0
          ? "medicals, reviews, checkouts"
          : [
              att.expired > 0 ? `${att.expired} expired` : null,
              att.expiring > 0 ? `${att.expiring} expiring` : null,
              att.notSignedOff > 0 ? `${att.notSignedOff} not signed off` : null,
            ]
              .filter(Boolean)
              .join(" · ")
      }
      icon={att.attention === 0 ? BadgeCheck : ShieldCheck}
      accent={att.attention > 0 ? "warning" : "success"}
      loading={currenciesQ.isLoading}
      to="/me/currencies"
    />
  );

  // The shop's figures, read only for a technician (see `useTechnicianHome`).
  const jobs = tech.jobs;
  const inHangar = jobs.filter((w) => w.status === "received" || w.status === "in_progress").length;
  const waiting = jobs.filter((w) => w.status === "waiting_owner" || w.status === "waiting_parts").length;
  const myJobsStat = (
    <StatCard
      label="My jobs"
      value={jobs.length}
      hint={
        jobs.length === 0
          ? "Nothing assigned to you"
          : [inHangar > 0 ? `${inHangar} in the hangar` : null, waiting > 0 ? `${waiting} waiting` : null]
              .filter(Boolean)
              .join(" · ") || "None in the hangar yet"
      }
      icon={Wrench}
      loading={tech.jobsQ.isLoading}
      to="/maintenance"
      search={{ view: "work-orders", assigned: "me" }}
    />
  );
  const grounding = tech.squawks.filter((s) => s.grounding).length;
  const openSquawksStat = (
    <StatCard
      label="Open squawks"
      value={tech.squawks.length}
      hint={tech.squawks.length === 0 ? "All clear" : grounding > 0 ? `${grounding} grounding` : "Across the fleet"}
      icon={TriangleAlert}
      accent={tech.squawks.length > 0 ? "warning" : "success"}
      loading={tech.squawksQ.isLoading}
      to="/maintenance"
      search={{ view: "open" }}
    />
  );
  const overdue = tech.reminders.filter((r) => r.due?.status === "overdue").length;
  const inspectionsDueStat = (
    <StatCard
      label="Inspections due"
      value={tech.reminders.length}
      hint={
        tech.reminders.length === 0
          ? "None overdue or due soon"
          : overdue > 0
            ? `${overdue} overdue`
            : "Due soon"
      }
      icon={CalendarClock}
      accent={tech.reminders.length > 0 ? "warning" : "success"}
      loading={tech.remindersQ.isLoading}
      // Exactly what the card counts: the Inspections board as a status queue, overdue and due soon.
      to="/maintenance"
      search={{ view: "aircraft", group: "status", status: "overdue,dueSoon" }}
    />
  );

  const scheduleCard = (
    <Card className="relative transition-colors hover:bg-muted/30">
      <Link
        to="/me/schedule"
        aria-label="Open my schedule"
        className="absolute inset-0 z-0 rounded-xl"
      />
      <CardHeader className="relative z-10 flex-row items-center justify-between pointer-events-none">
        <CardTitle>Today &amp; upcoming</CardTitle>
        <span className="text-sm font-medium text-primary">Schedule</span>
      </CardHeader>
      <CardContent className="relative z-10 pt-0 pointer-events-none">
        {reservationsQ.isPending ? (
          <CalendarGridSkeleton />
        ) : reservationsQ.isError ? (
          <div className="pointer-events-auto">
            <ErrorState error={reservationsQ.error} onRetry={() => reservationsQ.refetch()} />
          </div>
        ) : upcoming.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={`No upcoming ${bookings.many}`}
            body={`${bookLabel} and it'll show up here.`}
            action={
              <div className="pointer-events-auto">
                <Button variant="outline" asChild>
                  <Link to="/me/book">
                    <CalendarPlus className="size-4" /> {bookLabel}
                  </Link>
                </Button>
              </div>
            }
          />
        ) : (
          <>
            {/* Pre-flight weather for the NEXT flight only, sitting directly above it.
                Hides itself entirely when the location isn't geocoded or the lookup
                fails, so the list closes up as if it were never here. */}
            {next && (
              <div className="pointer-events-auto">
                <WeatherBadge
                  // The RESERVATION's location, not the resource's, the API returns
                  // `resource.location` as a bare { id } stub with no address, so the
                  // badge would never have coordinates to look weather up with.
                  location={(next as unknown as { location?: unknown }).location}
                  start={next.start}
                  timeZone={next.timeZoneName}
                  className="mb-3"
                />
              </div>
            )}
            <div className="pointer-events-auto max-h-[min(28rem,50vh)] overflow-y-auto">
              <ul className="space-y-2">
                {upcoming.slice(0, MAX_UPCOMING).map((r) => (
                  <li key={r.id}>
                    <ReservationCard
                      r={r}
                      showDate
                      onOpen={openDetail}
                      selected={r.id === selectedId}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );

  const quickActions = (
    <Card>
      <CardHeader>
        <CardTitle>Quick actions</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 pt-0">
        {/* The shop's two verbs, the same two the + menu offers under Maintenance. */}
        {tech.jobsOn && (
          <Button className="justify-start" onClick={() => setWorkOrderOpen(true)}>
            <Wrench className="size-4" /> Open a work order
          </Button>
        )}
        {tech.technician && (
          <Button variant="outline" className="justify-start" onClick={() => setSquawkOpen(true)}>
            <ClipboardPlus className="size-4" /> Log a squawk
          </Button>
        )}
        <Button asChild variant={tech.jobsOn ? "outline" : "default"} className="justify-start">
          <Link to="/me/book">
            <CalendarPlus className="size-4" /> {bookLabel}
          </Link>
        </Button>
        <Button asChild variant="outline" className="justify-start">
          <Link to="/me/schedule">
            <CalendarClock className="size-4" /> Schedule
          </Link>
        </Button>
        {/* Somebody who only fixes aircraft has no bills of their own to look at, unless they
            owe for work on an aircraft they own here. */}
        {(!tech.techOnly || owesSomething) && (
          <Button asChild variant="outline" className="justify-start">
            <Link to="/me/invoices">
              <Wallet className="size-4" /> Billing
            </Link>
          </Button>
        )}
        {ledgerOn && orgUserId != null && !tech.techOnly && (
          <Button
            variant="outline"
            className="justify-start"
            onClick={() => setAddFundsOpen(true)}
          >
            <CircleDollarSign className="size-4" /> Add funds
          </Button>
        )}
        {/* Renders nothing unless you own an aircraft here. */}
        <OwnerActions />
      </CardContent>
    </Card>
  );

  return (
    <div>
      <PageHeader
        title={`Good ${daypart()}, ${firstName(user?.name)}`}
        subtitle={`${roleSummary(roles)} · ${organization.name} · ${format(now, "EEEE, MMM d")}`}
      />

      {isGrounded && (
        <div
          role="status"
          data-testid="me-grounded-banner"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-500"
            />
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                {groundedIncompleteFlight
                  ? "Finish close-out to book again"
                  : groundedUnpaidInvoices
                    ? "Booking paused for unpaid invoices"
                    : "Booking paused"}
              </p>
              <p className="text-muted-foreground">
                {groundedIncompleteFlight
                  ? "You have an incomplete flight awaiting close-out. Once completed, you can book again automatically."
                  : groundedUnpaidInvoices
                    ? "Pay your open balance to lift the hold automatically."
                    : selfMember?.groundedReason?.trim() ||
                      "Contact your organization for details."}
              </p>
            </div>
          </div>
          {groundedIncompleteFlight ? (
            pendingCloseOutFlight ? (
              <Button
                size="sm"
                onClick={() => openDetail(pendingCloseOutFlight)}
              >
                Finish close-out
              </Button>
            ) : (
              <Button size="sm" variant="outline" asChild>
                <Link to="/me/schedule">View schedule</Link>
              </Button>
            )
          ) : groundedUnpaidInvoices ? (
            <Button size="sm" variant="outline" asChild>
              <Link to="/me/invoices">View invoices</Link>
            </Button>
          ) : null}
        </div>
      )}

      <StatGrid>
        {tech.techOnly ? (
          // Somebody who only fixes aircraft: their jobs and what the fleet owes, not a
          // pilot's balance and currencies (the phone's technician persona, same four questions).
          <>
            {tech.jobsOn && myJobsStat}
            {openSquawksStat}
            {inspectionsDueStat}
            {nextStat}
          </>
        ) : tech.technician ? (
          // A technician who also flies keeps the flying day and swaps the bare booking count
          // for the jobs they are on.
          <>
            {nextStat}
            {tech.jobsOn ? myJobsStat : upcomingStat}
            {moneyStat}
            {currencyStat}
          </>
        ) : (
          <>
            {nextStat}
            {upcomingStat}
            {moneyStat}
            {currencyStat}
          </>
        )}
      </StatGrid>

      {/* Hidden for anyone with nothing open, and for organizations with slot offers off. */}
      <OpenSlotsCard className="mt-5" />

      {announcements.length > 0 && (
        <div className="mt-5 space-y-3">
          {announcements.map((a) => (
            <Card key={a.id} className="border-primary/30 bg-primary/5 p-4">
              <div className="flex items-start gap-3">
                <Link
                  to="/operations/announcements"
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Megaphone className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-medium">{a.title}</div>
                    <p className="mt-0.5 text-sm text-muted-foreground">{a.message}</p>
                  </div>
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  data-testid={`announcement-got-it-${a.id}`}
                  disabled={markSeen.isPending}
                  onClick={() => void markSeen.mutateAsync(a.id)}
                >
                  <Check className="size-4" />
                  Got it
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tech.techOnly ? (
        // The work first: their jobs beside the actions, then what the fleet owes beside
        // the maintenance they are booked on.
        <div className="mt-5 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          {tech.jobsOn ? (
            <MyJobsCard home={tech} onNew={() => setWorkOrderOpen(true)} />
          ) : (
            <MaintenanceQueueCard home={tech} onLogSquawk={() => setSquawkOpen(true)} />
          )}
          {quickActions}
          {tech.jobsOn && <MaintenanceQueueCard home={tech} onLogSquawk={() => setSquawkOpen(true)} />}
          {scheduleCard}
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            {scheduleCard}
            {quickActions}

            <FindOpenSlotCard compact />
            <MyHoursCard />

            {/* Renders nothing unless you instruct or study. */}
            <InstructionPartnersCard />
          </div>

          {/* A technician who also flies: the shop work under their own day. */}
          {tech.technician && (
            <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
              {tech.jobsOn && <MyJobsCard home={tech} onNew={() => setWorkOrderOpen(true)} />}
              <MaintenanceQueueCard home={tech} onLogSquawk={() => setSquawkOpen(true)} />
            </div>
          )}
        </>
      )}

      {/* Renders nothing unless you own an aircraft here. */}
      <MemberOwnerSections />

      {ledgerOn && orgUserId != null && (
        <AddFundsDialog
          orgUserId={orgUserId}
          open={addFundsOpen}
          onOpenChange={setAddFundsOpen}
        />
      )}

      {editing && (
        <ReservationForm
          open
          onOpenChange={(o) => !o && setEditing(null)}
          draft={{ date: new Date(editing.start) }}
          editing={editing}
        />
      )}

      {tech.technician && <LogSquawkModal open={squawkOpen} onOpenChange={setSquawkOpen} />}
      {tech.jobsOn && <WorkOrderFormModal open={workOrderOpen} onOpenChange={setWorkOrderOpen} />}

      <CancelReservationDialog {...cancelDialog} />

      <ReservationDetailSheet
        reservation={detail}
        open={open}
        onOpenChange={setOpen}
        onCancel={cancelReservation}
        onEdit={startEdit}
      />
    </div>
  );
}

function firstName(name?: string | null) {
  return name?.trim().split(/\s+/)[0] ?? "there";
}

function daypart() {
  const h = new Date().getHours();
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}

function roleSummary(roles: Role[]): string {
  if (roles.length === 0) return "Member";
  return roles
    .slice(0, 2)
    .map((r) => r.charAt(0).toUpperCase() + r.slice(1))
    .join(" · ");
}
