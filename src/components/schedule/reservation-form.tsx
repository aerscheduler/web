import { billingCurrencyLabel, PACKAGE_PRICE_MINIMUM_MINOR, parseMoneyInput } from "@/lib/billing-currency";
import * as React from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { Ban, Loader2, Plus, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import {
  useCreateBookingRequest,
  useMyBookingApprovalPolicy,
} from "@/features/booking-requests";
import {
  useBilling,
  useApprovedResources,
  useCreateReservation,
  useLocations,
  useMembers,
  useMyInstructionPartners,
  useOrgUsers,
  usePendingInvitations,
  useRatings,
  useReservation,
  useResources,
  useSquawks,
  useUpdateReservation,
  useUpdateRoles,
  useCandidateLessons,
} from "@/features/queries";
import { InviteModal } from "@/components/people/invite-modal";
import {
  deskTypeFor,
  emptySideText,
  inviteOptions,
  invitesForSide,
  sideNoun,
  sideRole,
  type PeopleSide,
  type SideCounts,
} from "./people-availability";
import {
  resourceLabel,
  type CreateReservationInput,
  type OrganizationUser,
  type Role,
  type Reservation,
  type ReservationType,
  type Resource,
  type Squawk,
  type WorkOrder,
} from "@/types/api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  isIncompleteFlightGroundedReason,
  isUnpaidInvoicesGroundedReason,
} from "@/lib/grounding";
import {
  canViewSquawks,
  deskDefaultReservationType,
  isInstructor as hasInstructorRole,
  isStudent as hasStudentRole,
  isAdmin,
  isRenter,
  isStaff,
  isTechnician,
  canOpenWorkOrders,
  reservationTypesForRoles,
  selfBookableTypes,
} from "@/lib/permissions";
import {
  BookingTechniciansField,
  MaintenanceJobField,
  useApplyMaintenanceJob,
  useBookingJob,
  type MaintenanceJobChoice,
} from "@/components/maintenance/maintenance-job-field";
import { NextLessonHint } from "@/components/training/next-lesson-hint";
import { GraduationCap } from "lucide-react";
import { ResponsiveModal } from "@/components/responsive-modal";
import { EmptyState, ErrorState } from "@/components/states";
import { DocsHint } from "@/components/docs-hint";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox, type ComboAction, type ComboOption } from "@/components/combobox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, formatMoney } from "@/lib/utils";
import { dateKeyInZone, zonedWallClockToUtc } from "@/lib/timezone";
import { useTimeZone } from "@/lib/use-timezone";
import { NotifyIfOpens } from "@/components/slot-offers/notify-if-opens";
import { VideoCallField } from "@/components/schedule/video-call-field";
import { hasVideoCall, NO_VIDEO_CALL, videoCallInput, type VideoCallChoice } from "@/components/schedule/video-call";
import { DOT_CLASS, typeLabel } from "./meta";
import { SmartTimeRange } from "./smart-time-range";
import { OvernightMinimumNotice } from "./overnight-notice";
import { ResourcePapersButton } from "@/components/aircraft/detail/resource-papers";
import { BookingZoneBanner } from "./booking-zone-banner";
import {
  RecurrenceField,
  defaultRecurrence,
  toRecurrenceInput,
  type RecurrenceState,
} from "./recurrence-field";

import {
  NO_BOOKING_TIME_POLICY,
  TYPE_REQUIREMENTS,
  bookingTimePolicyOf,
  buildReservationInput,
  maxForSide,
  resolveLocationId,
  resourceMatchesType,
  personnelProblemForType,
  sideRequirementHint,
  validateTimeRange,
  type PersonnelSide,
} from "./reservation-shared";

/** Resolve a member combobox value (org-user id) to that person's USER id. */
function userIdOf(list: OrganizationUser[] | undefined, orgUserId: string): number | null {
  if (!orgUserId) return null;
  return list?.find((m) => String(m.id) === orgUserId)?.user?.id ?? null;
}


export type ReservationDraft = {
  date: Date;
  resourceId?: number;
  start?: string; // "HH:mm"
  end?: string; // "HH:mm"
  /**
   * The type the click implied, a room lane means a ground lesson, a simulator lane a sim
   * session. Only honoured when the caller may actually create it; otherwise the role's own
   * default stands. See `typeForResource`.
   */
  type?: ReservationType;
  /**
   * Notes to start with. My training's "Book a lesson" names the lesson here, so the
   * instructor sees what the student is coming in for without opening their record.
   */
  notes?: string;
};

/**
 * What a member's booking is called. They never see a title field, dispatch names
 * bookings, and "N172TS · Dual" is what anyone would have typed.
 */
function autoTitle(resource: Resource | undefined, type: ReservationType): string {
  const name = resource ? resourceLabel(resource).name : "";
  // "·" rather than an em dash: this string is STORED as the booking's title and read by
  // every member, and the app already uses the middot as its separator elsewhere.
  return name ? `${name} · ${typeLabel(type)}` : typeLabel(type);
}

/**
 * `exclude` drops members already assigned to another side of this booking. Someone
 * holding both the instructor and student roles shows up in both rosters, so without
 * it dispatch can put one person in two seats, which the server rejects, and which
 * could never be closed out anyway: a review confirmation is keyed on the person, so
 * they sign off once while the close-out waits on two.
 */
function memberOptions(
  rows: OrganizationUser[] | undefined,
  exclude?: ReadonlySet<string>,
  markGrounded = false
): ComboOption[] {
  return (rows ?? [])
    .filter((ou) => !exclude?.has(String(ou.id)))
    .map((ou) => {
      const baseHint = ou.identifier ?? undefined;
      const hint =
        markGrounded && ou.grounded
          ? baseHint
            ? `${baseHint} · Grounded`
            : "Grounded"
          : baseHint;
      return {
        value: String(ou.id),
        label: ou.user?.name ?? ou.identifier ?? `Member #${ou.id}`,
        hint,
      };
    });
}

/**
 * One personnel side, which may hold several people.
 *
 * The FIRST person is the side's own single-select; anyone beyond them is added below it.
 * That is a modelling choice, not a UI shortcut, the leading payer is meaningful. They
 * are the one billed when the organization's rule for a charge is "one person pays", and
 * they take the leftover cent of an uneven division, so the server's payer ordering
 * depends on knowing who is first. A flat list would throw that away.
 *
 * Two exclusion sets, and they answer different questions. `assignedElsewhere` keeps
 * somebody already seated on ANOTHER side out (one person can't be both the instructor
 * and a student, the server rejects it, and it could never be closed out because a
 * review confirmation is keyed on the person). `takenOnSide` keeps this side's own
 * pickers from offering the same person twice.
 */
