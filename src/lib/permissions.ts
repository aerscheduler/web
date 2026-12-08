import { redirect } from "@tanstack/react-router";
import type { GrantName, ReservationType, Role } from "@/types/api";
import { grantsFromSession, hasActiveOrg, rolesFromSession } from "./auth";

/**
 * Single source of truth for who can see/do what, mirroring the SERVER's real
 * guards (the server is authoritative; this keeps the UI honest and consistent).
 *
 * Role model (server: 7 independent, non-hierarchical relations):
 *   owner ⊃ admin (enforced invariant), dispatcher, instructor, student,
 *   renter, technician are separate. `isOrgAdmin` on the server = adminRole
 *   (owner passes via the invariant); it is NOT dispatcher.
 *
 * Predicates that need a specific *reservation* to answer (can I cancel this
 * flight? ramp it out? edit it?) live in `components/schedule/close-out.ts`,
 * since they turn on who is assigned to that reservation rather than on roles
 * alone. This module owns everything answerable from roles.
 */
export const isOwner = (r: Role[]) => r.includes("owner");
export const isAdmin = (r: Role[]) => r.includes("admin") || isOwner(r);
export const isDispatcher = (r: Role[]) => r.includes("dispatcher");
export const isInstructor = (r: Role[]) => r.includes("instructor");
export const isStudent = (r: Role[]) => r.includes("student");
export const isRenter = (r: Role[]) => r.includes("renter");
export const isTechnician = (r: Role[]) => r.includes("technician");
/** owner | admin | dispatcher, the "runs the operation" set. */
export const isStaff = (r: Role[]) => isAdmin(r) || isDispatcher(r);
/** Holds a role that seats them on a booking to fly or learn: instructor, student or renter. */
export const fliesHere = (r: Role[]) => isInstructor(r) || isStudent(r) || isRenter(r);
/**
 * A technician with no flying role: works on the aircraft and never flies them here. Their Home
 * is the shop's work rather than a pilot's day, and their personal menu drops the bills and
 * currencies a pilot has (kept when they do have one). The phone's technician persona.
 */
export const fixesAircraftOnly = (r: Role[]) => isTechnician(r) && !fliesHere(r);

const anyMember = (_r: Role[]) => true;

/**
 * Which roles may ACCESS each top-level route. View-only-mirror model:
 * members may VIEW the org schedule / people / aircraft (the server serves
 * those to any member); billing, reports, facilities, and settings are
 * admin-only; the dashboard/compliance are staff; maintenance is staff or
 * technician. Actions within these pages are gated separately (see the `can*`
 * helpers), visibility ≠ permission to mutate.
 */
export const ROUTE_ACCESS: Record<string, (roles: Role[]) => boolean> = {
  "/dashboard": isStaff,
  "/schedule": anyMember,
  "/people": anyMember,
  "/aircraft": anyMember,
  "/facilities": isAdmin,
  "/billing": isAdmin,
  // Reports are per-category on the server now: the catalog only returns what
  // the caller's roles grant, so a dispatcher reaching this page sees operations,
  // fleet and people reports and no financial section at all. Gating the whole
  // route on admin would keep forcing schools to make a dispatcher an admin just
  // to pull a utilization report, and hand over revenue per named person with it.
  "/reports": (r) => isStaff(r) || isTechnician(r),
  "/operations/cancellations": isStaff,
  "/compliance": isStaff,
  //This USED to say "matches the server: designing a syllabus is isOrgAdmin". It did, once.
  //Then the four training grants landed and the server moved to
  //`hasTrainingGrant("configureTraining")`, admin by bypass, or anybody the school has
  //granted it to, and nobody moved this. The result was that the entire granular
  //permissions feature was unreachable by the exact people it exists for: a chief
  //instructor granted `configureTraining` opened /training and was redirected to /me,
  //and the "give this to an FAA inspector" auditor grant handed the inspector a page
  //they could not load.
  //
  //Admin or instructor, matching the phone: a dispatcher with no training grant cannot
  //enroll or grade, and the page was a dead end. Grants still WIDEN it below for an
  //auditor, a chief instructor, and anyone handed manageEnrollment. The PAGE degrades:
  //the course library only renders if the courses call succeeds, so somebody with
  //`manageEnrollment` and no `configureTraining` gets the roster they are entitled to.
  "/training": (r) => isAdmin(r) || isInstructor(r),
  //A student's training RECORD is not the course library. The server serves this to any
  //member and scopes it per viewer (`canReadEnrollment`), and the person detail page.
  //open to any member, links straight to it. Guarding it on admin made that link a
  //dead end for the instructor whose student it is.
  "/training/enrollments": anyMember,
  "/maintenance": (r) => isStaff(r) || isTechnician(r),
  // Write-up only. GET one is any org member (airworthiness for the PIC); the
  // Maintenance board above stays staff. Nested `/maintenance/squawks/:id`
  // matches this key, not `/maintenance`, so a student following a link lands
  // on the record instead of Home.
  "/maintenance/squawks": anyMember,
  //Matches the server exactly: `GET /audit` is isOrgAdmin. A dispatcher offered this
  //link would reach a page that could only 403.
  "/audit-logs": isAdmin,
  "/settings": isAdmin,
  // Matches BookingOfferingService: isOrgAdmin. Left off ROUTE_GRANTS so an office
  // manager with manageOrgSettings can still reach Settings without a page whose API
  // would 403.
  "/offerings": isAdmin,
};

