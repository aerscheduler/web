import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  endOfMonth,
  endOfWeek,
  format,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ClipboardList, Plus, RefreshCw } from "lucide-react";
import { useLocations, useOrgUsers, useReservations, useResources } from "@/features/queries";
import { zonedStartOfDay, zonedEndOfDay, civilDateInZone } from "@/lib/timezone";
import { useTimeZone } from "@/lib/use-timezone";
import { resourceLabel, rolesOf, type Reservation, type Resource, type Role } from "@/types/api";
import { useAuth } from "@/lib/auth";
import {
  bookActionLabel,
  canSeeRoomLanes,
  canSeeSimulatorLanes,
  canSelfBook,
  canSeeShop,
  isStaff,
} from "@/lib/permissions";
import { orgSlotOffersEnabled } from "@/lib/slot-offers-enabled";
import { useMediaQuery } from "@/hooks/use-mobile";
import { PageHeader } from "@/components/page-header";
import { CalendarGridSkeleton, EmptyState, ErrorState } from "@/components/states";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TableView } from "@/components/table-view";
import { ListSearchBar, type FacetDef } from "@/components/list-filters";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useListQueryState, asFacetInts, validateListSearch } from "@/lib/list-query-state";
import { useRealtime } from "@/lib/realtime";
import {
  ScheduleControls,
  type ScheduleLayout,
  type ScheduleView,
} from "@/components/schedule/schedule-controls";
import type { ListTableSort } from "@/components/list-table";
import {
  ReservationListSkeleton,
  ReservationListTable,
  asGroupBy,
  asThenBy,
  useReservationGroups,
  type ReservationGroupBy,
} from "@/components/schedule/reservation-list-table";
import { LaneGrid, type BoardFocusTarget } from "@/components/schedule/lane-grid";
import { flyingDayFrameFromPolicy } from "@/components/schedule/hours";
import { WeekTimeGrid } from "@/components/schedule/week-time-grid";
import { MonthGrid } from "@/components/schedule/month-grid";
import { MonthAgenda } from "@/components/schedule/month-agenda";
import { AgendaList } from "@/components/schedule/agenda-list";
import { ScheduleCalendarSkeleton } from "@/components/schedule/calendar-skeleton";
import { ReservationDetailSheet } from "@/components/schedule/reservation-detail-sheet";
import { CancelReservationDialog } from "@/components/schedule/cancel-reservation-dialog";
import {
  ReservationForm,
  type ReservationDraft,
} from "@/components/schedule/reservation-form";
import { useReservationDetail } from "@/components/schedule/use-reservation-detail";
import { useScheduleDrag } from "@/components/schedule/use-schedule-drag";
import { DragCallout } from "@/components/schedule/drag-affordances";
import {
  BILLING_OPTIONS,
  RAMP_OPTIONS,
  hasBoardFilters,
  matchesBoardFilters,
  type BoardMarks,
} from "@/components/schedule/board-filters";
import { TYPE_LABEL, TYPE_ORDER } from "@/components/schedule/meta";
import { PendingOffersSheet } from "@/components/slot-offers/pending-offers-sheet";
import { SlotOfferDetailSheet } from "@/components/slot-offers/slot-offer-detail-sheet";
import { usePendingSlotOffers } from "@/features/slot-offers";
import { usePendingBookingRequests } from "@/features/booking-requests";
import { PendingBookingRequestsSheet } from "@/components/booking-requests/pending-requests-sheet";
import { deskBookingRequestChromeCount, livePublicRequestHolds, liveSlotOfferHolds } from "@/lib/slot-offer-holds";
import { BookingZoneBanner } from "@/components/schedule/booking-zone-banner";

/**
 * Facets that remove LANES from the board. Narrowing to two aircraft is honest because the rows
 * you didn't ask for are visibly gone, so nothing claims to be free that isn't.
 */
export const ROW_FACET_KEYS = ["resourceId", "locationId"] as const;

/**
 * Facets that mark BOOKINGS. These never remove anything: they dim non-matches so the
 * board's occupancy stays true. See `board-filters.ts` for why that distinction matters.
 */
export const BLOCK_FACET_KEYS = ["personId", "ramp", "billing", "type"] as const;

export const FACET_KEYS = [...ROW_FACET_KEYS, ...BLOCK_FACET_KEYS] as const;