function PeopleOnSide({
  label,
  pluralLabel,
  side,
  type,
  roster,
  primaryId,
  setPrimaryId,
  extraIds,
  setExtraIds,
  assignedElsewhere,
  takenOnSide,
  searchPlaceholder,
  emptyText,
  invalid,
  error,
  requirementHint,
  markGrounded,
  help,
  sharedOffset = 0,
}: {
  /** Invited-not-joined rows, the way out when nobody can be chosen, and the line saying why. */
  help?: { extra: ComboOption[]; actions: ComboAction[]; note: string | null };
  label: string;
  pluralLabel: string;
  side: "students" | "renters";
  /** Marks the leading picker, the one a personnel error is always about. */
  invalid?: boolean;
  /** Validation message shown right next to the picker. */
  error?: string | null;
  /** Requirement suffix for the label, e.g. "(required)" or "(optional)". */
  requirementHint?: string;
  /** Annotates grounded members in the dropdown on aircraft bookings. */
  markGrounded?: boolean;
  /** Count of shared-flight participants already placed ahead of this side. */
  sharedOffset?: number;
  type: ReservationType;
  roster: OrganizationUser[] | undefined;
  primaryId: string;
  setPrimaryId: (v: string) => void;
  extraIds: string[];
  setExtraIds: React.Dispatch<React.SetStateAction<string[]>>;
  assignedElsewhere: ReadonlySet<string>;
  takenOnSide: (side: "students" | "renters", exceptIndex?: number) => ReadonlySet<string>;
  searchPlaceholder: string;
  emptyText: string;
}) {
  const max = maxForSide(type, side);
  const chosen = (primaryId ? 1 : 0) + extraIds.filter(Boolean).length;
  const canAddMore = max > 1 && chosen < max && !!primaryId;
  const headingLabel =
    type === "shared" && sharedOffset > 0 && chosen <= 1
      ? sharedOffset === 1
        ? `Secondary ${label.toLowerCase()}`
        : `${label} ${sharedOffset + 1}`
      : max > 1 && chosen > 1
        ? pluralLabel
        : label;
  const primaryPlaceholder =
    type === "shared"
      ? sharedOffset === 1
        ? `Secondary ${label.toLowerCase()}`
        : sharedOffset > 1
          ? `${label} ${sharedOffset + 1}`
          : extraIds.length > 0
            ? `Primary ${label.toLowerCase()}`
            : `Assign ${label.toLowerCase()}`
      : `Assign ${label.toLowerCase()}`;

  /** Everyone this picker must not offer: the other sides, plus this side's own picks. */
  const excludeFor = (exceptIndex?: number) =>
    new Set<string>([...assignedElsewhere, ...takenOnSide(side, exceptIndex)]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={`res-primary-${side}`}>
          {headingLabel}
          {requirementHint ? (
            <>
              {" "}
              <span className="font-normal text-muted-foreground">{requirementHint}</span>
            </>
          ) : null}
        </Label>
        {max > 1 && chosen > 1 && (
          <span className="text-xs text-muted-foreground">
            {chosen} of up to {max}
          </span>
        )}
      </div>

      <Combobox
        id={`res-primary-${side}`}
        invalid={invalid}
        options={[...memberOptions(roster, excludeFor(-1), markGrounded), ...(help?.extra ?? [])]}
        action={help?.actions}
        value={primaryId}
        onChange={(v) => {
          setPrimaryId(v);
          //Clearing the leading person while others remain would leave the booking with a
          //gap where its first payer should be, so promote the next one up.
          if (!v && extraIds.filter(Boolean).length) {
            const [next, ...rest] = extraIds.filter(Boolean);
            setPrimaryId(next);
            setExtraIds(rest);
          }
        }}
        placeholder={primaryPlaceholder}
        searchPlaceholder={searchPlaceholder}
        emptyText={emptyText}
      />
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {help?.note && <p className="text-xs text-muted-foreground">{help.note}</p>}

      {extraIds.map((id, i) => {
        const slotIndex = sharedOffset + i + 1;
        return (
          <div key={`${side}-extra-${i}`} className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <Combobox
                options={memberOptions(roster, excludeFor(i), markGrounded)}
                value={id}
                onChange={(v) => setExtraIds((prev) => prev.map((x, j) => (j === i ? v : x)))}
                placeholder={
                  type === "shared"
                    ? slotIndex === 1
                      ? `Secondary ${label.toLowerCase()}`
                      : `${label} ${slotIndex + 1}`
                    : `Add another ${label.toLowerCase()}`
                }
                searchPlaceholder={searchPlaceholder}
                emptyText={emptyText}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove this ${label.toLowerCase()}`}
              onClick={() => setExtraIds((prev) => prev.filter((_, j) => j !== i))}
            >
              <X className="size-4" />
            </Button>
          </div>
        );
      })}

      {canAddMore && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => setExtraIds((prev) => [...prev, ""])}
        >
          <Plus className="size-3.5" /> Add another {label.toLowerCase()}
        </Button>
      )}

      {chosen > 1 && (
        <p className="text-xs text-muted-foreground">
          Everyone here gets their own invoice, split by your cost-splitting rules.
        </p>
      )}
    </div>
  );
}

// ── Airworthiness ───────────────────────────────────────────────────────────
// Read-only surfacing. Nothing here blocks a booking: the server is the
// authority on whether a grounded aircraft may be dispatched, and dispatch
// legitimately books grounded aircraft (maintenance, ferry-to-shop).
// The member self-serve form (components/book/booking-form.tsx) reuses the three
// exports below so both pickers say the same thing the same way.

/** Grounding for a resource, read off the record the picker already loaded.
 *  planes and simulators both carry `grounded` / `groundedReason`; rooms don't. */
function groundedOf(r: Resource | undefined): { grounded: boolean; reason: string | null } {
  const unit = r?.type?.plane ?? r?.type?.simulator ?? null;
  if (!unit) return { grounded: false, reason: null };
  return { grounded: unit.grounded, reason: unit.groundedReason ?? null };
}

function squawkCountLabel(n: number): string {
  return `${n} open squawk${n === 1 ? "" : "s"}`;
}

/**
 * Bucket the org's open squawks by resource id, once, so a picker can read a
 * per-option count without a request per row. The API strips every FK_* field,
 * so the resource id only exists on the nested relation, `s.FK_resourceId` is
 * always null.
 */
export function groupSquawksByResource(squawks: Squawk[] | undefined): Map<number, Squawk[]> {
  const map = new Map<number, Squawk[]>();
  for (const s of squawks ?? []) {
    const id = s.resource?.id;
    if (id == null) continue;
    const list = map.get(id);
    if (list) list.push(s);
    else map.set(id, [s]);
  }
  return map;
}

/**
 * The airworthiness text for a picker option's `hint`, or "" when the resource is
 * clean. The Combobox row renders plain `label` + `hint` strings, so this is where
 * the per-option signal lives; it also joins the search text, so typing "grounded"
 * filters the fleet down to what's out of service.
 */
export function airworthinessHint(r: Resource, openSquawks: number): string {
  const flags: string[] = [];
  if (groundedOf(r).grounded) flags.push("Grounded");
  if (openSquawks > 0) flags.push(squawkCountLabel(openSquawks));
  return flags.join(" · ");
}

/**
 * Airworthiness notice for the selected resource: the grounding reason, then the
 * open squawks. Purely factual, it reports the aircraft's state and never
 * infers anything about why you're booking it.
 */
export function AirworthinessNotice({
  resource,
  squawks,
}: {
  resource: Resource | undefined;
  squawks: Squawk[];
}) {
  const { grounded, reason } = groundedOf(resource);
  if (!resource || (!grounded && squawks.length === 0)) return null;

  const alarm = grounded;
  const Icon = alarm ? Ban : Wrench;
  const name = resourceLabel(resource).name;

  return (
    <div
      data-doc-shot="airworthiness-notice"
      className={cn(
        "flex items-start gap-2.5 rounded-lg border p-3 text-sm",
        alarm
          ? "border-[color-mix(in_oklch,var(--destructive)_30%,transparent)] bg-[color-mix(in_oklch,var(--destructive)_10%,transparent)]"
          : "border-[color-mix(in_oklch,var(--warning)_35%,transparent)] bg-[color-mix(in_oklch,var(--warning)_10%,transparent)]"
      )}
      role="status"
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          alarm
            ? "text-destructive"
            : "text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]"
        )}
      />
      <div className="min-w-0 space-y-1.5">
        {grounded && (
          <p className={alarm ? "text-destructive" : "text-foreground"}>
            <span className="font-medium">{name} is grounded:</span>{" "}
            {reason?.trim() ? reason : "no reason was given."}
          </p>
        )}
        {squawks.length > 0 && (
          <div className="space-y-0.5">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              {squawkCountLabel(squawks.length)}
              <DocsHint topic="airworthiness-notice" />
            </p>
            <ul className="space-y-0.5 text-xs text-muted-foreground">
              {squawks.slice(0, 4).map((s) => (
                <li key={s.id} className="truncate">
                  {s.title || "Untitled squawk"}
                  {s.grounding ? " (grounding)" : ""}
                </li>
              ))}
              {squawks.length > 4 && <li>+{squawks.length - 4} more</li>}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * THE booking form. One implementation, two audiences.
 *
 * `variant: "dispatch"`, the staff board. Assigns other people: an instructor, a
 * student or a renter, each from a full picker.
 *
 * `variant: "self"`, a member booking themselves (/me/book, and the calendar when a
 * student, instructor, renter or technician clicks an empty slot). This is NOT a second
 * form: booking yourself is the same reservation with one personnel side already
 * filled in with you. Someone who is both an instructor and a student picks which
 * seat they're in, and the other side becomes the counterpart picker.
 *
 * `variant` is WHO is booking; `presentation` is where the form is drawn. They're
 * independent on purpose: the calendar hands a member the self variant in a modal, so
 * the slot they clicked survives instead of being traded for a trip to /me/book.
 *
 * They were two separate components until 2026-07-27, and they drifted in both
 * directions, dispatch had repeat/duplicate/edit/title that self lacked, self had
 * the seat toggle, renter-approved fleet, role-gated types and error focus that
 * dispatch lacked. Everything below is written once so that can't happen again;
 * every genuine difference between the two is a `isSelf` branch you can grep for.
 */
/** The aircraft field's "no aircraft" choice, for the types that allow one. */
const NOT_LISTED = "__not_listed__";

export function ReservationForm({
  open = true,
  onOpenChange,
  draft,
  onCreated,
  editing,
  variant = "dispatch",
  presentation,
  self,
}: {
  /** Modal-only. A page-rendered self form is always "open". */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  draft: ReservationDraft;
  /** Called with the created reservation after a successful booking (e.g. to
   * navigate to it). The board doesn't pass this; the global "+" does. */
  onCreated?: (reservation: Reservation) => void;
  /**
   * When present the form edits this reservation instead of creating one. Once
   * the aircraft is off the ramp only the end time stays editable, see
   * `canOnlyEditEndTime`.
   */
  editing?: Reservation;
  /** Who this form is for. See the component doc. */
  variant?: "dispatch" | "self";
  /**
   * Which shell the form wears. Defaults to a page card for `self` (it IS the
   * /me/book page) and a modal for dispatch.
   *
   * The calendar passes "modal" for both: a student clicking an empty slot gets the
   * same form in the same place a dispatcher does, without being thrown off the board
   * to /me/book and losing the slot they just clicked.
   */
  presentation?: "page" | "modal";
  /**
   * Required when `variant === "self"`: the member doing the booking. Their
   * org-user id goes onto the reservation as the personnel; their user id loads
   * the fleet they're checked out on and their instruction partners.
   */
  self?: { orgUserId: number; userId: number };
}) {
  const {
    roles,
    organization,
    outsideOwner: outsideOwnerViewing,
    userId: myUserId,
    orgUserId: myOrgUserId,
    rehydrate,
  } = useAuth();
  const tz = useTimeZone(editing?.location);
  const navigate = useNavigate();

  //Opt-in per school. Off, the End field is a time on the booking's own day, which is how
  //every booking has worked until now; on, a "Back on" date appears beside it. Read from the
  //org rather than passed in, because it is a property of the school and not of this form,
  //and this is the one booking form both the dispatch and self variants share.
  const orgAllowMultiDay = organization?.bookingPolicy?.multiDayEnabled ?? false;
  const maxUpcomingBookings = organization?.bookingPolicy?.maxFutureBookings ?? null;
  /**
   * The school's shared calendar rules, for the time picker.
   *
   * Read off the org for the same reason `allowMultiDay` is: they are properties of the
   * school, not of this form, and both variants of it are held to them. Front desk
   * staff can still book a walk-up inside the notice/horizon window; the server skips
   * those two rules for them. Increment, fixed length and buffers still apply.
   */
  const timePolicy = React.useMemo(
    () => bookingTimePolicyOf(organization?.bookingPolicy),
    [organization?.bookingPolicy]
  );

  const isSelf = variant === "self";
  //A self booking on /me/book renders as a page card, so there is no modal to close and
  //nowhere to go back to. Cancel and a successful create both leave for /me/schedule.
  //Opened from the calendar it is an ordinary modal, and every one of those closes.
  const asPage = (presentation ?? (isSelf ? "page" : "modal")) === "page";
  const closeModal = React.useCallback(
    (next: boolean) => onOpenChange?.(next),
    [onOpenChange]
  );
  // GET /maintenance/squawks is staff/technician-only, it 403s for instructor,
  // student and renter. Gate on the role so a viewer who can't read squawks
  // never fires a request that is guaranteed to fail; the UI then degrades to
  // grounded-only, which needs no request at all.
  const canSeeSquawks = canViewSquawks(roles);
  // Which types are on offer. Dispatch may book anything its roles can create;
  // a member may only book types that SEAT them, the two matrices differ, and
  // the server gates creation on the same ones, so anything else would 400.
  const typeOptions = React.useMemo(
    () => (isSelf ? selfBookableTypes(roles) : reservationTypesForRoles(roles)),
    [roles, isSelf]
  );
  const studentsQ = useMembers({ student: true }, { enabled: open });
  const hasStudents = (studentsQ.data?.length ?? 0) > 0;
  // Dispatch books training when there is a student to seat. Until the roster
  // lands, prefer rental so an empty school does not open Dual.
  const initialType = React.useMemo<ReservationType>(() => {
    if (isSelf) {
      if (isRenter(roles) && typeOptions.includes("rental")) return "rental";
      if (isTechnician(roles) && typeOptions.length === 1) return "maintenance";
      return typeOptions.includes("solo") ? "solo" : typeOptions[0] ?? "solo";
    }
    return deskDefaultReservationType(roles, hasStudents);
  }, [roles, typeOptions, isSelf, hasStudents]);

  /**
   * What a fresh form opens on. The lane that was clicked wins where it says anything.
   * a room can only be a ground lesson, and the role default covers the rest.
   *
   * Still filtered through `typeOptions`, because the lanes a role can SEE and the types it
   * may CREATE are two different lists: a renter looking at a simulator lane would otherwise
   * open on `sim`, which the server refuses them.
   */
  const seedType = React.useMemo<ReservationType>(
    () => (draft.type && typeOptions.includes(draft.type) ? draft.type : initialType),
    [draft.type, typeOptions, initialType]
  );

  /**
   * Someone holding BOTH the instructor and student roles has to say which seat
   * they're in; anyone else is unambiguous. Only ever asked in the self variant.
   * dispatch names both people explicitly.
   */
  const meIsInstructor = hasInstructorRole(roles);
  const meIsStudent = hasStudentRole(roles);
  const seatIsAmbiguous = isSelf && meIsInstructor && meIsStudent;
  const [asInstructor, setAsInstructor] = React.useState(meIsInstructor);
  const selfIsInstructor = seatIsAmbiguous ? asInstructor : meIsInstructor;

  // `scope: all` so a MAINTENANCE booking can name a customer's aircraft in the shop,
  // which is the entire reason those aircraft are in the system. The picker below narrows
  // by type, so a shop aircraft is only ever offered for maintenance; the server refuses
  // anything else on one regardless. Staff and technicians are the only people the server
  // serves the shop to, and the only people who can create a maintenance booking.
  const resourcesQ = useResources({ scope: "all" }, { enabled: open });
  /**
   * NARROWED TO THE CHECKED-OUT FLEET ON EXACTLY THE TERMS THE SERVER REFUSES ON.
   *
   * This picker used to filter on `isSelf && type === "rental"`, which disagreed with the
   * server's rule in both directions:
   *
   *  - TOO NARROW. A school with the setting OFF has approvals as a RECORD and blocks
   *    nothing, yet a renter here saw only the tails they were approved on. A club that had
   *    never checked anybody out showed its renters an empty fleet and no way to book.
   *  - TOO WIDE. The server checks students and renters on every type it can seat them on,
   *    not rentals alone. A student self-booking a `dual` or a `sim` was offered the whole
   *    fleet, chose a tail nobody had checked them out on, filled in the form and met the
   *    refusal at Save.
   *
   * Both are now read off the same two facts the server reads: the org setting, and whether
   * the person booking is going to sit in a student or renter seat. Instructors are exempt
   * server-side, so somebody booking as the instructor keeps the whole fleet here too.
   */
  const approvedQ = useApprovedResources(self?.userId ?? 0, {
    enabled: open && isSelf && self != null,
  });
  const restrictToApproved =
    isSelf &&
    self != null &&
    organization?.preferences?.personnelCanOnlyUseApprovedResources === true &&
    !isStaff(roles) &&
    !selfIsInstructor;
  // ONE request per form open for the whole fleet, grouped by resource below.
  // never one per option row.
  // The org's default minimum, for the overnight disclosure. GET /organizations/billing is
  // isOrgUser(), so a member booking themselves can read it too.
  const billingQ = useBilling({ enabled: open });
  const squawksQ = useSquawks({ resolved: false }, { enabled: open && canSeeSquawks });
  const instructorsQ = useMembers({ instructor: true }, { enabled: open });
  const rentersQ = useMembers({ renter: true }, { enabled: open });
  const orgUsersQ = useOrgUsers({ enabled: open && !isSelf && editing == null });

  /**
   * WHO THIS ORGANIZATION CAN PUT ON A BOOKING, and what to say when it can't.
   *
   * A founder alone in a new organization used to pick a type, find an empty picker that
   * said "No instructors.", save, and get a red field. Now a type nobody can fill says why
   * in the type list, an empty picker says why and offers the two ways out (make yourself
   * one, invite one), and admins see the people they invited who have not joined yet, as
   * rows that cannot be picked. Desk only: a member booking themselves fills their own seat.
   */
  const canManagePeople = isAdmin(roles);
  const invitesQ = usePendingInvitations({ enabled: open && !isSelf && canManagePeople });
  const rostersLoaded = instructorsQ.isSuccess && studentsQ.isSuccess && rentersQ.isSuccess;
  const sideCounts = React.useMemo<SideCounts>(
    () => ({
      instructors: instructorsQ.data?.length ?? 0,
      students: studentsQ.data?.length ?? 0,
      renters: rentersQ.data?.length ?? 0,
    }),
    [instructorsQ.data, studentsQ.data, rentersQ.data]
  );
  const rosterFor = (side: PeopleSide) =>
    side === "instructors" ? instructorsQ.data : side === "students" ? studentsQ.data : rentersQ.data;

  const updateMyRoles = useUpdateRoles(myUserId ?? 0);
  const [inviteSide, setInviteSide] = React.useState<PeopleSide | null>(null);
  /** Gives the person booking the role this side needs, then seats them on it. */
  const addMyselfTo = React.useCallback(
    (side: PeopleSide, seat: (orgUserId: string) => void) => {
      if (myUserId == null) return;
      const role = sideRole(side);
      const has = (r: Role) => roles.includes(r) || r === role;
      updateMyRoles.mutate(
        {
          owner: has("owner"),
          admin: has("admin"),
          dispatcher: has("dispatcher"),
          instructor: has("instructor"),
          student: has("student"),
          renter: has("renter"),
          technician: has("technician"),
        },
        {
          onSuccess: async () => {
            await rehydrate();
            if (myOrgUserId != null) seat(String(myOrgUserId));
            toast.success(`You're now ${sideNoun(side).a} here too.`);
          },
          onError: (e) =>
            toast.error(e instanceof Error && e.message ? e.message : "Couldn't update your roles."),
        }
      );
    },
    [myUserId, myOrgUserId, roles, updateMyRoles, rehydrate]
  );

  /**
   * The help a people picker carries for one side: invited people as disabled rows (admins
   * only), the reason when nobody can be chosen, and the two ways to fix that.
   */
  const sideHelp = (side: PeopleSide, seat: (orgUserId: string) => void) => {
    const roster = rosterFor(side);
    const invites = canManagePeople ? invitesForSide(invitesQ.data, side) : [];
    const empty = rostersLoaded && (roster?.length ?? 0) === 0;
    const { a } = sideNoun(side);
    const actions = [];
    if (empty && canManagePeople && !roles.includes(sideRole(side))) {
      actions.push({ label: `Make myself ${a}`, onSelect: () => addMyselfTo(side, seat) });
    }
    if (empty && canManagePeople) {
      actions.push({ label: `Invite ${a}`, onSelect: () => setInviteSide(side) });
    }
    // The line under the field only where this side is what stands between the person and a
    // booking: a Solo flown by the instructor does not need "nobody is a student yet".
    const req = TYPE_REQUIREMENTS[type];
    const needed =
      req.requiresAll.includes(side) ||
      (req.requiresAny.includes(side) &&
        req.requiresAny.every((s) => (rosterFor(s as PeopleSide)?.length ?? 0) === 0));
    // One plain line (Tony, 2026-10-07): the fixes and the invited people live in the list.
    const note = empty && needed ? emptySideText(side) : null;
    return { extra: inviteOptions(invites), emptyText: emptySideText(side), actions, note };
  };
  const ratingsQ = useRatings({ enabled: open });
  const locationsQ = useLocations({ enabled: open });
  const create = useCreateReservation();
  const createRequest = useCreateBookingRequest();
  // An aircraft owner from outside the organization never books; the form only sits mounted.
  const approvalPolicyQ = useMyBookingApprovalPolicy(!outsideOwnerViewing);
  const requiresApproval = isSelf && (approvalPolicyQ.data?.requiresApproval ?? false);
  const update = useUpdateReservation();

  const isEditing = editing != null;
  /**
   * The booking as the API knows it, not as the caller happened to have it.
   *
   * `startEdit` hands over whatever object the surface was holding, and the LIST payload
   * carries no `review` at all, so reading the ramp state off `editing` reported "not
   * ramped out" for every booking opened from a board block. Only GET /reservations/:id
   * includes the meters.
   */
  const editingDetailQ = useReservation(editing?.id ?? null, {
    enabled: open && editing != null,
  });

  /**
   * Off the ramp: everything but the end time and the notes is frozen.
   *
   * This is the SERVER's rule, not a UI preference. `ReservationService.update` checks
   * `oldReservation.review?.hobbsTimeOut` and, when it is set, writes only `end` and
   * `notes`, then returns 200. So a dispatcher who changed the aircraft on a flight
   * that was already out got a green "Reservation updated" and an unchanged board:
   * worse than a silent failure, because it affirmatively said the change had landed.
   * The condition is `hobbsTimeOut`, not `rampedOutAt`, so it matches the server on
   * bookings ramped before those timestamp columns shipped.
   */
  const rampedOutLock =
    isEditing &&
    (editingDetailQ.data?.review?.hobbsTimeOut ?? editing?.review?.hobbsTimeOut) != null;
  // Until the detail lands we do not know which it is, and guessing "not locked" is the
  // guess that lets someone edit a field the server will drop.
  const rampStateUnknown = isEditing && editingDetailQ.isLoading;

  const [title, setTitle] = React.useState("");
  const [type, setType] = React.useState<ReservationType>(initialType);
  const typeTouched = React.useRef(false);
  React.useEffect(() => {
    if (isSelf || isEditing || draft.type || typeTouched.current) return;
    if (!rostersLoaded) return;
    // The first type this organization can actually fill. A lone founder used to open on
    // Rental with no renter to pick; the role rule alone remains the fallback.
    const next =
      deskTypeFor(typeOptions, sideCounts) ??
      deskDefaultReservationType(roles, sideCounts.students > 0);
    if (next !== type) setType(next);
  }, [isSelf, isEditing, draft.type, rostersLoaded, sideCounts, typeOptions, roles, type]);
  const [resourceId, setResourceId] = React.useState("");
  /**
   * The aircraft the calendar seeded that this member may not book, the name, so it can
   * be said out loud. Only a renter can reach it: their pool is the fleet they're checked
   * out on, and the board they clicked shows every lane.
   */
  const [unapprovedResource, setUnapprovedResource] = React.useState<string | null>(null);
  const [date, setDate] = React.useState("");
  const [startAt, setStartAt] = React.useState<Date | null>(null);
  const [endAt, setEndAt] = React.useState<Date | null>(null);
  const [instructorId, setInstructorId] = React.useState("");
  const [studentId, setStudentId] = React.useState("");
  const [renterId, setRenterId] = React.useState("");
  /**
   * Everyone on a side BEYOND the first, a group ground school's other students, or the
   * co-renters on a shared cross-country.
   *
   * The first person on a side stays its own single-select rather than the whole side
   * becoming a list, and that is a modelling choice rather than a shortcut: the leading
   * payer is meaningful. They are the one billed when the org's rule for that charge is
   * "one person pays", and they take the leftover cent of an uneven division. Making the
   * side a flat list would lose the distinction the server's payer ordering relies on.
   */
  const [extraStudentIds, setExtraStudentIds] = React.useState<string[]>([]);
  const [extraRenterIds, setExtraRenterIds] = React.useState<string[]>([]);
  const [ratingId, setRatingId] = React.useState("");
  const [guestName, setGuestName] = React.useState("");
  const [guestEmail, setGuestEmail] = React.useState("");
  const [guestPhone, setGuestPhone] = React.useState("");
  const [collectionStyle, setCollectionStyle] = React.useState<"close_out" | "prepaid_fixed">("close_out");
  const [packageDollars, setPackageDollars] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [videoCall, setVideoCall] = React.useState<VideoCallChoice>(NO_VIDEO_CALL);
  const [error, setError] = React.useState<string | null>(null);
  /**
   * Which control the message above is about.
   *
   * This form carries one form-level error string rendered at the very bottom, and on a
   * 642px form in a 503px dialog that message lands 98px BELOW THE FOLD while the field
   * it names sits 23px from the top. Clicking Book reservation with an empty title
   * therefore changed nothing the user could see, which is exactly how a school owner
   * came to click Add aircraft eleven times on the aircraft form. Naming the field lets
   * lib/form-focus.ts scroll to it and focus it, turns it red, and makes the failure
   * visible to `form_validation_failed`. Set it in every branch that sets `error`.
   */
  const [errorField, setErrorField] = React.useState<string | null>(null);
  const [failSeq, setFailSeq] = React.useState(0);
  const resourceTouched = React.useRef(false);
  const personnelTouched = React.useRef(false);
  /**
   * Set the message and the control it belongs to together, so they cannot drift apart.
   *
   * NOTHING MAY FAIL SILENTLY. `error` renders as the last element of a scrolling dialog
   * body while the button sits in a fixed footer, so on a full form it is below the fold
   * and a failed submit looks like a dead button. Two guarantees close that:
   *
   * 1. The named control is verified to be ON SCREEN before it is stored. This form has a
   *    self variant, a dispatch variant and eight types, and which pickers exist differs
   *    across all of them, so naming an id that is not rendered would mark nothing and
   *    scroll nowhere. A pointer we cannot honour is dropped rather than trusted.
   * 2. With no control to point at, a toast carries the message instead. Those cases are
   *    real: an exclusivity error ("a solo has one pilot") is about two sides rather than
   *    one, and switching type with both seats filled unmounts both pickers, so there is
   *    literally nothing left on screen to redden.
   */
  const fail = React.useCallback((message: string, field: string | null) => {
    setError(message);
    const control = field && document.getElementById(field) ? field : null;
    setErrorField(control);
    setFailSeq((n) => n + 1);
    if (!control) toast.error(message);
    return undefined;
  }, []);

  // Scroll the invalid field into view instantly (never smooth inside Radix dialogs)
  // and focus it even if the user submits twice with the same invalid control.
  React.useEffect(() => {
    if (!errorField || failSeq === 0) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(errorField);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "auto" });
      el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [failSeq, errorField]);
  //Repeat rule. Only ever sent on CREATE, editing one occurrence of a series is
  //an ordinary edit, and changing the rule itself isn't offered yet.
  // The job a maintenance booking holds (see maintenance-job-field.tsx). Only for the people
  // who may open work orders; a dispatcher's maintenance booking is the hangar time alone.
  const [jobChoice, setJobChoice] = React.useState<MaintenanceJobChoice>({ mode: "none" });
  // The booking's own technicians (BookingTechniciansField), organization-user ids.
  const [technicianIds, setTechnicianIds] = React.useState<string[]>([]);
  // A job picked fills them from its own, when nobody is chosen yet (Tony, 2026-10-15).
  const pickJob = React.useCallback((choice: MaintenanceJobChoice, job?: WorkOrder) => {
    setJobChoice(choice);
    if (job?.technicians.length) setTechnicianIds((now) => (now.length ? now : job.technicians.map((t) => String(t.id))));
  }, []);
  const bookingJob = useBookingJob(editing?.type === "maintenance" ? editing.id : null);
  const applyJob = useApplyMaintenanceJob();
  // Which booking the job choice was filled in for. The edit form can mount before the job has
  // loaded, so it is filled in when the job arrives, once per booking.
  const seededJob = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (!open || !editing || !bookingJob.job || seededJob.current === editing.id) return;
    seededJob.current = editing.id;
    setJobChoice({ mode: "existing", jobId: bookingJob.job.id });
  }, [open, editing, bookingJob.job]);
  // A job belongs to one aircraft: picking another aircraft lets go of the job chosen for the
  // old one. Done where the person picks it, not in an effect on the aircraft: the form fills
  // its aircraft in on open, and an effect cannot tell that from a choice (React's development
  // double run of effects made it clear the job on every edit).
  const pickResource = (next: string) => {
    resourceTouched.current = true;
    if (next !== resourceId) setJobChoice((c) => (c.mode === "existing" ? { mode: "none" } : c));
    setResourceId(next);
  };
  const [recurrence, setRecurrence] = React.useState<RecurrenceState>(() =>
    defaultRecurrence(null, "")
  );

  const isGuest = type === "guest";

  /**
   * A self booking puts the member on one side of the reservation and leaves the
   * other as the counterpart. Expressing it through the SAME instructor/student/
   * renter ids the dispatch form uses is what lets both share one submit path.
   * there is no second personnel model to keep in step.
   */
  const selfOrgUserId = self ? String(self.orgUserId) : "";
  const selfSide: "instructors" | "students" | "renters" | null = !isSelf
    ? null
    : type === "rental"
      ? "renters"
      : type === "shared"
        ? isRenter(roles) && !meIsStudent
          ? "renters"
          : meIsStudent
            ? "students"
            : null
        : type === "guest"
          ? meIsInstructor
            ? "instructors"
            : null // a non-instructor takes a guest up with nobody attached
          : selfIsInstructor
            ? "instructors"
            : "students";
  /**
   * The side the member picks, i.e. whichever one they are not sitting in, or null
   * when the booking has no second person at all.
   *
   * `exclusive` is the check that matters here: a SOLO allows both an instructor and
   * a student in the matrix, but at most one of them, because a solo has one pilot.
   * Offering a counterpart there would build a reservation the server rejects, and
   * would be a dual anyway.
   */
  const needsCounterpart =
    isSelf &&
    TYPE_REQUIREMENTS[type].allows.includes("instructors") &&
    TYPE_REQUIREMENTS[type].allows.includes("students") &&
    TYPE_REQUIREMENTS[type].exclusive.length === 0;
  const counterpartSide: "instructors" | "students" | null = !needsCounterpart
    ? null
    : selfIsInstructor
      ? "students"
      : "instructors";

  const effectiveInstructorId =
    selfSide === "instructors" ? selfOrgUserId : instructorId;
  const effectiveStudentId = selfSide === "students" ? selfOrgUserId : studentId;
  const effectiveRenterId = selfSide === "renters" ? selfOrgUserId : renterId;

  // Solo (and any exclusive type): at most one of instructor / student. Hide the empty
  // counterpart so it does not look required next to a filled seat.
  const typeExclusive = TYPE_REQUIREMENTS[type].exclusive.length > 0;
  const dispatchHasInstructor = !!instructorId;

  /**
   * The rate card the student's course already implies, when it implies exactly one.
   *
   * MIRRORS THE SERVER'S `ratingForBooking` and must keep mirroring it: the server is what
   * actually sets the rating on create, and this only decides whether to show a picker. If
   * the two ever disagree the form asks a question the server then overrules, or hides one
   * it needed. The rule is the same in both places: one student, one enrolled course, and
   * that course carries a rating.
   *
   * `extraStudentIds` is part of the count on purpose. Two students can be on two different
   * courses, and billing both lessons at one of their rates is exactly the silent mispricing
   * this is meant to prevent.
   */
  const soleStudentId =
    extraStudentIds.filter(Boolean).length === 0 ? Number(effectiveStudentId) || null : null;
  const candidates = useCandidateLessons(
    { orgUserId: soleStudentId ?? undefined, type },
    { enabled: soleStudentId != null }
  );
  const derivedRating =
    candidates.data?.length === 1 ? (candidates.data[0].course.rating ?? null) : null;
  const dispatchStudentCount = (studentId ? 1 : 0) + extraStudentIds.filter(Boolean).length;
  const dispatchHasStudent = dispatchStudentCount > 0;
  const showSharedSelfCoPilot = isSelf && type === "shared" && selfSide != null;
  const showUnseatedSharedSelf = isSelf && type === "shared" && selfSide == null;
  const showDispatchInstructor =
    !isSelf &&
    TYPE_REQUIREMENTS[type].allows.includes("instructors") &&
    (!typeExclusive || !dispatchHasStudent);
  const showDispatchStudent =
    (!isSelf || showUnseatedSharedSelf) &&
    TYPE_REQUIREMENTS[type].allows.includes("students") &&
    (!typeExclusive || !dispatchHasInstructor);

  const setDispatchInstructorId = React.useCallback(
    (id: string) => {
      personnelTouched.current = true;
      setInstructorId(id);
      if (id && TYPE_REQUIREMENTS[type].exclusive.length > 0) {
        setStudentId("");
        setExtraStudentIds([]);
      }
    },
    [type]
  );
  const setDispatchStudentId = React.useCallback(
    (id: string) => {
      personnelTouched.current = true;
      setStudentId(id);
      if (id && TYPE_REQUIREMENTS[type].exclusive.length > 0) {
        setInstructorId("");
      }
    },
    [type]
  );
  const setDispatchRenterId = React.useCallback((id: string) => {
    personnelTouched.current = true;
    setRenterId(id);
  }, []);

  /**
   * The org users already spoken for on the OTHER sides of this booking, so no
   * picker can offer someone a second seat. See memberOptions for why that matters.
   *
   * Only sides the current type accepts contribute: a picker hidden by a type switch
   * can leave a stale id behind, and that must not quietly hide a real member from a
   * roster they belong in.
   */
  const assignedElsewhere = React.useCallback(
    (side: "instructors" | "students" | "renters"): ReadonlySet<string> => {
      const allows = TYPE_REQUIREMENTS[type].allows;
      const taken = new Set<string>();
      const add = (from: typeof side, id: string) => {
        if (from !== side && allows.includes(from) && id) taken.add(id);
      };
      add("instructors", effectiveInstructorId);
      add("students", effectiveStudentId);
      add("renters", effectiveRenterId);
      //Also every ADDITIONAL person. Without this a group picker would keep offering
      //someone who is already three rows above it, and the server would reject the
      //booking for a duplicate the form had invited.
      for (const id of extraStudentIds) add("students", id);
      for (const id of extraRenterIds) add("renters", id);
      return taken;
    },
    [type, effectiveInstructorId, effectiveStudentId, effectiveRenterId, extraStudentIds, extraRenterIds]
  );

  /**
   * The ids already chosen on ONE side, so its own pickers don't offer the same person
   * twice. Separate from assignedElsewhere, which is about the OTHER sides.
   *
   * `exceptIndex` is the picker ASKING, and it must be left out of its own exclusion set.
   * a Combobox resolves its label by looking its value up in the options it was given, so
   * a picker that excludes its own selection renders the placeholder instead of the person
   * it is holding. `-1` means the leading picker; 0.. are the extras.
   */
  const takenOnSide = React.useCallback(
    (side: "students" | "renters", exceptIndex?: number): ReadonlySet<string> => {
      const primary = side === "students" ? effectiveStudentId : effectiveRenterId;
      const extras = side === "students" ? extraStudentIds : extraRenterIds;
      const taken = new Set<string>();
      if (primary && exceptIndex !== -1) taken.add(primary);
      extras.forEach((id, i) => {
        if (id && i !== exceptIndex) taken.add(id);
      });
      return taken;
    },
    [effectiveStudentId, effectiveRenterId, extraStudentIds, extraRenterIds]
  );

  // Everyone assigned must be free for the slot, feed their USER ids to the
  // smart time picker so it intersects their availability with the aircraft's.
  const selfSeatedInBilledSlot =
    myOrgUserId != null &&
    [effectiveStudentId, ...extraStudentIds, effectiveRenterId, ...extraRenterIds]
      .filter(Boolean)
      .includes(String(myOrgUserId));
  const relaxNoticeAndHorizon =
    isStaff(roles) ||
    type === "maintenance" ||
    (isSelf
      ? selfSide !== "students" && selfSide !== "renters"
      : meIsInstructor && !selfSeatedInBilledSlot);

  const personnelUserIds = React.useMemo(() => {
    const allows = TYPE_REQUIREMENTS[type].allows;
    const includeExtras = !isSelf || type === "shared";
    const ids: number[] = [];
    const add = (id: number | null) => id != null && ids.push(id);
    // Only the sides this type accepts, a picker hidden by a type switch can
    // leave a stale id behind, and constraining the slot on it would hide times
    // that are actually free.
    if (allows.includes("instructors")) add(userIdOf(instructorsQ.data, effectiveInstructorId));
    if (allows.includes("students")) {
      add(userIdOf(studentsQ.data, effectiveStudentId));
      //EVERY additional person's availability gates the slot too. Missing them would
      //offer a time that half the class can't make, and the server would then reject the
      //booking naming somebody the picker never mentioned.
      if (includeExtras) {
        for (const id of extraStudentIds) add(userIdOf(studentsQ.data, id));
      }
    }
    if (allows.includes("renters")) {
      add(userIdOf(rentersQ.data, effectiveRenterId));
      if (includeExtras) {
        for (const id of extraRenterIds) add(userIdOf(rentersQ.data, id));
      }
    }
    //The member themselves may not appear in the lists above (a renter booking a
    //rental isn't in the instructor or student roster), so add them directly.
    //their own availability still gates the slot when they actually hold a seat.
    if (isSelf && self && type !== "maintenance" && selfSide != null && !ids.includes(self.userId)) {
      ids.push(self.userId);
    }
    return ids;
  }, [
    effectiveInstructorId,
    effectiveStudentId,
    effectiveRenterId,
    extraStudentIds,
    extraRenterIds,
    type,
    instructorsQ.data,
    studentsQ.data,
    rentersQ.data,
    isSelf,
    self,
    selfSide,
  ]);

  // Re-seed the form each time it opens (from the draft the board handed us).
  const wasOpen = React.useRef(false);
  React.useEffect(() => {
    if (open && !wasOpen.current) {
      setError(null);
      setErrorField(null);
      setUnapprovedResource(null);
      resourceTouched.current = false;
      personnelTouched.current = false;
      typeTouched.current = false;

      if (editing) {
        // Re-open the reservation exactly as it stands; the server revalidates
        // the whole shape on PATCH, so every field has to round-trip.
        const start = new Date(editing.start);
        const end = new Date(editing.end);
        const p = editing.personnel;
        const guest = p?.guests?.[0];
        setTitle(editing.title ?? "");
        setType(editing.type);
        setResourceId(editing.resource?.id != null ? String(editing.resource.id) : "");
        // The job it holds, if that has loaded; otherwise the effect above fills it in.
        seededJob.current = bookingJob.job ? editing.id : null;
        setJobChoice(bookingJob.job ? { mode: "existing", jobId: bookingJob.job.id } : { mode: "none" });
        //The day this booking is on is the airport's day, not the viewer's, a 9pm Mountain
        //flight is already tomorrow in UTC.
        setDate(Number.isNaN(start.getTime()) ? "" : dateKeyInZone(start, tz.zone));
        setStartAt(Number.isNaN(start.getTime()) ? null : start);
        setEndAt(Number.isNaN(end.getTime()) ? null : end);
        setInstructorId(p?.instructors?.[0]?.id != null ? String(p.instructors[0].id) : "");
        setStudentId(p?.students?.[0]?.id != null ? String(p.students[0].id) : "");
        setRenterId(p?.renters?.[0]?.id != null ? String(p.renters[0].id) : "");
        //Everyone beyond the first. Dropping them here would be silent: the form would
        //look right, and submitting would DISCONNECT them, because update() replaces
        //personnel wholesale.
        setExtraStudentIds((p?.students ?? []).slice(1).map((x) => String(x.id)));
        setExtraRenterIds((p?.renters ?? []).slice(1).map((x) => String(x.id)));
        setRatingId("");
        setGuestName(guest?.name ?? "");
        setGuestEmail(guest?.email ?? "");
        setGuestPhone(guest?.phone ?? "");
        setNotes(editing.notes ?? "");
        setVideoCall(editing.meetingUrl ? { mode: "keep", url: editing.meetingUrl } : NO_VIDEO_CALL);
        setTechnicianIds((editing.technicians ?? []).map((t) => String(t.id)));
      } else {
        //A draft's "HH:mm" comes from clicking the grid, which is ruled in AIRPORT time.
        //so it has to be interpreted there too. `new Date("2026-07-28T09:00")` parses in the
        //browser's zone, which booked the flight at the wrong instant for any dispatcher
        //working from somewhere other than the field. Nothing surfaced the mistake: the
        //request succeeded and the block drew where they clicked.
        const seed = (hhmm?: string): Date | null => {
          if (!hhmm) return null;
          const [h, m] = hhmm.split(":").map(Number);
          if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
          const [yy, mm, dd] = format(draft.date, "yyyy-MM-dd").split("-").map(Number);
          return zonedWallClockToUtc(yy, mm, dd, h, m, tz.zone);
        };
        setTitle("");
        setType(seedType);
        setResourceId(draft.resourceId != null ? String(draft.resourceId) : "");
        // A job chosen for the last booking (a new one with its technicians, or an open one)
        // must never carry into this one: saving would open a second job or move the first.
        seededJob.current = null;
        setJobChoice({ mode: "none" });
        setDate(format(draft.date, "yyyy-MM-dd"));
        setStartAt(seed(draft.start));
        setEndAt(seed(draft.end));
        setInstructorId("");
        setStudentId("");
        setRenterId("");
        setExtraStudentIds([]);
        setExtraRenterIds([]);
        setRatingId("");
        setGuestName("");
        setGuestEmail("");
        setGuestPhone("");
        setNotes(draft.notes ?? "");
        setTechnicianIds([]);
        setVideoCall(NO_VIDEO_CALL);
      }
      //A repeat rule must never survive from one booking to the next.
      setRecurrence(defaultRecurrence(null, format(draft.date, "yyyy-MM-dd")));
    }
    wasOpen.current = open;
  }, [open, draft, seedType, editing]);

  const openSquawksByResourceId = React.useMemo(
    () => groupSquawksByResource(squawksQ.data),
    [squawksQ.data]
  );

  // Who the member is actually paired with for instruction. The server lets a
  // student book ANY instructor, so this SORTS rather than filters, your own come
  // first, everyone else stays reachable below them.
  const partners = useMyInstructionPartners(self?.userId ?? 0, {
    enabled: open && isSelf && self != null && counterpartSide != null,
  });
  const myPartnerOrgUserIds = React.useMemo(() => {
    const list = selfIsInstructor ? partners.data?.students : partners.data?.instructors;
    return new Set(
      (list ?? []).map((p) => p.orgUser?.id).filter((id): id is number => id != null)
    );
  }, [partners.data, selfIsInstructor]);

  const partnerSortedOptions = React.useCallback(
    (rows: OrganizationUser[] | undefined, markGrounded = false): ComboOption[] =>
      (rows ?? [])
        // Never offer yourself as your own counterpart.
        .filter((ou) => !isSelf || ou.id !== self?.orgUserId)
        .map((ou) => {
          const baseHint = myPartnerOrgUserIds.has(ou.id)
            ? selfIsInstructor
              ? "Your student"
              : "Your instructor"
            : (ou.identifier ?? undefined);
          const hint =
            markGrounded && ou.grounded
              ? baseHint
                ? `${baseHint} · Grounded`
                : "Grounded"
              : baseHint;
          return {
            value: String(ou.id),
            label: ou.user?.name ?? ou.identifier ?? `Member #${ou.id}`,
            hint,
            mine: myPartnerOrgUserIds.has(ou.id),
          };
        })
        .sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label))
        .map(({ mine: _mine, ...opt }) => opt),
    [isSelf, self, myPartnerOrgUserIds, selfIsInstructor]
  );

  // Each type books a specific kind of resource, a ground session needs a room,
  // a sim session a simulator, everything else an aircraft. Offering the whole
  // fleet regardless of type just invites a 400.
  const eligibleResources = React.useMemo(() => {
    //Somebody booking themselves into a student or renter seat at a school that enforces
    //checkouts sees only what they are checked out on. Everyone else draws from the whole
    //fleet, narrowed to what the type needs. See `restrictToApproved`.
    const pool = restrictToApproved ? approvedQ.data ?? [] : resourcesQ.data ?? [];
    return pool.filter((r) => resourceMatchesType(r, type));
  }, [resourcesQ.data, approvedQ.data, type, restrictToApproved]);

  const resourceOptions: ComboOption[] = eligibleResources.map((r) => {
    const l = resourceLabel(r);
    // Airworthiness takes the hint slot when there's something to say, it's a
    // narrow, right-aligned, truncating column and "Grounded" earns that space
    // more than "Aircraft" does.
    const air = airworthinessHint(r, openSquawksByResourceId.get(r.id)?.length ?? 0);
    return { value: String(r.id), label: l.name, hint: air || l.kind };
  });

  //A dual may fly an aircraft the school doesn't own, so the field needs a way to say "no
  //aircraft" and to go back to it. It had neither: a resourceless dual opened on edit with
  //"Select resource" in the field, which reads as a required choice (a school reported that
  //rescheduling one "asks to put a resource in"), and once a tail was picked it could not
  //be cleared. Same words as the app's plane picker.
  //A ground lesson held over a video call needs no classroom, booked or requested.
  const offersVideoCall = type === "ground";
  const remoteLesson = offersVideoCall && hasVideoCall(videoCall);
  const resourceOptional = !TYPE_REQUIREMENTS[type].resourceRequired || remoteLesson;
  const resourceChoices: ComboOption[] = resourceOptional
    ? [
        ...resourceOptions,
        remoteLesson
          ? { value: NOT_LISTED, label: "No room", hint: "Video call only" }
          : { value: NOT_LISTED, label: "Not listed", hint: "No aircraft" },
      ]
    : resourceOptions;

  const selectedResource = eligibleResources.find((r) => String(r.id) === resourceId);
  const isAircraftBooking = Boolean(selectedResource?.type?.plane) && type !== "maintenance";
  const groundedPilot = React.useMemo<OrganizationUser | null>(() => {
    if (!isAircraftBooking) return null;
    const allows = TYPE_REQUIREMENTS[type].allows;
    const byId = new Map<string, OrganizationUser>();
    for (const list of [studentsQ.data, rentersQ.data, instructorsQ.data]) {
      for (const ou of list ?? []) byId.set(String(ou.id), ou);
    }
    const candidateIds: string[] = [];
    if (isSelf && self && selfSide) candidateIds.push(String(self.orgUserId));
    if (allows.includes("students")) {
      if (effectiveStudentId) candidateIds.push(effectiveStudentId);
      for (const id of extraStudentIds) if (id) candidateIds.push(id);
    }
    if (allows.includes("renters")) {
      if (effectiveRenterId) candidateIds.push(effectiveRenterId);
      for (const id of extraRenterIds) if (id) candidateIds.push(id);
    }
    if (allows.includes("instructors") && effectiveInstructorId) {
      candidateIds.push(effectiveInstructorId);
    }
    for (const id of candidateIds) {
      const member = byId.get(id);
      if (member?.grounded) return member;
    }
    return null;
  }, [
    isAircraftBooking,
    type,
    isSelf,
    self,
    selfSide,
    effectiveStudentId,
    extraStudentIds,
    effectiveRenterId,
    extraRenterIds,
    effectiveInstructorId,
    studentsQ.data,
    rentersQ.data,
    instructorsQ.data,
  ]);
  const bookingLocationId = resolveLocationId(selectedResource, locationsQ.data);
  const bookingLocation =
    locationsQ.data?.find((l) => l.id === bookingLocationId) ?? editing?.location ?? null;
  const allowMultiDay = orgAllowMultiDay || type === "maintenance";

  //Which fleet request has to land before the picker means anything.
  const fleetQ = restrictToApproved ? approvedQ : resourcesQ;

  // Preselect the aircraft when the org has exactly one bookable aircraft.
  React.useEffect(() => {
    if (!open || isEditing || fleetQ.isPending || resourceTouched.current || resourceId) return;
    if (TYPE_REQUIREMENTS[type].resource !== "Aircraft") return;
    const bookable = eligibleResources.filter(
      (r) => type === "maintenance" || !groundedOf(r).grounded
    );
    if (bookable.length === 1) {
      setResourceId(String(bookable[0].id));
    }
  }, [open, isEditing, fleetQ.isPending, resourceId, type, eligibleResources]);

  // In a one-person school where the signed-in owner is the only person,
  // preselect them on the side the current reservation type requires.
  const soleOwnerId =
    !isSelf &&
    !isEditing &&
    myOrgUserId != null &&
    orgUsersQ.data?.length === 1 &&
    orgUsersQ.data[0].id === myOrgUserId
      ? String(myOrgUserId)
      : null;

  React.useEffect(() => {
    if (!open || !soleOwnerId || !rostersLoaded || personnelTouched.current) return;
    const req = TYPE_REQUIREMENTS[type];
    const inRoster = (side: PeopleSide) =>
      (rosterFor(side) ?? []).some((m) => String(m.id) === soleOwnerId);
    const allowsInstructors = req.allows.includes("instructors");
    const allowsStudents = req.allows.includes("students");
    const allowsRenters = req.allows.includes("renters");
    const hasInstructor = allowsInstructors && !!instructorId;
    const hasStudent = allowsStudents && (!!studentId || extraStudentIds.some(Boolean));
    const hasRenter = allowsRenters && (!!renterId || extraRenterIds.some(Boolean));
    const ownerOnStudents =
      allowsStudents && (studentId === soleOwnerId || extraStudentIds.includes(soleOwnerId));
    const ownerOnRenters =
      allowsRenters && (renterId === soleOwnerId || extraRenterIds.includes(soleOwnerId));
    const ownerOnInstructors = allowsInstructors && instructorId === soleOwnerId;

    if (
      req.requiresAll.includes("renters") &&
      !hasRenter &&
      !ownerOnInstructors &&
      !ownerOnStudents &&
      inRoster("renters")
    ) {
      setRenterId(soleOwnerId);
      return;
    }
    if (
      req.requiresAll.includes("instructors") &&
      !hasInstructor &&
      !ownerOnStudents &&
      !ownerOnRenters &&
      inRoster("instructors")
    ) {
      setInstructorId(soleOwnerId);
      return;
    }
    if (
      req.requiresAll.includes("students") &&
      !hasStudent &&
      !ownerOnInstructors &&
      !ownerOnRenters &&
      inRoster("students")
    ) {
      setStudentId(soleOwnerId);
      return;
    }
    if (req.requiresAny.length > 0) {
      const anyFilled =
        (req.requiresAny.includes("instructors") && hasInstructor) ||
        (req.requiresAny.includes("students") && hasStudent) ||
        (req.requiresAny.includes("renters") && hasRenter);
      if (anyFilled) return;
      for (const side of req.requiresAny) {
        if (side === "instructors" && !ownerOnStudents && !ownerOnRenters && inRoster("instructors")) {
          setInstructorId(soleOwnerId);
          return;
        }
        if (side === "students" && !ownerOnInstructors && !ownerOnRenters && inRoster("students")) {
          setStudentId(soleOwnerId);
          return;
        }
        if (side === "renters" && !ownerOnInstructors && !ownerOnStudents && inRoster("renters")) {
          setRenterId(soleOwnerId);
          return;
        }
      }
    }
  }, [
    open,
    soleOwnerId,
    rostersLoaded,
    type,
    instructorId,
    studentId,
    renterId,
    extraStudentIds,
    extraRenterIds,
    instructorsQ.data,
    studentsQ.data,
    rentersQ.data,
  ]);

  const currentSideCounts = React.useMemo<Partial<Record<PersonnelSide, number>>>(
    () => ({
      instructors: effectiveInstructorId ? 1 : 0,
      students: (effectiveStudentId ? 1 : 0) + extraStudentIds.filter(Boolean).length,
      renters: (effectiveRenterId ? 1 : 0) + extraRenterIds.filter(Boolean).length,
      guests: guestName.trim() || guestEmail.trim() ? 1 : 0,
    }),
    [
      effectiveInstructorId,
      effectiveStudentId,
      extraStudentIds,
      effectiveRenterId,
      extraRenterIds,
      guestName,
      guestEmail,
    ]
  );

  // Clear field errors immediately as soon as the rule is satisfied.
  React.useEffect(() => {
    if (!error || !errorField) return;
    if (
      errorField === "res-primary-instructors" ||
      errorField === "res-primary-students" ||
      errorField === "res-primary-renters" ||
      errorField === "res-counterpart"
    ) {
      const req = TYPE_REQUIREMENTS[type];
      const includeExtras = !isSelf || type === "shared";
      const personnel: NonNullable<CreateReservationInput["personnel"]> = {};
      const sideIds = (primary: string, extras: string[]) =>
        [primary, ...extras].filter(Boolean).map((id) => ({ id: Number(id) }));
      if (effectiveInstructorId && req.allows.includes("instructors")) {
        personnel.instructors = [{ id: Number(effectiveInstructorId) }];
      }
      if (effectiveStudentId && req.allows.includes("students")) {
        personnel.students = sideIds(effectiveStudentId, includeExtras ? extraStudentIds : []);
      }
      if (effectiveRenterId && req.allows.includes("renters")) {
        personnel.renters = sideIds(effectiveRenterId, includeExtras ? extraRenterIds : []);
      }
      const problem = personnelProblemForType(type, personnel);
      const problemControl = !problem?.side
        ? null
        : isSelf
          ? counterpartSide === problem.side || showSharedSelfCoPilot
            ? "res-counterpart"
            : showUnseatedSharedSelf
              ? `res-primary-${problem.side}`
              : null
          : `res-primary-${problem.side}`;
      // Clear this field's error as soon as THIS field's rule is satisfied or the
      // underlying validation message changes (e.g. shared 0 -> 1 pilot, or self seat flip).
      if (problem === null || problemControl !== errorField || problem.message !== error) {
        setError(null);
        setErrorField(null);
      }
      return;
    }
    if (
      errorField === "res-resource" &&
      (selectedResource != null || remoteLesson || !TYPE_REQUIREMENTS[type].resourceRequired)
    ) {
      setError(null);
      setErrorField(null);
      return;
    }
    if (errorField === "smart-date" && date) {
      setError(null);
      setErrorField(null);
      return;
    }
    if (
      (errorField === "smart-start" || errorField === "smart-end") &&
      validateTimeRange(startAt, endAt) === null
    ) {
      setError(null);
      setErrorField(null);
      return;
    }
    if (errorField === "guest-name" && guestName.trim()) {
      setError(null);
      setErrorField(null);
      return;
    }
    if (errorField === "guest-email" && /.+@.+\..+/.test(guestEmail.trim())) {
      setError(null);
      setErrorField(null);
      return;
    }
    if (errorField === "package-price") {
      const cents = parseMoneyInput(packageDollars);
      const isRecurrenceConflict = error.toLowerCase().includes("repeating");
      if (
        collectionStyle !== "prepaid_fixed" ||
        (isRecurrenceConflict && !recurrence.enabled) ||
        (!recurrence.enabled && cents != null && cents >= PACKAGE_PRICE_MINIMUM_MINOR)
      ) {
        setError(null);
        setErrorField(null);
      }
    }
  }, [
    error,
    errorField,
    type,
    isSelf,
    counterpartSide,
    effectiveInstructorId,
    effectiveStudentId,
    effectiveRenterId,
    extraStudentIds,
    extraRenterIds,
    selectedResource,
    remoteLesson,
    date,
    startAt,
    endAt,
    guestName,
    guestEmail,
    collectionStyle,
    recurrence.enabled,
    packageDollars,
  ]);

  // Switching type can strand a resource of the wrong kind in the picker's value.
  React.useEffect(() => {
    //Never while the fleet is still in flight. `eligibleResources` is empty until it
    //lands, so clearing on it would throw away the aircraft the calendar seeded, and a
    //renter's approved fleet is NEVER warm here, because nothing but this form asks for
    //it. The lane they clicked would just come up blank.
    if (fleetQ.isPending) return;
    if (resourceId && !eligibleResources.some((r) => String(r.id) === resourceId)) {
      //Say so when the reason is "not yours" rather than "wrong kind". A renter who
      //clicks the lane of a tail they aren't checked out on is otherwise handed an empty
      //Aircraft field with no explanation, the one case where the picker is narrower
      //than the board they clicked.
      if (restrictToApproved) {
        const name = (resourcesQ.data ?? []).find((r) => String(r.id) === resourceId);
        setUnapprovedResource(name ? resourceLabel(name).name : null);
        // Do not silently auto-preselect another tail while telling the member they
        // aren't checked out on the one they clicked.
        resourceTouched.current = true;
      }
      setResourceId("");
    }
  }, [resourceId, eligibleResources, fleetQ.isPending, restrictToApproved, resourcesQ.data]);
  const selectedSquawks = selectedResource
    ? openSquawksByResourceId.get(selectedResource.id) ?? []
    : [];

  const ratingOptions: ComboOption[] = (ratingsQ.data ?? []).map((r) => ({
    value: String(r.id),
    label: r.name,
  }));

  /**
   * After a maintenance booking saves: open or link its work order. The booking stands either
   * way, so a refused job is its own message rather than a failed booking.
   */
  async function linkJob(bookingId: number, previousJobId: number | null) {
    if (!canOpenWorkOrders(roles) || !resourceId || !startAt) return;
    // A booking that stopped being maintenance lets go of its job.
    const choice: MaintenanceJobChoice = type === "maintenance" ? jobChoice : { mode: "none" };
    if (choice.mode === "none" && previousJobId == null) return;
    try {
      const job = await applyJob({
        choice,
        bookingId,
        resourceId: Number(resourceId),
        request: notes || title,
        previousJobId,
        startsAt: startAt,
        technicianIds: technicianIds.map(Number),
      });
      if (job && choice.mode === "new") toast.success(`${job.label} opened for this booking`);
    } catch (err) {
      toast.error(`The booking is saved, but the work order was not: ${err instanceof ApiError ? err.message : "try again from the job"}`);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorField(null);

    //A member never sees a title field, and dispatch may leave it blank: either way
    //"N172TS · Dual" is what they would have typed anyway. Requiring it was the most
    //common reason a staff Book failed (PostHog, Oct 2026).
    const effectiveTitle = (isSelf ? "" : title.trim()) || autoTitle(selectedResource, type);
    if (!date) return fail("Pick a date.", "smart-date");
    const timeError = validateTimeRange(startAt, endAt);
    // One message covers both bounds, so name the one that is actually empty. Pointing
    // at Start when End is the blank control sends the user to a field that is fine.
    if (timeError)
      return fail(timeError, !startAt ? "smart-start" : !endAt ? "smart-end" : "smart-start");

    const locationId = resolveLocationId(selectedResource, locationsQ.data);

    const personnel: NonNullable<CreateReservationInput["personnel"]> = {};
    if (isGuest) {
      // Guest flights bill an outside pilot: needs guest name + email + a plane, optional instructor.
      if (!guestName.trim()) return fail("Enter the guest's name.", "guest-name");
      if (!/.+@.+\..+/.test(guestEmail.trim()))
        return fail("Enter a valid email. The guest's invoice is sent there.", "guest-email");
      if (!resourceId) return fail("Guest flights need an aircraft.", "res-resource");
      //The guest already on this booking keeps its id. Without it the server reads the
      //save as adding a SECOND guest and refuses ("A guest already exists on this
      //reservation"), so no edit to a guest flight could be saved from the console. Drag
      //(reservationToInput) always sent the id; only this form dropped it.
      const existingGuestId =
        editing?.type === "guest" ? editing.personnel?.guests?.[0]?.id : undefined;
      personnel.guests = [
        {
          ...(existingGuestId != null ? { id: existingGuestId } : {}),
          name: guestName.trim(),
          email: guestEmail.trim(),
          ...(guestPhone.trim() ? { phone: guestPhone.trim() } : {}),
        },
      ];
      if (effectiveInstructorId) personnel.instructors = [{ id: Number(effectiveInstructorId) }];
    } else {
      // Only compose the sides this type actually allows, a stale instructor
      // left selected from a previous type would otherwise be sent along and
      // rejected (a maintenance booking must carry nobody at all).
      const req = TYPE_REQUIREMENTS[type];

      //The leading payer FIRST, then anyone additional, in the order they were added.
      //Order is not cosmetic: the server bills the first person on a side when the org's
      //rule for a charge is "one person pays", and gives them the leftover cent of an
      //uneven division.
      const sideIds = (primary: string, extras: string[]) =>
        [primary, ...extras].filter(Boolean).map((id) => ({ id: Number(id) }));
      const includeExtras = !isSelf || type === "shared";

      if (effectiveInstructorId && req.allows.includes("instructors"))
        personnel.instructors = [{ id: Number(effectiveInstructorId) }];
      if (effectiveStudentId && req.allows.includes("students"))
        personnel.students = sideIds(effectiveStudentId, includeExtras ? extraStudentIds : []);
      if (effectiveRenterId && req.allows.includes("renters"))
        personnel.renters = sideIds(effectiveRenterId, includeExtras ? extraRenterIds : []);

      // The server enforces per-type personnel + resource rules; validate here so
      // the happy path doesn't 400 with an opaque "Reservation type is not valid".
      const personnelProblem = personnelProblemForType(type, personnel);
      if (personnelProblem) {
        // The validator names the side that broke the rule; the form knows which control
        // shows it. The self variant has at most ONE personnel picker, and only for the
        // types that offer a counterpart, so every other side has nothing to point at
        // and `fail` falls back to a toast.
        const { message, side } = personnelProblem;
        const control = !side
          ? null
          : isSelf
            ? counterpartSide === side || showSharedSelfCoPilot
              ? "res-counterpart"
              : showUnseatedSharedSelf
                ? `res-primary-${side}`
                : null
            : `res-primary-${side}`;
        return fail(message, control);
      }
      if (req.resourceRequired && !selectedResource && !remoteLesson) {
        return fail(
          `${typeLabel(type)} reservations need ${
            req.resource === "Aircraft" ? "an aircraft" : `a ${req.resource.toLowerCase()}`
          }.`,
          "res-resource"
        );
      }
    }

    let prepaidAmountCents: number | null = null;
    const canChargeWhenBooked = isStaff(roles) && !isSelf && type !== "maintenance" && !editing;
    const effectiveCollection = canChargeWhenBooked ? collectionStyle : "close_out";
    if (effectiveCollection === "prepaid_fixed") {
      if (recurrence.enabled) {
        return fail("Charge-when-booked is for a single booking, not a repeating series.", "package-price");
      }
      const packageCents = parseMoneyInput(packageDollars);
      // The server's floor for charge-when-booked: 50 minor units in EVERY currency (not
      // Stripe's 30 pence), so the form refuses exactly what the server would.
      if (packageCents == null || packageCents < PACKAGE_PRICE_MINIMUM_MINOR) {
        return fail(`Enter a package price of at least ${formatMoney(PACKAGE_PRICE_MINIMUM_MINOR)}.`, "package-price");
      }
      prepaidAmountCents = packageCents;
    }

    const input = buildReservationInput({
      title: effectiveTitle,
      type,
      startAt: startAt!,
      endAt: endAt!,
      // Never echo a raw `resourceId` string: a calendar click can seed an id from a
      // stale fleet row, and the picker may have cleared the visible selection while
      // state still held the number. Only send what the current eligible fleet resolves.
      resourceId: selectedResource?.id ?? null,
      locationId,
      //Null when the course answers it, so the server's own derivation runs. Sending the
      //picker's last value here would let a rating chosen BEFORE the student was added
      //survive as a hidden override of the course it now contradicts.
      ratingId: derivedRating ? null : ratingId ? Number(ratingId) : null,
      personnel,
      notes,
      collectionStyle: editing ? undefined : effectiveCollection,
      prepaidAmountCents: editing ? undefined : prepaidAmountCents,
    });
    // The whole list on maintenance; another type carries none (the server clears them when a
    // maintenance booking becomes something else).
    if (type === "maintenance") input.technicianOrgUserIds = technicianIds.map(Number);
    if (offersVideoCall) {
      Object.assign(input, videoCallInput(videoCall, !!editing?.meetingUrl));
      //An explicit null is how an edit lets a remote lesson give up the room it had;
      //anything else without a resource leaves the stored one alone.
      if (editing && remoteLesson && !selectedResource && editing.resource) input.resource = null;
    } else if (editing?.meetingUrl) {
      //A lesson moved off ground takes its call with it: only ground offers one.
      input.meetingUrl = null;
    }

    //Repeating booking. Editing never carries a rule: changing one occurrence is an
    //ordinary edit, and the server ignores `recurrence` on PATCH anyway.
    if (!editing) {
      const bookingLocation = locationsQ.data?.find((l) => l.id === locationId);
      const schoolRecurrenceZone =
        bookingLocation?.timeZone ?? organization?.timeZone ?? undefined;
      const { input: rule, problem } = toRecurrenceInput(
        recurrence,
        startAt,
        endAt,
        schoolRecurrenceZone ?? tz.zone,
        {
          maxUpcomingBookings,
        }
      );
      if (problem) {
        // No single control owns a recurrence problem, so `fail` toasts it.
        fail(problem, null);
        return;
      }
      if (rule) input.recurrence = rule;
    }

    try {
      if (editing) {
        const updated = await update.mutateAsync({ id: editing.id, input });
        toast.success("Reservation updated");
        if (updated?.meetingError) toast.warning(`Saved, but the video call wasn't made: ${updated.meetingError}`);
        await linkJob(editing.id, editing.type === "maintenance" ? (bookingJob.job?.id ?? null) : null);
        closeModal(false);
        return;
      }
      if (requiresApproval) {
        await createRequest.mutateAsync({
          start: input.start,
          end: input.end,
          type: input.type,
          title: input.title,
          timeZoneName: input.timeZoneName,
          notes: input.notes,
          meetingUrl: input.meetingUrl ?? undefined,
          meeting: input.meeting,
          resource: input.resource ?? undefined,
          location: input.location,
          rating: input.rating,
          personnel: input.personnel,
        });
        toast.success("Booking request submitted for approval");
        if (isSelf && asPage) {
          await navigate({ to: "/me/schedule", search: { tab: "requests" } });
          return;
        }
        closeModal(false);
        return;
      }
      const created = await create.mutateAsync(input);
      toast.success(
        input.recurrence ? "Repeating booking created" : "Reservation booked"
      );
      if (created?.meetingError) toast.warning(`Booked, but the video call wasn't made: ${created.meetingError}`);
      if (!input.recurrence && created?.id != null) await linkJob(created.id, null);
      if (isSelf && asPage) {
        await navigate({ to: "/me/schedule" });
        return;
      }
      closeModal(false);
      onCreated?.(created);
    } catch (err) {
      const fallback = editing
        ? "Couldn't update the reservation"
        : "Couldn't book the reservation";
      const msg = err instanceof ApiError ? err.message : fallback;
      // A server rejection (double booking, grounded aircraft, permission) names no
      // field, so this goes out as a toast rather than a line below the fold.
      fail(msg, null);
    }
  }

  /**
   * When the self form can't be filled in at all: the fleet is still loading, the request
   * failed, or this member has nothing of that kind to book. Dispatch has none of these.
   * it keeps its inline "Loading…" placeholder in the picker.
   *
   * A NODE rather than an early return, because the form now wears two shells: this has
   * to render inside whichever one it is in, and a bare Card floating over the calendar
   * (with no way to dismiss it) is what returning early would have produced.
   */
  const selfGate = !isSelf ? null : fleetQ.isPending ? (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Loading…
    </div>
  ) : fleetQ.isError ? (
    <ErrorState error={fleetQ.error} onRetry={() => void fleetQ.refetch()} />
  ) : eligibleResources.length === 0 && TYPE_REQUIREMENTS[type].resourceRequired ? (
    <EmptyState
      icon={Ban}
      compact
      // Keyed on the restriction rather than on the type: with checkouts enforced, a
      // student with no approvals has nothing to book on a dual either, and telling them
      // the school "hasn't set up any aircraft" would send them to ask the wrong question.
      title={
        restrictToApproved
          ? "You're not checked out on any aircraft"
          : `No ${TYPE_REQUIREMENTS[type].resource.toLowerCase()}s to book`
      }
      body={
        restrictToApproved
          ? "Ask your organization to approve you on the fleet you can fly."
          : `Your organization hasn't set up any ${TYPE_REQUIREMENTS[
              type
            ].resource.toLowerCase()}s yet.`
      }
      docs={restrictToApproved ? "approve-members" : "add-an-aircraft"}
    />
  ) : null;

  const body = (
      <form id="modal-reservation-form" onSubmit={submit} data-doc-shot="reservation-form-dispatch" className="space-y-4">
        <BookingZoneBanner />
        {rampedOutLock && (
          <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            This aircraft is off the ramp. Only the end time and notes can change until it
            is back and closed out.
          </p>
        )}

        {/* A `fieldset` rather than a `disabled` on each control: it disables every
            descendant natively, including the ones added next year, so the lock cannot
            be defeated by forgetting one. */}
        <fieldset disabled={rampedOutLock} className="space-y-4 disabled:opacity-60">
        {/* Dispatch names its bookings; a member's is generated from the aircraft
            and the type, see autoTitle. */}
        {!isSelf && (
          <div className="space-y-1.5">
            <Label htmlFor="res-title">
              Title <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="res-title"
              aria-invalid={errorField === "res-title"}
              aria-describedby="res-title-hint"
              value={title}
              maxLength={50}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={autoTitle(selectedResource, type)}
              autoFocus
            />
            <p id="res-title-hint" className="text-xs text-muted-foreground">
              Left blank, it's called "{autoTitle(selectedResource, type)}".
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="res-type">Type</Label>
              <DocsHint topic="reservation-type" />
            </div>
            <Select
              value={type}
              onValueChange={(v) => {
                const nextType = v as ReservationType;
                // The rules just changed, so a field reddened under the old type is now
                // making a claim that may no longer be true.
                setError(null);
                setErrorField(null);
                personnelTouched.current = false;
                if (isSelf && type === "shared" && nextType !== "shared") {
                  setExtraStudentIds([]);
                  setExtraRenterIds([]);
                  setStudentId("");
                  setRenterId("");
                }
                setType(nextType);
                typeTouched.current = true;
              }}
            >
              <SelectTrigger id="res-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent data-doc-shot={isSelf ? "me-book-type-dropdown" : undefined}>
                {typeOptions.map((t) => (
                  <SelectItem key={t} value={t}>
                    <span className="flex items-center gap-2">
                      <span className={cn("size-2 rounded-full", DOT_CLASS[t])} aria-hidden />
                      {typeLabel(t)}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{TYPE_REQUIREMENTS[type].resource === "Aircraft" ? "Aircraft" : TYPE_REQUIREMENTS[type].resource}</Label>
            <Combobox
              id="res-resource"
              invalid={errorField === "res-resource"}
              options={resourceChoices}
              value={resourceId || (resourceOptional ? NOT_LISTED : "")}
              onChange={(v) => {
                pickResource(v === NOT_LISTED ? "" : v);
                setUnapprovedResource(null);
              }}
              placeholder={resourcesQ.isLoading ? "Loading…" : "Select resource"}
              searchPlaceholder="Search fleet…"
              emptyText={`No ${TYPE_REQUIREMENTS[type].resource.toLowerCase()}s set up.`}
            />
            {error && errorField === "res-resource" && (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            )}
            {unapprovedResource && (
              <p className="text-xs text-muted-foreground">
                You're not checked out on {unapprovedResource}, pick one you're approved
                to fly, or ask your organization.
              </p>
            )}
          </div>
        </div>

        {offersVideoCall && (
          <VideoCallField
            value={videoCall}
            onChange={(next) => {
              setVideoCall(next);
              if (errorField === "res-video-call-link") {
                setError(null);
                setErrorField(null);
              }
            }}
            invalid={errorField === "res-video-call-link"}
            instructorOrgUserId={effectiveInstructorId ? Number(effectiveInstructorId) : null}
          />
        )}

        {/* Which seat the member is in, when they hold both roles. Dispatch never
            asks, it names both people outright. */}
        {seatIsAmbiguous && counterpartSide && (
          <div data-doc-shot="me-book-your-seat" className="space-y-1.5">
            <Label>Your seat</Label>
            <div
              role="radiogroup"
              aria-label="Your seat on this booking"
              className="flex w-fit flex-wrap gap-1 rounded-lg border border-border bg-muted/40 p-1"
            >
              {[
                { instructing: true, label: "I'm instructing" },
                { instructing: false, label: "I'm the student" },
              ].map((opt) => (
                <Button
                  key={String(opt.instructing)}
                  type="button"
                  role="radio"
                  aria-checked={asInstructor === opt.instructing}
                  variant={asInstructor === opt.instructing ? "default" : "ghost"}
                  size="sm"
                  onClick={() => {
                    setAsInstructor(opt.instructing);
                    //The counterpart is on the other side now, so the old pick is
                    //meaningless.
                    setInstructorId("");
                    setStudentId("");
                    setExtraStudentIds([]);
                    if (errorField === "res-counterpart") {
                      setError(null);
                      setErrorField(null);
                    }
                  }}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Full-width under the picker so a long grounding reason has room.
            Skipped for maintenance: whoever is booking the work already knows
            the aircraft's state, and the notice can't know what they're
            actually there to fix. */}
        {type !== "maintenance" && (
          <>
            <AirworthinessNotice resource={selectedResource} squawks={selectedSquawks} />
            {selectedResource?.type?.plane ? (
              <ResourcePapersButton resourceId={selectedResource.id} />
            ) : null}
            {/* Said at the moment the dates are chosen, which is the only moment it can stop
                somebody being surprised by the invoice. Inside the same maintenance guard as
                the notice above: a maintenance booking is never invoiced. */}
            <OvernightMinimumNotice
              start={startAt}
              end={endAt}
              timeZone={tz.zone}
              resource={selectedResource}
              orgMinimumTenths={billingQ.data?.overnightMinimumTenths ?? null}
              graceMinutes={billingQ.data?.overnightGraceMinutes ?? null}
            />
          </>
        )}

        </fieldset>

        <SmartTimeRange
          lockStart={rampedOutLock}
          invalidField={errorField}
          date={date}
          onDateChange={setDate}
          start={startAt}
          end={endAt}
          onChange={(s, e) => {
            setStartAt(s);
            setEndAt(e);
          }}
          resourceId={resourceId ? Number(resourceId) : null}
          // Say "simulator" or "room" when that is what is booked. resourceLabel already
          // classifies it for the picker's hint column, so there is no new lookup here.
          resourceNoun={
            selectedResource ? resourceLabel(selectedResource).kind.toLowerCase() : "resource"
          }
          personnelUserIds={personnelUserIds}
          allowMultiDay={allowMultiDay}
          policy={type === "maintenance" ? NO_BOOKING_TIME_POLICY : timePolicy}
          relaxNoticeAndHorizon={relaxNoticeAndHorizon}
          restoreWindow={
            editing ? { start: new Date(editing.start), end: new Date(editing.end) } : null
          }
          excludeReservationId={editing?.id ?? null}
          locationId={bookingLocationId}
          location={bookingLocation}
          reservationType={type}
          applyBookingPolicy={type === "maintenance" ? false : true}
        />
        {error &&
          (errorField === "smart-date" ||
            errorField === "smart-start" ||
            errorField === "smart-end") && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}

        {isSelf && !editing ? (
          <NotifyIfOpens
            date={date}
            timeZone={tz.zone}
            resourceId={resourceId ? Number(resourceId) : null}
            resourceName={selectedResource ? resourceLabel(selectedResource).name : null}
            instructorOrgUserId={
              TYPE_REQUIREMENTS[type].allows.includes("instructors") && effectiveInstructorId
                ? Number(effectiveInstructorId)
                : null
            }
            reservationType={type}
          />
        ) : null}

        <fieldset disabled={rampedOutLock} className="space-y-4 disabled:opacity-60">
        {isGuest ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="guest-name">Guest name</Label>
                <Input
                  id="guest-name"
                  aria-invalid={errorField === "guest-name"}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Jane Aviator"
                  autoComplete="off"
                />
                {error && errorField === "guest-name" && (
                  <p className="text-xs text-destructive" role="alert">
                    {error}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="guest-email">Guest email</Label>
                <Input
                  id="guest-email"
                  aria-invalid={errorField === "guest-email"}
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="jane@example.com"
                  autoComplete="off"
                />
                {error && errorField === "guest-email" && (
                  <p className="text-xs text-destructive" role="alert">
                    {error}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="guest-phone">Guest phone (optional)</Label>
                <Input
                  id="guest-phone"
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder="(555) 555-5555"
                  autoComplete="off"
                />
              </div>
              {/* A member taking a guest up IS the instructor, there is nobody to
                  assign. Dispatch picks who flies them. */}
              {!isSelf && (
                <div className="space-y-1.5">
                  <Label>Instructor (optional)</Label>
                  <Combobox
                    options={memberOptions(instructorsQ.data)}
                    value={instructorId}
                    onChange={setInstructorId}
                    placeholder="Assign instructor"
                    searchPlaceholder="Search instructors…"
                    emptyText="No instructors."
                  />
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {collectionStyle === "prepaid_fixed"
                ? "The guest is emailed a Stripe invoice for the package price when you book. They can pay any time, including the day of. Instructors see Collect payment until it is paid. Close-out still records Hobbs and does not bill the hop a second time."
                : "The guest is emailed an invoice after the flight is closed out, no account needed."}
            </p>
          </div>
        ) : type === "maintenance" ? (
          // Nobody is seated on maintenance (the server refuses personnel on it). The work and
          // the bill are the work order's, which the booking links; who does it is the
          // booking's technicians. A repeating booking links no job: one job is one visit.
          <div className="space-y-3">
            {canOpenWorkOrders(roles) && !recurrence.enabled ? (
              <MaintenanceJobField
                resourceId={resourceId ? Number(resourceId) : null}
                value={jobChoice}
                onChange={pickJob}
                linked={bookingJob.job}
                formatBooking={(iso) => `${tz.date(new Date(iso), "short")}, ${tz.time(new Date(iso))}`}
              />
            ) : null}
            <BookingTechniciansField value={technicianIds} onChange={setTechnicianIds} />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {/* A member is already on one side of this booking, so they pick only
                the other. Dispatch names both. */}
            {isSelf ? (
              counterpartSide ? (
                <div className="space-y-1.5">
                  <Label htmlFor="res-counterpart">
                    {counterpartSide === "instructors" ? "Instructor" : "Student"}{" "}
                    <span className="font-normal text-muted-foreground">
                      {sideRequirementHint(type, counterpartSide, currentSideCounts)}
                    </span>
                  </Label>
                  <Combobox
                    id="res-counterpart"
                    invalid={errorField === "res-counterpart"}
                    options={
                      counterpartSide === "instructors"
                        ? partnerSortedOptions(instructorsQ.data, isAircraftBooking)
                        : partnerSortedOptions(studentsQ.data, isAircraftBooking)
                    }
                    value={counterpartSide === "instructors" ? instructorId : studentId}
                    onChange={
                      counterpartSide === "instructors" ? setInstructorId : setStudentId
                    }
                    placeholder={
                      counterpartSide === "instructors"
                        ? "Select an instructor…"
                        : "Select a student…"
                    }
                    searchPlaceholder="Search…"
                    emptyText="Nobody found."
                  />
                  {error && errorField === "res-counterpart" && (
                    <p className="text-xs text-destructive" role="alert">
                      {error}
                    </p>
                  )}
                </div>
              ) : showSharedSelfCoPilot ? (() => {
                const renterRoster = rentersQ.data ?? [];
                const studentRoster = studentsQ.data ?? [];
                const seen = new Set<string>(selfOrgUserId ? [selfOrgUserId] : []);
                const combined: OrganizationUser[] = [];
                for (const ou of selfSide === "renters"
                  ? [...renterRoster, ...studentRoster]
                  : [...studentRoster, ...renterRoster]) {
                  const key = String(ou.id);
                  if (seen.has(key)) continue;
                  seen.add(key);
                  combined.push(ou);
                }
                const coPilotValue =
                  selfSide === "renters"
                    ? extraRenterIds[0] || studentId || ""
                    : extraStudentIds[0] || renterId || "";
                const coPilotIsPilot =
                  selfSide === "students" || Boolean(studentId) || extraStudentIds.some(Boolean);
                const coPilotLabel = coPilotIsPilot ? "Secondary pilot" : "Secondary renter";
                const onCoPilotChange = (nextId: string) => {
                  personnelTouched.current = true;
                  const inRenters = renterRoster.some((m) => String(m.id) === nextId);
                  const inStudents = studentRoster.some((m) => String(m.id) === nextId);
                  if (selfSide === "renters") {
                    if (!nextId) {
                      setExtraRenterIds([]);
                      setStudentId("");
                    } else if (inRenters) {
                      setStudentId("");
                      setExtraRenterIds([nextId]);
                    } else if (inStudents) {
                      setExtraRenterIds([]);
                      setStudentId(nextId);
                    }
                  } else {
                    if (!nextId) {
                      setExtraStudentIds([]);
                      setRenterId("");
                    } else if (inStudents) {
                      setRenterId("");
                      setExtraStudentIds([nextId]);
                    } else if (inRenters) {
                      setExtraStudentIds([]);
                      setRenterId(nextId);
                    }
                  }
                };
                return (
                  <div className="space-y-1.5">
                    <Label htmlFor="res-counterpart">
                      {coPilotLabel}{" "}
                      <span className="font-normal text-muted-foreground">(required)</span>
                    </Label>
                    <Combobox
                      id="res-counterpart"
                      invalid={errorField === "res-counterpart"}
                      options={memberOptions(combined, undefined, isAircraftBooking)}
                      value={coPilotValue}
                      onChange={onCoPilotChange}
                      placeholder={`Select ${coPilotLabel.toLowerCase()}…`}
                      searchPlaceholder="Search pilots…"
                      emptyText="No pilots found."
                    />
                    {error && errorField === "res-counterpart" && (
                      <p className="text-xs text-destructive" role="alert">
                        {error}
                      </p>
                    )}
                  </div>
                );
              })() : null
            ) : null}

            {/* Only the sides this type accepts: a rental has no instructor, a dual has
                no renter. Mirrors the server's type matrix.

                Solo is exclusive (one pilot): show Instructor OR Student, never both.
                Picking one clears and hides the other so the empty dropdown does not
                look required beside an already-filled seat. */}
            {!isSelf && showDispatchInstructor && (() => {
              const help = sideHelp("instructors", setDispatchInstructorId);
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="res-primary-instructors">
                    Instructor{" "}
                    <span className="font-normal text-muted-foreground">
                      {sideRequirementHint(type, "instructors", currentSideCounts)}
                    </span>
                  </Label>
                  <Combobox
                    id="res-primary-instructors"
                    invalid={errorField === "res-primary-instructors"}
                    options={[
                      ...memberOptions(
                        instructorsQ.data,
                        assignedElsewhere("instructors"),
                        isAircraftBooking
                      ),
                      ...help.extra,
                    ]}
                    value={instructorId}
                    onChange={setDispatchInstructorId}
                    placeholder="Assign instructor"
                    searchPlaceholder="Search instructors…"
                    emptyText={help.emptyText}
                    action={help.actions}
                  />
                  {error && errorField === "res-primary-instructors" && (
                    <p className="text-xs text-destructive" role="alert">
                      {error}
                    </p>
                  )}
                  {help.note && <p className="text-xs text-muted-foreground">{help.note}</p>}
                </div>
              );
            })()}
            {showDispatchStudent && (
              <PeopleOnSide
                label={type === "shared" ? "Pilot" : "Student"}
                pluralLabel={type === "shared" ? "Pilots" : "Students"}
                side="students"
                invalid={errorField === "res-primary-students"}
                error={errorField === "res-primary-students" ? error : null}
                requirementHint={sideRequirementHint(type, "students", currentSideCounts)}
                markGrounded={isAircraftBooking}
                type={type}
                roster={studentsQ.data}
                primaryId={studentId}
                setPrimaryId={setDispatchStudentId}
                extraIds={extraStudentIds}
                setExtraIds={setExtraStudentIds}
                assignedElsewhere={assignedElsewhere("students")}
                takenOnSide={takenOnSide}
                searchPlaceholder={type === "shared" ? "Search pilots…" : "Search students…"}
                emptyText={type === "shared" ? "No pilots found." : emptySideText("students")}
                help={sideHelp("students", setDispatchStudentId)}
              />
            )}
            {(!isSelf || showUnseatedSharedSelf) &&
              TYPE_REQUIREMENTS[type].allows.includes("renters") && (
              <PeopleOnSide
                label={type === "shared" && dispatchHasStudent ? "Pilot" : "Renter"}
                pluralLabel={type === "shared" && dispatchHasStudent ? "Pilots" : "Renters"}
                sharedOffset={type === "shared" ? dispatchStudentCount : 0}
                side="renters"
                invalid={errorField === "res-primary-renters"}
                error={errorField === "res-primary-renters" ? error : null}
                requirementHint={sideRequirementHint(type, "renters", currentSideCounts)}
                markGrounded={isAircraftBooking}
                type={type}
                roster={rentersQ.data}
                primaryId={renterId}
                setPrimaryId={setDispatchRenterId}
                extraIds={extraRenterIds}
                setExtraIds={setExtraRenterIds}
                assignedElsewhere={assignedElsewhere("renters")}
                takenOnSide={takenOnSide}
                searchPlaceholder={
                  type === "shared" && dispatchHasStudent ? "Search pilots…" : "Search renters…"
                }
                emptyText={emptySideText("renters")}
                help={sideHelp("renters", setDispatchRenterId)}
              />
            )}
            {/* THE RATE CARD, but only when the course has not already answered it.
                A Course points at a rating for pricing, so a student on exactly one course
                does not need anybody to choose one: the server derives it on create (see
                `ratingForBooking`) and this says so rather than leaving a picker that could
                contradict the lesson shown right above it. */}
            {derivedRating ? (
              <div className="space-y-1.5">
                <Label>Rating</Label>
                <p className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                  <GraduationCap className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{derivedRating.name}</span>
                    <span className="text-muted-foreground">, from their course</span>
                  </span>
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Rating (optional)</Label>
                <Combobox
                  options={ratingOptions}
                  value={ratingId}
                  onChange={setRatingId}
                  placeholder="Select rating"
                  searchPlaceholder="Search ratings…"
                  emptyText="No ratings."
                />
              </div>
            )}
            {/* Solo: the other seat is hidden, not disabled. Say why, and how to get a dual. */}
            {!isSelf &&
              typeExclusive &&
              (dispatchHasInstructor || dispatchHasStudent) && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Solo has one pilot. To fly with an instructor, switch the type to Dual.
                </p>
              )}
            {groundedPilot && (() => {
              const isSelfGrounded = isSelf && self != null && groundedPilot.id === self.orgUserId;
              const unpaid = isUnpaidInvoicesGroundedReason(groundedPilot.groundedReason);
              const incompleteFlight = isIncompleteFlightGroundedReason(
                groundedPilot.groundedReason
              );
              const pilotName = groundedPilot.user?.name?.trim() || "This pilot";
              return (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-[color-mix(in_oklch,var(--destructive)_30%,transparent)] bg-[color-mix(in_oklch,var(--destructive)_10%,transparent)] p-3 text-sm sm:col-span-2"
                >
                  <Ban className="mt-0.5 size-4 shrink-0 text-destructive" />
                  <div className="min-w-0 space-y-1">
                    <p className="text-destructive">
                      {isSelfGrounded ? (
                        unpaid ? (
                          <>
                            <span className="font-medium">Your account is grounded</span> for unpaid
                            invoices. Paying them lifts it.
                          </>
                        ) : incompleteFlight ? (
                          <>
                            <span className="font-medium">Your account is grounded</span> because
                            you have an incomplete flight awaiting close-out. Complete your
                            outstanding flight close-out to clear this restriction.
                          </>
                        ) : (
                          <>
                            <span className="font-medium">Your account is grounded</span> from
                            flying aircraft. Contact your school.
                          </>
                        )
                      ) : unpaid ? (
                        <>
                          <span className="font-medium">{pilotName} is grounded</span> for unpaid
                          invoices. Paying them lifts it.
                        </>
                      ) : incompleteFlight ? (
                        <>
                          <span className="font-medium">{pilotName} is grounded</span> for an
                          incomplete flight awaiting close-out. Completing the close-out lifts it.
                        </>
                      ) : (
                        <>
                          <span className="font-medium">{pilotName} is grounded</span> from flying
                          aircraft and cannot be booked until lifted.
                        </>
                      )}
                    </p>
                    {isSelfGrounded && unpaid && (
                      <Link
                        to="/me/invoices"
                        className="inline-block text-xs font-medium text-foreground underline underline-offset-2"
                      >
                        View invoices
                      </Link>
                    )}
                    {isSelfGrounded && incompleteFlight && (
                      <Link
                        to="/me/schedule"
                        className="inline-block text-xs font-medium text-foreground underline underline-offset-2"
                      >
                        Open my schedule
                      </Link>
                    )}
                  </div>
                </div>
              );
            })()}
            {/* Where this student is in their syllabus, while the booking is still being
                made. Full-width under the people row so it does not crowd the instructor
                column. Both competitors surface this here, and it is the moment it is
                useful: the person picking a slot is usually deciding what the lesson is. */}
            {!isSelf && showDispatchStudent && (
              <NextLessonHint
                className="sm:col-span-2"
                orgUserId={Number(effectiveStudentId) || null}
                type={type}
              />
            )}
          </div>
        )}

        </fieldset>

        {isStaff(roles) && !isSelf && type !== "maintenance" && !editing ? (
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center gap-1">
              <Label className="text-xs font-medium text-muted-foreground">How this booking is billed</Label>
              <DocsHint topic="collection-style" />
            </div>
            <Select
              value={collectionStyle}
              onValueChange={(value) => setCollectionStyle(value as "close_out" | "prepaid_fixed")}
            >
              <SelectTrigger aria-label="How this booking is billed">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="close_out">Bill after the flight (Hobbs and instruction)</SelectItem>
                <SelectItem value="prepaid_fixed">Charge a package price when booked</SelectItem>
              </SelectContent>
            </Select>
            {collectionStyle === "prepaid_fixed" ? (
              <div className="space-y-1.5">
                <Label htmlFor="package-price">Package price ({billingCurrencyLabel()})</Label>
                <Input
                  id="package-price"
                  aria-invalid={errorField === "package-price"}
                  inputMode="decimal"
                  placeholder="249.00"
                  value={packageDollars}
                  onChange={(e) => setPackageDollars(e.target.value)}
                />
                {error && errorField === "package-price" && (
                  <p className="text-xs text-destructive" role="alert">
                    {error}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Stripe invoices this amount when you save. The guest can pay any time,
                  including the day of. Instructors see Collect payment until it is paid.
                  Close-out still records Hobbs and does not bill the hop a second time.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1.5">
          {/* Repeating bookings are a create-time choice; editing one occurrence of a
              series is just an ordinary edit. */}
          {!isEditing && (
            <RecurrenceField
              value={recurrence}
              onChange={setRecurrence}
              start={startAt}
              disabled={create.isPending}
              maxUpcomingBookings={maxUpcomingBookings}
            />
          )}

          {/* The student's own syllabus position, as dispatch sees it on their side. Renders
              nothing for someone on no course, which is most members. */}
          {isSelf && self ? <NextLessonHint orgUserId={self.orgUserId} type={type} self /> : null}

          <Label htmlFor="res-notes">Notes</Label>
          <Textarea
            id="res-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything dispatch should know…"
            rows={3}
          />
        </div>

        {error && !errorField && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

      </form>
  );

  const content = selfGate ?? body;

  //Wider than the default dialog: this form carries two person pickers, a smart time
  //range and the repeat control, and the narrower column was making rows of controls
  //overflow rather than wrap. /me/book is a page, so it gets a card instead.
  //-------------------------------------------------------------------------------
  // Cancel + submit, shared by BOTH shells.
  //
  // These used to live inline in the modal's `footer` prop, and the page branch
  // below returned before ever reaching it, so /me/book rendered a complete
  // reservation form ending at Notes with NO WAY TO SUBMIT IT. Self-serve booking
  // was dead on every role, in production, and the form looked perfectly normal,
  // which is why it read as "the owner can't book" rather than as a missing button.
  // The Cancel branch here still says `isSelf && asPage`, which is what it was
  // written for; it just never had a page to run in.
  //
  // Submitting is by `form=` id rather than by nesting, so this works from a card
  // footer and a dialog footer alike.
  //-------------------------------------------------------------------------------
  const actions = (
    <div className="flex justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        onClick={() => (isSelf && asPage ? void navigate({ to: "/me/schedule" }) : closeModal(false))}
      >
        Cancel
      </Button>
      <Button
        type="submit"
        form="modal-reservation-form"
        disabled={create.isPending || createRequest.isPending || update.isPending || rampStateUnknown}
      >
        {isEditing
          ? update.isPending
            ? "Saving…"
            : "Save changes"
          : create.isPending || createRequest.isPending
            ? requiresApproval
              ? "Submitting…"
              : "Booking…"
            : requiresApproval
              ? "Submit request"
              : "Book reservation"}
      </Button>
    </div>
  );

  if (asPage) {
    return (
      <Card data-doc-shot="me-book-solo">
        {/* The gate states are whole-card empty/error states and bring their own
            framing, a header over "You're not checked out on any aircraft" reads as
            a form that failed rather than an answer. */}
        {!selfGate && (
          <CardHeader>
            <CardTitle>Book a reservation</CardTitle>
          </CardHeader>
        )}
        <CardContent className={cn(selfGate && "p-0")}>{content}</CardContent>
        {/* A gate state is an answer, not a form, "Book reservation" under "You're
            not checked out on any aircraft" would submit nothing. */}
        {!selfGate && <CardFooter className="justify-end">{actions}</CardFooter>}
      </Card>
    );
  }

  return (
    <ResponsiveModal
      footer={actions}
      open={open}
      onOpenChange={closeModal}
      size="xl"
      title={isEditing ? "Edit reservation" : isSelf ? "Book yourself in" : "New reservation"}
      description={
        isEditing
          ? "Change the aircraft, crew or times for this reservation."
          : isSelf
            ? "You're on this reservation, pick what you're booking and when."
            : "Book an aircraft, simulator or room, and the people on it."
      }
    >
      {content}
      {/* "Invite an instructor" from an empty picker: the People page's own invite, with
          the role already ticked, so the booking in progress is not lost. */}
      {canManagePeople && (
        <InviteModal
          open={inviteSide != null}
          onOpenChange={(next) => !next && setInviteSide(null)}
          initialRoles={inviteSide ? { [sideRole(inviteSide)]: true } : undefined}
        />
      )}
    </ResponsiveModal>
  );
}