/**
 * The same rules again, asked of the caller's GRANTS instead of their roles.
 *
 * Only the routes where a grant expression is exactly equivalent appear here, and
 * `permissions.test.ts` proves that equivalence against every role combination that
 * exists in production. Anything absent falls through to the role rule above, which stays
 * the authority for it.
 *
 * TWO ROUTES ARE DELIBERATELY ABSENT, and they are absent for opposite reasons.
 *
 * `/training` is an IDENTITY question, not an authority one. It admits admins or
 * instructors, and no grant identifies an instructor: instructing is something a person
 * IS, which is why `BASELINE_GRANTS.instructor` is a single lock-window override.
 * Dispatchers are out unless they hold a training grant, matching the phone nav.
 *
 * The `anyMember` routes are absent because there is nothing to express: everybody
 * already passes, and a grant rule could only take that away.
 */
const ROUTE_GRANTS: Record<string, (g: Set<GrantName>) => boolean> = {
  "/dashboard": (g) => g.has("viewOperationsReports"),
  "/facilities": (g) => g.has("manageFleet"),
  "/billing": (g) => g.has("viewInvoices"),
  "/reports": (g) =>
    g.has("viewOperationsReports") ||
    g.has("viewFleetReports") ||
    g.has("viewPeopleReports") ||
    g.has("viewRevenueReports"),
  "/operations/cancellations": (g) => g.has("viewOperationsReports"),
  "/compliance": (g) => g.has("viewMemberRecords"),
  "/maintenance": (g) => g.has("viewMaintenance"),
  "/audit-logs": (g) => g.has("viewAuditLog"),
  "/settings": (g) => g.has("manageOrgSettings"),
};