export const Route = createFileRoute("/_authed/schedule")({
  /**
   * `reservation` is which booking the detail panel is showing. It stays OUTSIDE the
   * facet list on purpose. Facets are remembered in localStorage and restored on
   * the next visit, and a booking reopened days later is not something anyone
   * asked for. Held as a NUMBER because the router JSON-encodes strings, which
   * would spell it `?reservation=%221204%22`.
   */
  validateSearch: (s) => {
    const list = validateListSearch(s, [...FACET_KEYS]);
    const reservation = Number.parseInt(String(s.reservation ?? ""), 10);
    const validReservation =
      Number.isSafeInteger(reservation) && reservation > 0 && reservation <= 2147483647;
    const panel = typeof s.panel === "string" ? s.panel : undefined;
    return {
      ...list,
      ...(validReservation ? { reservation } : {}),
      ...(panel ? { panel } : {}),
    };
  },
  component: SchedulePage,
});

const FALLBACK_REFRESH_MS = 90_000;

function SchedulePage() {
  const { roles, orgUserId, userId, organization } = useAuth();
  const flyingDayFrame = flyingDayFrameFromPolicy(organization?.bookingPolicy);
  //Who may open a booking from the board, and as what.
  //
  //Staff dispatch: they assign other people, from a full picker.
  //
  //Everyone else self-books. The same form /me/book shows, in a modal, with them
  //already on it. This board used to be flatly read-only for them, which made the
  //calendar the one place in the product where clicking an empty Tuesday morning did
  //nothing at all: the Book page would take the reservation, the mobile app's calendar
  //takes it on a tap, and a student staring at the gap they wanted had to go find
  //another page and re-enter the slot by hand.
  const staff = isStaff(roles);
  const slotOffersOn = orgSlotOffersEnabled(organization);
  //Instructors too: the server returns them only the offers holding their own time, so a
  //cancel that put their slot on hold shows on the board with its Withdraw button, instead
  //of the time silently vanishing from the picker.
  const pendingOffersQ = usePendingSlotOffers(
    (staff || roles.includes("instructor")) && slotOffersOn
  );
  const pendingBookingRequestsQ = usePendingBookingRequests(staff);
  const [bookingRequestsOpen, setBookingRequestsOpenState] = React.useState(false);
  const tz = useTimeZone();
  const routeSearch = Route.useSearch();
  const { reservation: openReservationId, panel, ...listSearch } = routeSearch;

  React.useEffect(() => {
    if (panel === "booking-requests" && staff) {
      setBookingRequestsOpenState(true);
    }
  }, [panel, staff]);
  const slotOfferHolds = React.useMemo(
    () => [
      ...liveSlotOfferHolds(pendingOffersQ.data),
      ...livePublicRequestHolds(pendingBookingRequestsQ.data),
    ],
    [pendingOffersQ.data, pendingBookingRequestsQ.data]
  );
  const selfBooks =
    !staff && canSelfBook(roles) && orgUserId != null && userId != null;
  const canBook = staff || selfBooks;
  const navigate = Route.useNavigate();
  const navigateSearch = navigate as Parameters<typeof useListQueryState>[0]["navigate"];
  const { search, setSearch, debouncedQ, facets, setFacets } = useListQueryState({
    storageKey: "schedule",
    search: listSearch,
    navigate: navigateSearch,
    facetKeys: [...FACET_KEYS],
  });

  const setBookingRequestsOpen = React.useCallback(
    (open: boolean) => {
      setBookingRequestsOpenState(open);
      if (!open && panel === "booking-requests") {
        navigateSearch({
          search: ({ panel: _drop, ...rest }: Record<string, unknown>) => rest,
          replace: true,
        });
      }
    },
    [navigateSearch, panel]
  );

  // `replace`, always: stepping through bookings with ↑/↓ would otherwise stack a
  // history entry per record, and Back would walk the panel backwards one booking
  // at a time instead of leaving the board.
  //
  // Do not wrap this in startTransition. `selectedId` is the URL, and ↑/↓
  // (`useReservationDetail.step`) does findIndex on that id. A deferred write
  // leaves two keydowns on the same booking, so the second step is a no-op.
  const setOpenReservationId = React.useCallback(
    (id: number | null) => {
      navigateSearch({
        search: ({ reservation: _drop, ...rest }: Record<string, unknown>) =>
          id == null ? rest : { ...rest, reservation: id },
        replace: true,
      });
    },
    [navigateSearch]
  );
  const [day, setDayState] = React.useState<Date>(() => civilDateInZone(new Date(), tz.zone));
  // `tz.zone` resolves after auth + prefs load; the state above may have seeded
  // on the device fallback. Re-seed on every zone transition until the
  // dispatcher picks a day (then it is theirs, not today's). A boolean would
  // burn the one re-seed on the fallback before the field zone arrives, and
  // prefs load flips the zone twice (org, then scheduleTimeZoneMode).
  const dayTouched = React.useRef(false);
  const seededZone = React.useRef<string | null>(null);
  const setDay = React.useCallback((d: Date) => {
    dayTouched.current = true;
    setDayState(d);
  }, []);
  React.useEffect(() => {
    if (dayTouched.current || seededZone.current === tz.zone) return;
    seededZone.current = tz.zone;
    setDayState(civilDateInZone(new Date(), tz.zone));
  }, [tz.zone]);
  const [view, setView] = usePersistedState<ScheduleView>("view:schedule-range", "day");
  // Calendar or List. The range (Day, Week, Month), the search and the filters are shared.
  const [layoutRaw, setLayout] = usePersistedState<ScheduleLayout>("view:schedule-layout", "calendar");
  const layout: ScheduleLayout = layoutRaw === "list" ? "list" : "calendar";
  const [groupByRaw, setGroupBy] = usePersistedState<ReservationGroupBy>("view:schedule-group", "date");
  const groupBy = asGroupBy(groupByRaw);
  const [thenByRaw, setThenBy] = usePersistedState<ReservationGroupBy | null>("view:schedule-then", null);
  const thenBy = asThenBy(thenByRaw, groupBy);
  const [listSort, setListSort] = React.useState<ListTableSort | null>(null);
  const isDesktop = useMediaQuery("(min-width: 768px)");
  // The desktop schedule is always the dispatch board. Narrow browser widths keep
  // the agenda because the time grids need room for their lanes and drag targets.
  const showBoard = isDesktop;

  //The window we FETCH has to be the same calendar range we RENDER, and rendering is
  //pinned to the airport. Computing the bounds locally while positioning by airport time
  //puts a booking on the board that doesn't belong to that day at all: a 6am-UTC flight is
  //still the previous evening in Hawaii, and a locally-bounded fetch hands it to a grid
  //that then draws it under today.
  //
  //`day` is a picked calendar date, so its own local components are the date; the bounds
  //are then built as midnight-to-midnight IN THE FIELD'S ZONE. A day is padded by one on
  //each side and re-clipped by the grids, so a booking that straddles midnight anywhere in
  //the range is still fetched.
  const rangeDays =
    view === "month"
      ? [startOfWeek(startOfMonth(day)), endOfWeek(endOfMonth(day))]
      : view === "week"
        ? [startOfWeek(day), endOfWeek(day)]
        : [day, day];

  const [startISO, endISO] = [
    zonedStartOfDay(rangeDays[0], tz.zone).toISOString(),
    zonedEndOfDay(rangeDays[1], tz.zone).toISOString(),
  ];

  const resourceIds = asFacetInts(facets.resourceId);
  const locationIds = asFacetInts(facets.locationId);

  //Only the ROW facets are sent to the server. `q` deliberately is not: the board dims
  //non-matching bookings instead of dropping them, and it can't dim rows it was never
  //given. Matching runs in the browser over the range we already fetched. See
  //`board-filters.ts`. That also keeps one cache entry per date range rather than one per
  //filter permutation, which is what makes the 20s auto-refresh below worth anything.
  const q = useReservations(startISO, endISO, {
    resourceId: resourceIds,
    locationId: locationIds,
  });
  // Staff and technicians get the customer aircraft as rows too, because a shop's work has
  // to be somewhere on the board: a maintenance booking on one is how "N4521J is in for an
  // annual, Tuesday to Friday" gets written down. Pilots never see those rows, and the
  // server serves the shop only to the same set.
  const resourcesQ = useResources(canSeeShop(roles) ? { scope: "all" } : undefined);
  const locationsQ = useLocations();
  const peopleQ = useOrgUsers();

  const reservations = React.useMemo(() => q.data ?? [], [q.data]);
  const resources = useResolvedResources(resourcesQ.data, reservations, roles);

  //Drag-to-reschedule. Instantiated once here and handed to every grid, so the day board
  //and the week board share one set of rules, one optimistic write and one undo. See
  //`use-schedule-drag.ts`. Permission is decided per booking inside, not per role here: a
  //student may drag their own lesson even though they can't create one.
  //The roster is already loaded for the Personnel filter, and it is the only place the
  //client can see who has been grounded. A reservation's personnel carry just id and name.
  const groundedCrew = React.useCallback(
    (id: number) => {
      const ou = (peopleQ.data ?? []).find((p) => p.id === id);
      if (!ou?.grounded) return null;
      return {
        name: ou.user?.name ?? ou.identifier ?? `Member #${id}`,
        reason: ou.groundedReason ?? null,
      };
    },
    [peopleQ.data]
  );

  const drag = useScheduleDrag({
    zone: tz.zone,
    reservations,
    resources,
    roles,
    orgUserId,
    groundedCrew,
    slotOfferHolds,
  });

  // Live board: WebSocket invalidates reservation queries when anyone in the
  // org mutates the schedule. A slow interval remains as a safety net if a
  // message is missed. Skip both while dragging, a refetch mid-drag yanks the
  // block out from under the cursor.
  const dragBusyRef = React.useRef(false);
  dragBusyRef.current = drag.isBusy;

  const refetchRef = React.useRef(q.refetch);
  refetchRef.current = q.refetch;

  useRealtime({
    enabled: organization?.id != null,
    channels: ["schedule"],
    orgId: organization?.id ?? null,
    shouldApply: () => !dragBusyRef.current,
    onConnected: () => {
      if (!dragBusyRef.current) void refetchRef.current();
    },
  });

  React.useEffect(() => {
    const id = window.setInterval(() => {
      if (dragBusyRef.current) return;
      void refetchRef.current();
    }, FALLBACK_REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);

  // Narrow lanes when a resource/location facet is active (permission filter stays above).
  const filteredResources = React.useMemo(() => {
    let list = resources;
    if (resourceIds?.length)
      list = list.filter((r) => resourceIds.includes(r.id));
    if (locationIds?.length)
      // Match on the nested location relation. See the note in types/api.ts.
      list = list.filter((r) => r.location?.id != null && locationIds.includes(r.location.id));
    return list;
  }, [resources, resourceIds, locationIds]);

  //Which bookings the block filters mark. `null` when nothing is selected, so the board then
  //renders every block at full strength rather than treating "no filter" as "all match",
  //which would still pay for a Set on every render and every auto-refresh.
  //`debouncedQ` is undefined when blank (it was shaped for API params, where an empty `q`
  //should be omitted). Everything below treats "no search" as the empty string.
  const queryText = debouncedQ ?? "";
  const dimming = hasBoardFilters(facets, queryText);
  const matchedIds = React.useMemo(() => {
    if (!dimming) return null;
    //One `now` for the whole pass so "overdue" can't flip mid-list.
    const now = new Date();
    const ids = new Set<number>();
    for (const r of reservations) {
      if (matchesBoardFilters(r, facets, queryText, now)) ids.add(r.id);
    }
    return ids;
  }, [dimming, reservations, facets, queryText]);

  //The list drops what the filters don't match: unlike the board, it makes no claim about
  //the time between its rows, so leaving a non-match out can't make a slot look free.
  //The month grid fetches whole weeks, so its edges hold the neighbouring months' days; a
  //list titled September stops at September.
  const monthStart = view === "month" ? zonedStartOfDay(startOfMonth(day), tz.zone).getTime() : null;
  const monthEnd = view === "month" ? zonedEndOfDay(endOfMonth(day), tz.zone).getTime() : null;
  const inRange = React.useMemo(
    () =>
      monthStart == null || monthEnd == null
        ? reservations
        : reservations.filter((r) => Date.parse(r.end) > monthStart && Date.parse(r.start) < monthEnd),
    [reservations, monthStart, monthEnd]
  );
  const listed = React.useMemo(
    () => (matchedIds ? inRange.filter((r) => matchedIds.has(r.id)) : inRange),
    [inRange, matchedIds]
  );
  const { groups: listGroups, ordered: listOrdered } = useReservationGroups(listed, {
    groupBy,
    thenBy,
    sort: listSort,
    // The list is mostly read for what just happened: latest day and latest booking first.
    newestFirst: true,
  });

  const locationNames = React.useMemo(
    () => new Map((locationsQ.data ?? []).map((l) => [l.id, l.name])),
    [locationsQ.data]
  );

  const facetDefs = React.useMemo<FacetDef[]>(
    () => [
      {
        kind: "select",
        key: "resourceId",
        label: "Resource",
        allLabel: "All resources",
        multiple: true,
        //`hint` is searched as well as shown, so typing an airport in the Resource filter
        //surfaces every aircraft based there. The fleet list itself never says "KTEST".
        //Resources carry only a { id } location stub, so the name is looked up from the
        //locations list rather than read off the resource.
        options: resources.map((r) => ({
          value: String(r.id),
          label: resourceLabel(r).name,
          hint: r.location?.id != null ? locationNames.get(r.location.id) : undefined,
        })),
      },
      {
        kind: "select",
        key: "locationId",
        label: "Location",
        allLabel: "All locations",
        multiple: true,
        options: (locationsQ.data ?? []).map((l) => ({
          value: String(l.id),
          label: l.name,
        })),
      },
      {
        kind: "select",
        key: "personId",
        label: "Personnel",
        allLabel: "Anyone",
        multiple: true,
        //Everyone in the org, not just those rostered today. A dispatcher pins an
        //instructor and then pages through the week, and an option list rebuilt from the
        //visible day would drop out from under them when they stepped to a day off.
        //Role rides along as a searchable hint, so "instructor" narrows to the instructors
        //without anyone having to remember which of forty names those are.
        options: (peopleQ.data ?? [])
          .map((ou) => ({
            value: String(ou.id),
            label: ou.user?.name ?? ou.user?.email ?? `#${ou.id}`,
            hint: rolesOf(ou).join(" ") || undefined,
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      },
      {
        kind: "select",
        key: "ramp",
        label: "Ramp status",
        allLabel: "Any status",
        multiple: true,
        options: RAMP_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
      },
      {
        kind: "select",
        key: "billing",
        label: "Billing",
        allLabel: "Any billing",
        multiple: true,
        options: BILLING_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
      },
      {
        kind: "select",
        key: "type",
        label: "Type",
        allLabel: "All types",
        multiple: true,
        options: TYPE_ORDER.map((t) => ({ value: t, label: TYPE_LABEL[t] })),
      },
    ],
    [resources, locationsQ.data, locationNames, peopleQ.data]
  );

  // Modal state.
  const [formOpen, setFormOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<ReservationDraft>({ date: day });
  const focusSeqRef = React.useRef(0);
  const [focusBooking, setFocusBooking] = React.useState<BoardFocusTarget | null>(null);
  const [offersOpen, setOffersOpen] = React.useState(false);
  const [offerDetailId, setOfferDetailId] = React.useState<number | null>(null);
  const offerDetail = React.useMemo(
    () => pendingOffersQ.data?.find((o) => o.id === offerDetailId) ?? null,
    [pendingOffersQ.data, offerDetailId]
  );

  const {
    detail,
    open: detailOpen,
    setOpen: setDetailOpen,
    openDetail,
    cancelReservation: handleCancel,
    editing,
    setEditing,
    startEdit,
    cancelDialog,
    selectedId,
    step,
  } = useReservationDetail(layout === "list" ? listOrdered : reservations, {
    selectedId: openReservationId ?? null,
    setSelectedId: setOpenReservationId,
  });

  // Same DetailPanel dock as reservation detail: only one at a time.
  const openReservationDetail = React.useCallback(
    (r: Reservation) => {
      setOffersOpen(false);
      setOfferDetailId(null);
      openDetail(r);
    },
    [openDetail],
  );

  const openOfferDetail = React.useCallback((offerId: number) => {
    setDetailOpen(false);
    setOffersOpen(false);
    setOfferDetailId(offerId);
  }, [setDetailOpen]);

  const openHoldDetail = React.useCallback(
    (hold: { id: number; kind?: "slot_offer" | "public_request" }) => {
      if (hold.kind === "public_request") {
        setBookingRequestsOpen(true);
        return;
      }
      openOfferDetail(hold.id);
    },
    [openOfferDetail, setBookingRequestsOpen]
  );

  const openNew = () => {
    setDraft({ date: day });
    setFormOpen(true);
  };
  const openCreate = (d: ReservationDraft) => {
    setDraft(d);
    setFormOpen(true);
  };
  const handleReservationCreated = React.useCallback(
    (created: Reservation) => {
      // Repeating bookings return { seriesId, reservations, occurrences } without start/id.
      if (!created?.start || Number.isNaN(Date.parse(created.start))) return;
      const bookingDay = civilDateInZone(new Date(created.start), tz.zone);
      const bookingKey = format(bookingDay, "yyyy-MM-dd");
      if (view === "day") {
        if (bookingKey !== format(day, "yyyy-MM-dd")) setDay(bookingDay);
      } else if (
        bookingKey < format(rangeDays[0], "yyyy-MM-dd") ||
        bookingKey > format(rangeDays[1], "yyyy-MM-dd")
      ) {
        setDay(bookingDay);
      }
      if (layout === "calendar" && view === "day" && created.id != null) {
        setFocusBooking({
          id: created.id,
          start: created.start,
          end: created.end,
          resourceId: created.resource?.id ?? null,
          seq: ++focusSeqRef.current,
        });
      }
    },
    [tz.zone, view, layout, day, rangeDays, setDay]
  );

  // Clear any pending scroll target when changing view or layout so it never replays later.
  React.useEffect(() => {
    setFocusBooking(null);
  }, [view, layout]);

  // Deep-linked booking on initial mount (e.g. from onboarding "Open the schedule"):
  // jump to its day and scroll it into view once without hijacking normal block clicks.
  const initialDeepLinkIdRef = React.useRef<number | null>(openReservationId ?? null);
  React.useEffect(() => {
    const targetId = initialDeepLinkIdRef.current;
    if (
      targetId == null ||
      openReservationId !== targetId ||
      !detail?.start ||
      Number.isNaN(Date.parse(detail.start)) ||
      detail.id !== targetId
    ) {
      return;
    }
    initialDeepLinkIdRef.current = null;
    if (!dayTouched.current) {
      const bookingDay = civilDateInZone(new Date(detail.start), tz.zone);
      if (format(bookingDay, "yyyy-MM-dd") !== format(day, "yyyy-MM-dd")) {
        setDay(bookingDay);
      } else {
        dayTouched.current = true;
      }
    }
    if (layout === "calendar" && view === "day") {
      setFocusBooking({
        id: detail.id,
        start: detail.start,
        end: detail.end,
        resourceId: detail.resource?.id ?? null,
        seq: ++focusSeqRef.current,
      });
    }
  }, [openReservationId, detail, tz.zone, day, setDay, layout, view]);
  const selectDay = React.useCallback(
    (d: Date) => {
      setDay(d);
      setView("day");
    },
    [setDay, setView]
  );
  //Anyone who can't book at all still gets no click-to-create regions, rather than ones
  //that silently do nothing.
  const onCreate = canBook ? openCreate : undefined;
  //"New reservation" when you're dispatching someone else; ", Book a flight"or
  //"Schedule maintenance" for a technician, when the booking is your own.
  const bookLabel = staff ? "New reservation" : bookActionLabel(roles);
  //Spread onto every CREATE form on this page so the empty-slot click and "Book another
  //like this" can't drift into showing a member two different booking forms.
  const selfProps = selfBooks
    ? { variant: "self" as const, self: { orgUserId: orgUserId!, userId: userId! } }
    : {};

  const count = q.data ? reservations.length : null;

  //Spread into every view so all five stay in agreement about what is lit. A booking
  //dimmed on the lane board and solid in the agenda would be worse than not dimming.
  const marks: BoardMarks = { matchedIds, query: queryText, selectedId };

  return (
    <TableView>
      <TableView.Header>
        <PageHeader
          title="The Ramp"
          subtitle="Dispatch board for aircraft, instructors and students at a glance."
          actions={
            <>
              {staff && deskBookingRequestChromeCount(pendingBookingRequestsQ.data) > 0 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setDetailOpen(false);
                    setOfferDetailId(null);
                    setOffersOpen(false);
                    setBookingRequestsOpen(true);
                  }}
                >
                  <ClipboardList className="size-4" /> Booking requests
                </Button>
              )}
              {staff && slotOffersOn && (pendingOffersQ.data?.length ?? 0) > 0 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    // Same DetailPanel dock as reservation detail: only one at a time.
                    setDetailOpen(false);
                    setOfferDetailId(null);
                    setBookingRequestsOpen(false);
                    setOffersOpen(true);
                  }}
                >
                  <RefreshCw className="size-4" /> Pending offers
                </Button>
              )}
              {canBook && (
                <Button onClick={openNew}>
                  <Plus className="size-4" /> {bookLabel}
                </Button>
              )}
            </>
          }
        />

        <BookingZoneBanner />

        <ScheduleControls
          day={day}
          onDayChange={setDay}
          view={view}
          onViewChange={setView}
          zone={tz.zone}
          count={layout === "list" && count != null ? inRange.length : count}
          matchCount={matchedIds ? (layout === "list" ? listed.length : matchedIds.size) : null}
          layout={layout}
          onLayoutChange={setLayout}
        />
        <ListSearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search…"
          aria-label="Search schedule"
          facets={facetDefs}
          filterValues={facets}
          onFilterChange={setFacets}
        />
      </TableView.Header>

      <TableView.Body className="flex flex-col overflow-hidden">
        {layout === "list" && q.isPending ? (
          <ReservationListSkeleton groupBy={groupBy} thenBy={thenBy} className="min-h-0 flex-1" />
        ) : layout === "list" && !q.isError && reservations.length > 0 ? (
          <ReservationListTable
            label="Reservations"
            docShot="schedule-list"
            className="min-h-0 flex-1"
            groups={listGroups}
            groupBy={groupBy}
            onGroupByChange={setGroupBy}
            thenBy={thenBy}
            onThenByChange={setThenBy}
            sort={listSort}
            onSortChange={setListSort}
            selectedId={selectedId}
            onOpen={openReservationDetail}
          />
        ) : (
        <Card
          data-doc-shot="board-filters-dimmed"
          className="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
        >
          {q.isPending ||
          (view === "day" &&
            layout === "calendar" &&
            showBoard &&
            resourcesQ.isPending &&
            reservations.length === 0) ? (
            showBoard ? <ScheduleCalendarSkeleton view={view} /> : <CalendarGridSkeleton />
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : (layout === "list" ||
              (view === "day" && (!showBoard || filteredResources.length === 0))) &&
            reservations.length === 0 ? (
            resources.length > 0 && filteredResources.length === 0 && (resourceIds?.length || locationIds?.length) ? (
              <EmptyState
                graphic="dispatch"
                title="No matching resources"
                body="Your resource or location filters hid every lane on the board."
                action={
                  <Button
                    variant="outline"
                    onClick={() => setFacets({ ...facets, resourceId: [], locationId: [] })}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
            <EmptyState
              graphic="dispatch"
              title="Your dispatch board is clear"
              body="Book a reservation to see aircraft and instructors line up. Dual, solo, ground, sim and maintenance all appear here once they are on the calendar."
              docs="book-a-reservation"
              action={
                canBook && (
                  <Button onClick={openNew}>
                    <Plus className="size-4" /> {bookLabel}
                  </Button>
                )
              }
            />
            )
          ) : view === "month" ? (
            showBoard ? (
              <MonthGrid
                month={day}
                reservations={reservations}
                onView={openReservationDetail}
                onCreate={onCreate}
                onSelectDay={selectDay}
                {...marks}
              />
            ) : (
              <MonthAgenda
                reservations={reservations}
                onView={openReservationDetail}
                onEdit={startEdit}
                onCancel={handleCancel}
                {...marks}
              />
            )
          ) : view === "week" ? (
            showBoard ? (
              <WeekTimeGrid
                weekStart={startOfWeek(day)}
                reservations={reservations}
                slotOfferHolds={slotOfferHolds}
                flyingDayFrame={flyingDayFrame}
                onView={openReservationDetail}
                onCreate={onCreate}
                onSelectDay={selectDay}
                onOfferHoldClick={openHoldDetail}
                drag={drag}
                {...marks}
              />
            ) : (
              <AgendaList
                reservations={reservations}
                onView={openReservationDetail}
                onEdit={startEdit}
                onCancel={handleCancel}
                {...marks}
              />
            )
          ) : showBoard ? (
            <LaneGrid
              day={day}
              resources={filteredResources}
              reservations={reservations}
              slotOfferHolds={slotOfferHolds}
              flyingDayFrame={flyingDayFrame}
              focusBooking={focusBooking}
              onFocused={(seq) => setFocusBooking((cur) => (cur?.seq === seq ? null : cur))}
              onView={openReservationDetail}
              onEdit={startEdit}
              onCancel={handleCancel}
              onCreate={onCreate}
              onOfferHoldClick={openHoldDetail}
              drag={drag}
              {...marks}
            />
          ) : (
            <AgendaList
              reservations={reservations}
              onView={openReservationDetail}
              onEdit={startEdit}
              onCancel={handleCancel}
              {...marks}
            />
          )}
        </Card>
        )}
      </TableView.Body>

      {/* One form, two audiences. See ReservationForm. A member gets the SAME component
          /me/book renders, with themselves already seated on the booking, drawn as a
          modal so the slot they clicked isn't traded for a page navigation. */}
      {canBook && (
        <ReservationForm
          open={formOpen}
          onOpenChange={setFormOpen}
          draft={draft}
          onCreated={handleReservationCreated}
          presentation="modal"
          {...selfProps}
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


      {/* One callout for every board. It's a viewport overlay that follows the cursor, not
          something a lane owns, so it can't be clipped by the board or change its layout. */}
      <DragCallout drag={drag} />

      <CancelReservationDialog {...cancelDialog} />
      {staff && (
        <PendingBookingRequestsSheet
          open={bookingRequestsOpen}
          onOpenChange={setBookingRequestsOpen}
        />
      )}
      {staff && slotOffersOn && (
        <PendingOffersSheet
          open={offersOpen}
          onOpenChange={setOffersOpen}
          onSelectOffer={openOfferDetail}
        />
      )}

      {/* Instructors too, for the holds on their own time (the only ones they are sent). */}
      {(staff || roles.includes("instructor")) && slotOffersOn && (
        <SlotOfferDetailSheet
          offer={offerDetail}
          open={offerDetail != null}
          onOpenChange={(open) => {
            if (!open) setOfferDetailId(null);
          }}
        />
      )}

      <ReservationDetailSheet
        reservation={detail}
        open={detailOpen}
        onOpenChange={(open) => {
          if (open) {
            setOffersOpen(false);
            setOfferDetailId(null);
          }
          setDetailOpen(open);
        }}
        onCancel={handleCancel}
        onEdit={startEdit}
        onStep={step}
      />
    </TableView>
  );
}

/**
 * The lane grid needs a resource list even when `/resources` is empty or slow,
 * so merge the fleet endpoint with any resources embedded on the reservations,
 * then drop the lanes this role has no business scanning.
 *
 * The filter lives here, at the single data source, rather than in each grid:
 * only the day board draws lanes, and this way the rule is stated once. It
 * filters LANES only. Every member still sees the whole org's bookings, and
 * the lane grid folds any reservation whose lane is missing into its "Other"
 * row so nothing is silently dropped.
 */
function useResolvedResources(
  fromApi: Resource[] | undefined,
  reservations: Reservation[],
  roles: Role[]
): Resource[] {
  return React.useMemo(() => {
    const byId = new Map<number, Resource>();
    for (const r of fromApi ?? []) byId.set(r.id, r);
    for (const res of reservations) {
      if (res.resource && !byId.has(res.resource.id)) byId.set(res.resource.id, res.resource);
    }
    return [...byId.values()].filter((r) => canSeeLane(r, roles));
  }, [fromApi, reservations, roles]);
}

/**
 * Which resource lanes a role sees. Mirrors the Flutter calendar's `canSee*`
 * getters: planes for everyone, rooms and sims only for the instruction roles
 * (a renter's or technician's board is planes-only).
 */
function canSeeLane(r: Resource, roles: Role[]): boolean {
  switch (resourceLabel(r).kind) {
    case "Room":
      return canSeeRoomLanes(roles);
    case "Simulator":
      return canSeeSimulatorLanes(roles);
    default:
      return true;
  }
}