/** Nested pages inherit the nearest registered parent (e.g. /settings/integrations/…). */
function routeKey(path: string): string | undefined {
  if (ROUTE_ACCESS[path]) return path;
  return Object.keys(ROUTE_ACCESS)
    .filter((k) => path.startsWith(`${k}/`))
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * Can this caller reach `path`? Unlisted paths (e.g. /me/*, /notifications) are open.
 *
 * Grants first, roles as the fallback. The fallback is not belt-and-braces: a session
 * saved before permissions shipped has none, and the fetch can fail, and in both cases
 * denying every guarded page would be far worse than answering from roles. It costs
 * nothing to keep while the two provably agree, and it is what gets deleted once the
 * server starts resolving explicit grant rows that roles cannot predict.
 */
export function canAccess(
  path: string,
  roles: Role[],
  grants: Set<GrantName> | null = grantsFromSession()
): boolean {
  const key = routeKey(path);
  if (!key) return true;
  const byGrant = ROUTE_GRANTS[key];
  if (byGrant && grants) return byGrant(grants);
  if (ROUTE_ACCESS[key]!(roles)) return true;
  // /training is deliberately not in ROUTE_GRANTS: no grant identifies an instructor.
  // These three grants WIDEN it for people the API already serves: an FAA auditor, a
  // chief instructor who is not in a staff role, and anyone handed manageEnrollment.
  if (key === "/training" && grants) {
    return grants.has("auditor") || grants.has("configureTraining") || grants.has("manageEnrollment");
  }
  return false;
}

/**
 * TanStack Router `beforeLoad` guard for a staff/admin route. Redirects a
 * member who lacks access to their own home instead of letting them load a
 * page that will only 403 (or leak partial data). Auth itself is handled by
 * the `_authed` parent route.
 */
export function guardRoute(path: string) {
  return () => {
    // Only enforce once we know the caller's org/roles; the onboarding flow
    // handles the no-active-org case.
    if (hasActiveOrg() && !canAccess(path, rolesFromSession())) {
      throw redirect({ to: "/me" });
    }
  };
}

// ── Action capabilities (mirror the server's per-action guards) ──────────────
/** Manage members: roles, invites, archive/remove, join requests. Server: admin. */
export const canManageMembers = isAdmin;

/**
 * Ground a member, or reinstate one.
 *
 * Deliberately WIDER than `canManageMembers`, and the two must not be merged. The
 * server's grounding path is `PATCH /users/:id/orgUser`, whose guard is admin OR
 * DISPATCHER (routes/user.ts); archiving is a separate route that is owner/admin only,
 * and removal likewise. The app has always drawn the line in that same place
 * (`personnel_detailed_page.dart` gates ground/unground on
 * `isOrgAdmin() || isOrgDispatcher()`).
 *
 * The console gated the whole member menu on admin, so the one surface a front desk
 * actually runs was the only one that couldn't do it: a dispatcher had to be handed the
 * admin role, or phone somebody, to perform a call they could already make from their
 * phone. Grounding is an operational decision made at six in the morning. Archiving and
 * removal are records management, and stay where they are.
 */
/**
 * Who sees the shop at all: the customer aircraft list and an aircraft's owners.
 *
 * Staff plus technicians, and nobody else. A student or a renter has no business in
 * somebody else's aeroplane, and the owners panel carries a customer's private phone
 * number and email. The server enforces the same set; this keeps the UI from offering a
 * door that answers 403.
 */
export const canSeeShop = (r: Role[]) => isStaff(r) || isTechnician(r);

/**
 * Who opens WORK ORDERS: owners, admins and technicians (Murray's spec names the administrator
 * and the technician). A dispatcher sees the customer aircraft and the hangar bookings, not the
 * jobs, prices and bills behind them. The server enforces the same set (WORK_ORDER_ROLES).
 */
export const canOpenWorkOrders = (r: Role[]) => isAdmin(r) || isTechnician(r);

export const canGroundMembers = isStaff;

/**
 * Who sees other members' emails and grounding reasons: every working role. A student or renter
 * gets null for both (their own and their assigned instructors' emails excepted), so the UI must
 * not read a missing reason as "none recorded". Server: utils/memberContactPrivacy.ts.
 */
export const seesMemberContacts = (r: Role[]) => isStaff(r) || isInstructor(r) || isTechnician(r);
/** Create/edit/approve aircraft & facilities. Server: admin. */
export const canManageResources = isAdmin;
/**
 * Take an aircraft off the line, or put it back.
 *
 * Deliberately WIDER than `canManageResources`, the same way `canGroundMembers` is wider
 * than `canManageMembers` on the roster. A technician signs the work off; refusing them the
 * release meant the one role built around maintenance had to find an admin to finish a job,
 * and the console simply hid the button rather than explaining why. Server:
 * `PATCH /resources/:id/grounding`, admin or technician.
 */
export const canGroundResources = (r: Role[]) => isAdmin(r) || isTechnician(r);
/** Upload, replace, or delete papers on a tail. Server: admin, dispatcher, or technician. */
export const canManageResourcePapers = (r: Role[]) => isStaff(r) || isTechnician(r);
/** Create/void/mark-paid invoices; view the billing console. Server: admin. */
export const canManageBilling = isAdmin;

/**
 * May price shop work: a job line's rate, markup, price, discount, tax and billing, a job's own
 * rates, and a saved part's cost or price (archiving one too). An admin, or anybody holding the
 * per-person grant "Shop pricing" (`priceShopWork`), a lead technician. The server's
 * `mayPriceShopWork`. Who pays and raising the invoice stay `canManageBilling`.
 */
export const canPriceShopWork = (r: Role[], grants?: ReadonlySet<string> | null) => isAdmin(r) || grants?.has("priceShopWork") === true;
/** Billing settings + Stripe connect. Server: owner. */
export const canManageBillingSettings = isOwner;
/** Org profile / logo / ratings. Server: admin. */
export const canManageOrg = isAdmin;

/** Open squawks are admin/dispatcher/technician-only on the server. */
export const canViewSquawks = (r: Role[]) => isStaff(r) || isTechnician(r);

/**
 * Sign a squawk off as resolved or verified.
 *
 * Narrower than `canViewSquawks` and that difference is the whole point: the
 * server lets admin *or technician* close one, and deliberately not a
 * dispatcher, reading the fleet's discrepancies and declaring one fixed are
 * different acts. Offering the button to a dispatcher gets them a bare "not
 * authorized" toast on a job they can't do.
 */
export const canResolveSquawk = (r: Role[]) => isAdmin(r) || isTechnician(r);

// ── What a record page shows, per viewer ─────────────────────────────────────
/**
 * The person and aircraft pages are one route each, rendered very differently
 * depending on who opened them. These two functions are the whole difference.
 *
 * Every flag below is the CLIENT side of a guard the server already enforces,
 * and the comment on each says which. That pairing is the point: a section shown
 * to someone the server will refuse renders an error card where a useful page
 * should be, and a section hidden from someone the server would have served is a
 * feature nobody can find. Both failures are silent, so they're written down.
 */

export interface PersonViewAccess {
  /** Hours flown, instruction given/received, bookings. `/reports/orgUser/*` is self-or-admin. */
  metrics: boolean;
  /** Spend, outstanding balance, invoices. `/invoices/orgUsers/:id` is self-or-admin. */
  money: boolean;
  /** Their bookings, past and upcoming. `/reservations/user/:id` is any member; narrowed
   *  to people with a reason to look, staff run the board, an instructor teaches them. */
  flights: boolean;
  /** Medicals, flight reviews, checkouts. Reading someone else's is admin-or-dispatcher. */
  currencies: boolean;
  /** Their document vault. `/userDocuments/orgUsers/:id` is self, admin or dispatcher. */
  documents: boolean;
  /** Who they fly with. `/users/:id` is any member, but it's only meaningful to these. */
  instruction: boolean;
  /** Which tails they're checked out on. `/users/:id/approvedResources` is any member. */
  approvedAircraft: boolean;
  /** Edit roles, archive, remove. Server: admin. */
  manage: boolean;
  /** Ground them, or reinstate them. Server: admin OR dispatcher, so this is wider than
   *  `manage` (see `canGroundMembers`). A dispatcher gets the ground action on this page
   *  and none of the roster-management ones. */
  ground: boolean;
  /** Their membership plan and dues. Server: admin: `/memberships/*` is isOrgAdmin, and
   *  what a member pays is exactly what org-wide billing was made admin-only to protect.
   *  Deliberately NOT self: a member reads their own at `/memberships/me`, on their profile. */
  membership: boolean;  /**
   * Who may see and change what this person is allowed to do.
   *
   * Admin only, matching `GET /me/permissions/members/:orgUserId`. Not self-serve either:
   * the answer names every authority in the school, and a member asking about themselves
   * has `/me/permissions`, which needs no gate.
   */
  permissions: boolean;
}

/**
 * What this viewer may see on someone's page. `isSelf` is doing real work here.
 * a student opening their own page gets everything an admin would see about
 * them, which is the point of giving people a page at all.
 */
export function personViewAccess(roles: Role[], isSelf: boolean): PersonViewAccess {
  const admin = isAdmin(roles);
  const staff = isStaff(roles);
  return {
    metrics: admin || isSelf,
    money: admin || isSelf,
    flights: staff || isInstructor(roles) || isSelf,
    currencies: staff || isSelf,
    documents: admin || isDispatcher(roles) || isSelf,
    instruction: staff || isInstructor(roles) || isSelf,
    approvedAircraft: staff || isInstructor(roles) || isSelf,
    manage: canManageMembers(roles),
    ground: canGroundMembers(roles),
    membership: admin,
    permissions: admin,
  };
}

export interface ResourceViewAccess {
  /** Utilization and booking counts. `/reports/resource/*` fleet tier: admin, dispatcher, technician. */
  metrics: boolean;
  /** Revenue and payments for this tail. `/reports/resource/*` financial tier: admin only. */
  money: boolean;
  /** Squawks and maintenance reminders. Server list: admin, dispatcher or technician. */
  maintenance: boolean;
  /** Close a squawk out. Narrower than `maintenance`: server: admin or technician. */
  resolveSquawks: boolean;
  /** Who is checked out on it. Derived from the roster, so staff only. */
  approvedPilots: boolean;
  /** Edit and approve members. Server: admin. */
  manage: boolean;
  /** Ground the aircraft or return it to service. Server: admin or technician. */
  ground: boolean;
  /** Add or remove papers (POH, W&B). Server: admin, dispatcher, or technician. */
  managePapers: boolean;
  /** File a squawk against this aircraft. Server: any member. */
  reportSquawk: boolean;
}

/**
 * What this viewer may see on an aircraft's page. A technician gets the
 * maintenance half and no money; a dispatcher gets utilization and no money;
 * every other member still gets the aircraft itself, its schedule, and open
 * squawks (the same defects GET /resources/:id already publishes). Inspections
 * stay on the staff Maintenance tab.
 */
export function resourceViewAccess(roles: Role[]): ResourceViewAccess {
  const admin = isAdmin(roles);
  const fleet = isStaff(roles) || isTechnician(roles);
  return {
    metrics: fleet,
    money: admin,
    maintenance: fleet,
    resolveSquawks: canResolveSquawk(roles),
    approvedPilots: isStaff(roles),
    manage: admin,
    ground: canGroundResources(roles),
    managePapers: canManageResourcePapers(roles),
    reportSquawk: true,
  };
}

// ── Reservation types by role ────────────────────────────────────────────────
/**
 * Display order for reservation types. Also the canonical list of types the
 * server will actually accept, "instructor" is deliberately absent because the
 * server's type union has no such case (offering it would always 400).
 */
export const RESERVATION_TYPE_ORDER: ReservationType[] = [
  "dual",
  "solo",
  "shared",
  "rental",
  "guest",
  "ground",
  "sim",
  "maintenance",
];

const STAFF_TYPES: ReservationType[] = [
  "solo",
  "shared",
  "dual",
  "ground",
  "guest",
  "sim",
  "rental",
  "maintenance",
];

/**
 * Which reservation types each role may CREATE. Mirrors the Flutter app's own
 * matrix (`create_reservation_bottom_sheet.dart` `getButtons()`) and the
 * server's role gate, so all three agree.
 *
 * Roles are additive: a student who is also a renter may book everything a
 * student can *plus* rentals.
 */
const TYPES_BY_ROLE: Record<Role, ReservationType[]> = {
  owner: STAFF_TYPES,
  admin: STAFF_TYPES,
  dispatcher: STAFF_TYPES,
  instructor: ["solo", "shared", "dual", "ground", "guest", "sim"],
  student: ["solo", "shared", "dual", "ground", "sim"],
  //A shared flight is several pilots and no instructor, which is exactly what two
  //renters splitting a cross-country are doing.
  renter: ["rental", "shared"],
  technician: ["maintenance"],
};

/** The union of reservation types these roles may create, in display order. */
export function reservationTypesForRoles(roles: Role[]): ReservationType[] {
  const allowed = new Set<ReservationType>();
  for (const role of roles) {
    for (const type of TYPES_BY_ROLE[role] ?? []) allowed.add(type);
  }
  return RESERVATION_TYPE_ORDER.filter((t) => allowed.has(t));
}

/** May these roles create this specific type? */
export const canCreateReservationType = (roles: Role[], type: ReservationType) =>
  reservationTypesForRoles(roles).includes(type);

/**
 * Which type a booking form should preselect. Mirrors Flutter's
 * `setDefaultReservationType()` precedence, importantly, a renter+student
 * defaults to a rental, not a solo.
 */
export function defaultReservationType(roles: Role[]): ReservationType | null {
  const allowed = reservationTypesForRoles(roles);
  if (allowed.length === 0) return null;
  if (isStaff(roles)) return "solo";
  if (isRenter(roles)) return "rental";
  if (isTechnician(roles)) return "maintenance";
  return allowed.includes("solo") ? "solo" : allowed[0];
}

/**
 * Desk / dispatch default. Teach (dual) only when the roster has a student to
 * put in the seat. An empty school, a private owner, and a CFI with no students
 * yet all open on rental so the form does not ask "which student?".
 */
export function deskDefaultReservationType(
  roles: Role[],
  hasStudents: boolean
): ReservationType {
  const allowed = reservationTypesForRoles(roles);
  if (isTechnician(roles) && allowed.length === 1) return "maintenance";
  if (hasStudents && allowed.includes("dual")) return "dual";
  if (allowed.includes("rental")) return "rental";
  if (allowed.includes("solo")) return "solo";
  return allowed[0] ?? "dual";
}

/**
 * Roles that put a person *on* a reservation rather than merely letting them
 * dispatch one. Staff grants (owner/admin/dispatcher) are deliberately excluded:
 * a dispatcher books other people from the board, and shouldn't be seated on a
 * flight as their own student.
 */
const SELF_BOOKABLE: Role[] = ["instructor", "student", "renter", "technician"];

/**
 * Can self-book from /me/book. Technicians count: their "booking" is taking an
 * aircraft off the line for maintenance.
 */
export const canSelfBook = (r: Role[]) => r.some((role) => SELF_BOOKABLE.includes(role));

/**
 * Roles that can actually be SEATED on a flight, and so the only ones for whom
 * standby means anything: an offer ends with you on the booking as an
 * instructor, student or renter. Technicians are in SELF_BOOKABLE because their
 * booking is maintenance, which carries no people and is never offered, so they
 * are not here.
 */
const SEATABLE: Role[] = ["instructor", "student", "renter"];

/** Can join standby for a slot, i.e. can be seated if the offer is taken. */
export const canStandBy = (r: Role[]) => r.some((role) => SEATABLE.includes(role));

/**
 * Types offered on the SELF-serve page, derived only from the roles that seat
 * you on a flight. An admin+instructor self-books as an instructor; their admin
 * grant belongs to the dispatch board, not to /me/book.
 */
export const selfBookableTypes = (r: Role[]) =>
  reservationTypesForRoles(r.filter((role) => SELF_BOOKABLE.includes(role)));

/**
 * What the self-serve booking call-to-action should say. A technician isn't
 * booking a flight, they're pulling an aircraft off the line.
 */
export function bookActionLabel(r: Role[]): string {
  const types = selfBookableTypes(r);
  return types.length === 1 && types[0] === "maintenance"
    ? "Schedule maintenance"
    : "Book a flight";
}

/**
 * What to call a person's own bookings in copy. "Next ___", ", No upcoming ___",
 * "___ on your schedule".
 *
 * "Flights" reads warmly and is frequently untrue. A technician never books one;
 * a student's whole week can be ground lessons. Roles only tell us which kinds
 * are *possible*, never which ones this person actually has, so the neutral noun
 * is the honest default and the specific one is used only where the roles leave
 * exactly one kind to book. Same shape as `bookActionLabel` above.
 *
 * "maintenance" is a mass noun, so both forms are the same word, which is why
 * this returns a pair rather than pluralising a single string.
 */
export function bookingNouns(r: Role[]): { one: string; many: string } {
  const types = selfBookableTypes(r);
  return types.length === 1 && types[0] === "maintenance"
    ? { one: "maintenance", many: "maintenance" }
    : { one: "reservation", many: "reservations" };
}
/**
 * Anyone who can create a reservation in *some* form, staff create any type on
 * the dispatch board; everyone else self-books their own role's types. Drives
 * the global "+" quick-create button (the menu item differs by role: staff get
 * the full "New reservation" modal, others get ", Book a flight").
 */
export const canCreateReservation = (r: Role[]) => reservationTypesForRoles(r).length > 0;

// ── Which resource lanes a role sees on the dispatch board ───────────────────
// Mirrors the Flutter calendar's `canSee*` getters (`calendar_controller.dart`):
// a technician's board is planes-only, a renter's is planes-only on the web
// (Flutter also gives renters a renter *person* lane, which the web board has
// no equivalent of: it groups strictly by resource).
/** Rooms are an instruction resource, hidden from renters and technicians. */
export const canSeeRoomLanes = (r: Role[]) => isStaff(r) || isInstructor(r) || isStudent(r);
/** Simulators likewise. */
export const canSeeSimulatorLanes = (r: Role[]) => isStaff(r) || isInstructor(r) || isStudent(r);
