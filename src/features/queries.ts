import { useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, apiList, apiRaw, ApiError, raw, type PaginationMeta } from "@/lib/api";
import { track } from "@/lib/analytics";
import { isOutsideOwnerSync, useAuth } from "@/lib/auth";
import type { Paged, PagingState } from "@/lib/paging";
import type {
  AircraftExpense,
  AircraftExpenseCategory,
  AircraftExpenseCostType,
  AircraftExpenseSplitMode,
  AircraftExpenseSummary,
  AircraftHistoryEntry,
  AircraftHistoryKind,
  AircraftInvoice,
  ComplianceExportBundle,
  CustomerFile,
  OrganizationBillingCurrency,
  OwnFile,
  ReservationType,
} from "@/types/api";
import { setActiveBillingCurrency } from "@/lib/billing-currency";
import type { InvoiceFile } from "@/types/api";
import { outstandingHolds } from "@/lib/outstanding-holds";
import type { CurrencyRuleDetail, CurrencyRuleStanding } from "@/types/currency-rule";
import {
  coordinateKey,
  fetchMetar,
  fetchSunTimes,
  metarQueryKey,
  FAILURE_STALE_MS,
  METAR_STALE_MS,
  type Coordinates,
  type MetarQuery,
  type Observation,
  type SunTimes,
} from "@/lib/weather";
import {
  presignedObjectUrl,
  uploadToPresignedPost,
  type PresignedPost,
} from "@/lib/upload";
import type {
  WorkOrder,
  WorkOrderApproval,
  WorkOrderInput,
  WorkOrderItem,
  WorkOrderLine,
  WorkOrderLineInput,
  WorkOrderSettings,
  ShopPart,
  ShopPartInput,
  ShopPartSuggestion,
  WorkOrderInvoicePreview,
  WorkOrderSendAudience,
  RecordOwnerAnswerResult,
  InvoicePreview,
  SalesTaxSettings,
  TaxExemptReason,
  AircraftProfile,
  AircraftComponent,
  AircraftComponentInput,
  MeterLog,
  MeterLogEntry,
  OwnerAircraft,
  OwnerAircraftDetail,
  OwnerJob,
  CustomerProfile,
  WorkOrderFile,
  AdTrackingState,
  AirportMatch,
  Announcement,
  ApiKey,
  ApiKeyInput,
  ApiKeyWithSecret,
  AppNotification,
  AuditEvent,
  AvailabilityInput,
  AvailabilityWindow,
  CancelScope,
  CancellationCategory,
  CancellationReport,
  CandidateEnrollment,
  ConfirmReviewGuestInput,
  ConfirmReviewInput,
  CorrectReviewTimesInput,
  Course,
  CourseVersion,
  CreateInvoiceInput,
  CreateLocationInput,
  CreatePlaneResourceInput,
  CreateReminderTemplateInput,
  ReminderSteps,
  CreateReservationInput,
  MeetingCreator,
  MeetingOptions,
  CreateRoomResourceInput,
  CreateSimulatorResourceInput,
  Currency,
  CurrencyType,
  CurrencyTypeInput,
  CurriculumTemplateSummary,
  DocumentType,
  DocumentTypeInput,
  EmergencyContact,
  Endorsement,
  EndorsementTemplate,
  EnrollmentProgress,
  EnrollmentSummary,
  GrantOption,
  GrantRow,
  Guest,
  InspectionPreset,
  InstructionPairRequest,
  InviteInput,
  Invoice,
  InvoicePaymentIntent,
  InvoiceUpdate,
  JoinRequest,
  LedgerAccount,
  LedgerAccountSummary,
  LedgerAutoRefill,
  LedgerBlock,
  LedgerBlockInput,
  LedgerBlockPaymentMethod,
  LedgerBlockPurchase,
  LedgerEntry,
  LedgerRefundable,
  LedgerStatement,
  LedgerTopUpConfirm,
  LedgerTopUpIntent,
  Location,
  MaintenanceComplianceRecord,
  MaintenanceReminder,
  MaintenanceReminderTemplate,
  MemberLedger,
  MemberLedgerBlocks,
  MemberPermissions,
  Membership,
  MembershipPlan,
  MembershipPlanOption,
  MembershipPlanRate,
  MembershipStatus,
  MultiDayReadiness,
  MyMembership,
  MyTrainingGrants,
  OrgOnboarding,
  OrgUserBillingSettings,
  OrgUserGroup,
  OrgUserGroupInput,
  OrgUserPreferences,
  Organization,
  OrganizationBillingSettings,
  StripeAccountStatus,
  OrganizationLedgerSettings,
  OrganizationRating,
  OrganizationUser,
  PaymentMethod,
  PendingInvitation,
  RampInInput,
  RampOutInput,
  Reservation,
  ReservationPayerInput,
  ReservationPaymentOverridesInput,
  Resource,
  ResourceOwner,
  ResourceFile,
  ResourceGroup,
  ResourceGroupInput,
  RevenueDimension,
  RevenueReport,
  Role,
  RolesUpdate,
  SearchEntityType,
  SearchResponse,
  SetupIntentResponse,
  SmsStatus,
  SplitRulesDescription,
  Squawk,
  SquawkComment,
  SubscriptionStatus,
  TimeZonePreferences,
  TrainingGrant,
  TrainingGrantOption,
  UpdateLocationInput,
  User,
  UserDetails,
  UserDocument,
} from "@/types/api";

/** Options accepted by every read hook (currently just React Query's `enabled`). */
export type QueryOpts = { enabled?: boolean };

//---------------------------------------------------------------------------------
// Paged reads.
//
// Two hooks exist for most collections and the difference matters:
//
//   useMembers(filter)            , up to the API's 1,000-row cap, as an array.
//                                    For pickers, counts and anything that has to
//                                    see the whole set. Paging a combobox to 25
//                                    silently loses options.
//   useMembersPage(filter, paging). ONE page, plus the total. For tables.
//
// Anything rendered in a <DataTable> takes the `*Page` form; DataTable requires
// the paging state, so this is enforced rather than remembered.
//---------------------------------------------------------------------------------

/**
 * A paged list read.
 *
 * `placeholderData` holds the previous page on screen while the next one loads,
 * so paging refines the table instead of blanking it, the same reason the
 * report shell does it. Without it every page change flashes an empty table and
 * the row heights jump.
 */
function usePagedList<T>(
  key: unknown[],
  path: string,
  paging: PagingState,
  filter?: Record<string, unknown>,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: [...key, { ...(filter ?? {}), ...paging.query }],
    queryFn: async (): Promise<Paged<T>> => {
      const { data, pagination } = await apiList<T>(path, {
        query: { ...(filter ?? {}), ...paging.query } as Record<string, string | number | boolean | undefined>,
      });
      return { rows: data, total: pagination.total, hasMore: pagination.hasMore };
    },
    /**
     * Keep the rows on screen while the NEXT PAGE of the same list loads, so paging does
     * not flash an empty table. But only for the same list.
     *
     * The scope switch on the aircraft page taught this the hard way: clicking "In the
     * shop" left the school's own twelve aeroplanes on screen under the new tab, with the
     * subtitle already reading "12 customer aircraft in the shop". It settles a few
     * hundred milliseconds later, which is exactly long enough for somebody to believe it
     * and exactly short enough to be hard to catch. Holding rows from a different query is
     * not a smoother load, it is the wrong answer rendered confidently.
     */
    placeholderData: (prev, prevQuery) => {
      const prevParams = prevQuery?.queryKey?.[prevQuery.queryKey.length - 1];
      return sameList(prevParams, { ...(filter ?? {}), ...paging.query }) ? prev : undefined;
    },
    ...opts,
  });
}

/**
 * The params that make it a DIFFERENT LIST rather than a narrower view of the same one.
 *
 * This started as the inverse: everything that was not a paging key counted as identity,
 * so any facet click or search keystroke blanked the table. That is a worse product than
 * the bug it fixed, and it is a bug of its own, because every paged table in the console
 * hung off this helper.
 *
 * `scope` is the only param today that swaps one population for another: the school's own
 * aeroplanes for a customer's. Narrowing a list (grounded, archived, a group, a search) is
 * a refinement, and holding the rows while it lands is what a table should do.
 *
 * This does NOT fix the general shape of the problem, which is that a count rendered
 * beside a held page can assert the new filter over the old rows. That belongs to the
 * table shell rather than to the cache, and it is written up in the report.
 */
const LIST_IDENTITY_KEYS = new Set(["scope"]);

export function sameList(a: unknown, b: unknown): boolean {
  const identity = (v: unknown) =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries((v ?? {}) as Record<string, unknown>)
          .filter(([k, value]) => LIST_IDENTITY_KEYS.has(k) && value !== undefined)
          .sort(([x], [y]) => x.localeCompare(y))
      )
    );
  return identity(a) === identity(b);
}

/** What a table reads off a paged query, safe before the first response lands. */
export function pageRows<T>(q: { data?: Paged<T> }): { rows: T[]; total: number } {
  return { rows: q.data?.rows ?? [], total: q.data?.total ?? 0 };
}

export type MemberFilter = Partial<
  Record<
    "admin" | "owner" | "instructor" | "student" | "renter" | "dispatcher" | "technician" | "noRoles",
    boolean
  >
> & {
  q?: string;
  grounded?: boolean;
  /**
   * `true` returns the ARCHIVED roster instead of the current one. Omitting it, like
   * every caller that predates archiving, returns current members only, which is the
   * server's default too. There is deliberately no "both".
   */
  archived?: boolean;
  /** One or more group IDs (OR). */
  groupId?: number | number[];
  /**
   * An aircraft id. Every member comes back carrying `approvedForResource`, so a
   * whole roster's approvals read in one request instead of one per person.
   */
  approvedForResourceId?: number;
  /** With `approvedForResourceId`, return only those approved. Ignored on its own. */
  approved?: boolean;
};

export type ResourceListFilter = {
  q?: string;
  grounded?: boolean;
  /** One or more location IDs (OR). */
  locationId?: number | number[];
  /**
   * Which aircraft to list: the school's own (`fleet`, the default), the customer
   * aircraft in its shop (`shop`), or both (`all`).
   *
   * The server defaults to `fleet` when this is missing, so every existing caller keeps
   * getting exactly what it got before, and a screen that wants the shop has to say so.
   */
  scope?: "fleet" | "shop" | "all";
};

export type InvoiceListFilter = {
  q?: string;
  paid?: boolean;
  /** Voided is its own axis: `paid: false` alone still includes voided invoices,
   *  which nobody owes. Pass `voided: false` for "outstanding". */
  voided?: boolean;
  /** Only past due: unpaid, not voided, and past a due date it has (the server's IS_OVERDUE). */
  overdue?: boolean;
  startDate?: string;
  endDate?: string;
};

export type ReservationListFilter = {
  q?: string;
  /** One or more resource IDs (OR). */
  resourceId?: number | number[];
  /** One or more location IDs (OR). */
  locationId?: number | number[];
};

export type SquawkListFilter = {
  q?: string;
  resolved?: boolean;
  resourceId?: number | number[];
  startDate?: string;
  endDate?: string;
};

export type ComplianceListFilter = {
  q?: string;
  resourceId?: number[];
  reminderId?: number;
  sourceType?: string;
  startDate?: string;
  endDate?: string;
};

export type ReminderListFilter = {
  q?: string;
  resolved?: boolean;
  warned?: boolean;
  resourceId?: number | number[];
  /** Filters on the server's computed band, which no column could have filtered on. */
  status?: MaintenanceDueStatus | MaintenanceDueStatus[];
};

export type MaintenanceDueStatus = "overdue" | "dueSoon" | "ok" | "resolved";

export type NotificationListFilter = {
  q?: string;
};

export type DocumentListFilter = {
  q?: string;
  documentTypeId?: number | number[];
  includeArchived?: boolean;
  /** One or more of expired | expiring | good (OR). */
  status?: "expired" | "expiring" | "good" | Array<"expired" | "expiring" | "good">;
};

// ---------------------------------------------------------------- reads

export function useMembers(filter?: MemberFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["members", filter ?? {}],
    queryFn: () => api<OrganizationUser[]>("/orgUsers", { query: filter }),
    ...opts,
  });
}

/**
 * Invitations nobody has accepted yet. `GET /invitations` is admin-only, so callers must
 * pass `enabled: false` for anyone else rather than fire a request that is certain to 403.
 */
export function usePendingInvitations(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["invitations"],
    queryFn: () => api<PendingInvitation[]>("/invitations"),
    ...opts,
  });
}

/** One page of the roster, for the People table. */
export function useMembersPage(filter: MemberFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<OrganizationUser>(["members"], "/orgUsers", paging, filter, opts);
}

export function useOrgUsers(opts?: QueryOpts) {
  return useMembers(undefined, opts);
}

export function useUsers(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["users"],
    queryFn: () => api<User[]>("/users"),
    ...opts,
  });
}

/** One row of the public aircraft registry, as returned by the tail-number lookup. */
export type RegistryMatch = {
  tailNumber: string;
  /** The data-plate serial as the federal file has it. Null on rows that do not carry one. */
  serialNumber: string | null;
  make: string;
  model: string;
  year: number | null;
  category: string | null;
  aircraftClass: string | null;
  engineType: string | null;
  gearType: string | null;
  seats: number | null;
  /** The engine on the registration, for engine ADs. Null when the file does not say. */
  engineMake?: string | null;
  engineModel?: string | null;
  /** @deprecated Derived from the pair above. */
  categoryClass: string | null;
};

/**
 * Tail-number lookup for the add-aircraft form. Held for a while because the registry
 * changes weekly at most, and a person correcting a typo re-runs the same few queries.
 *
 * An empty result is a normal answer, not an error: our copy covers US registrations
 * only, and the form works the same either way.
 */
export function useRegistryLookup(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ["resources", "registry", q],
    queryFn: () => api<RegistryMatch[]>("/resources/registry", { query: { q } }),
    enabled: enabled && q.length >= 2,
    staleTime: 60 * 60 * 1000,
    placeholderData: (prev) => prev,
  });
}

/**
 * Airport lookup for the add-location form. Held for a while for the same reasons as the
 * tail-number lookup: the source refreshes weekly at most, and a person correcting a typo
 * re-runs the same few queries.
 *
 * An empty result is a normal answer, not an error. Unlike the aircraft registry this
 * copy is worldwide, but a private strip with no published identifier is still a thing
 * people type, and the form works the same either way.
 */
export function useAirportLookup(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ["locations", "airports", q],
    queryFn: () => api<AirportMatch[]>("/locations/airports", { query: { q } }),
    enabled: enabled && q.length >= 2,
    staleTime: 60 * 60 * 1000,
    placeholderData: (prev) => prev,
  });
}

export function usePlanes(filter?: ResourceListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "planes", filter ?? {}],
    queryFn: () => api<Resource[]>("/resources/planes", { query: filter }),
    ...opts,
  });
}

/** One page of the fleet, for the Aircraft table. */
export function usePlanesPage(filter: ResourceListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<Resource>(["resources", "planes"], "/resources/planes", paging, filter, opts);
}

export function useResources(filter?: ResourceListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "all", filter ?? {}],
    queryFn: () => api<Resource[]>("/resources", { query: filter }),
    ...opts,
  });
}

export function useSimulators(filter?: ResourceListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "simulators", filter ?? {}],
    queryFn: () => api<Resource[]>("/resources/simulators", { query: filter }),
    ...opts,
  });
}

export function useSimulatorsPage(filter: ResourceListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<Resource>(["resources", "simulators"], "/resources/simulators", paging, filter, opts);
}

export function useRoomsPage(filter: ResourceListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<Resource>(["resources", "rooms"], "/resources/rooms", paging, filter, opts);
}

export function useRooms(filter?: ResourceListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "rooms", filter ?? {}],
    queryFn: () => api<Resource[]>("/resources/rooms", { query: filter }),
    ...opts,
  });
}

export function useReservations(
  startDate: string,
  endDate: string,
  filter?: ReservationListFilter,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["reservations", startDate, endDate, filter ?? {}],
    queryFn: () =>
      api<Reservation[]>("/reservations", {
        query: { startDate, endDate, orderBy: "asc", includeCanceled: false, ...filter },
      }),
    ...opts,
  });
}

/**
 * Full single-reservation payload (`GET /reservations/:id`). The schedule list omits
 * plane/sim meter readings; Flutter refetches this before ramp-out so Hobbs/tach are
 * present, the web detail sheet does the same.
 */
/**
 * One page of reservations in a window, for the tables built on them (Billing's
 * unbilled list, Cancellations). The board views keep `useReservations`: a day
 * grid draws every block in its window and has no page to be on.
 */
export function useReservationsPage(
  startDate: string,
  endDate: string,
  filter:
    | (ReservationListFilter & {
        includeCanceled?: boolean;
        /** Only bookings with no invoice yet. Billing's "unbilled flights". */
        uninvoiced?: boolean;
        /**
         * Only bookings that have already finished. The date range is an overlap
         * query, so narrowing `endDate` does NOT exclude a flight that is still out.
         */
        endedBefore?: string;
        /**
         * Reservation types to leave out, sent as CSV. Billing's "unbilled flights"
         * excludes `maintenance`: a shop visit is not a bill waiting to be raised, so
         * without this it sits in that list forever.
         */
        excludeType?: string[];
      })
    | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<Reservation>(
    ["reservations", "page", startDate, endDate],
    "/reservations",
    paging,
    { startDate, endDate, orderBy: "asc", includeCanceled: false, ...filter },
    opts
  );
}

export function useReservation(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["reservations", id],
    queryFn: () => api<Reservation>(`/reservations/${id}`),
    enabled: (opts?.enabled ?? true) && id != null,
  });
}

/**
 * One reservation's audit trail. `GET /audit/reservation/:id`, oldest first.
 *
 * Separate from `useReservation` rather than folded into it because the trail is only ever
 * read when a sheet is open, while the reservation itself is on every board. Its own key
 * also means a close-out mutation can invalidate the trail without refetching the board.
 */
/** Filters the Audit Logs table sends to `GET /audit`. */
export type AuditListFilter = {
  entityType?: string;
  actorOrgUserId?: number;
  resourceId?: number;
  startDate?: string;
  endDate?: string;
};

/**
 * The organization's audit feed, paged server-side like every other table.
 *
 * Admin-only on the server, so this is only ever mounted behind the same guard, a
 * non-admin reaching it would get a 403 rather than an empty table.
 */
export function useAuditPage(filter: AuditListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<AuditEvent>(["audit"], "/audit", paging, filter, opts);
}

export function useReservationAudit(reservationId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["audit", "reservation", reservationId],
    queryFn: () => api<AuditEvent[]>(`/audit/reservation/${reservationId}`),
    enabled: (opts?.enabled ?? true) && reservationId != null,
  });
}

export function useInvoices(filter?: InvoiceListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["invoices", filter ?? {}],
    queryFn: () => api<Invoice[]>("/invoices", { query: filter }),
    ...opts,
  });
}

/**
 * The stored invoice for a single reservation (`GET /invoices/reservation/:id`).
 * 404s when the reservation hasn't been invoiced, so only enable it once you know
 * an invoice exists (e.g. the close-out flow reached the `invoiced` step).
 */
/**
 * Invoice totals for a window. `GET /invoices/summary`.
 *
 * Aggregated by the database. The Billing cards used to be summed from
 * `useInvoices()` in the browser, which stopped being merely slow and started
 * being wrong once list responses were capped at 1,000 rows: a school with more
 * invoices than that in the range was shown the total of an arbitrary thousand.
 */
export function useInvoiceSummary(
  filter?: { startDate?: string; endDate?: string; q?: string; voided?: boolean },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["invoices", "summary", filter ?? {}],
    queryFn: () =>
      api<{ revenue: number; paidCount: number; outstanding: number; outstandingCount: number }>(
        "/invoices/summary",
        { query: filter }
      ),
    ...opts,
  });
}

/** One page of the org's invoices, for the Billing table. */
export function useInvoicesPage(filter: InvoiceListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<Invoice>(["invoices"], "/invoices", paging, filter, opts);
}

export function useReservationInvoice(reservationId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["invoices", "reservation", reservationId],
    queryFn: () => api<Invoice>(`/invoices/reservation/${reservationId}`),
    enabled: (opts?.enabled ?? true) && reservationId != null,
  });
}

export function useLocations(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["locations"],
    queryFn: () => api<Location[]>("/locations"),
    ...opts,
  });
}

/**
 * ONE location, in full.
 *
 * Worth its own call because the list endpoint's select is `id, name, address,
 * showInDirectory`: it does not return `timeZone`. A row from `useLocations()` therefore
 * says nothing at all about the airport's zone, and rendering "not set" from it would be
 * a lie about the one field multi-day bookings are pinned to. Ask here before editing.
 */
export function useLocation(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["locations", id],
    queryFn: () => api<Location>(`/locations/${id}`),
    // Deliberately not spreading `opts` after this: it would put `enabled` back and the
    // query would fire at /locations/null.
    enabled: (opts?.enabled ?? true) && id != null,
  });
}

/**
 * Full records for several locations at once, one request each, aligned to `ids`.
 *
 * Same reason as {@link useLocation}, applied to a list that wants to show which airports
 * still have no zone. A school has a handful of them (one per field it operates from), so
 * the fan-out is bounded. Do not reach for this to decorate a table of anything larger.
 */
export function useLocationDetails(ids: number[], opts?: QueryOpts) {
  const enabled = opts?.enabled ?? true;
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["locations", id],
      queryFn: () => api<Location>(`/locations/${id}`),
      enabled,
      staleTime: 30_000,
    })),
  });
}

export function useRatings(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["ratings"],
    queryFn: () => api<OrganizationRating[]>("/organizations/ratings"),
    ...opts,
  });
}

/**
 * Guests on the org's reservations. `GET /organizations/guests`.
 *
 * A Guest is NOT an OrgUser: it's a name/email/phone captured on a reservation,
 * so it can't be a role facet on the roster and gets its own tab. The server
 * serves this to admin, dispatcher and instructor.
 */
export function useGuests(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["guests"],
    queryFn: () => api<Guest[]>("/organizations/guests"),
    ...opts,
  });
}

/** One page of guests, for the Guests tab on People. */
export function useGuestsPage(
  paging: PagingState,
  filter?: { q?: string },
  opts?: QueryOpts
) {
  return usePagedList<Guest>(["guests"], "/organizations/guests", paging, filter, opts);
}

export function useCurrencyTypes(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["currencyTypes"],
    queryFn: () => api<CurrencyType[]>("/currencies/types"),
    ...opts,
  });
}

export function useCurrencyRuleDetail(
  currencyTypeId: number,
  filter?: { q?: string; status?: CurrencyRuleStanding; limit?: number; offset?: number },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["currencyTypes", "detail", currencyTypeId, filter ?? {}],
    queryFn: () =>
      api<CurrencyRuleDetail>(`/currencies/types/${currencyTypeId}/detail`, {
        query: filter,
      }),
    enabled: (opts?.enabled ?? true) && Number.isFinite(currencyTypeId),
  });
}

/** One page of currency types, for the Settings table. */
export function useCurrencyTypesPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<CurrencyType>(["currencyTypes"], "/currencies/types", paging, undefined, opts);
}

/** One page of instruction rates, for the Settings table. */
export function useRatingsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<OrganizationRating>(["ratings"], "/organizations/ratings", paging, undefined, opts);
}

export function useBilling(opts?: QueryOpts & { refetchOnWindowFocus?: "always"; refetchOnMount?: "always" }) {
  return useQuery({
    queryKey: ["billing"],
    queryFn: () => api<OrganizationBillingSettings>("/organizations/billing"),
    ...opts,
  });
}

const EMPTY_LEDGER_ACCOUNT_SUMMARY: LedgerAccountSummary = {
  receivableCents: 0,
  creditOnAccountCents: 0,
  owingCount: 0,
  creditCount: 0,
  zeroCount: 0,
  memberCount: 0,
};

export type LedgerAccountFilter = {
  q?: string;
  status?: string | string[];
};

/** School-wide ledger roster (`GET /organizations/ledger/accounts`). Admin only. */
export function useLedgerAccountsPage(
  filter: LedgerAccountFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["ledger", "accounts", { ...(filter ?? {}), ...paging.query }],
    queryFn: async (): Promise<Paged<LedgerAccount> & { summary: LedgerAccountSummary }> => {
      const body = await apiRaw<{
        data?: LedgerAccount[];
        pagination?: PaginationMeta;
        summary?: LedgerAccountSummary;
      }>("/organizations/ledger/accounts", {
        query: { ...(filter ?? {}), ...paging.query },
      });
      const rows = body.data ?? [];
      return {
        rows,
        total: body.pagination?.total ?? rows.length,
        hasMore: body.pagination?.hasMore ?? false,
        summary: body.summary ?? EMPTY_LEDGER_ACCOUNT_SUMMARY,
      };
    },
    placeholderData: (prev) => prev,
    ...opts,
  });
}

/** Org ledger mode (`GET /organizations/ledger`). Any member may read. */
export function useOrgLedgerSettings(opts?: QueryOpts) {
  // An aircraft owner from outside the organization has no account here and may not read the
  // school's ledger settings: answer "off" without asking, so no page waits on a query that
  // never runs (a disabled query stays pending forever).
  const outside = isOutsideOwnerSync();
  return useQuery({
    queryKey: ["organizations", "ledger", outside ? "outside" : "member"],
    queryFn: outside
      ? async (): Promise<OrganizationLedgerSettings> => OUTSIDE_LEDGER
      : () => api<OrganizationLedgerSettings>("/organizations/ledger"),
    ...opts,
    ...(outside ? { enabled: true, staleTime: Infinity } : {}),
  });
}
const OUTSIDE_LEDGER: OrganizationLedgerSettings = {
  enabled: false,
  topUpCardFeePercent: null,
  topUpCardFeeFlatCents: null,
  lateFeePercent: null,
  lateFeeFlatCents: null,
  lateFeeGraceDays: null,
};

/** Owner: ledger mode and optional card surcharge on top-ups (`PATCH /organizations/ledger`). */
export function useUpdateOrgLedgerSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      enabled?: boolean;
      topUpCardFeePercent?: number | null;
      topUpCardFeeFlatCents?: number | null;
      lateFeePercent?: number | null;
      lateFeeFlatCents?: number | null;
      lateFeeGraceDays?: number | null;
    }) => api<OrganizationLedgerSettings>("/organizations/ledger", { method: "PATCH", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["organizations", "ledger"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      // Member ledgers embed `ledgerEnabled`; refresh so Add funds / desk actions appear.
      void qc.invalidateQueries({ queryKey: ["orgUsers"] });
    },
  });
}

export function useLedgerAutoRefill(orgUserId: number | null | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUsers", orgUserId, "ledger", "auto-refill"],
    queryFn: () => api<LedgerAutoRefill>(`/orgUsers/${orgUserId}/ledger/auto-refill`),
    enabled: orgUserId != null,
    ...opts,
  });
}

export function useUpdateLedgerAutoRefill(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<LedgerAutoRefill>) =>
      api<LedgerAutoRefill>(`/orgUsers/${orgUserId}/ledger/auto-refill`, {
        method: "PATCH",
        body: input,
      }),
    onSuccess: (data) => {
      qc.setQueryData(["orgUsers", orgUserId, "ledger", "auto-refill"], data);
    },
  });
}

export function useAnnouncements(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["announcements"],
    queryFn: () => api<Announcement[]>("/announcements"),
    ...opts,
  });
}

/**
 * Org-wide search across people, aircraft, locations, ratings, reservations,
 * announcements, currencies, documents and squawks. `GET /search`.
 *
 * Pass a DEBOUNCED `q` (see `useDebouncedValue`); every keystroke is a query.
 * An empty `q` is legal and means browse: the newest few rows of each type,
 * which is what the palette shows before anything is typed.
 *
 * `placeholderData: keepPrevious` keeps the last hits on screen while the next
 * request is in flight, so the list refines instead of blanking as you type.
 */
/** Admin: post a school notice. `POST /announcements`. */
export function useCreateAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      message: string;
      expireAt?: string | null;
      forRoles?: Role[] | null;
      forGroupIds?: number[];
    }) => api<Announcement>("/announcements", { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["announcements"] });
    },
  });
}

/** Admin: edit a notice. `PATCH /announcements/:id`. */
export function useUpdateAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...input
    }: {
      id: number;
      title?: string;
      message?: string;
      expireAt?: string | null;
      forRoles?: Role[] | null;
      forGroupIds?: number[];
    }) => api<Announcement>(`/announcements/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["announcements"] });
    },
  });
}

/** Member: hide a notice from Home. `POST /announcements/:id/seen`. */
export function useMarkAnnouncementSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<Announcement>(`/announcements/${id}/seen`, { method: "POST", body: {} }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["announcements"] });
    },
  });
}

/** Admin: remove a notice. `DELETE /announcements/:id`. */
export function useDeleteAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<Announcement>(`/announcements/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["announcements"] });
    },
  });
}

/** One page of announcements, for the Announcements table. */
export function useAnnouncementsPage(
  filter: { q?: string; expired?: boolean } | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<Announcement>(["announcements"], "/announcements", paging, filter, opts);
}

export function useGlobalSearch(
  q: string,
  filter?: { types?: SearchEntityType[]; limit?: number },
  opts?: QueryOpts
) {
  const needle = q.trim();
  return useQuery({
    queryKey: ["search", needle, filter ?? {}],
    queryFn: () =>
      api<SearchResponse>("/search", {
        query: { q: needle || undefined, types: filter?.types, limit: filter?.limit },
      }),
    placeholderData: (prev) => prev,
    // Results are a snapshot of live data; a stale palette is worse than a refetch.
    staleTime: 30_000,
    ...opts,
  });
}

// ---------------------------------------------------------------- mutations

export function useUpdateRoles(userId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (roles: RolesUpdate) =>
      api<User>(`/users/${userId}/roles`, { method: "PATCH", body: roles }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

type MeetingEnvelope = { data: Reservation; meetingError?: string };

/**
 * The saved booking, carrying `meetingError` when a video call it asked for couldn't be
 * made. The server saves the booking anyway and says so beside `data`, so the form can tell
 * the person rather than pretend the call exists.
 */
async function withMeetingError(request: Promise<MeetingEnvelope>): Promise<Reservation & { meetingError?: string }> {
  const body = await request;
  const data = (body?.data ?? {}) as Reservation & { meetingError?: string };
  return body?.meetingError ? { ...data, meetingError: body.meetingError } : data;
}

/** What "Video call" can offer this member: Google Meet, Zoom, or only a pasted link. */
export function useMeetingOptions(instructorOrgUserId?: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["integration", "meetings", instructorOrgUserId ?? null],
    //The instructor matters: the meeting is made on their account when they are connected.
    queryFn: () =>
      api<MeetingOptions>(
        instructorOrgUserId ? `/integrations/meetings?instructorOrgUserId=${instructorOrgUserId}` : "/integrations/meetings"
      ),
    staleTime: 0,
    ...opts,
  });
}

/** Add a Google Meet or Zoom meeting to a booking that already exists. */
export function useAddReservationMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, provider }: { id: number; provider: MeetingCreator }) =>
      api<{ meetingUrl: string }>(`/reservations/${id}/meeting`, { method: "POST", body: { provider } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["reservations"] }),
  });
}

export type ZoomStatus = { available: boolean; connected: boolean; email: string | null };

export function useZoomStatus(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["integration", "zoom"],
    queryFn: () => api<ZoomStatus>("/integrations/zoom"),
    ...opts,
  });
}

/** Where to send the member to approve AerScheduler on their Zoom account. */
export function useZoomAuthorizeUrl() {
  return useMutation({
    mutationFn: () => api<{ url: string }>("/integrations/zoom/authorize-url"),
  });
}

/** The callback page posts Zoom's code and state back here. */
export function useConnectZoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; state: string }) =>
      api<{ connected: boolean; email: string | null }>("/integrations/zoom", { method: "POST", body: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["integration"] }),
  });
}

export function useDisconnectZoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api("/integrations/zoom", { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["integration"] }),
  });
}

export function useCreateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReservationInput) => withMeetingError(apiRaw<MeetingEnvelope>("/reservations", { method: "POST", body: input })),
    onSuccess: () => {
      // The deepest activation signal there is: a school that books flights is a school
      // using the product. Tracked here rather than at the several forms that create a
      // booking, so the dispatch board, the self-serve form and a drag on the calendar
      // all count. PostHog dedupes nothing, so read this as "bookings created", and use
      // the funnel's first-occurrence semantics for "reached first booking".
      track("reservation_created");
      void qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

/**
 * Edit an existing reservation. The server re-runs `validateReservationType` on
 * whatever body it receives, so this takes the COMPLETE reservation shape (same
 * as create) rather than a patch of changed fields, sending only `{end}` would
 * fail validation for want of a type and personnel.
 */
export function useUpdateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: CreateReservationInput }) =>
      withMeetingError(apiRaw<MeetingEnvelope>(`/reservations/${id}`, { method: "PATCH", body: input })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["availability"] });
      // A job shows the maintenance booking it is linked to.
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
    },
  });
}

export function useCancelReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      reason,
      category,
      scope,
      acceptLateCancelFee,
    }: {
      id: number;
      reason?: string;
      category?: string;
      scope?: CancelScope;
      acceptLateCancelFee?: boolean;
    }) =>
      api<void>(`/reservations/${id}`, {
        method: "DELETE",
        body: {
          ...(reason ? { reason } : {}),
          ...(category ? { category } : {}),
          //Absent means just this one, which is what the server has always assumed.
          ...(scope && scope !== "this" ? { scope } : {}),
          ...(acceptLateCancelFee ? { acceptLateCancelFee: true } : {}),
        },
      }),
    onSuccess: () => {
      // A job linked to this booking shows it as cancelled.
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
      // Returned, so the cancel is not "done" (dialog closed, button live again) until the
      // board has the booking as cancelled.
      return qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

/**
 * The fixed list of cancellation reasons.
 *
 * Served rather than hardcoded so this and the app can never disagree with the report
 * about what the categories are. Cached hard, it changes on deploy, not during a session.
 */
export function useCancellationCategories() {
  return useQuery({
    queryKey: ["cancellation-categories"],
    queryFn: () => api<CancellationCategory[]>("/reports/cancellations/categories"),
    staleTime: Infinity,
  });
}

/**
 * Revenue grouped by a dimension. One query behind every revenue tab, pass a different
 * `groupBy` and you have the next report.
 */
export function useRevenueReport(
  groupBy: RevenueDimension,
  startDate: string | undefined,
  endDate: string | undefined
) {
  return useQuery({
    queryKey: ["revenue-report", groupBy, startDate, endDate],
    enabled: !!startDate && !!endDate,
    queryFn: () =>
      api<RevenueReport>(
        `/reports/revenue?groupBy=${groupBy}&startDate=${encodeURIComponent(startDate!)}&endDate=${encodeURIComponent(endDate!)}`
      ),
  });
}

/** Why bookings were cancelled over a window, with the counts to chart. */
export function useCancellationReport(startDate: string, endDate: string) {
  return useQuery({
    queryKey: ["cancellation-report", startDate, endDate],
    queryFn: () =>
      api<CancellationReport>(
        `/reports/cancellations?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`
      ),
  });
}

/**
 * Ramp a reservation out, records the starting Hobbs/tach and marks the aircraft off the ramp.
 * `POST /reservations/:id/rampOut` with `{ hobbsTimeOut, tachTimeOut, comments? }`.
 */
export function useRampOut(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RampOutInput) =>
      api<Reservation>(`/reservations/${id}/rampOut`, { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/**
 * Ramp a reservation in, records the ending Hobbs/tach (+ optional instruction time) and
 * marks the aircraft back on the ramp. `POST /reservations/:id/rampIn` with
 * `{ hobbsTimeIn, tachTimeIn, briefing?, comments? }`.
 */
export function useRampIn(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RampInInput) =>
      api<Reservation>(`/reservations/${id}/rampIn`, { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/**
 * Move an aircraft's home base. `POST /resources/:id/location` with `{ locationId }`.
 *
 * Only works when the org preference `updateResourceLocationOnRampIn` is on; otherwise
 * the server answers 403. Called from ramp-in before the meter readings, same order as
 * the iPhone app.
 */
export function useUpdateResourceLocation(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (locationId: number) =>
      api<Resource>(`/resources/${resourceId}/location`, {
        method: "POST",
        body: { locationId },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

/**
 * Sign off a reservation's flight review with the caller's PIN.
 * `POST /reservations/:id/confirmReview` with `{ pin }`. When the final required pilot
 * confirms, the server auto-generates the invoice, so we invalidate invoices too.
 */
export function useConfirmReview(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmReviewInput) =>
      api<Reservation>(`/reservations/${id}/confirmReview`, { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers"] });
    },
  });
}

/**
 * Close out a guest reservation. `POST /reservations/:id/confirmReviewGuest`. No PIN: an
 * admin, the instructor, or the creator reviews it and the server generates the guest invoice.
 * `guestOverrides` optionally corrects the guest's contact details before the invoice is emailed.
 */
export function useConfirmReviewGuest(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmReviewGuestInput) =>
      api<Reservation>(`/reservations/${id}/confirmReviewGuest`, { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers"] });
    },
  });
}

export interface CompleteZeroBalanceInput {
  note?: string | null;
}

/**
 * Administratively complete a zero-balance reservation without requiring pilot PIN sign-offs.
 * `POST /reservations/:id/completeZeroBalance` with optional `{ note }`.
 */
export function useCompleteZeroBalance(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CompleteZeroBalanceInput = {}) =>
      api<Reservation>(`/reservations/${id}/completeZeroBalance`, {
        method: "POST",
        body: { note: input.note?.trim() || null },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers"] });
      void qc.invalidateQueries({ queryKey: ["report-run"] });
      void qc.invalidateQueries({ queryKey: ["report-overview"] });
      void qc.invalidateQueries({ queryKey: ["report-dashboard-run"] });
    },
  });
}

/**
 * Correct readings already recorded on a flight, via
 * `POST /reservations/:id/updateReviewTimes`.
 *
 * Rewriting a meter reading rewrites what the flight costs, so the server drops every
 * sign-off collected so far and the pilots confirm again.
 *
 * IT NO LONGER REFUSES ON COMPLETION, which is the whole point of the change: a solo
 * booking has one reviewer, and that reviewer is the person typing the reading in, so the
 * correction window used to shut on the same tap that opened it. LIVE MONEY is the lock now
 * (`409 RESERVATION_BILLED`; void the invoice or reverse the ledger charge and it reopens),
 * and clearing a sign-off that is not your own needs the school's staff (an admin or the
 * front desk) or the booking's instructor
 * (`403`). A body that merely echoes the stored figures writes nothing and comes back
 * `noChanges`.
 */
export function useCorrectReviewTimes(id: number) {
  const qc = useQueryClient();
  return useMutation({
    //`raw`, not `api`, because the actionable half of this response is the `meter` report
    //that sits BESIDE `data`: whether the aircraft's own Hobbs followed the correction, and
    //what it still reads if it did not. `api` unwraps to `data` and would drop it.
    mutationFn: async (input: CorrectReviewTimesInput) => {
      const { body } = await raw(`/reservations/${id}/updateReviewTimes`, { method: "POST", body: input });
      const envelope = (body ?? {}) as {
        data?: Reservation;
        meter?: {
          /** Did this correction touch a meter at all? False for a briefing-only fix. */
          changed?: boolean;
          followed?: boolean;
          aircraftHobbs?: number | null;
          aircraftTach?: number | null;
          unlatched?: { reminderId: number; name: string }[];
          /**
           * Inspections this reading no longer earns but that were deliberately LEFT
           * flagged, because their template also runs on a calendar clock. Somebody has to
           * clear those by hand.
           */
          notUnlatched?: { reminderId: number; name: string }[];
          /** The booking was corrected but the AIRCRAFT's meters could not be written. */
          writeFailed?: string | null;
        } | null;
        /** A guest booking's close-out flag was cleared, so it needs closing out again. */
        guestCloseOutCleared?: boolean;
        /**
         * The submitted figures already matched what was stored, so NOTHING was written and
         * no sign-off was cleared. This sheet is prefilled, so an unedited Save is a full
         * echo and lands here.
         */
        noChanges?: boolean;
        /** A `measured` split's per-person legs still describe the old hours. */
        splitLegsStale?: boolean;
      };
      //EVERY FIELD THE SERVER SENDS HAS TO SURVIVE THIS HOP. This function is the only
      //reason `raw` is used instead of `api`, and it was still dropping fields on the floor:
      //anything not named here simply never reaches the component, which is a silent,
      //type-clean way to lose a warning. `noChanges` went missing exactly that way, and the
      //console announced "Times corrected. The pilots will need to sign off again." on a
      //call that wrote nothing and cleared nobody.
      return {
        reservation: envelope.data ?? null,
        meter: envelope.meter ?? null,
        //`unlatched` rides inside `meter` and is read from there by the modal.
        guestCloseOutCleared: envelope.guestCloseOutCleared === true,
        noChanges: envelope.noChanges === true,
        splitLegsStale: envelope.splitLegsStale === true,
      };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      //The correction can move the aircraft's own Hobbs/tach when this is its latest flight.
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      //A correction can un-latch an inspection reminder, so the maintenance surfaces move.
      void qc.invalidateQueries({ queryKey: ["maintenance"] });
    },
  });
}

/**
 * Reopen a closed-out booking so it can be corrected, via `POST /reservations/:id/reopen`.
 *
 * Takes the pilots' sign-offs back off the flight and nothing else: the readings, the crew
 * and the booked times are all left where they are. That is what makes the correction
 * endpoints reachable again on a booking everybody has already confirmed.
 *
 * Refused with 409 `RESERVATION_BILLED` while money still stands against the booking. The
 * caller shows that message as-is, because it names the specific way out (void the invoice,
 * or reverse the ledger charge) for the route the money actually took.
 *
 * `reason` is REQUIRED by the server and lands on the flight's audit record. It is the only
 * account of why a signature was removed, and "somebody reopened it" answers none of the
 * questions asked a year later.
 */
export function useReopenCloseOut(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) =>
      api<Reservation>(`/reservations/${id}/reopen`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/**
 * Price this one booking by hand, via `POST /reservations/:id/paymentOverrides`.
 *
 * The body is nested under `paymentOverrides`, which is the endpoint's own shape, not a
 * wrapper invented here: it answers 400 "You must include payment overrides" without it.
 *
 * Same consequence as a meter correction, and for the same reason: changing the cost voids
 * every PIN already entered.
 */
export function useOverrideReservationPayment(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paymentOverrides: ReservationPaymentOverridesInput) =>
      api<Reservation>(`/reservations/${id}/paymentOverrides`, {
        method: "POST",
        body: { paymentOverrides },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/**
 * Raise the invoice for a flight that was closed out but never billed, via
 * `POST /reservations/:id/invoices`. Admin only, and the server checks that too.
 *
 * `raw` rather than `api`, for the same reason `useUpdateInvoice` uses it: a split booking
 * bills one payer at a time and the response carries `warnings` beside `data` when a share
 * was skipped or one payer's invoice failed while the rest went through. `api` unwraps to
 * `data` and would throw those away, which on this endpoint means telling a dispatcher
 * every student was billed when one was not.
 */
export function useCreateReservationInvoice(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { body } = await raw(`/reservations/${id}/invoices`, { method: "POST" });
      const envelope = (body ?? {}) as { data?: Invoice[]; warnings?: string[] };
      return { invoices: envelope.data ?? [], warnings: envelope.warnings ?? [] };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["revenue-report"] });
      // Ledger-mode posts flight_charges through this same endpoint.
      void qc.invalidateQueries({ queryKey: ["orgUsers"] });
      void qc.invalidateQueries({ queryKey: ["organizations", "ledger"] });
    },
  });
}

export function useCreatePlane() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePlaneResourceInput) =>
      api<Resource>("/resources", { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources"] });
      //A new tail changes the AD readiness figures, and the settings panel is where a
      //school goes to see them. Its own key, so this does not refetch the world.
      void qc.invalidateQueries({ queryKey: ["ad-tracking"] });
    },
  });
}

export function useCreateSimulator() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSimulatorResourceInput) =>
      api<Resource>("/resources", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["resources"] }),
  });
}

export function useCreateRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoomResourceInput) =>
      api<Resource>("/resources", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["resources"] }),
  });
}

export function useUpdateResource(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      api<Resource>(`/resources/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources"] });
      //Editing an aircraft is how a serial number gets recorded, which is the one thing
      //that moves a tail from "model only" to "matched by serial" in AD settings. Without
      //this the panel you just fixed the aeroplane from still said it was missing.
      void qc.invalidateQueries({ queryKey: ["ad-tracking"] });
    },
  });
}

/**
 * Ground an aircraft, or return it to service.
 *
 * Its own endpoint, not `useUpdateResource`. The generic resource PATCH is admin-only, so
 * routing grounding through it is what made this a 403 for a technician, and why the
 * console simply hid the control from the one role built around maintenance.
 */
export function useSetResourceGrounding(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { grounded: boolean; reason?: string }) =>
      api<Resource>(`/resources/${id}/grounding`, { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["resources"] }),
  });
}

/**
 * Who owns an aircraft.
 *
 * Its own query rather than a field on the resource: owners are only ever wanted on the
 * one aircraft you are looking at, and folding them into the list would put a person's
 * contact details on a screen that shows twenty aeroplanes at once.
 */
export function useResourceOwners(resourceId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "owners", resourceId],
    queryFn: () => api<ResourceOwner[]>(`/resources/${resourceId}/owners`),
    enabled: !!resourceId && opts?.enabled !== false,
    ...opts,
  });
}

/**
 * Add an owner: either somebody already here (`orgUserId`), or a person the school has
 * never met (`name`, and optionally how to reach them).
 *
 * The second form creates a membership for them, marked external and left unclaimed. That
 * is deliberately not a user-facing concept: the form asks for a name and a phone number,
 * and the server decides what kind of record that has to be.
 */
export function useAddResourceOwner(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      orgUserId?: number;
      name?: string;
      email?: string;
      phone?: string;
      title?: string;
      isPrimary?: boolean;
      /** The desk saw the 409 and says this really is a different person. */
      createAnyway?: boolean;
    }) => api<ResourceOwner>(`/resources/${resourceId}/owners`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources", "owners", resourceId] });
      // A new owner can be a brand-new member, so the roster is stale too.
      void qc.invalidateQueries({ queryKey: ["members"] });
      // And who a job's Send to owner reaches.
      void qc.invalidateQueries({ queryKey: ["workOrders", "sendAudience"] });
    },
  });
}

export function useUpdateResourceOwner(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      ownerId,
      ...body
    }: {
      ownerId: number;
      title?: string | null;
      isPrimary?: boolean;
      /** Outside parties only; the server refuses these for a member. */
      name?: string;
      email?: string | null;
      phone?: string | null;
    }) => api<ResourceOwner>(`/resources/${resourceId}/owners/${ownerId}`, { method: "PATCH", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources", "owners", resourceId] });
      // A corrected name shows on the roster and on every other aeroplane they own.
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["resources", "owners"] });
      // Both the job's bill-to and the send audience use the owner's contact details.
      return qc.invalidateQueries({ queryKey: ["workOrders"] });
    },
  });
}

export function useRemoveResourceOwner(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ownerId: number) => api(`/resources/${resourceId}/owners/${ownerId}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources", "owners", resourceId] });
      void qc.invalidateQueries({ queryKey: ["workOrders", "sendAudience"] });
    },
  });
}

export function useApproveResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      resourceId,
      userId,
      approve,
    }: {
      resourceId: number;
      userId: number;
      approve: boolean;
    }) =>
      api(`/resources/${resourceId}/${approve ? "approve" : "unapprove"}`, {
        method: "POST",
        body: { userId },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
      // Refresh the caller's bookable fleet (the /me/book "checked out" list)
      // so a just-approved student or renter sees the aircraft without a reload.
      void qc.invalidateQueries({ queryKey: ["approvedResources"] });
      // The other direction, the aircraft's own list of approved members.
      void qc.invalidateQueries({ queryKey: ["resourceApprovedUsers"] });
    },
  });
}

// ---------------------------------------------------------------- join requests

/** Pending requests to join the org (admin). `GET /joinRequests`. */
export function useJoinRequests(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["joinRequests"],
    queryFn: () => api<JoinRequest[]>("/joinRequests"),
    ...opts,
  });
}

/** Accept a join request, optionally assigning an initial role. `POST /joinRequests/:id/accept`. */
/** One page of pending join requests, for the People panel. */
export function useJoinRequestsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<JoinRequest>(["joinRequests"], "/joinRequests", paging, undefined, opts);
}

export function useAcceptJoinRequest() {
  const qc = useQueryClient();
  return useMutation({
    //`membershipPlanId` puts them on a plan in the same click, as `pending`: nothing is
    //charged until an admin starts it from their record. Best-effort on the server: a plan
    //that cannot be applied never un-accepts somebody.
    mutationFn: ({ id, role, membershipPlanId }: { id: number; role?: Role; membershipPlanId?: number }) =>
      api(`/joinRequests/${id}/accept`, {
        method: "POST",
        body: { ...(role ? { role } : {}), ...(membershipPlanId ? { membershipPlanId } : {}) },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["joinRequests"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["membership"] });
    },
  });
}

export function useDeclineJoinRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/joinRequests/${id}/decline`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["joinRequests"] }),
  });
}

export function useInviteMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteInput) =>
      api<void>("/organizations/invite", { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      // The booking form lists pending invites in its people pickers.
      void qc.invalidateQueries({ queryKey: ["invitations"] });
    },
  });
}

export function useCreateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInvoiceInput) =>
      api<Invoice>("/invoices", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invoices"] }),
  });
}

/**
 * `POST /invoices/preview`: the bill New invoice would raise, priced by the server (the
 * school's service fee, its sales tax rules, the customer's exemption) without sending
 * anything. One source of truth for tax, so the dialog never keeps its own copy of the
 * rules. Null input means "nothing to price yet".
 */
export function useInvoicePreview(input: CreateInvoiceInput | null) {
  return useQuery({
    // Its own root, not under ["invoices"]: every invoice write invalidates that root, and
    // re-pricing an open form on each of them is noise.
    queryKey: ["invoicePreview", input],
    queryFn: () => api<InvoicePreview>("/invoices/preview", { method: "POST", body: input! }),
    enabled: input != null,
    // Keep the last priced bill on screen while the next keystroke is priced.
    placeholderData: (prev) => prev,
    staleTime: 0,
    retry: false,
  });
}

/** The school's sales tax rates and which categories they tax. Admins read; the owner edits. */
export function useSalesTaxSettings(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["salesTax"],
    queryFn: () => api<SalesTaxSettings>("/organizations/salesTax"),
    ...opts,
  });
}

function useSalesTaxWrite<TInput>(fn: (input: TInput) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["salesTax"] });
      // An open New invoice priced under the old rules is now wrong.
      qc.invalidateQueries({ queryKey: ["invoicePreview"] });
    },
  });
}

export function useCreateSalesTaxRate() {
  return useSalesTaxWrite((input: { name: string; ratePpm: number; country?: string; jurisdiction?: string | null }) =>
    api<{ id: number }>("/organizations/salesTax/rates", { method: "POST", body: input })
  );
}

export function useUpdateSalesTaxRate() {
  return useSalesTaxWrite(
    ({ id, ...patch }: { id: number; name?: string; ratePpm?: number; country?: string; jurisdiction?: string | null }) =>
      api<{ id: number }>(`/organizations/salesTax/rates/${id}`, { method: "PATCH", body: patch })
  );
}

export function useArchiveSalesTaxRate() {
  return useSalesTaxWrite((id: number) =>
    api<{ id: number }>(`/organizations/salesTax/rates/${id}/archive`, { method: "POST" })
  );
}

export function useSetSalesTaxRules() {
  return useSalesTaxWrite((rules: SalesTaxSettings["rules"] | Record<string, number | null>) =>
    api<{ rules: SalesTaxSettings["rules"] }>("/organizations/salesTax/rules", { method: "PUT", body: { rules } })
  );
}

export type TaxExemption = { reason: TaxExemptReason | null; note: string | null };

/** A customer's sales tax exemption. Admin-only on the server. */
export function useTaxExemption(orgUserId: number | null | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["taxExemption", orgUserId],
    queryFn: () => api<TaxExemption>(`/orgUsers/${orgUserId}/taxExemption`),
    enabled: orgUserId != null && (opts?.enabled ?? true),
  });
}

export function useSetTaxExemption(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TaxExemption) =>
      api<TaxExemption>(`/orgUsers/${orgUserId}/taxExemption`, { method: "PUT", body: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["taxExemption", orgUserId] });
      qc.invalidateQueries({ queryKey: ["invoicePreview"] });
    },
  });
}

/** PATCH an invoice, mark paid (`{ paidAt }`), void (`{ voidedAt }`), edit memo. */
/**
 * One invoice, WITH its line items.
 *
 * The list endpoint doesn't select `items` (only the single-invoice endpoint does) so
 * a detail view that reads the row out of the list array shows an invoice with no lines
 * on it. Always hydrate the drawer from here.
 */
export function useInvoice(id: number | null) {
  return useQuery({
    queryKey: ["invoice", id],
    enabled: id != null,
    queryFn: () => api<Invoice>(`/invoices/${id}`),
  });
}

/**
 * Mark an invoice paid or voided.
 *
 * The server takes INTENT (`markPaid` / `markVoided`), not timestamps: it has to reach
 * Stripe as well as the row, and it records who did it. Sending `{ paidAt }`, which this
 * used to do, matched nothing, changed nothing, and still returned 200, so the UI showed
 * no error and the invoice silently stayed outstanding.
 */
export function useUpdateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    //`raw` rather than `api`: a partial success (our row changed, Stripe didn't) comes
    //back as a `warning` alongside `data`, and `api` unwraps to `data` and drops it.
    mutationFn: async ({ id, patch }: { id: number; patch: InvoiceUpdate }) => {
      const { body } = await raw(`/invoices/${id}`, { method: "PATCH", body: patch });
      const envelope = (body ?? {}) as {
        data?: Invoice;
        warning?: string;
        //Set only on a void that leaves a past, uncancelled reservation with nothing else
        //billed for it, see `useVoidInvoiceFlow`, which is what actually surfaces this.
        leavesUnbilled?: boolean;
        reservationId?: number;
      };
      return {
        invoice: envelope.data,
        warning: envelope.warning,
        leavesUnbilled: envelope.leavesUnbilled,
        reservationId: envelope.reservationId,
      };
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["invoice", vars.id] });
      //Reports and the dashboard both read invoice money.
      void qc.invalidateQueries({ queryKey: ["revenue-report"] });
      void qc.invalidateQueries({ queryKey: ["orgReport"] });
    },
  });
}

/** Admin: email/push a payment reminder for an unpaid member invoice. */
export function useRemindInvoice() {
  return useMutation({
    mutationFn: (id: number) => api<true>(`/invoices/${id}/remind`, { method: "POST" }),
  });
}

export function useEnsurePrepaidInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reservationId: number) =>
      api<Reservation>(`/reservations/${reservationId}/prepaid/ensure`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

export function useRecordPrepaidOffline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reservationId, method }: { reservationId: number; method: "cash" | "check" }) =>
      raw(`/reservations/${reservationId}/prepaid/record-offline`, {
        method: "POST",
        body: { method },
      }).then(({ body }) => body as { data?: Reservation; warning?: string }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

// ---------------------------------------------------------------- onboarding / org setup

/**
 * Create an airport or site (admin). The server GEOCODES the address through Google and
 * answers 400 "Address does not seem to be valid." when it cannot resolve it, so a real
 * street address is required, not decoration.
 *
 * `timeZone` is DROPPED here: `LocationService.create` never reads it, only `update`
 * does. Setting a zone at create time therefore takes a follow-up PATCH, which is what
 * the location form does.
 */
export function useCreateLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLocationInput) =>
      api<Location>("/locations", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["locations"] }),
  });
}

/**
 * Edit an airport or site (admin). The whole address goes on every save, since the server
 * writes what it is sent. `timeZone: null` clears the zone back to the organization's, and
 * omitting `coordinates` leaves the stored position alone.
 */
export function useUpdateLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateLocationInput & { id: number }) =>
      api<Location>(`/locations/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["locations"] });
      // The zone a booking is read in comes off its location, so the board is now stale.
      void qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

/**
 * Remove an airport or site (admin) - 204, no body.
 *
 * This CASCADES on the server: the location is soft-deleted, every resource based there
 * is soft-deleted with it, and its reservations are cancelled with the reason "Location
 * was deleted". Invalidate the fleet and the board alongside the list, or the console
 * keeps drawing aircraft that no longer exist.
 */
export function useDeleteLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/locations/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["locations"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

export function useCreateRating() {
  const qc = useQueryClient();
  return useMutation({
    // anyInstructorCanTeach is required by the server; default it so every caller is covered.
    mutationFn: (input: { name: string; defaultInstructorRate: number; anyInstructorCanTeach?: boolean }) =>
      api<OrganizationRating>("/organizations/ratings", {
        method: "POST",
        body: { anyInstructorCanTeach: true, ...input },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ratings"] }),
  });
}

/**
 * The organization's BILLING currency (what every price and balance is in), with the options
 * and whether it is locked. Any member may read. Not pilot currency, see useCurrencyTypes.
 */
export function useBillingCurrency(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["billingCurrency"],
    queryFn: () =>
      api<OrganizationBillingCurrency>("/organizations/billingCurrency", {
        query: { includeStripe: "true" },
      }),
    ...opts,
  });
}

/**
 * Change the billing currency (owner only; 409 once money is recorded). On success the session
 * is rehydrated so `organization.billingCurrency`, and with it every formatted amount, follows.
 */
export function useSetBillingCurrency() {
  const qc = useQueryClient();
  const { rehydrate, reconcileBillingCurrency } = useAuth();
  return useMutation({
    mutationFn: (currency: string) =>
      api<OrganizationBillingCurrency>("/organizations/billingCurrency", {
        method: "PUT",
        body: { currency },
      }),
    onSuccess: async (data) => {
      qc.setQueryData(["billingCurrency"], data);
      // If the session cannot be re-read, still format in the currency the server just saved.
      const user = await rehydrate();
      if (!user) {
        setActiveBillingCurrency(data.currency);
        // And into the stored session, or the next render would put the old one back.
        await reconcileBillingCurrency(data.currency);
      }
      // Every cached amount renders through the new currency; refetch so nothing stale shows.
      await qc.invalidateQueries();
    },
    // A 409 means the currency was locked (money recorded) since the card loaded, or changed
    // underneath it. Refetch so the card shows the locked reason and disables the picker.
    onError: () => qc.invalidateQueries({ queryKey: ["billingCurrency"] }),
  });
}

export function useUpdateBilling() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<OrganizationBillingSettings> & Record<string, unknown>) =>
      api<OrganizationBillingSettings>("/organizations/billing", { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["billing"] }),
  });
}

/**
 * Create a currency RULE. `gracePeriodDays` never existed on the server, the
 * real field is `warningPeriodInDays`, and the type carries expiration rules,
 * renewal rules, and three scope relations besides.
 *
 * ⚠️ Scope matters: a currency type with no `resourceGroupIds` matches no
 * aircraft in `orgUserIsCurrentForResource`, so it enforces nothing. The server
 * accepts it happily, it just does nothing.
 */
export function useCreateCurrencyType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CurrencyTypeInput) =>
      api<CurrencyType>("/currencies/types", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["currencyTypes"] }),
  });
}

export function useUpdateCurrencyType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: Partial<CurrencyTypeInput> }) =>
      api<CurrencyType>(`/currencies/types/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["currencyTypes"] }),
  });
}

export function useDeleteCurrencyType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/currencies/types/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["currencyTypes"] }),
  });
}

// ── Groups ───────────────────────────────────────────────────────────────────
// Resource groups scope a currency rule to a set of aircraft; org-user groups
// scope it to a set of people. Reads are any-member; writes are admin.

export function useResourceGroups(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["groups", "resource"],
    queryFn: () => api<ResourceGroup[]>("/groups/resource"),
    ...opts,
  });
}

/** One group WITH its resources, the list endpoint omits them. */
/** One page of aircraft groups, for the Settings table. */
export function useResourceGroupsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<ResourceGroup>(["groups", "resource"], "/groups/resource", paging, undefined, opts);
}

export function useResourceGroup(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["groups", "resource", id],
    queryFn: () => api<ResourceGroup>(`/groups/resource/${id}`),
    enabled: (opts?.enabled ?? true) && id != null,
  });
}

export function useCreateResourceGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ResourceGroupInput) =>
      api<ResourceGroup>("/groups/resource", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groups", "resource"] }),
  });
}

export function useUpdateResourceGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: Partial<ResourceGroupInput> }) =>
      api<ResourceGroup>(`/groups/resource/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groups", "resource"] }),
  });
}

export function useDeleteResourceGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/groups/resource/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groups", "resource"] }),
  });
}

export function useOrgUserGroups(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["groups", "orgUser"],
    queryFn: () => api<OrgUserGroup[]>("/groups/orgUser"),
    ...opts,
  });
}

/** One group WITH its members, the list endpoint omits them. */
/** One page of people groups, for the Settings table. */
export function useOrgUserGroupsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<OrgUserGroup>(["groups", "orgUser"], "/groups/orgUser", paging, undefined, opts);
}

export function useOrgUserGroup(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["groups", "orgUser", id],
    queryFn: () => api<OrgUserGroup>(`/groups/orgUser/${id}`),
    enabled: (opts?.enabled ?? true) && id != null,
  });
}

export function useCreateOrgUserGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OrgUserGroupInput) =>
      api<OrgUserGroup>("/groups/orgUser", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groups", "orgUser"] }),
  });
}

export function useUpdateOrgUserGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: Partial<OrgUserGroupInput> }) =>
      api<OrgUserGroup>(`/groups/orgUser/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groups", "orgUser"] }),
  });
}

export function useDeleteOrgUserGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/groups/orgUser/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groups", "orgUser"] }),
  });
}

export function useUpdateAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AvailabilityInput) =>
      api("/users/availability", { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["availability"] }),
  });
}

/**
 * Upload a new org logo: presign → PUT the file to S3 → PATCH the org with the public URL.
 * Returns the stored URL. Caller should `rehydrate()` after so the session picks up the change.
 */
export function useUpdateOrgLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const presigned = await api<PresignedPost>("/organizations/orgProfileImage/signedUrl");
      await uploadToPresignedPost(presigned, file);
      const profileImageUrl = presignedObjectUrl(presigned);
      await api<void>("/organizations/orgProfileImage", {
        method: "PATCH",
        body: { profileImageUrl },
      });
      return profileImageUrl;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["organization"] }),
  });
}

/** Image types the server will sign a profile photo upload for. No SVG (public bucket). */
export const PROFILE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/**
 * A member's profile photo, by the member or an owner/admin. Upload to the presigned POST,
 * then record the object URL; the server only accepts a URL it signed for this member.
 */
export function useUpdateMemberPhoto(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const presigned = await api<PresignedPost>(
        `/orgUsers/${orgUserId}/profileImage/signedUrl?contentType=${encodeURIComponent(file.type)}`
      );
      await uploadToPresignedPost(presigned, file);
      const profileImageUrl = presignedObjectUrl(presigned);
      await api<void>(`/orgUsers/${orgUserId}/profileImage`, { method: "PATCH", body: { profileImageUrl } });
      return profileImageUrl;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useRemoveMemberPhoto(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>(`/orgUsers/${orgUserId}/profileImage`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

/**
 * The organization's own reservation type colors. Read on its own, and again whenever the
 * window regains focus, because the signed-in session only refreshes at sign-in: without
 * this, a color an admin changed reached other members only after they signed in again.
 */
export function useReservationTypeColors(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["organization", "reservationTypeColors"],
    queryFn: () => api<Organization["reservationTypeColors"]>("/organizations/reservationTypeColors"),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    ...opts,
  });
}

/** PATCH the current org, used for preferences (e.g. newOrgOnboardingComplete) and org fields. */
export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      api<Organization>("/organizations/", { method: "PATCH", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["organization"] });
      void qc.invalidateQueries({ queryKey: ["availability"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers"] });
    },
  });
}

/**
 * Schedule the organization for deletion in 30 days. Owner only.
 *
 * Returns `{ id, name, scheduledDeletionAt }`. The school stays usable until then;
 * callers should `rehydrate()` so the session picks up the countdown. The server
 * refuses while any invoice is unpaid, or if a countdown is already running.
 */
export function useDeleteOrganization() {
  return useMutation({
    mutationFn: () =>
      api<{ id: number; name: string; scheduledDeletionAt: string }>("/organizations/", {
        method: "DELETE",
      }),
  });
}

/**
 * Cancel a scheduled organization deletion. Admin (and owner) only.
 *
 * Returns the org with `scheduledDeletionAt: null`. Caller should `rehydrate()`.
 */
export function useCancelOrganizationDeletion() {
  return useMutation({
    mutationFn: () =>
      api<{ id: number; name: string; scheduledDeletionAt: string | null }>(
        "/organizations/cancelDeletion",
        { method: "POST" }
      ),
  });
}

/**
 * Leave a school you belong to. `POST /organizations/leave/:orgId`.
 *
 * The server refuses when you are the sole admin or sole owner. The session stays pinned
 * to the org you left until the caller signs out or switches, so callers must do one of
 * those next. Demo sessions cannot leave (demoGuard).
 */
export function useLeaveOrganization() {
  return useMutation({
    mutationFn: (orgId: number) =>
      api<void>(`/organizations/leave/${orgId}`, { method: "POST" }),
  });
}

/** Setup-checklist state: the marketing source the org signed up from and what it
 *  has waved off. Whether an item is DONE is derived from real data, not stored.
 *  see `lib/onboarding-checklist.ts`. Admin-only on the server. */
export function useOrgOnboarding(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["organization", "onboarding"],
    queryFn: () => api<OrgOnboarding>("/organizations/onboarding"),
    ...opts,
  });
}

/**
 * Whether this school may turn multi-day bookings on, and what to set first if not.
 *
 * Fetched so the toggle can explain itself BEFORE anybody clicks it. The same rule is
 * enforced on the PATCH, so this is the explanation and not the gate: a stale answer here
 * cannot let the setting through.
 */
export function useMultiDayReadiness(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["organization", "multiDayReadiness"],
    queryFn: () => api<MultiDayReadiness>("/organizations/multiDayReadiness"),
    ...opts,
  });
}

export function useUpdateOrgOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: { dismissedItems?: string[]; dismissedAt?: string | null }) =>
      api<OrgOnboarding>("/organizations/onboarding", { method: "PATCH", body: patch }),
    // Seed rather than refetch: the response is the new state.
    onSuccess: (saved) => qc.setQueryData(["organization", "onboarding"], saved),
  });
}

export function useUpdateMemberOrgUser(userId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api<User>(`/users/${userId}/orgUser`, { method: "PATCH", body: patch }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

/**
 * Retire a member from the roster, or bring them back.
 *
 * Its own endpoint rather than a key on the member PATCH above, and deliberately so:
 * that PATCH carries the whole member record on every save, which is how the grounding
 * email came to re-fire on edits that changed nothing. Archiving is a verb, not a field.
 *
 * Owner/admin only, server-side, a dispatcher gets a 403.
 */
export function useSetMemberArchived(userId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (archived: boolean) =>
      api<User>(`/users/${userId}/orgUser/archive`, { method: "PATCH", body: { archived } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

/** Create a Stripe connected account → returns onboarding `{ url }`. */
export function useConnectStripe() {
  return useMutation({
    mutationFn: () => api<{ url: string }>("/stripe/account/seller", { method: "POST" }),
  });
}

/** An unpaid Stripe invoice that has to be settled before the account can be disconnected. */
export interface OpenStripeInvoice {
  id: number;
  number: string;
  totalCents: number;
  payerName: string;
  createdAt: string;
  processing: boolean;
}

/** What disconnecting the Stripe account would involve (`GET /stripe/account/disconnect`). */
export type StripeDisconnectCheck =
  | { connected: false }
  | {
      connected: true;
      stripeAccountId: string;
      stripeEnabled: boolean;
      openInvoiceCount: number;
      openInvoices: OpenStripeInvoice[];
      membersWithCustomer: number;
      membersOnAutopay: number;
      /** Invoice each booking: flights closed while disconnected wait under Unbilled reservations. */
      invoicesEachBooking: boolean;
    };

export function useStripeDisconnectCheck(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["stripeDisconnectCheck"],
    queryFn: () => api<StripeDisconnectCheck>("/stripe/account/disconnect"),
    ...opts,
  });
}

/** Which ways of connecting Stripe the server offers (an existing account needs its OAuth id). */
export function useStripeConnectOptions(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["stripeConnectOptions"],
    queryFn: () => api<{ connectExisting: boolean }>("/stripe/account/options"),
    staleTime: 10 * 60_000,
    ...opts,
  });
}

/** Live Stripe Connect setup/verification status (remaining due items, paused payouts). */
export function useStripeAccountStatus(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["stripeAccountStatus"],
    queryFn: () => api<StripeAccountStatus | null>("/stripe/account/status"),
    staleTime: 60_000,
    ...opts,
  });
}

/**
 * Start connecting a Stripe account the organization already has: returns Stripe's sign-in
 * page. With credentials, because the server binds the connect to this browser by cookie.
 */
export function useConnectExistingStripe() {
  return useMutation({
    mutationFn: () => api<{ url: string }>("/oauth2/stripe/authorize", { withCredentials: true }),
  });
}

/** Disconnect the organization's Stripe account so another can be connected. Owner only. */
export function useDisconnectStripe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ disconnected: true }>("/stripe/account/disconnect", { method: "POST" }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["stripeDisconnectCheck"] });
      void qc.invalidateQueries({ queryKey: ["stripeAccountStatus"] });
      void qc.invalidateQueries({ queryKey: ["billingCurrency"] });
    },
  });
}

// ---------------------------------------------------------------- QuickBooks / org integrations

export type QuickBooksStatus =
  | "disconnected"
  | "connected"
  | "needs_setup"
  | "paused"
  | "needs_mapping"
  | "needs_reconnect"
  | "error";

export type QuickBooksSetupStep =
  | "confirm_company"
  | "books_ownership"
  | "start_date"
  | "income_item"
  | "deposit_account"
  | "desk_payments"
  | "enable";

export type QuickBooksBooksOwnership =
  | "nothing_yet"
  | "bank_feed"
  | "manual"
  | "stripe_connector"
  | "other_app"
  | "unsure";

export type QuickBooksLineCategory = "rental" | "instruction" | "fees" | "membership" | "other";

export type QuickBooksSettings = {
  id: number;
  enabled: boolean;
  expiredAt: string | null;
  expiresAt: string;
  realmId: string | null;
  companyName: string | null;
  incomeItemId: string | null;
  incomeItemName: string | null;
  incomeItemMap: Partial<Record<QuickBooksLineCategory, { id: string; name: string }>>;
  /** Where collected sales tax posts (an item that books to a liability). Null holds taxed invoices. */
  salesTaxItemId: string | null;
  salesTaxItemName: string | null;
  confirmedRealmId: string | null;
  companyConfirmed: boolean;
  booksOwnershipAnswer: QuickBooksBooksOwnership | null;
  syncStartDateKey: string | null;
  /** The first day that will actually post: the start date, never inside a closed period. */
  effectiveStartDateKey: string | null;
  depositAccountId: string | null;
  depositAccountName: string | null;
  syncDeskPayments: boolean | null;
  deskDepositAccountId: string | null;
  deskDepositAccountName: string | null;
  bookCloseDateKey: string | null;
  homeCurrency: string | null;
  usingSalesTax: boolean | null;
  customTxnNumbers: boolean | null;
  booksPrefsCheckedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  connectedAt: string | null;
  status: QuickBooksStatus;
  missingSetup: QuickBooksSetupStep[];
  blocker: { code: string; message: string } | null;
  /** Today in the school's own zone. */
  todayKey: string;
  mappingComplete: boolean;
  /** True while Intuit sandbox keys / INTUIT_USE_SANDBOX are in use. */
  useSandbox: boolean;
};

export type QuickBooksItem = { id: string; name: string; type?: string; incomeAccountName?: string | null };
export type QuickBooksAccount = { id: string; name: string; accountType: string; accountSubType?: string | null };
export type QuickBooksCompany = {
  realmId: string;
  companyName: string | null;
  legalName: string | null;
  country: string | null;
  location: string | null;
  companyStartDate: string | null;
  fileCreatedAt: string | null;
};

const qboKey = ["integrations", "quickbooks"] as const;

export function useQuickBooksSettings(opts?: QueryOpts) {
  return useQuery({
    queryKey: [...qboKey, "settings"],
    queryFn: () => api<QuickBooksSettings | null>("/intuit/quickbooks/settings"),
    ...opts,
  });
}

export function useQuickBooksItems(opts?: QueryOpts) {
  return useQuery({
    queryKey: [...qboKey, "items"],
    queryFn: () => api<QuickBooksItem[]>("/intuit/quickbooks/items"),
    ...opts,
  });
}

/** Items that may carry sales tax: their income account is a liability, never income. */
export function useQuickBooksSalesTaxItems(opts?: QueryOpts) {
  return useQuery({
    queryKey: [...qboKey, "sales-tax-items"],
    queryFn: () => api<QuickBooksItem[]>("/intuit/quickbooks/sales-tax-items"),
    ...opts,
  });
}

/** Create (or reuse) the "Sales Tax Collected" account and item in QuickBooks, and choose it. */
export function useCreateQuickBooksSalesTaxItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<QuickBooksSettings>("/intuit/quickbooks/sales-tax-item", { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
    },
  });
}

export function useQuickBooksAccounts(opts?: QueryOpts) {
  return useQuery({
    queryKey: [...qboKey, "accounts"],
    queryFn: () => api<QuickBooksAccount[]>("/intuit/quickbooks/accounts"),
    ...opts,
  });
}

export function useQuickBooksCompany(opts?: QueryOpts) {
  return useQuery({
    queryKey: [...qboKey, "company"],
    queryFn: () => api<QuickBooksCompany>("/intuit/quickbooks/company"),
    ...opts,
  });
}

export function useConfirmQuickBooksCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (realmId: string) =>
      api<QuickBooksSettings>("/intuit/quickbooks/company/confirm", { method: "POST", body: { realmId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
    },
  });
}

export function useQuickBooksAuthorize() {
  return useMutation({
    // With credentials: the response sets the cookie that ties this connect to this
    // browser, and the server refuses a callback that arrives without it.
    mutationFn: () => api<string>("/oauth2/intuit/authorize", { withCredentials: true }),
  });
}

export type QuickBooksSettingsPatch = {
  enabled?: boolean;
  incomeItemId?: string | null;
  /** Category to item id; null or "" clears that override. */
  incomeItemMap?: Partial<Record<QuickBooksLineCategory, string | null>> | null;
  salesTaxItemId?: string | null;
  depositAccountId?: string | null;
  deskDepositAccountId?: string | null;
  syncDeskPayments?: boolean | null;
  booksOwnershipAnswer?: QuickBooksBooksOwnership | null;
  syncStartDateKey?: string | null;
};

export function useUpdateQuickBooksSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: QuickBooksSettingsPatch) =>
      api<QuickBooksSettings>("/intuit/quickbooks/settings", {
        method: "PATCH",
        body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
    },
  });
}

export function useDisconnectQuickBooks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<void>("/intuit/quickbooks/settings", { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
    },
  });
}

export type QuickBooksSyncEvent = {
  id: number;
  createdAt: string;
  status: "success" | "skipped" | "error" | string;
  message: string | null;
  externalId: string | null;
  invoiceId: number | null;
  triggeredBy: string;
  invoiceNumber?: string | null;
  payerName?: string | null;
  /** Problem rows only: where that invoice is now. */
  followUp?: "waiting" | "resolved" | "retrying" | null;
  /** Set while this row is the invoice's current problem. */
  reason?: string | null;
};

/** The activity feed, paged by the server. `problems` keeps only errors. */
export function useQuickBooksActivityPage(paging: PagingState, filter: { problems?: boolean } = {}, opts?: QueryOpts) {
  return usePagedList<QuickBooksSyncEvent>(
    [...qboKey, "activity"],
    "/intuit/quickbooks/activity",
    paging,
    filter.problems ? { problems: true } : undefined,
    opts
  );
}

export type QuickBooksMoney = { count: number; totalCents: number };

export type QuickBooksBlockedInvoice = {
  invoiceId: number;
  totalCents: number;
  paidAt: string | null;
  invoiceNumber: string;
  reason: string | null;
  message: string | null;
  /** True when this is a receipt we could not REMOVE, rather than one we could not post. */
  isRemoval: boolean;
  /** An earlier post never answered: Handled checks QuickBooks for that receipt first. */
  lostPost?: boolean;
  /** Handled can check QuickBooks for that receipt right now (live connection, same company). */
  handledSearches?: boolean;
  /** The lost post went to the QuickBooks company connected before. */
  lostPostElsewhere?: boolean;
  payerName: string | null;
};

/** Invoices waiting on a person, paged by the server. */
export function useQuickBooksNeedsAttentionPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<QuickBooksBlockedInvoice>([...qboKey, "attention"], "/intuit/quickbooks/needs-attention", paging, undefined, opts);
}

export type QuickBooksOverview = {
  counts: Record<string, number>;
  toPost: (QuickBooksMoney & { oldestPaidAt: string | null }) | null;
  beforeStartDate: QuickBooksMoney;
  deskExcluded: QuickBooksMoney | null;
  syncedHere: QuickBooksMoney;
  removing: number;
  /** All blocked invoices; `blocked` lists at most 100 of them. */
  blockedCount?: number;
  blocked: QuickBooksBlockedInvoice[];
};

export function useQuickBooksOverview(opts?: QueryOpts & { refetchInterval?: number | false }) {
  return useQuery({
    queryKey: [...qboKey, "overview"],
    queryFn: () => api<QuickBooksOverview | null>("/intuit/quickbooks/overview"),
    ...opts,
  });
}

export type QuickBooksStartDatePreview = {
  requestedStartDateKey: string;
  effectiveStartDateKey: string;
  bookCloseDateKey: string | null;
  stripe: QuickBooksMoney;
  desk: QuickBooksMoney;
  /** Per year: count/totalCents are card and ACH, deskCount/deskCents are front-desk. */
  byYear: Array<QuickBooksMoney & { year: string; deskCount: number; deskCents: number }>;
  alreadyPostedBefore: QuickBooksMoney;
};

export function useQuickBooksStartDatePreview(startDate: string | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: [...qboKey, "preview", startDate],
    queryFn: () =>
      api<QuickBooksStartDatePreview>(`/intuit/quickbooks/preview?startDate=${encodeURIComponent(startDate ?? "")}`),
    enabled: !!startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && (opts?.enabled ?? true),
  });
}

export function useRemoveQuickBooksReceipts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { beforeDateKey: string } | { all: true }) =>
      api<{ queued: number }>("/intuit/quickbooks/remove", { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

/** Stop queued removals that cannot run; those receipts stay in QuickBooks. */
export function useCancelQuickBooksRemovals() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ cancelled: number; needsAttention?: number }>("/intuit/quickbooks/remove/cancel", { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

/** The owner settled a needs-attention invoice in QuickBooks by hand. */
export function useMarkQuickBooksHandled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (invoiceId: number) =>
      api<{ searching: boolean }>(`/intuit/quickbooks/invoices/${invoiceId}/handled`, { method: "POST" }),
    onSettled: (_data, _err, invoiceId) => {
      void qc.invalidateQueries({ queryKey: qboKey });
      void qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

export function useRetryBlockedQuickBooks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string) =>
      api<{ requeued: number }>("/intuit/quickbooks/retry-blocked", { method: "POST", body: reason ? { reason } : {} }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qboKey });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

export function useSyncInvoiceToQuickBooks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (invoiceId: number) =>
      api<{ queued?: boolean; qboSalesReceiptId: string | null; message?: string | null }>(
        `/intuit/quickbooks/invoices/${invoiceId}/sync`,
        { method: "POST" }
      ),
    onSettled: (_data, _err, invoiceId) => {
      void qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: qboKey });
    },
  });
}

// ---------------------------------------------------------------- per-aircraft subscription
/** The org's per-aircraft platform subscription status (`GET /subscription`). */
export function useSubscription(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["subscription"],
    queryFn: () => api<SubscriptionStatus>("/subscription"),
    ...opts,
  });
}

/** Start Stripe Checkout for the per-aircraft subscription → returns `{ url }`. */
/** Open Stripe's billing portal, where a card is added or replaced.
 *
 *  The endpoint existed for months and nothing called it, which is why a school whose
 *  payment failed had no way to fix it from the console. */
export function useBillingPortal() {
  return useMutation({
    mutationFn: (body: { returnUrl?: string } = {}) =>
      api<{ url: string }>("/subscription/portal", { method: "POST", body }),
  });
}

export function useSubscriptionCheckout() {
  return useMutation({
    mutationFn: (body: { successUrl?: string; cancelUrl?: string } = {}) =>
      api<{ url: string }>("/subscription/checkout", { method: "POST", body }),
  });
}

// ---------------------------------------------------------------- billing terms (internal)
//
// The developer-only view of what a school pays us. Everything here is behind
// `isDeveloper()` server-side; the console gates the route as well, but only for
// tidiness. See server services/billing-terms.ts.

export type BillingTerms = {
  id: number;
  model: string;
  unitPriceCents: number | null;
  freeUnits: number;
  discountPercent: number;
  discountEndsAt: string | null;
  feeRateBasis: number | null;
  freeUntil: string | null;
  freeUntilReason: string | null;
  cardRequired?: boolean;
  notes: string | null;
  updatedAt: string;
  FK_organizationId: number;
};

export type PricedTerms = {
  model: string;
  state: string;
  blocked: boolean;
  unitCount: number;
  billableUnits: number;
  freeUnits: number;
  discountPercent: number;
  unitPriceCents: number;
  monthlyCents: number;
  freeUntil: string | null;
  freeUntilReason: string | null;
  daysLeft: number;
  feeRateBasis: number;
  unitLabel: string;
};

export type BillingTermsChange = {
  id: number;
  createdAt: string;
  changedBy: string;
  reason: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
};

export type BillingTermsRow = BillingTerms & {
  organization: { id: number; name: string; code: string; isDemo: boolean };
};

/** Every school not on plain standard pricing, plus what we are giving away. */
export function useBillingTermsOverview(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["developer", "billing-terms"],
    queryFn: () =>
      api<{ rows: BillingTermsRow[]; comped: { orgs: number; units: number; cents: number } }>(
        "/developer/billing-terms"
      ),
    ...opts,
  });
}

/** One school: its terms, what they currently price to, and the change history. */
export function useOrgBillingTerms(orgId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["developer", "billing-terms", orgId],
    queryFn: () =>
      api<{
        orgId: number;
        organization: { id: number; name: string; code: string; createdAt: string; isDemo: boolean; plan: string };
        terms: BillingTerms | null;
        priced: PricedTerms;
        changes: BillingTermsChange[];
      }>(`/developer/billing-terms/${orgId}`),
    enabled: orgId != null,
    ...opts,
  });
}

export type OrgDirectoryRow = {
  id: number;
  name: string;
  code: string;
  createdAt: string;
  isDemo: boolean;
  plan: string;
  memberCount: number;
  aircraftCount: number;
  lastActiveAt: string | null;
  priced: PricedTerms;
};

export type OrgMemberRow = {
  orgUserId: number;
  userId: number;
  name: string;
  email: string;
  emailVerifiedAt: string | null;
  lastActiveAt: string | null;
  archivedAt: string | null;
  roles: string[];
};

/**
 * The organization directory, paged and searched ON THE SERVER.
 *
 * `q` is part of the query key rather than a client-side filter for the reason
 * lib/paging.ts spells out: narrowing the twenty-five rows this page happens to be
 * holding and labelling it "the schools matching Chicago" is wrong in a way nobody
 * looking at the screen can detect.
 */
export function useDeveloperOrganizations(
  params: { q?: string; kind?: string; model?: string; blockedOnly?: boolean; limit: number; offset: number },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["developer", "organizations", params],
    queryFn: () =>
      api<{ rows: OrgDirectoryRow[]; total: number; hasMore: boolean }>(
        `/developer/organizations/search?${new URLSearchParams({
          ...(params.q ? { q: params.q } : {}),
          ...(params.kind && params.kind !== "all" ? { kind: params.kind } : {}),
          ...(params.model && params.model !== "all" ? { model: params.model } : {}),
          ...(params.blockedOnly ? { blockedOnly: "true" } : {}),
          limit: String(params.limit),
          offset: String(params.offset),
        }).toString()}`
      ),
    ...opts,
  });
}

/** One school's people, for the organization detail page. */
export function useDeveloperOrgMembers(
  orgId: number | null,
  params: { q?: string; limit: number; offset: number },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["developer", "organizations", orgId, "members", params],
    queryFn: () =>
      api<{ rows: OrgMemberRow[]; total: number; hasMore: boolean }>(
        `/developer/organizations/${orgId}/members?${new URLSearchParams({
          ...(params.q ? { q: params.q } : {}),
          limit: String(params.limit),
          offset: String(params.offset),
        }).toString()}`
      ),
    enabled: orgId != null,
    ...opts,
  });
}

/** Change a school's terms. `reason` is required by the server, not just by the form. */
export function useSetBillingTerms(orgId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<BillingTerms>(`/developer/billing-terms/${orgId}`, { method: "PATCH", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["developer", "billing-terms"] });
      // The signed-in developer may be looking at this very school's plan page.
      void qc.invalidateQueries({ queryKey: ["subscription"] });
    },
  });
}

// ---------------------------------------------------------------- member self-pay (Stripe)

/**
 * Everything the Payment Element needs to charge one invoice (`GET /stripe/invoice/:id`):
 * a PaymentIntent client secret + the connected account it lives on. Errors (org not billing-
 * enabled, already paid, no Stripe intent) surface as ApiError for the caller to show.
 * Not cached, a fresh client secret per open, and never retried (a 4xx here is terminal).
 */
export function useInvoicePaymentIntent(invoiceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["stripe", "invoice", invoiceId],
    queryFn: () => api<InvoicePaymentIntent>(`/stripe/invoice/${invoiceId}`),
    enabled: (opts?.enabled ?? true) && invoiceId != null,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    // Don't refetch while the member is entering their card, that would swap the client
    // secret and remount the Payment Element out from under them.
    refetchOnWindowFocus: false,
  });
}

/** The caller's saved cards on this org's connected account (`GET /stripe/paymentMethods`). */
export function usePaymentMethods(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["stripe", "paymentMethods"],
    queryFn: () => api<PaymentMethod[]>("/stripe/paymentMethods"),
    retry: false,
    ...opts,
  });
}

/**
 * The member's own billing settings, autopay + Stripe customer (`GET /orgUsers/billing`).
 * 404s when the org isn't billing-enabled yet; don't retry that.
 */
export function useMyBillingSettings(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUsers", "billing"],
    queryFn: () => api<OrgUserBillingSettings>("/orgUsers/billing"),
    retry: false,
    ...opts,
  });
}

/** Member account ledger + balance (`GET /orgUsers/:id/ledger`). Self or admin. */
export function useMemberLedger(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUsers", orgUserId, "ledger"],
    queryFn: () => api<MemberLedger>(`/orgUsers/${orgUserId}/ledger`),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
    ...opts,
  });
}

export type LedgerListFilter = {
  q?: string;
  type?: string | string[];
  startDate?: string;
  endDate?: string;
};

/** One page of a member's ledger entries, for the /me Billing table. */
export function useMemberLedgerPage(
  orgUserId: number | null,
  filter: LedgerListFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["orgUsers", orgUserId, "ledger", { ...(filter ?? {}), ...paging.query }],
    queryFn: async (): Promise<
      Paged<LedgerEntry> & { balanceCents: number; ledgerEnabled: boolean }
    > => {
      const body = await apiRaw<{
        data?: MemberLedger;
        pagination?: PaginationMeta;
      }>(`/orgUsers/${orgUserId}/ledger`, {
        query: { ...(filter ?? {}), ...paging.query },
      });
      const data = body.data;
      const pagination = body.pagination;
      const rows = data?.entries ?? [];
      return {
        rows,
        total: pagination?.total ?? rows.length,
        hasMore: pagination?.hasMore ?? false,
        balanceCents: data?.balanceCents ?? 0,
        ledgerEnabled: data?.ledgerEnabled === true,
      };
    },
    enabled: (opts?.enabled ?? true) && orgUserId != null,
    placeholderData: (prev) => prev,
    ...opts,
  });
}

/** Inclusive period statement (`GET /orgUsers/:id/ledger/statement`). */
export function useMemberLedgerStatement(
  orgUserId: number | null,
  range: { start: string; end: string } | null,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["orgUsers", orgUserId, "ledger", "statement", range?.start, range?.end],
    queryFn: () =>
      api<LedgerStatement>(`/orgUsers/${orgUserId}/ledger/statement`, {
        query: { start: range!.start, end: range!.end },
      }),
    enabled: (opts?.enabled ?? true) && orgUserId != null && range != null,
    ...opts,
  });
}

export function useEmailLedgerStatement(orgUserId: number | null) {
  return useMutation({
    mutationFn: (body: { start: string; end: string; periodLabel?: string }) =>
      api<{ sent: boolean; to: string }>(`/orgUsers/${orgUserId}/ledger/statement/email`, {
        method: "POST",
        body,
      }),
  });
}

/** Refundable top-ups for the desk Refund UI. */
export function useLedgerRefundable(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUsers", orgUserId, "ledger", "refundable"],
    queryFn: () => api<LedgerRefundable>(`/orgUsers/${orgUserId}/ledger/refundable`),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
    ...opts,
  });
}

/**
 * Start a card top-up PaymentIntent (`POST /orgUsers/:id/ledger/topups`). Exactly one of
 * `amountCents` (a custom amount) or `blockId` (a prepaid block, the server prices it).
 */
export type LedgerTopUpBody = (
  | { amountCents: number; blockId?: never }
  | {
      blockId: number;
      amountCents?: never;
      /** The terms the member saw. The server refuses (409) if the block changed since. */
      expectedPriceCents?: number;
      expectedCreditCents?: number;
    }
) & { paymentMethodId?: string; idempotencyKey?: string };

export function useCreateLedgerTopUp(orgUserId: number | null) {
  return useMutation({
    mutationFn: (body: LedgerTopUpBody) =>
      api<LedgerTopUpIntent>(`/orgUsers/${orgUserId}/ledger/topups`, { method: "POST", body }),
  });
}

/** Credit a Stripe.js-confirmed top-up without waiting on the webhook. */
export function useConfirmLedgerTopUp(orgUserId: number | null) {
  return useMutation({
    mutationFn: (body: { paymentIntentId: string }) =>
      api<LedgerTopUpConfirm>(`/orgUsers/${orgUserId}/ledger/topups/confirm`, {
        method: "POST",
        body,
      }),
  });
}

/** Home balance, member ledger pages, and school-wide accounts roster. */
export function invalidateLedgerMoney(
  qc: ReturnType<typeof useQueryClient>,
  balanceCents?: number
) {
  if (typeof balanceCents === "number") {
    qc.setQueryData<OrgUserBillingSettings>(["orgUsers", "billing"], (old) =>
      old ? { ...old, balanceCents } : old
    );
    qc.setQueriesData<{ balanceCents?: number }>(
      {
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === "orgUsers" &&
          q.queryKey[2] === "ledger" &&
          typeof q.queryKey[3] !== "string",
      },
      (old) => (old && typeof old === "object" ? { ...old, balanceCents } : old)
    );
  }
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["orgUsers"] }),
    qc.invalidateQueries({ queryKey: ["ledger"] }),
    qc.invalidateQueries({ queryKey: ["stripe", "paymentMethods"] }),
  ]);
}

//---------------------------------------------------------------------------------
// Prepaid blocks (block time with a bonus): pay 1,700, get 1,800 of account credit.
//
// The catalog lives under ["ledger", "blocks"] so `invalidateLedgerMoney` (which
// invalidates ["ledger"]) refreshes purchase counts after any sale. One member's
// purchases live under ["orgUsers", id, "ledger", "blocks"]; the string at index 3 keeps
// them out of the balance patch in `invalidateLedgerMoney`.
//---------------------------------------------------------------------------------

const LEDGER_BLOCKS_KEY = ["ledger", "blocks"] as const;

/**
 * The block catalog (`GET /organizations/ledger/blocks`). Any member; members get active
 * blocks only. `includeArchived` is honoured for owners and admins.
 */
export function useLedgerBlocks(
  { includeArchived = false }: { includeArchived?: boolean } = {},
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: [...LEDGER_BLOCKS_KEY, { includeArchived }],
    queryFn: () =>
      api<LedgerBlock[]>("/organizations/ledger/blocks", {
        query: includeArchived ? { includeArchived: "true" } : undefined,
      }),
    ...opts,
  });
}

/** Owner/admin: add a block. */
export function useCreateLedgerBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LedgerBlockInput) =>
      api<LedgerBlock>("/organizations/ledger/blocks", { method: "POST", body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: LEDGER_BLOCKS_KEY }),
  });
}

/**
 * Owner/admin: change a block (`PATCH`). Optimistic, so the Active switch moves on the
 * click; rolled back when the server refuses. Restoring an archived block is `{ active: true }`.
 */
export function useUpdateLedgerBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<LedgerBlockInput> & { id: number }) =>
      api<LedgerBlock>(`/organizations/ledger/blocks/${id}`, { method: "PATCH", body }),
    onMutate: async ({ id, ...patch }) => {
      await qc.cancelQueries({ queryKey: LEDGER_BLOCKS_KEY });
      const previous = qc.getQueriesData<LedgerBlock[]>({ queryKey: LEDGER_BLOCKS_KEY });
      qc.setQueriesData<LedgerBlock[]>({ queryKey: LEDGER_BLOCKS_KEY }, (old) =>
        old?.map((b) =>
          b.id === id
            ? {
                ...b,
                ...patch,
                // Turning a block back on brings it out of the archive.
                archivedAt: patch.active === true ? null : b.archivedAt,
              }
            : b
        )
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      ctx?.previous.forEach(([key, data]) => qc.setQueryData(key, data));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: LEDGER_BLOCKS_KEY }),
  });
}

/** Owner/admin: archive a block (`DELETE`; the server never deletes, past purchases keep it). */
export function useArchiveLedgerBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api<LedgerBlock>(`/organizations/ledger/blocks/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: LEDGER_BLOCKS_KEY }),
  });
}

/** One member's block purchases and unspent bonus (`GET /orgUsers/:id/ledger/blocks`). */
export function useMemberBlocks(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUsers", orgUserId, "ledger", "blocks"],
    queryFn: () => api<MemberLedgerBlocks>(`/orgUsers/${orgUserId}/ledger/blocks`),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
    ...opts,
  });
}

/** Owner/admin: sell a block at the desk (`POST /orgUsers/:id/ledger/blocks`). */
export function useSellBlock(orgUserId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      blockId: number;
      method: Exclude<LedgerBlockPaymentMethod, "card">;
      memo?: string;
      /** The terms the desk saw. The server refuses (409) if the block changed since. */
      expectedPriceCents?: number;
      expectedCreditCents?: number;
    }) =>
      api<{ balanceCents: number; purchase: LedgerBlockPurchase }>(
        `/orgUsers/${orgUserId}/ledger/blocks`,
        { method: "POST", body }
      ),
    onSuccess: (data) => {
      // The balance, the member's ledger and refundable figures, the accounts roster and the
      // catalog's purchase counts all moved.
      void invalidateLedgerMoney(qc, data?.balanceCents);
    },
  });
}

/** Admin cash/check/other credit or adjustment. */
export function usePostLedgerEntry(orgUserId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      amountCents: number;
      type: "cash" | "check" | "other" | "adjustment";
      memo: string;
    }) =>
      api<{ balanceCents: number; entry: LedgerEntry }>(`/orgUsers/${orgUserId}/ledger/entries`, {
        method: "POST",
        body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "ledger"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", "billing"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "billing"] });
    },
  });
}

/** Desk refund (Stripe or check/cash). */
export function usePostLedgerRefund(orgUserId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      amountCents: number;
      method: "stripe" | "check_cash";
      memo: string;
      topupEntryId?: number;
      idempotencyKey?: string;
    }) =>
      api<{ balanceCents: number; entry: LedgerEntry }>(`/orgUsers/${orgUserId}/ledger/refunds`, {
        method: "POST",
        body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "ledger"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", "billing"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "billing"] });
    },
  });
}

/** Reassign a flight_charge to another member (admin). */
export function useReassignLedgerFlightCharge(orgUserId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { entryId: number; toOrgUserId: number; memo?: string }) =>
      api<{
        reversal: LedgerEntry;
        entry: LedgerEntry;
        fromBalanceCents: number;
        toBalanceCents: number;
      }>(`/orgUsers/${orgUserId}/ledger/entries/${body.entryId}/reassign`, {
        method: "POST",
        body: { toOrgUserId: body.toOrgUserId, memo: body.memo },
      }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "ledger"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", vars.toOrgUserId, "ledger"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", "billing"] });
      void qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

/**
 * Reverse a flight charge, which is what unlocks the flight behind it (admin).
 *
 * THE LEDGER'S COUNTERPART TO VOIDING AN INVOICE. Correcting a recorded reading is refused
 * while live money stands against the booking, and at a ledger school the charge posts by
 * itself the moment the last pilot enters their PIN, so the booking locks on the same tap
 * that finishes it. The product told schools to "reverse the ledger charge on the member's
 * billing tab" and there was no such action anywhere, which meant the whole reopen feature
 * did nothing for them: the only move left was still to abandon the booking and re-create
 * it carrying the real hours, the exact bug it was built to fix.
 *
 * Invalidates `reservations` as well as the ledger, because a booking that was locked is
 * now correctable and its buttons have to come back without a reload.
 */
export function useReverseLedgerFlightCharge(orgUserId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { entryId: number; memo?: string }) =>
      api<{ entry: LedgerEntry; balanceCents: number }>(
        `/orgUsers/${orgUserId}/ledger/entries/${body.entryId}/reverse`,
        { method: "POST", body: { memo: body.memo } }
      ),
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "ledger"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", "billing"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", orgUserId, "billing"] });
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      // A reversed block sale or a removed bonus also moves the accounts roster, the
      // refundable figure and the catalog's purchase counts.
      void invalidateLedgerMoney(qc, data?.balanceCents);
    },
  });
}

/** Start a card SetupIntent so the member can save a card (`POST /stripe/setupIntent`). */
/** One page of the caller's saved cards. */
export function usePaymentMethodsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<PaymentMethod>(["paymentMethods"], "/stripe/paymentMethods", paging, undefined, opts);
}

export function useCreateSetupIntent() {
  return useMutation({
    mutationFn: () => api<SetupIntentResponse>("/stripe/setupIntent", { method: "POST" }),
  });
}

export function useRemovePaymentMethod() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paymentMethodId: string) =>
      api<void>(`/stripe/paymentMethods/${paymentMethodId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stripe", "paymentMethods"] }),
  });
}

export function useSetDefaultPaymentMethod() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (defaultPaymentMethodId: string) =>
      api("/stripe/setDefaultPaymentMethod", { method: "POST", body: { defaultPaymentMethodId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stripe", "paymentMethods"] }),
  });
}

/** Toggle autopay (server requires a default payment method to enable it). */
export function useSetAutoPay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (autoPay: boolean) =>
      api("/stripe/setAutoPay", { method: "POST", body: { autoPay } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["stripe", "paymentMethods"] });
      void qc.invalidateQueries({ queryKey: ["orgUsers", "billing"] });
    },
  });
}

// ---------------------------------------------------------------- personal / self-service

/** The caller's (or any user's) reservations in a date range. */
export function useUserReservations(
  userId: number | null,
  startDate: string,
  endDate: string,
  filter?: ReservationListFilter,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["reservations", "user", userId, startDate, endDate, filter ?? {}],
    queryFn: () =>
      api<Reservation[]>(`/reservations/user/${userId}`, {
        query: { startDate, endDate, orderBy: "asc", includeCanceled: false, ...filter },
      }),
    enabled: (opts?.enabled ?? true) && userId != null,
  });
}

/** Invoices for one member (self, or admin viewing another). */
export function useMemberInvoices(
  orgUserId: number | null,
  filter?: InvoiceListFilter,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["invoices", "member", orgUserId, filter ?? {}],
    queryFn: () => api<Invoice[]>(`/invoices/orgUsers/${orgUserId}`, { query: filter }),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

/** One page of a member's invoices, for the My invoices table. */
export function useMemberInvoicesPage(
  orgUserId: number | null,
  filter: InvoiceListFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<Invoice>(
    ["invoices", "member", orgUserId],
    `/invoices/orgUsers/${orgUserId}`,
    paging,
    filter,
    { enabled: (opts?.enabled ?? true) && orgUserId != null }
  );
}

/** One member's invoice totals. `GET /invoices/orgUsers/:id/summary`. */
export function useMemberInvoiceSummary(
  orgUserId: number | null,
  filter?: { startDate?: string; endDate?: string; q?: string },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["invoices", "member", orgUserId, "summary", filter ?? {}],
    queryFn: () =>
      api<{ revenue: number; paidCount: number; outstanding: number; outstandingCount: number }>(
        `/invoices/orgUsers/${orgUserId}/summary`,
        { query: filter }
      ),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

/** One page of the caller's currencies, for the My currencies table. */
export function useMyCurrenciesPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<Currency>(["currencies", "me"], "/currencies", paging, undefined, opts);
}

/** The caller's currencies (medicals, flight reviews, checkouts…). */
export function useMyCurrencies(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["currencies", "me"],
    queryFn: () => api<Currency[]>("/currencies"),
    ...opts,
  });
}

/**
 * Active (non-archived) currency records for one member across every org currency
 * type. There is no "list by orgUser" endpoint, the desk surface fans out
 * `GET /currencies/types/:id/currencies?orgUserId=` per type (admin/dispatcher only).
 */
export function useMemberCurrencies(orgUserId: number | null, opts?: QueryOpts) {
  const typesQ = useCurrencyTypes({
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
  const types = typesQ.data ?? [];

  const perType = useQueries({
    queries: types.map((t) => ({
      queryKey: ["currencies", "byType", t.id, orgUserId] as const,
      queryFn: () =>
        api<Currency[]>(`/currencies/types/${t.id}/currencies`, {
          query: { orgUserId: orgUserId! },
        }),
      enabled: (opts?.enabled ?? true) && orgUserId != null && typesQ.isSuccess,
    })),
  });

  const isPending = typesQ.isPending || perType.some((q) => q.isPending);
  const isError = typesQ.isError || perType.some((q) => q.isError);
  // Flatten once results settle, ids are unique across types.
  const settled = perType.map((q) => q.dataUpdatedAt).join(",");
  const data = useMemo(() => {
    if (!typesQ.isSuccess) return undefined;
    const out: Currency[] = [];
    for (const q of perType) {
      if (!q.data) continue;
      for (const c of q.data) {
        if (c.archivedAt == null) out.push(c);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on settled timestamps
  }, [typesQ.isSuccess, settled]);

  return { data, isPending, isError, typesQ, perType };
}

/** Sign off / renew a currency (`POST /currencies/:id` with `{ startedAt }`). */
export function useRenewCurrency() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      currencyId,
      startedAt,
    }: {
      currencyId: number;
      startedAt: string;
    }) =>
      api<Currency>(`/currencies/${currencyId}`, {
        method: "POST",
        body: { startedAt },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["currencies"] });
      void qc.invalidateQueries({ queryKey: ["currencyTypes", "detail"] });
    },
  });
}

/** Resources the caller (or a user) is approved to fly. */
export function useApprovedResources(userId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["approvedResources", userId],
    queryFn: () => api<Resource[]>(`/users/${userId}/approvedResources`),
    enabled: (opts?.enabled ?? true) && userId != null,
  });
}

/**
 * Who is checked out on one aircraft.
 *
 * One request. This used to invert the relation client-side, fetch every
 * renter, then ask each of them what they were approved for: which cost a
 * request per member and so had to stop at the first 60 and tell the school its
 * list might be incomplete. `GET /resources/:id/approvedUsers` reads the
 * relation in this direction, so the answer is now whole at any roster size.
 *
 * Students and renters, the roles the approval gate holds to the list.
 * Instructors, admins and dispatchers can already book any tail, so they are
 * omitted even if somebody recorded a checkout against them.
 */
export function useResourceApprovedPilots(resourceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resourceApprovedUsers", resourceId],
    queryFn: () =>
      api<OrganizationUser[]>(`/resources/${resourceId}/approvedUsers`, {
        query: { student: true, renter: true },
      }),
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

/**
 * How many students and renters the org has, without pulling the roster.
 *
 * Used to tell "nobody is approved on this tail" apart from "this school has
 * nobody the gate applies to yet", two empty lists that need different advice.
 * Asks for a single row and reads the total off the pagination envelope.
 */
export function useCheckoutRosterCount(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["members", "checkoutRosterCount"],
    queryFn: async () => {
      const { pagination } = await apiList<OrganizationUser>("/orgUsers", {
        query: { student: true, renter: true, limit: 1 },
      });
      return pagination.total;
    },
    ...opts,
  });
}

/**
 * Who this user is paired with for instruction, their assigned students (if
 * they instruct) and their assigned instructors (if they're a student).
 *
 * `GET /instructors/` and `GET /students/` are both still 501 Not Implemented,
 * but `GET /users/:id` nests the assignments under the role rows, scoped
 * server-side to self-or-admin. That's the only way to read them today.
 */
export function useUserInstructionPartners(userId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["instructionPartners", userId],
    queryFn: async () => {
      const user = await api<User & { orgUsers?: OrganizationUser[] }>(`/users/${userId}`);
      const membership = user.orgUsers?.[0];
      return {
        membership: membership ?? null,
        instructorRoleId: membership?.instructorRole?.id ?? null,
        studentRoleId: membership?.studentRole?.id ?? null,
        students: membership?.instructorRole?.students ?? [],
        instructors: membership?.studentRole?.instructors ?? [],
      };
    },
    enabled: (opts?.enabled ?? true) && userId != null,
  });
}

/** @deprecated Prefer useUserInstructionPartners, same query key `/me` already uses. */
export function useMyInstructionPartners(userId: number | null, opts?: QueryOpts) {
  return useUserInstructionPartners(userId, opts);
}

/** Admin assign pair, ids are Student / Instructor role PKs. */
export function useAssignInstructionPair() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { studentId: number; instructorId: number }) =>
      api(`/students/assign`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionPartners"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/** Admin unassign pair. */
export function useUnassignInstructionPair() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { studentId: number; instructorId: number }) =>
      api(`/students/unassign`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionPartners"] });
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/** Student removes themselves from an instructor. */
export function useUnassignSelfAsStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { studentId: number; instructorId: number }) =>
      api(`/students/unassignStudentFromInstructor`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionPartners"] });
    },
  });
}

/** Instructor removes themselves from a student. */
export function useUnassignSelfAsInstructor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { studentId: number; instructorId: number }) =>
      api(`/instructors/unassignInstructorFromStudent`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionPartners"] });
    },
  });
}

/** Instructor requests a student (admin must accept). */
export function useRequestStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { studentId: number }) =>
      api(`/students/requests`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionRequests"] });
      // The People panel reads the paged copies under a different key.
      void qc.invalidateQueries({ queryKey: ["pairRequests"] });
    },
  });
}

/** Student requests an instructor (admin must accept). */
export function useRequestInstructor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { instructorId: number }) =>
      api(`/instructors/requests`, { method: "POST", body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionRequests"] });
      // The People panel reads the paged copies under a different key.
      void qc.invalidateQueries({ queryKey: ["pairRequests"] });
    },
  });
}

export function useStudentPairRequests(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["instructionRequests", "students"],
    queryFn: () => api<InstructionPairRequest[]>("/students/requests"),
    ...opts,
  });
}

export function useInstructorPairRequests(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["instructionRequests", "instructors"],
    queryFn: () => api<InstructionPairRequest[]>("/instructors/requests"),
    ...opts,
  });
}

/** One page of pending student-pair requests, for the People panel. */
export function useStudentPairRequestsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<InstructionPairRequest>(["pairRequests", "students"], "/students/requests", paging, undefined, opts);
}

/** One page of pending instructor-pair requests, for the People panel. */
export function useInstructorPairRequestsPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<InstructionPairRequest>(["pairRequests", "instructors"], "/instructors/requests", paging, undefined, opts);
}

export function useRespondStudentPairRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: number; action: "accept" | "decline" }) =>
      api(`/students/requests/${id}/${action}`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionRequests"] });
      // The People panel reads the paged copies under a different key.
      void qc.invalidateQueries({ queryKey: ["pairRequests"] });
      void qc.invalidateQueries({ queryKey: ["instructionPartners"] });
    },
  });
}

export function useRespondInstructorPairRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: number; action: "accept" | "decline" }) =>
      api(`/instructors/requests/${id}/${action}`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instructionRequests"] });
      // The People panel reads the paged copies under a different key.
      void qc.invalidateQueries({ queryKey: ["pairRequests"] });
      void qc.invalidateQueries({ queryKey: ["instructionPartners"] });
    },
  });
}

/** The caller's recurring weekly availability. */
export function useMyAvailability(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["availability", "me"],
    queryFn: () => api<AvailabilityInput>("/users/availability"),
    ...opts,
  });
}

// ── Free-window availability (powers smart scheduling) ───────────────────────
// These endpoints return the INVERSE of existing reservations, free windows
// with booked time and school-wide buffers already subtracted server-side
// (matching the server's resourceIsAvailable / orgUserIsAvailable overlap
// checks at create time). They ignore date-range params and return
// ~[yesterday, +1yr], so callers slice to the selected day client-side.

/** A resource's free (conflict-free) windows. */
export function useResourceAvailability(
  resourceId: number | null,
  opts?: QueryOpts & {
    excludeReservationId?: number | null;
    locationId?: number | null;
    bookingOnBehalf?: boolean;
    reservationType?: ReservationType;
    applyBookingPolicy?: boolean;
  }
) {
  const applyBookingPolicy = opts?.applyBookingPolicy ?? true;
  const query = {
    applyBookingPolicy,
    ...(opts?.excludeReservationId
      ? { reservationId: opts.excludeReservationId }
      : {}),
    ...(opts?.locationId != null ? { locationId: opts.locationId } : {}),
    ...(opts?.bookingOnBehalf ? { bookingOnBehalf: true } : {}),
    ...(opts?.reservationType ? { reservationType: opts.reservationType } : {}),
  };
  return useQuery({
    queryKey: [
      "availability",
      "resource",
      resourceId,
      opts?.excludeReservationId ?? null,
      opts?.locationId ?? null,
      opts?.bookingOnBehalf ?? false,
      opts?.reservationType ?? null,
      applyBookingPolicy,
    ],
    queryFn: () =>
      api<AvailabilityWindow[]>(`/availability/resource/${resourceId}`, {
        query: Object.keys(query).length ? query : undefined,
      }),
    enabled: (opts?.enabled ?? true) && resourceId != null,
    staleTime: 30_000,
  });
}

/**
 * Free windows for each user (keyed by USER id, not org-user id), one query per
 * id via useQueries so the set can vary with the personnel selection. Returns a
 * stable array aligned to `userIds`.
 */
export function useUsersAvailability(
  userIds: number[],
  opts?: QueryOpts & {
    excludeReservationId?: number | null;
    locationId?: number | null;
    bookingOnBehalf?: boolean;
    reservationType?: ReservationType;
    applyBookingPolicy?: boolean;
  }
) {
  const enabled = opts?.enabled ?? true;
  const excludeReservationId = opts?.excludeReservationId ?? null;
  const locationId = opts?.locationId ?? null;
  const bookingOnBehalf = opts?.bookingOnBehalf ?? false;
  const reservationType = opts?.reservationType ?? null;
  const applyBookingPolicy = opts?.applyBookingPolicy ?? true;
  return useQueries({
    queries: userIds.map((id) => ({
      queryKey: [
        "availability",
        "user",
        id,
        excludeReservationId,
        locationId,
        bookingOnBehalf,
        reservationType,
        applyBookingPolicy,
      ],
      queryFn: () =>
        api<AvailabilityWindow[]>(`/availability/user/${id}`, {
          query: {
            applyBookingPolicy,
            ...(excludeReservationId ? { reservationId: excludeReservationId } : {}),
            ...(locationId != null ? { locationId } : {}),
            ...(bookingOnBehalf ? { bookingOnBehalf: true } : {}),
            ...(reservationType ? { reservationType } : {}),
          },
        }),
      enabled: enabled && id != null,
      staleTime: 30_000,
    })),
  });
}

/** The caller's notifications. */
export function useNotifications(filter?: NotificationListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["notifications", filter ?? {}],
    queryFn: () => api<AppNotification[]>("/notifications", { query: filter }),
    ...opts,
  });
}

/**
 * How many notifications are unread.
 *
 * Asks for a single row and reads `pagination.total`, rather than counting the
 * unread ones in the list on screen, that list is one page, so the count would
 * shrink as you paged forward. Cheap enough to be worth the extra request: the
 * response is one notification, and the number is a real count of the whole set.
 */
export function useUnreadNotificationCount(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["notifications", "unreadCount"],
    queryFn: async () => {
      const { pagination } = await apiList<AppNotification>("/notifications", {
        query: { status: "unread", limit: 1 },
      });
      return pagination.total;
    },
    ...opts,
  });
}

/** One page of notifications, for the Notifications table. */
export function useNotificationsPage(
  filter: NotificationListFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<AppNotification>(["notifications"], "/notifications", paging, filter, opts);
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/notifications/${id}`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useClearNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api("/notifications", { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/** Update the caller's own name. */
export function useUpdateProfile() {
  return useMutation({
    mutationFn: (input: { name: string }) => api("/users/", { method: "PATCH", body: input }),
  });
}

//---------------------------------------------------------------------------------
// Contact details and emergency contacts.
//
// One route family on the server keyed by user id, for your own record and somebody
// else's alike, so these hooks all take a `userId` and the caller passes its own for
// self-service. Who is actually allowed is decided server-side; a 403 here is a real
// answer, not a bug.
//
// Everything invalidates BOTH the contact keys and the member keys, because a member's
// phone rides along on `GET /orgUsers/{id}` for the profile header, editing a number
// and watching the header keep the old one is the bug this prevents.
//---------------------------------------------------------------------------------

/** A person's contact record. Absent (403) when the caller may not see it. */
export function useContactDetails(userId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["contactDetails", userId],
    queryFn: () => api<UserDetails | null>(`/users/${userId}/details`),
    enabled: (opts?.enabled ?? true) && userId != null,
    ...opts,
  });
}

export interface ContactDetailsInput {
  phone?: string | null;
  homePhone?: string | null;
  workPhone?: string | null;
  dateOfBirth?: string | null;
  preferredName?: string | null;
}

export function useUpdateContactDetails(userId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ContactDetailsInput) =>
      api<UserDetails>(`/users/${userId}/details`, { method: "PATCH", body: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contactDetails", userId] });
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

export function useEmergencyContacts(userId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["emergencyContacts", userId],
    queryFn: () => api<EmergencyContact[]>(`/users/${userId}/emergencyContacts`),
    enabled: (opts?.enabled ?? true) && userId != null,
    ...opts,
  });
}

export interface EmergencyContactInput {
  name?: string;
  relationship?: string | null;
  phone?: string;
  altPhone?: string | null;
  email?: string | null;
  notes?: string | null;
  isPrimary?: boolean;
}

export function useSaveEmergencyContact(userId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    // One hook for add and edit: the form is identical and the only difference is
    // whether an id came with it.
    mutationFn: ({ id, ...body }: EmergencyContactInput & { id?: number }) =>
      id == null
        ? api<EmergencyContact>(`/users/${userId}/emergencyContacts`, { method: "POST", body })
        : api<EmergencyContact>(`/users/${userId}/emergencyContacts/${id}`, {
            method: "PATCH",
            body,
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["emergencyContacts", userId] });
      qc.invalidateQueries({ queryKey: ["contactDetails", userId] });
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

export function useDeleteEmergencyContact(userId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api(`/users/${userId}/emergencyContacts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["emergencyContacts", userId] });
      qc.invalidateQueries({ queryKey: ["contactDetails", userId] });
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

/** Caller's 4-char confirmation PIN. The endpoint returns the PIN string (or null) directly. */
export function usePin(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["pin"],
    queryFn: () => api<string | null>("/users/pin"),
    ...opts,
  });
}

export function useSetPin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pin: string) => api("/users/pin", { method: "PATCH", body: { pin } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pin"] }),
  });
}

// ---------------------------------------------------------------- reports (admin)

export type ReportRange = { startDate: string; endDate: string };

/**
 * A single org report metric (`GET /reports/organization/:metric`). Date-ranged metrics
 * (flight time, reservations, payments, members) require a range and are gated on it; the
 * status metrics (`countUnresolvedSquawks`, `countGroundedResources`) take no range.
 */
export function useOrgReport<T>(
  metric: string,
  range?: ReportRange,
  opts?: QueryOpts & { rangeRequired?: boolean }
) {
  const rangeRequired = opts?.rangeRequired ?? true;
  return useQuery({
    queryKey: ["reports", "org", metric, range ?? {}],
    queryFn: () =>
      api<T>(`/reports/organization/${metric}`, {
        query: range ? { startDate: range.startDate, endDate: range.endDate } : undefined,
      }),
    enabled: (opts?.enabled ?? true) && (!rangeRequired || range != null),
  });
}

/**
 * One metric about ONE member. `GET /reports/orgUser/:orgUserId/:metric`.
 *
 * The server serves these to that member or to an admin, and nobody else. That
 * rule is the whole reason the person page can show a student their own hours
 * and money without an admin-only route: pass `enabled` from the caller's own
 * `isAdmin || isSelf`, and a dispatcher simply never asks.
 *
 * Metrics: countFlightTime, countInstructionTimeGiven, countInstructionTimeReceived,
 * countScheduledReservations, countCompletedReservations, countPendingAndProcessedPayments.
 * All are deci-hours or cents, divide at the edge, never in the middle.
 */
export function useOrgUserReport<T>(
  orgUserId: number | null,
  metric: string,
  range?: ReportRange,
  opts?: QueryOpts & { rangeRequired?: boolean }
) {
  const rangeRequired = opts?.rangeRequired ?? true;
  return useQuery({
    queryKey: ["reports", "orgUser", orgUserId, metric, range ?? {}],
    queryFn: () =>
      api<T>(`/reports/orgUser/${orgUserId}/${metric}`, {
        query: range ? { startDate: range.startDate, endDate: range.endDate } : undefined,
      }),
    enabled:
      (opts?.enabled ?? true) && orgUserId != null && (!rangeRequired || range != null),
  });
}

/**
 * One metric about ONE aircraft. `GET /reports/resource/:resourceId/:metric`.
 *
 * Two access tiers server-side, and they are not interchangeable: utilization,
 * bookings and squawk counts go to admin, dispatcher and technician, while
 * `countPendingAndProcessedPayments` stays admin-only. Gate the money tiles on
 * `isAdmin` at the call site, asking anyway is a 403, not an empty card.
 */
export function useResourceReport<T>(
  resourceId: number | null,
  metric: string,
  range?: ReportRange,
  opts?: QueryOpts & { rangeRequired?: boolean }
) {
  const rangeRequired = opts?.rangeRequired ?? true;
  return useQuery({
    queryKey: ["reports", "resource", resourceId, metric, range ?? {}],
    queryFn: () =>
      api<T>(`/reports/resource/${resourceId}/${metric}`, {
        query: range ? { startDate: range.startDate, endDate: range.endDate } : undefined,
      }),
    enabled:
      (opts?.enabled ?? true) && resourceId != null && (!rangeRequired || range != null),
  });
}

/**
 * One aircraft, by id (`GET /resources/:id`, any member).
 *
 * The detail page can't rely on finding its tail inside a list read: the fleet
 * list is paged and filtered, so a deep link to page 3 of the fleet would show a
 * "not found" for an aircraft that exists.
 */
export function useResource(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "one", id],
    queryFn: () => api<Resource>(`/resources/${id}`),
    enabled: (opts?.enabled ?? true) && id != null,
  });
}

export function useResourceFiles(resourceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resource-files", resourceId],
    queryFn: () => api<ResourceFile[]>(`/resources/${resourceId}/files`),
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

export function useCreateResourceFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      resourceId: number;
      category: string;
      visibility?: string;
      label?: string;
      expiresAt?: string | null;
      notes?: string | null;
      /** A customer's aircraft only: show it to the aircraft's owners. */
      ownerVisible?: boolean;
      files: File[];
    }) => {
      const res = await apiRaw<{ data: ResourceFile[]; signedUrlData?: PresignedPost[] }>(
        `/resources/${input.resourceId}/files`,
        {
          method: "POST",
          body: {
            category: input.category,
            visibility: input.visibility,
            label: input.label,
            expiresAt: input.expiresAt,
            notes: input.notes,
            ownerVisible: input.ownerVisible,
            fileNames: input.files.map((f) => f.name),
          },
        }
      );
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, input.files);
      return { data: res.data, uploadError };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resource-files"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
    },
  });
}

export function useUpdateResourceFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      resourceId: number;
      fileId: number;
      visibility?: string;
      label?: string;
      expiresAt?: string | null;
      notes?: string | null;
      category?: string;
      ownerVisible?: boolean;
    }) =>
      api<ResourceFile>(`/resources/${input.resourceId}/files/${input.fileId}`, {
        method: "PATCH",
        body: {
          visibility: input.visibility,
          label: input.label,
          expiresAt: input.expiresAt,
          notes: input.notes,
          category: input.category,
          ownerVisible: input.ownerVisible,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resource-files"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
    },
  });
}

export function useDeleteResourceFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { resourceId: number; fileId: number }) =>
      api(`/resources/${input.resourceId}/files/${input.fileId}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["resource-files"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
    },
  });
}

export interface AircraftExpenseListFilter {
  category?: AircraftExpenseCategory | "";
  costType?: AircraftExpenseCostType | "";
  startDate?: string;
  endDate?: string;
  q?: string;
}

export function useAircraftExpenses(
  resourceId: number | null,
  paging: PagingState,
  filter?: AircraftExpenseListFilter,
  opts?: QueryOpts
) {
  const cleanFilter: Record<string, unknown> = {};
  if (filter?.category) cleanFilter.category = filter.category;
  if (filter?.costType) cleanFilter.costType = filter.costType;
  if (filter?.startDate) cleanFilter.startDate = filter.startDate;
  if (filter?.endDate) cleanFilter.endDate = filter.endDate;
  if (filter?.q?.trim()) cleanFilter.q = filter.q.trim();

  return usePagedList<AircraftExpense>(
    ["aircraft-expenses", resourceId],
    `/resources/${resourceId}/expenses`,
    paging,
    cleanFilter,
    {
      ...opts,
      enabled: (opts?.enabled ?? true) && resourceId != null,
    }
  );
}

export function useAircraftExpenseSummary(
  resourceId: number | null,
  range?: { startDate?: string; endDate?: string },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["aircraft-expense-summary", resourceId, range?.startDate ?? null, range?.endDate ?? null],
    queryFn: () =>
      api<AircraftExpenseSummary>(`/resources/${resourceId}/expenses/summary`, {
        query: {
          startDate: range?.startDate,
          endDate: range?.endDate,
        },
      }),
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

export interface AircraftExpenseMutationInput {
  resourceId: number;
  category: AircraftExpenseCategory;
  costType?: AircraftExpenseCostType;
  amountCents: number;
  incurredAt: string;
  vendor?: string | null;
  description?: string | null;
  hobbsAtExpense?: number | null;
  tachAtExpense?: number | null;
  gallons?: number | null;
  splitMode?: AircraftExpenseSplitMode;
  files?: File[];
}

export function useCreateAircraftExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AircraftExpenseMutationInput) => {
      const files = input.files ?? [];
      const res = await apiRaw<{ data: AircraftExpense; uploadUrls?: PresignedPost[] }>(
        `/resources/${input.resourceId}/expenses`,
        {
          method: "POST",
          body: {
            category: input.category,
            costType: input.costType,
            amountCents: input.amountCents,
            incurredAt: input.incurredAt,
            vendor: input.vendor,
            description: input.description,
            hobbsAtExpense: input.hobbsAtExpense,
            tachAtExpense: input.tachAtExpense,
            gallons: input.gallons,
            splitMode: input.splitMode,
            ...(files.length ? { fileNames: files.map((f) => f.name) } : {}),
          },
        }
      );
      const uploadError = files.length
        ? await uploadSquawkAttachments(res.uploadUrls, files)
        : null;
      return { data: res.data, uploadError };
    },
    onSuccess: (_res, input) => {
      void qc.invalidateQueries({ queryKey: ["aircraft-expenses", input.resourceId] });
      void qc.invalidateQueries({ queryKey: ["aircraft-expense-summary", input.resourceId] });
    },
  });
}

export function useUpdateAircraftExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: Partial<Omit<AircraftExpenseMutationInput, "resourceId">> & {
        resourceId: number;
        expenseId: number;
      }
    ) => {
      const files = input.files ?? [];
      const res = await apiRaw<{ data: AircraftExpense; uploadUrls?: PresignedPost[] }>(
        `/resources/${input.resourceId}/expenses/${input.expenseId}`,
        {
          method: "PATCH",
          body: {
            category: input.category,
            costType: input.costType,
            amountCents: input.amountCents,
            incurredAt: input.incurredAt,
            vendor: input.vendor,
            description: input.description,
            hobbsAtExpense: input.hobbsAtExpense,
            tachAtExpense: input.tachAtExpense,
            gallons: input.gallons,
            splitMode: input.splitMode,
            ...(files.length ? { fileNames: files.map((f) => f.name) } : {}),
          },
        }
      );
      const uploadError = files.length
        ? await uploadSquawkAttachments(res.uploadUrls, files)
        : null;
      return { data: res.data, uploadError };
    },
    onSuccess: (_res, input) => {
      void qc.invalidateQueries({ queryKey: ["aircraft-expenses", input.resourceId] });
      void qc.invalidateQueries({ queryKey: ["aircraft-expense-summary", input.resourceId] });
    },
  });
}

export function useDeleteAircraftExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { resourceId: number; expenseId: number }) =>
      api(`/resources/${input.resourceId}/expenses/${input.expenseId}`, { method: "DELETE" }),
    onSuccess: (_res, input) => {
      void qc.invalidateQueries({ queryKey: ["aircraft-expenses", input.resourceId] });
      void qc.invalidateQueries({ queryKey: ["aircraft-expense-summary", input.resourceId] });
    },
  });
}

/**
 * One member's roster row, by org-user id (`GET /orgUsers/:id`, any member).
 *
 * Same reason as `useResource`: the person page is deep-linkable and the roster
 * it would otherwise be found in is paged and filtered, so resolving the person
 * out of a list read would 404 anyone who happens to be on page 2.
 */
/** One owner's aircraft at this school, primary first. See GET /orgUsers/:id/ownedAircraft. */
export interface OwnedAircraft {
  id: number;
  isPrimary: boolean;
  title: string | null;
  resource: {
    id: number;
    use: "fleet" | "shop";
    type: { plane: { tailNumber: string; make: string | null; model: string | null; year: number | null } | null } | null;
  };
}

/**
 * The aircraft this person owns. Shop-gated on the server (404 for anybody who may not see
 * the shop), so callers pass `enabled` only for a viewer who may.
 */
export function useOwnedAircraft(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "owners", "byMember", orgUserId],
    queryFn: () => apiList<OwnedAircraft>(`/orgUsers/${orgUserId}/ownedAircraft`).then((r) => r.data),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

export function useMember(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["members", "one", orgUserId],
    queryFn: () => api<OrganizationUser>(`/orgUsers/${orgUserId}`),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

// ---------------------------------------------------------------- documents

//---------------------------------------------------------------------------------
// API keys.
//
// Session-only by design: the server refuses these four routes to an API key,
// even one holding the admin role, so a leaked key can never issue itself
// replacements. That means this console is the only place they can be managed,
// which is why this tab exists.
//---------------------------------------------------------------------------------

/** Every key in the org (`GET /apiKeys`). Never includes secrets. */
export function useApiKeys(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["apiKeys"],
    queryFn: () => api<ApiKey[]>("/apiKeys"),
    ...opts,
  });
}

/**
 * Mint a key (admin only).
 *
 * The response is the ONLY time the secret exists outside the caller's hands.
 * the server keeps a hash, so the caller must show it immediately and must not
 * discard it on error paths.
 */
/** One page of API keys, for the Settings table. */
export function useApiKeysPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<ApiKey>(["apiKeys"], "/apiKeys", paging, undefined, opts);
}

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ApiKeyInput) =>
      api<ApiKeyWithSecret>("/apiKeys", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["apiKeys"] }),
  });
}

/** Revoke a key. Takes effect on the next request; the row stays, marked revoked. */
export function useRevokeApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/apiKeys/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["apiKeys"] }),
  });
}

/** Org-defined document categories (`GET /userDocuments/types`). */
export function useDocumentTypes(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["documentTypes"],
    queryFn: () => api<DocumentType[]>("/userDocuments/types"),
    ...opts,
  });
}

/**
 * Create a document type (admin only). The server rejects an expiring type with no
 * `warningPeriod` ("Missing warning period"), so the form requires one first.
 */
/** One page of document types, for the Settings table. */
export function useDocumentTypesPage(paging: PagingState, opts?: QueryOpts) {
  return usePagedList<DocumentType>(["documentTypes"], "/userDocuments/types", paging, undefined, opts);
}

export function useCreateDocumentType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DocumentTypeInput) =>
      api<DocumentType>("/userDocuments/types", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documentTypes"] }),
  });
}

/**
 * Edit a document type (admin only). Turning `expires` off also clears `expiresAt` on
 * every document already filed under the type, server-side.
 */
export function useUpdateDocumentType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: Partial<DocumentTypeInput> & { id: number }) =>
      api<DocumentType>(`/userDocuments/types/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documentTypes"] }),
  });
}

/** Soft-delete a document type (admin only): 204, no body. Filed documents survive. */
export function useDeleteDocumentType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api<void>(`/userDocuments/types/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documentTypes"] }),
  });
}

/** A member's documents (self, or admin viewing another). `GET /userDocuments/orgUsers/:id`. */
export function useMemberDocuments(
  orgUserId: number | null,
  filter?: DocumentListFilter,
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["documents", orgUserId, filter ?? {}],
    queryFn: () => api<UserDocument[]>(`/userDocuments/orgUsers/${orgUserId}`, { query: filter }),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

/**
 * Upload a document: create the record (`POST /userDocuments/`) to get the presigned target,
 * then PUT the file to S3. Replaces any current document of the same type by default.
 *
 * `orgUserId` files the document against another member instead of the caller, the server
 * requires the caller to be an org admin to do that, and 403s otherwise. Send it as a number:
 * the route compares it to the caller's own id with `!==`, so a numeric string would take the
 * on-behalf-of branch even when it names the caller.
 */
/** One page of a member's documents, for the Documents table. */
export function useMemberDocumentsPage(
  orgUserId: number | null,
  filter: DocumentListFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<UserDocument>(
    ["documents", orgUserId],
    `/userDocuments/orgUsers/${orgUserId}`,
    paging,
    filter,
    { enabled: (opts?.enabled ?? true) && orgUserId != null }
  );
}

export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      documentTypeId: number;
      file: File;
      expiresAt?: string;
      orgUserId?: number;
    }) => {
      const res = await api<{ document: UserDocument; signedUrlData: PresignedPost }>(
        "/userDocuments/",
        {
          method: "POST",
          body: {
            documentTypeId: input.documentTypeId,
            fileName: input.file.name,
            ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
            ...(input.orgUserId != null ? { orgUserId: input.orgUserId } : {}),
            archiveExistingDocumentsOfThisType: true,
          },
        }
      );
      await uploadToPresignedPost(res.signedUrlData, input.file);
      return res.document;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}

// ---------------------------------------------------------------- maintenance

export function useSquawks(filter?: SquawkListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["squawks", filter ?? {}],
    queryFn: () => api<Squawk[]>("/maintenance/squawks", { query: filter }),
    ...opts,
  });
}

/** One page of squawks, for the Maintenance table. */
export function useSquawksPage(filter: SquawkListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<Squawk>(["squawks"], "/maintenance/squawks", paging, filter, opts);
}

/**
 * One squawk, in full, for the record page a notification deep-links to.
 *
 * Carries more than the list rows do: `notes`, plus the `resolvedBy` / `verifiedBy` people
 * behind the two stamps. Keyed under `["squawks", id]` so every squawk mutation's existing
 * `["squawks"]` invalidation reaches it by prefix, and a page open on a squawk somebody
 * just verified refreshes without anyone remembering to add a key.
 */
export function useSquawk(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["squawks", id],
    queryFn: () => api<Squawk>(`/maintenance/squawks/${id}`),
    enabled: id != null,
    ...opts,
  });
}

/** S3 POST after a 201. Failure must not look like the squawk/note was refused. */
async function uploadSquawkAttachments(
  signed: PresignedPost[] | undefined,
  files: File[]
): Promise<string | null> {
  let lastError: string | null = null;
  for (let i = 0; i < files.length && i < (signed?.length ?? 0); i++) {
    try {
      await uploadToPresignedPost(signed![i], files[i]);
    } catch (e) {
      lastError = e instanceof Error ? e.message : "A file did not upload.";
    }
  }
  return lastError;
}

export function useCreateSquawk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title: string;
      description?: string;
      resourceId?: number;
      grounding?: boolean;
      files?: File[];
    }) => {
      const files = input.files ?? [];
      const res = await apiRaw<{ data: Squawk; signedUrlData?: PresignedPost[] }>(
        "/maintenance/squawks",
        {
          method: "POST",
          body: {
            title: input.title,
            description: input.description,
            resourceId: input.resourceId,
            grounding: input.grounding,
            ...(files.length ? { fileNames: files.map((f) => f.name) } : {}),
          },
        }
      );
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, files);
      return { data: res.data, uploadError };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["squawks"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
    },
  });
}

/**
 * Resolve or verify a squawk.
 *
 * `resolve` REQUIRES `completedAt`: when the work was actually finished, which
 * is not the same as when it's being signed off (the server stamps `resolvedAt`
 * itself). Omitting it fails with "Completed at is required." `notes` records
 * what was done and is optional. `verify` takes neither.
 */
export function useResolveSquawk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      completedAt,
      notes,
    }: {
      id: number;
      action: "resolve" | "verify";
      completedAt?: string;
      notes?: string;
    }) =>
      api(`/maintenance/squawks/${id}`, {
        method: "POST",
        body: {
          action,
          ...(completedAt ? { completedAt } : {}),
          ...(notes?.trim() ? { notes: notes.trim() } : {}),
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["squawks"] });
      // A resolved squawk changes the airworthiness hints on the booking forms.
      void qc.invalidateQueries({ queryKey: ["resources"] });
      // A work order item tied to this squawk reads "done" from it.
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
    },
  });
}

/**
 * Add a note to a squawk.
 *
 * Append-only, matching the server: there is no edit and no delete, and a mistake is
 * corrected by writing another note. Invalidating `["squawks"]` reaches the record page's
 * `["squawks", id]` by prefix, so the thread redraws with the server's own copy rather than
 * one this client assembled.
 */
export function useAddSquawkComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body, files }: { id: number; body: string; files?: File[] }) => {
      const attached = files ?? [];
      const res = await apiRaw<{ data: SquawkComment; signedUrlData?: PresignedPost[] }>(
        `/maintenance/squawks/${id}/comments`,
        {
          method: "POST",
          body: {
            body: body.trim(),
            ...(attached.length ? { fileNames: attached.map((f) => f.name) } : {}),
          },
        }
      );
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, attached);
      return { data: res.data, uploadError };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["squawks"] });
    },
  });
}

/** One page of maintenance reminders, for the Maintenance table. */
export function useMaintenanceRemindersPage(
  filter: ReminderListFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<MaintenanceReminder>(["reminders"], "/maintenance/reminders", paging, filter, opts);
}

export function useMaintenanceReminders(filter?: ReminderListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["reminders", filter ?? {}],
    queryFn: () => api<MaintenanceReminder[]>("/maintenance/reminders", { query: filter }),
    ...opts,
  });
}

/**
 * What is holding ONE aircraft down, fetched on demand rather than subscribed to.
 *
 * The aircraft record can hold the two queries open because it is looking at a single tail.
 * The fleet list cannot: it would mean two extra requests per grounded row, for an answer
 * nobody needs until they actually reach for "Return to service". Same query keys as the
 * hooks above, so whichever surface asks first warms the cache for the other.
 */
export async function fetchResourceHolds(qc: QueryClient, resourceId: number): Promise<string[]> {
  const squawkFilter: SquawkListFilter = { resourceId, resolved: false };
  const reminderFilter: ReminderListFilter = { resourceId, resolved: false };
  const [squawks, reminders] = await Promise.all([
    qc.fetchQuery({
      queryKey: ["squawks", squawkFilter],
      queryFn: () => api<Squawk[]>("/maintenance/squawks", { query: squawkFilter }),
    }),
    qc.fetchQuery({
      queryKey: ["reminders", reminderFilter],
      queryFn: () => api<MaintenanceReminder[]>("/maintenance/reminders", { query: reminderFilter }),
    }),
  ]);
  return outstandingHolds({ reminders, squawks });
}

/** The rules behind the reminders, one template spanning many aircraft. */
/**
 * The compliance log: every inspection this school has signed off.
 *
 * Paged server-side like every other collection. This one grows for the life of every
 * aircraft rather than settling at one row per rule, so a client that renders "everything it
 * was given" would be showing a truncated log confidently.
 *
 * There is deliberately NO create, update or delete hook here. A record is written by
 * signing a reminder off, and it is append-only: if a mutation hook existed, that would be
 * the bug.
 */
/**
 * Your own mechanic certificate, stated once so sign-off can prefill it.
 *
 * Self-scoped: the endpoint takes no id and writes only the caller's membership, so this
 * cannot be pointed at somebody else. An empty string clears one entered wrongly.
 */
export function useUpdateMechanicCertificate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { mechanicCertificateNumber: string; mechanicCertificateType: string }) =>
      api<{ mechanicCertificateNumber: string | null; mechanicCertificateType: string | null }>(
        "/users/mechanicCertificate",
        { method: "PATCH", body }
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["people"] });
    },
  });
}

export function useComplianceRecordsPage(
  filter: ComplianceListFilter | undefined,
  paging: PagingState,
  opts?: QueryOpts
) {
  return usePagedList<MaintenanceComplianceRecord>(
    ["compliance-records"],
    "/maintenance/compliance",
    paging,
    filter,
    opts
  );
}

/** One record, for a deep link from a report row. Keyed under the list prefix so list
 *  invalidation reaches it without anyone remembering to add a key. */
export function useComplianceRecord(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["compliance-records", id],
    queryFn: () => api<MaintenanceComplianceRecord>(`/maintenance/compliance/${id}`),
    enabled: id != null,
    ...opts,
  });
}

export function fetchComplianceExportBundle(params?: {
  resourceId?: number | number[];
  q?: string;
  startDate?: string;
  endDate?: string;
}): Promise<ComplianceExportBundle> {
  return apiRaw<ComplianceExportBundle>("/maintenance/compliance/export", {
    query: {
      format: "json",
      resourceId: params?.resourceId,
      q: params?.q?.trim() || undefined,
      startDate: params?.startDate,
      endDate: params?.endDate,
    },
  });
}

export function useMaintenanceReminderTemplates(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["reminder-templates"],
    queryFn: () => api<MaintenanceReminderTemplate[]>("/maintenance/reminders/templates"),
    ...opts,
  });
}

/** One template, including which aircraft it's on and where each of them stands. */
export function useMaintenanceReminderTemplate(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["reminder-templates", id],
    queryFn: () => api<MaintenanceReminderTemplate>(`/maintenance/reminders/templates/${id}`),
    enabled: id != null,
    ...opts,
  });
}

/**
 * The AVIATES inspections, ready to apply.
 *
 * Fetched rather than hard-coded so the regulation text and intervals match the mobile
 * app's exactly. Long `staleTime`: it's static reference data, not a record.
 */
export function useInspectionPresets(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["inspection-presets"],
    queryFn: () => api<InspectionPreset[]>("/maintenance/reminders/presets"),
    staleTime: 60 * 60 * 1000,
    ...opts,
  });
}

/**
 * Change which aircraft a template applies to, or rename it.
 *
 * `templateResources` is a PUT, not a PATCH, send the complete list of aircraft the
 * template should end up on. Omitting a tail DETACHES it and deletes its unresolved
 * reminder, so never send a partial list thinking it will merge.
 */
/** One aircraft's own reminder steps for an inspection (Murray spec 6); null follows the rule's. */
export function useUpdateReminderSteps() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reminderSteps }: { id: number; reminderSteps: ReminderSteps | null }) =>
      api<MaintenanceReminder>(`/maintenance/reminders/${id}`, { method: "PATCH", body: { reminderSteps } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder"] });
    },
  });
}

/**
 * Mark an inspection not applicable on its aircraft, or put it back (Murray spec 5). Marking can
 * return a grounded aircraft to service, and putting back an overdue one grounds it, so the
 * aircraft reads are refreshed as well as the inspection's.
 */
export function useSetInspectionNotApplicable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, notApplicable, reason }: { id: number; notApplicable: boolean; reason?: string | null }) =>
      api<MaintenanceReminder>(`/maintenance/reminders/${id}`, {
        method: "PATCH",
        body: { notApplicable, ...(notApplicable ? { notApplicableReason: reason?.trim() || null } : {}) },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder"] });
      void qc.invalidateQueries({ queryKey: ["resource"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
    },
  });
}

export function useUpdateMaintenanceReminderTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: number } & Partial<CreateReminderTemplateInput>) =>
      api<MaintenanceReminderTemplate>(`/maintenance/reminders/templates/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder-templates"] });
      void qc.invalidateQueries({ queryKey: ["resource"] });
    },
  });
}

export function useDeleteMaintenanceReminderTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/maintenance/reminders/templates/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder-templates"] });
      void qc.invalidateQueries({ queryKey: ["resource"] });
    },
  });
}

/**
 * Sign a reminder off as done.
 *
 * POST rather than PATCH, for historical reasons the server documents. `completedHours` is
 * DECI-hours and is what the NEXT interval counts from: send the meter reading the work
 * was actually done at, not today's, or the new interval starts short.
 */
/**
 * Sign a reminder off, and optionally write the permanent compliance record.
 *
 * The compliance half is optional TOGETHER: send `methodOfCompliance` and `mechanicName`
 * and the server writes a 14 CFR 91.417 entry that can never be edited or removed; send
 * neither and the reminder rolls forward exactly as it always has. An oil change should not
 * have to name a certificate holder.
 */
export function useMaintenanceReminder(id: number | null) {
  return useQuery({
    queryKey: ["reminder", id],
    queryFn: () => api<MaintenanceReminder>(`/maintenance/reminders/${id}`),
    enabled: id != null,
  });
}

/**
 * One tail's compliance records, newest first, for an inspection page's history. Up to the
 * server's page ceiling (250): a single aircraft's signed-off inspections, not the org's log.
 */
export function useAircraftComplianceRecords(resourceId: number | null, templateId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["compliance-records", "aircraft", resourceId, templateId],
    // One rule on one tail: up to 250 sign-offs, which no inspection will reach.
    queryFn: () =>
      api<MaintenanceComplianceRecord[]>("/maintenance/compliance", {
        query: { resourceId: resourceId!, templateId: templateId!, limit: 250 },
      }),
    enabled: (opts?.enabled ?? true) && resourceId != null && templateId != null,
  });
}

/** One record's audit trail (`GET /audit/:entityType/:id`). Admin-only for most types. */
export function useEntityAudit(entityType: string, entityId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["audit", entityType, entityId],
    queryFn: () => api<AuditEvent[]>(`/audit/${entityType}/${entityId}`),
    enabled: (opts?.enabled ?? true) && entityId != null,
  });
}

export function useAddReminderFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, files }: { id: number; files: File[] }) => {
      const res = await apiRaw<{ data: { fileUrls: string[] }; signedUrlData?: PresignedPost[] }>(
        `/maintenance/reminders/${id}/files`,
        { method: "POST", body: { fileNames: files.map((f) => f.name) } }
      );
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, files);
      return { ...res, uploadError };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder"] });
    },
  });
}

export function useRemoveReminderFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, fileName }: { id: number; fileName: string }) =>
      api(`/maintenance/reminders/${id}/files`, { method: "DELETE", body: { fileName } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder"] });
    },
  });
}

export function useResolveMaintenanceReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: {
      id: number;
      completedAt: string;
      completedHours?: number;
      notes?: string;
      methodOfCompliance?: string;
      mechanicName?: string;
      mechanicCertificateNumber?: string;
      mechanicCertificateType?: string;
      /** DECI-hours, both of them. */
      tachAtCompliance?: number;
      hobbsAtCompliance?: number;
      /** The meter log's question, answered: newer meters at the sign-off ground the aircraft. */
      confirmMaintenanceTrigger?: boolean;
    }) => {
      // Newer meters at the sign-off go on the aircraft's log too; the answer says so beside the data.
      const res = await apiRaw<{ data: MaintenanceReminder; aircraftTimes?: "updated" | "logged" | null }>(`/maintenance/reminders/${id}`, { method: "POST", body });
      return { ...res.data, aircraftTimes: res.aircraftTimes ?? null };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      // The inspection page reads one inspection under its own key.
      void qc.invalidateQueries({ queryKey: ["reminder"] });
      void qc.invalidateQueries({ queryKey: ["reminder-templates"] });
      void qc.invalidateQueries({ queryKey: ["resource"] });
      void qc.invalidateQueries({ queryKey: ["resources"] });
      //The sign-off is the only thing that writes a record, so this is the only place the
      //log can go stale.
      void qc.invalidateQueries({ queryKey: ["compliance-records"] });
      //A work order item tied to this inspection reads "done" from the sign-off.
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
    },
  });
}

// ── Google Calendar integration ─────────────────────────────────────────────
/** Whether the caller has connected Google Calendar. GET /integrations/googleCalendar
 *  returns { data: true } when connected and 404 when not. */
/**
 * Create a recurring maintenance reminder (a "template" server-side).
 *
 * `remindHours`/`remindHoursBefore` are DECI-hours (100 h is 1000) matching the
 * meter fields everywhere else. Attaching `templateResources` is what actually
 * materialises reminder rows against each aircraft; a template with no resources is
 * inert, so callers should always pass the tails it applies to.
 */
export function useCreateMaintenanceReminderTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReminderTemplateInput) =>
      api<MaintenanceReminderTemplate>("/maintenance/reminders/templates", { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder-templates"] });
      // The aircraft page embeds its own reminders, so a new template has to reach it too
      //, otherwise the inspection you just added doesn't show up on the tail you added it
      // to until a reload, which reads as the action having failed.
      void qc.invalidateQueries({ queryKey: ["resource"] });
    },
  });
}

export type GoogleCalendarStatus = {
  connected: boolean;
  /** Google's id for the calendar events are written to; "primary" is the default. */
  calendarId: string;
  calendarSummary: string | null;
  /** Google refused the connection; sync is paused until the member reconnects. */
  needsReconnect: boolean;
  /** "permission" (calendar access removed) or "expired" (sign-in revoked or expired). */
  needsReconnectReason: "permission" | "expired" | null;
};

export function useGoogleCalendarStatus(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["integration", "googleCalendar"],
    queryFn: async (): Promise<GoogleCalendarStatus> => {
      try {
        // apiRaw, not api: the calendar selection rides beside the `data` flag and
        // the unwrapping helper would throw it away.
        const body = await apiRaw<{
          calendarId?: string;
          calendarSummary?: string | null;
          needsReconnect?: boolean;
          needsReconnectReason?: "permission" | "expired" | null;
        }>("/integrations/googleCalendar");
        return {
          connected: true,
          calendarId: body?.calendarId || "primary",
          calendarSummary: body?.calendarSummary ?? null,
          needsReconnect: body?.needsReconnect === true,
          needsReconnectReason: body?.needsReconnectReason ?? null,
        };
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          return {
            connected: false,
            calendarId: "primary",
            calendarSummary: null,
            needsReconnect: false,
            needsReconnectReason: null,
          };
        }
        throw e;
      }
    },
    ...opts,
  });
}

export type GoogleCalendarOption = {
  id: string;
  summary: string;
  primary: boolean;
  backgroundColor: string | null;
};

/**
 * The member's writable Google calendars. Only fetched once connected, and a 403
 * means the connection predates the calendar-list scope, so the card asks for a
 * reconnect rather than showing an error.
 */
export function useGoogleCalendarList(enabled: boolean) {
  return useQuery({
    queryKey: ["integration", "googleCalendar", "calendars"],
    queryFn: () => api<GoogleCalendarOption[]>("/integrations/googleCalendar/calendars"),
    enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

export function useSelectGoogleCalendar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { calendarId: string; calendarSummary?: string | null }) =>
      api("/integrations/googleCalendar/calendar", { method: "PUT", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integration", "googleCalendar"] }),
  });
}

/** Connect Google Calendar with a server auth code from the web popup code flow. */
export function useConnectGoogleCalendar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (serverAuthCode: string) =>
      api("/integrations/googleCalendar", {
        method: "POST",
        body: { serverAuthCode, web: true },
      }),
    //Everything under "integration", the video call options included.
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integration"] }),
  });
}

export function useDisconnectGoogleCalendar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api("/integrations/googleCalendar", { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integration"] }),
  });
}

export type CalendarFeedUrls = {
  httpsUrl: string;
  webcalUrl: string;
  token: string;
};

export function useCalendarFeed(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["integration", "calendarFeed"],
    queryFn: async () => {
      try {
        return await api<CalendarFeedUrls>("/integrations/calendarFeed");
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    ...opts,
  });
}

export function useEnsureCalendarFeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<CalendarFeedUrls>("/integrations/calendarFeed", { method: "POST" }),
    onSuccess: (data) => {
      qc.setQueryData(["integration", "calendarFeed"], data);
    },
  });
}

export function useRotateCalendarFeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<CalendarFeedUrls>("/integrations/calendarFeed/rotate", { method: "POST" }),
    onSuccess: (data) => {
      qc.setQueryData(["integration", "calendarFeed"], data);
    },
  });
}

// ── Pre-flight weather ───────────────────────────────────────────────────────
// METAR goes through GET /weather/metar. aviationweather.gov sends no CORS header,
// so the browser cannot call it directly. Sun times still hit api.sunrise-sunset.org
// (that host does send `Access-Control-Allow-Origin: *`).
//
// React Query is this feature's entire cache; it replaces the hand-rolled maps in the
// Flutter WeatherService. Keys prefer a stored airport ident, else rounded coordinates
// (plus the date, for sun times), so every reservation at the same field shares one
// cache entry and one in-flight request.
// The fetches never reject: a failure resolves to null, is held for FAILURE_STALE_MS so an
// offline browser doesn't re-request on every badge that mounts, and renders nothing.

/**
 * METAR for a location. Prefer a stored airport ident; coordinates are the fallback.
 * Only worth asking for a flight inside the 12-hour observation window.
 */
export function useMetarObservation(query: MetarQuery | null, opts?: QueryOpts) {
  const key = query ? metarQueryKey(query) : null;
  return useQuery({
    queryKey: ["weather", "metar", key],
    queryFn: ({ signal }): Promise<Observation | null> =>
      query && key ? fetchMetar(query, signal) : Promise.resolve(null),
    enabled: (opts?.enabled ?? true) && key != null,
    staleTime: (query) => (query.state.data == null ? FAILURE_STALE_MS : METAR_STALE_MS),
    gcTime: 30 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * Sunset and civil twilight for one day at one point (`day` is `YYYY-MM-DD`, in the
 * flight's own timezone). Courtesy of sunrise-sunset.org, which requires attribution.
 * the weather badge's tooltip carries it.
 */
export function useSunTimes(coordinates: Coordinates | null, day: string | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["weather", "sun", coordinates ? coordinateKey(coordinates) : null, day],
    queryFn: ({ signal }): Promise<SunTimes | null> =>
      coordinates && day ? fetchSunTimes(coordinates, day, signal) : Promise.resolve(null),
    enabled: (opts?.enabled ?? true) && coordinates != null && day != null,
    // Sunset for a given day and place never changes, so a hit is cached for the whole
    // session and never refetched. Only a failure is allowed to be retried.
    staleTime: (query) => (query.state.data == null ? FAILURE_STALE_MS : Infinity),
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * The signed-in member's time-zone settings.
 *
 * Read from the same `/orgUser/preferences` row the notification settings live on, the
 * server creates it on demand, so there is no "no preferences yet" case to handle here.
 * Cached hard: a zone preference changes about once a year, and re-resolving it on every
 * window focus would re-render the whole board for nothing.
 */
export function useTimeZonePreferences(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUser", "preferences", "timezone"],
    queryFn: () => api<TimeZonePreferences>("/orgUsers/preferences"),
    enabled: opts?.enabled ?? true,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Update the member's own zone settings. */
export function useUpdateTimeZonePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: TimeZonePreferences) =>
      api<TimeZonePreferences>("/orgUsers/preferences", { method: "PATCH", body: patch }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["orgUser", "preferences"] });
    },
  });
}

/** Full org-user preferences including notification toggles. */
export function useOrgUserPreferences(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["orgUser", "preferences"],
    queryFn: () => api<OrgUserPreferences>("/orgUsers/preferences"),
    enabled: opts?.enabled ?? true,
    staleTime: 60_000,
  });
}

/** Patch notification (or timezone) preferences on the same preferences row. */
export function useUpdateOrgUserPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<OrgUserPreferences>) =>
      api<OrgUserPreferences>("/orgUsers/preferences", { method: "PATCH", body: patch }),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: ["orgUser", "preferences"] });
      const previous = qc.getQueryData<OrgUserPreferences>(["orgUser", "preferences"]);
      if (previous) {
        const nextNotif = patch.notificationPreferences
          ? {
              ...previous.notificationPreferences,
              ...patch.notificationPreferences,
              emailNotificationPreferences: {
                ...previous.notificationPreferences?.emailNotificationPreferences,
                ...patch.notificationPreferences.emailNotificationPreferences,
              },
              pushNotificationPreferences: {
                ...previous.notificationPreferences?.pushNotificationPreferences,
                ...patch.notificationPreferences.pushNotificationPreferences,
              },
              smsNotificationPreferences: {
                ...previous.notificationPreferences?.smsNotificationPreferences,
                ...patch.notificationPreferences.smsNotificationPreferences,
              },
            }
          : previous.notificationPreferences;
        qc.setQueryData<OrgUserPreferences>(["orgUser", "preferences"], {
          ...previous,
          ...patch,
          notificationPreferences: nextNotif,
        });
      }
      return { previous };
    },
    onError: (_err, _patch, ctx) => {
      if (ctx?.previous) {
        qc.setQueryData(["orgUser", "preferences"], ctx.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["orgUser", "preferences"] });
    },
  });
}

export function useSmsStatus(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["user", "sms"],
    queryFn: () => api<SmsStatus>("/users/sms"),
    enabled: opts?.enabled ?? true,
    staleTime: 30_000,
  });
}

export function useStartSmsVerification() {
  return useMutation({
    mutationFn: () => api<{ sent: boolean }>("/users/sms/verify/start", { method: "POST", body: {} }),
  });
}

export function useConfirmSmsVerification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      api<{ verified: boolean }>("/users/sms/verify/confirm", { method: "POST", body: { code } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["user", "sms"] });
      void qc.invalidateQueries({ queryKey: ["contactDetails"] });
    },
  });
}

export function useSmsOptOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ optedOut: boolean }>("/users/sms/opt-out", { method: "POST", body: {} }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["user", "sms"] });
      void qc.invalidateQueries({ queryKey: ["orgUser", "preferences"] });
    },
  });
}

/**
 * Set the organization's primary time zone.
 *
 * Invalidates broadly on purpose: this changes the zone every schedule, agenda and detail
 * view renders in, so anything holding a formatted time is now stale.
 */
export function useUpdateOrganizationTimeZone() {
  const qc = useQueryClient();
  return useMutation({
    //A zone, never null: a school's zone can be changed but not cleared, since without one
    //members are refused when they book. The server ignores null for the same reason.
    mutationFn: (timeZone: string) =>
      api<Organization>("/organizations/", { method: "PATCH", body: { timeZone } }),
    onSuccess: () => {
      void qc.invalidateQueries();
    },
  });
}

export function useSubmitFeedback() {
  return useMutation({
    mutationFn: (message: string) => api<void>("/support", { method: "POST", body: { message } }),
  });
}

// ── Cost splitting ───────────────────────────────────────────────────────────
/**
 * The organization's split rules, plus everything needed to render them: the
 * vocabulary, the human copy, and worked examples computed by the server's own
 * apportionment engine.
 *
 * One call rather than several because a single rule change can alter what SEVERAL
 * booking types resolve to: a new organization-wide default changes every type that
 * has no rule of its own, so the screen always re-reads the whole description rather
 * than patching a row in place and drifting.
 *
 * Admin-only on the server.
 */
export function useSplitRules(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["splitRules"],
    queryFn: () => api<SplitRulesDescription>("/organizations/splitRules"),
    ...opts,
  });
}

/**
 * Set one rule, or clear it.
 *
 * `apportionment: null` REMOVES the rule and returns that charge to the product
 * default. The rules table is sparse (absence means "the default") so removal has to
 * be expressible; writing an explicit "whole" would not be the same thing, because it
 * would survive a later change to what the default is.
 */
export function useSetSplitRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      reservationType: string | null;
      chargeLine: string;
      apportionment: string | null;
    }) => api<SplitRulesDescription>("/organizations/splitRules", { method: "PUT", body: input }),
    onSuccess: (data) => {
      // The response IS the new description, so seed it rather than refetching, the
      // examples and the resolved plan for every type come back in the same payload.
      qc.setQueryData(["splitRules"], data);
      void qc.invalidateQueries({ queryKey: ["organization", "onboarding"] });
    },
  });
}

/** Replace the org's rules with a preset's. The UI shows the exact list first. */
export function useApplySplitPreset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (preset: string) =>
      api<SplitRulesDescription>("/organizations/splitRules/preset", { method: "POST", body: { preset } }),
    onSuccess: (data) => {
      qc.setQueryData(["splitRules"], data);
      void qc.invalidateQueries({ queryKey: ["organization", "onboarding"] });
    },
  });
}

/** Back to one invoice and one payer everywhere, how it worked before splitting. */
export function useClearSplitRules() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<SplitRulesDescription>("/organizations/splitRules", { method: "DELETE" }),
    onSuccess: (data) => {
      qc.setQueryData(["splitRules"], data);
      void qc.invalidateQueries({ queryKey: ["organization", "onboarding"] });
    },
  });
}

/**
 * Record who pays what on a booking, each person's own meter readings, their percentage,
 * a waiver, and what they were doing on the flight.
 *
 * Replaces the whole set: shares have to total 100% across everybody, so merging one person
 * into an existing set is how a total quietly stops adding up.
 */
export function useSetReservationPayers(reservationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payers: ReservationPayerInput[]) =>
      api<Reservation>(`/reservations/${reservationId}/payers`, { method: "PUT", body: { payers } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reservations"] });
      void qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
    },
  });
}

//---------------------------------------------------------------------------------
// Training
//
// One invalidation key, ["training"], for everything under it. The pieces are joined.
// signing a lesson changes the record list, the ledger, the standings and the enrollment
// summary all at once, so invalidating them separately would only ever mean one of them
// was briefly wrong on screen.
//---------------------------------------------------------------------------------

const invalidateTraining = (qc: ReturnType<typeof useQueryClient>) =>
  qc.invalidateQueries({ queryKey: ["training"] });

export function useCourses(filter?: { includeArchived?: boolean }, opts?: QueryOpts) {
  const includeArchived = filter?.includeArchived ?? false;
  return useQuery({
    queryKey: ["training", "courses", { includeArchived }],
    queryFn: () =>
      api<Course[]>("/training/courses", {
        query: includeArchived ? { includeArchived: true } : undefined,
      }),
    ...opts,
  });
}

export function useCourse(courseId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "course", courseId],
    queryFn: () => api<Course>(`/training/courses/${courseId}`),
    enabled: (opts?.enabled ?? true) && courseId != null,
    ...opts,
  });
}

export function useCourseVersion(versionId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "version", versionId],
    queryFn: () => api<CourseVersion>(`/training/versions/${versionId}`),
    enabled: (opts?.enabled ?? true) && versionId != null,
    ...opts,
  });
}

export function useCurriculumTemplates(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "templates"],
    queryFn: () => api<CurriculumTemplateSummary[]>("/training/templates"),
    ...opts,
  });
}

export function useEnrollments(
  filter?: { orgUserId?: number; courseId?: number; status?: string },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["training", "enrollments", filter ?? {}],
    queryFn: () =>
      api<EnrollmentSummary[]>("/training/enrollments", {
        query: filter as Record<string, string | number | undefined>,
      }),
    ...opts,
  });
}

export function useEnrollmentProgress(enrollmentId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "progress", enrollmentId],
    queryFn: () => api<EnrollmentProgress>(`/training/enrollments/${enrollmentId}`),
    enabled: (opts?.enabled ?? true) && enrollmentId != null,
    ...opts,
  });
}

/** Which lessons a booking could be closing out. Drives the close-out picker. */
export function useCandidateLessons(
  args: { orgUserId?: number; type?: string | null },
  opts?: QueryOpts
) {
  return useQuery({
    queryKey: ["training", "candidates", args.orgUserId, args.type ?? null],
    queryFn: () =>
      api<CandidateEnrollment[]>("/training/candidates", {
        query: { orgUserId: args.orgUserId!, type: args.type ?? undefined },
      }),
    enabled: (opts?.enabled ?? true) && args.orgUserId != null,
    ...opts,
  });
}

/**
 * The same lookup for EVERY student on one booking, one query per student, sharing
 * the cache keys `useCandidateLessons` writes.
 *
 * A booking can carry several students (two in the aircraft, a whole ground class),
 * and whether the close-out has any grading on it at all is a question about the
 * WHOLE set, not about one student. Asking per-student down in the tree meant the
 * section could not tell "nobody here is enrolled on anything" from "still loading",
 * so it drew a Training record header over an empty card. Returns a stable array
 * aligned to `orgUserIds`.
 */
export function useCandidateLessonsFor(
  orgUserIds: number[],
  type?: string | null,
  opts?: QueryOpts
) {
  const enabled = opts?.enabled ?? true;
  return useQueries({
    queries: orgUserIds.map((id) => ({
      queryKey: ["training", "candidates", id, type ?? null],
      queryFn: () =>
        api<CandidateEnrollment[]>("/training/candidates", {
          query: { orgUserId: id, type: type ?? undefined },
        }),
      enabled: enabled && id != null,
    })),
  });
}

export function useCreateCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      description?: string;
      regulatoryPart?: string;
      certificateSought?: string;
      ratingId?: number | null;
    }) => api<{ id: number }>("/training/courses", { method: "POST", body: input }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useCreateCourseFromTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, name }: { key: string; name?: string }) =>
      api<{ id: number; versionId: number; lessons: number }>(`/training/templates/${key}`, {
        method: "POST",
        body: { name },
      }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function usePublishCourseVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, approvalReference }: { versionId: number; approvalReference?: string }) =>
      api<{ id: number }>(`/training/versions/${versionId}/publish`, {
        method: "POST",
        body: { approvalReference },
      }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useCreateCourseVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, label, copyFromVersionId }: { courseId: number; label: string; copyFromVersionId?: number }) =>
      api<{ id: number }>(`/training/courses/${courseId}/versions`, {
        method: "POST",
        body: { label, copyFromVersionId },
      }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useEnrollStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { versionId: number; orgUserId: number; enrollmentCertificateNumber?: string }) =>
      api<{ id: number }>("/training/enrollments", { method: "POST", body: input }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useSaveLessonRecord() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      enrollmentId: number;
      lessonId: number;
      recordId?: number;
      grade?: string | null;
      notes?: string | null;
      flightDeciHours?: number | null;
      instructionDeciHours?: number | null;
      simulatorDeciHours?: number | null;
      reservationId?: number | null;
      occurredAt?: string;
      taskGrades?: { lessonTaskId: number; grade: string; notes?: string }[];
    }) => api<{ id: number; warning: string | null; signed?: boolean }>("/training/records", { method: "POST", body: input }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useSignLessonRecord() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ recordId, credits, occurredAt }: { recordId: number; credits?: { requirementId: number; deciHours?: number; count?: number }[]; occurredAt?: string }) =>
      api<{ id: number; creditsPosted: number }>(`/training/records/${recordId}/sign`, {
        method: "POST",
        body: { credits, occurredAt },
      }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useCountersignLessonRecord() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (recordId: number) =>
      api<{ id: number }>(`/training/records/${recordId}/countersign`, { method: "POST" }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useAmendLessonRecord() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ recordId, reason }: { recordId: number; reason: string }) =>
      api<{ id: number; reversed: number }>(`/training/records/${recordId}/amend`, {
        method: "POST",
        body: { reason },
      }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useGraduateStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ enrollmentId, graduationCertificateNumber }: { enrollmentId: number; graduationCertificateNumber?: string }) =>
      api<{ id: number }>(`/training/enrollments/${enrollmentId}/graduate`, {
        method: "POST",
        body: { graduationCertificateNumber },
      }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function usePostRequirementCredit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      enrollmentId: number;
      requirementId: number;
      deciHours?: number | null;
      count?: number | null;
      source: string;
      notes?: string;
      /** When the training happened. Omitted means now, see the server's postCredit. */
      occurredAt?: string;
    }) => api<{ id: number }>("/training/credits", { method: "POST", body: input }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useReverseRequirementCredit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ creditId, reason }: { creditId: number; reason: string }) =>
      api<{ id: number }>(`/training/credits/${creditId}/reverse`, { method: "POST", body: { reason } }),
    onSuccess: () => invalidateTraining(qc),
  });
}

//---------------------------------------------------------------------------------
// Syllabus editing, endorsements, and the rest of the enrollment lifecycle
//---------------------------------------------------------------------------------

export function useUpsertStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, ...body }: { versionId: number; stageId?: number; name: string; objective?: string | null; position: number; requiresStageCheck?: boolean }) =>
      api<{ id: number }>(`/training/versions/${versionId}/stages`, { method: "PUT", body }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useDeleteStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, stageId }: { versionId: number; stageId: number }) =>
      api<{ id: number }>(`/training/versions/${versionId}/stages/${stageId}`, { method: "DELETE" }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useUpsertLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, ...body }: {
      versionId: number; lessonId?: number; stageId: number; name: string; position: number;
      kind: string; objectives?: string | null; completionStandards?: string | null;
      minFlightDeciHours?: number | null; minGroundDeciHours?: number | null;
      requiresSignoff?: boolean; requiresNotes?: boolean; isStageCheck?: boolean;
      credits?: { requirementId: number; creditFrom: string }[];
    }) => api<{ id: number }>(`/training/versions/${versionId}/lessons`, { method: "PUT", body }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useDeleteLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, lessonId }: { versionId: number; lessonId: number }) =>
      api<{ id: number }>(`/training/versions/${versionId}/lessons/${lessonId}`, { method: "DELETE" }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useSetLessonTasks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, lessonId, tasks }: {
      versionId: number; lessonId: number;
      tasks: { name: string; position: number; acsCode?: string | null; standard?: string | null }[];
    }) => api<{ count: number }>(`/training/versions/${versionId}/lessons/${lessonId}/tasks`, { method: "PUT", body: { tasks } }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useUpsertRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, ...body }: {
      versionId: number; requirementId?: number; code: string; label: string;
      minDeciHours?: number | null; minCount?: number | null; source?: string;
      maxSimulatorBps?: number | null; maxTransferBps?: number | null;
      /** Always send it. The server treats an omitted value as "clear the window". */
      recencyCalendarMonths?: number | null;
    }) => api<{ id: number }>(`/training/versions/${versionId}/requirements`, { method: "PUT", body }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useDeleteRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, requirementId }: { versionId: number; requirementId: number }) =>
      api<{ id: number }>(`/training/versions/${versionId}/requirements/${requirementId}`, { method: "DELETE" }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useSetGradingScale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, scale }: { versionId: number; scale: { code: string; passing: boolean }[] }) =>
      api<{ id: number }>(`/training/versions/${versionId}/gradingScale`, { method: "PUT", body: { scale } }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useRetireCourseVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, retired }: { versionId: number; retired: boolean }) =>
      api<{ id: number }>(`/training/versions/${versionId}/retire`, { method: "POST", body: { retired } }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useUpdateCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, ...body }: {
      courseId: number; name?: string; description?: string | null;
      certificateSought?: string | null; targetDays?: number | null; archived?: boolean;
      enrollmentFeeCents?: number | null; enrollmentFeeLabel?: string | null;
    }) => api<{ id: number }>(`/training/courses/${courseId}`, { method: "PATCH", body }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useEndEnrollment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ enrollmentId, status, reason }: { enrollmentId: number; status: "terminated" | "transferred"; reason?: string }) =>
      api<{ id: number }>(`/training/enrollments/${enrollmentId}/end`, { method: "POST", body: { status, reason } }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useCertifyEnrollment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enrollmentId: number) =>
      api<{ id: number }>(`/training/enrollments/${enrollmentId}/certify`, { method: "POST" }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useEndorsements(filter?: { orgUserId?: number; includeSuperseded?: boolean }, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "endorsements", filter ?? {}],
    queryFn: () =>
      api<Endorsement[]>("/training/endorsements", {
        query: filter as Record<string, string | number | boolean | undefined>,
      }),
    ...opts,
  });
}

export function useEndorsementTemplates(orgUserId?: number, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "endorsementTemplates", orgUserId ?? null],
    queryFn: () =>
      api<EndorsementTemplate[]>("/training/endorsements/templates", {
        query: orgUserId ? { orgUserId } : undefined,
      }),
    ...opts,
  });
}

export function useCreateEndorsement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      orgUserId: number; templateCode?: string | null; title: string; renderedText: string;
      expiresAt?: string | null; enrollmentId?: number | null;
      signerCertificateNumber?: string | null; supersedesId?: number | null;
    }) => api<{ id: number }>("/training/endorsements", { method: "POST", body: input }),
    onSuccess: () => invalidateTraining(qc),
  });
}

//---------------------------------------------------------------------------------
// Training grants
//---------------------------------------------------------------------------------

/**
 * The school's permission vocabulary: names, labels, descriptions, and which roles already
 * confer each one.
 *
 * Served rather than hardcoded, for the same reason the training catalog is: the
 * description is the sentence an administrator reads while deciding whether to let
 * somebody void an invoice, and a copy of it in the client would drift from the rule the
 * server actually enforces.
 */
export function usePermissionCatalog(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["permissions", "catalog"],
    queryFn: () => api<GrantOption[]>("/me/permissions/catalog"),
    // A constant in the server's source. Refetching on window focus is pure noise.
    staleTime: Infinity,
    ...opts,
  });
}

/** What one member may do, roles and issued grants resolved together. Admin only. */
export function useMemberPermissions(orgUserId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["permissions", "member", orgUserId],
    queryFn: () => api<MemberPermissions>(`/me/permissions/members/${orgUserId}`),
    enabled: orgUserId != null,
    ...opts,
  });
}

export function useGrantPermission(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { grant: string; courseId?: number | null }) =>
      api<GrantRow>(`/me/permissions/members/${orgUserId}`, { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["permissions"] }),
  });
}

export function useRevokePermission(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (grantId: number) =>
      api<{ id: number }>(`/me/permissions/members/${orgUserId}/${grantId}`, {
        method: "DELETE",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["permissions"] }),
  });
}

export function useTrainingGrantCatalog(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "grantCatalog"],
    queryFn: () => api<TrainingGrantOption[]>("/training/grants/catalog"),
    //The four grants are a constant in the server's source; refetching them on every
    //window focus is pure noise.
    staleTime: Infinity,
    ...opts,
  });
}

export function useTrainingGrants(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "grants"],
    queryFn: () => api<TrainingGrant[]>("/training/grants"),
    ...opts,
  });
}

/**
 * What the signed-in person may do in training.
 *
 * Deliberately asked of the server rather than derived from roles: the admin bypass lives
 * in one place, and a client re-implementing it would drift the first time either changed.
 */
export function useMyTrainingGrants(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["training", "myGrants"],
    queryFn: () => api<MyTrainingGrants>("/training/grants/mine"),
    ...opts,
  });
}

export function useCreateTrainingGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { orgUserId: number; grant: string; courseId?: number | null }) =>
      api<{ id: number }>("/training/grants", { method: "POST", body: input }),
    onSuccess: () => invalidateTraining(qc),
  });
}

export function useRevokeTrainingGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (grantId: number) =>
      api<{ id: number }>(`/training/grants/${grantId}`, { method: "DELETE" }),
    onSuccess: () => invalidateTraining(qc),
  });
}

/**
 * Raise the invoice for an enrollment's course fee.
 *
 * Invalidates invoices as well as training: the fee shows up in the ordinary Invoices
 * list, and a stale list right after billing is the one place somebody would reasonably
 * conclude it had not worked and press the button again.
 */
export function useBillEnrollmentFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enrollmentId: number) =>
      api<{ id: number; invoiceId: number }>(`/training/enrollments/${enrollmentId}/fee`, {
        method: "POST",
      }),
    onSuccess: () => {
      invalidateTraining(qc);
      qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

//---------------------------------------------------------------------------------
// Membership.
//
// One invalidation key, ["membership"], for the whole feature, plans, memberships and
// the ledger move together (changing a plan changes what the member card shows, billing a
// period changes both the ledger and the roster), so invalidating them apart would only
// ever mean one of them was briefly wrong on screen.
//
// Every mutation that raises money ALSO invalidates ["invoices"]. A stale invoice list
// immediately after billing is the one place somebody would reasonably conclude it had not
// worked and press the button again.
//---------------------------------------------------------------------------------

const invalidateMembership = (qc: ReturnType<typeof useQueryClient>) =>
  qc.invalidateQueries({ queryKey: ["membership"] });

const invalidateMembershipAndMoney = (qc: ReturnType<typeof useQueryClient>) => {
  invalidateMembership(qc);
  qc.invalidateQueries({ queryKey: ["invoices"] });
};

export function useMembershipPlans(includeArchived = false, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["membership", "plans", includeArchived],
    queryFn: () =>
      api<MembershipPlan[]>(`/memberships/plans${includeArchived ? "?includeArchived=true" : ""}`),
    ...opts,
  });
}

/**
 * The plans a member may be put on, names and prices only.
 *
 * A separate hook from `useMembershipPlans` rather than a filter over it, because this one
 * is open to any org user and that one is admin-only. Sharing a cache key would mean a
 * dispatcher's narrow list and an admin's full list overwriting each other.
 */
export function useMembershipPlanOptions(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["membership", "plan-options"],
    queryFn: () => api<MembershipPlanOption[]>("/memberships/plans/options"),
    ...opts,
  });
}

export function useCreateMembershipPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: Partial<MembershipPlan>) =>
      api<{ id: number }>("/memberships/plans", { method: "POST", body: values }),
    onSuccess: () => invalidateMembership(qc),
  });
}

export function useUpdateMembershipPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, ...values }: Partial<MembershipPlan> & { planId: number }) =>
      api<{ id: number }>(`/memberships/plans/${planId}`, { method: "PATCH", body: values }),
    onSuccess: () => invalidateMembership(qc),
  });
}

/** Retire a plan, or bring it back. There is no delete, history has to stay readable. */
export function useArchiveMembershipPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, archived }: { planId: number; archived: boolean }) =>
      api<{ id: number }>(`/memberships/plans/${planId}/archive`, { method: "POST", body: { archived } }),
    onSuccess: () => invalidateMembership(qc),
  });
}

/** Every membership in the org, for the roster screen. */
export function useMemberships(
  params: { status?: string; planId?: number; take?: number; skip?: number } = {},
  opts?: QueryOpts
) {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.planId) search.set("planId", String(params.planId));
  if (params.take) search.set("take", String(params.take));
  if (params.skip) search.set("skip", String(params.skip));
  const qs = search.toString();

  return useQuery({
    queryKey: ["membership", "list", params],
    queryFn: () => api<Membership[]>(`/memberships${qs ? `?${qs}` : ""}`),
    ...opts,
  });
}

/** The membership on one member's record page. Resolves to null when they are not on a plan. */
export function useMembershipForOrgUser(orgUserId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["membership", "orgUser", orgUserId],
    queryFn: () => api<Membership | null>(`/memberships/orgUser/${orgUserId}`),
    enabled: orgUserId != null && opts?.enabled !== false,
  });
}

/** The caller's own membership. Null at every org that does not use the feature. */
export function useMyMembership(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["membership", "me"],
    queryFn: () => api<MyMembership | null>("/memberships/me"),
    ...opts,
  });
}

export function useCreateMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      orgUserId: number;
      planId: number;
      start?: boolean;
      waiveJoinFee?: boolean;
      notes?: string | null;
    }) => api<{ id: number }>("/memberships", { method: "POST", body }),
    onSuccess: () => invalidateMembership(qc),
  });
}

export function useSetMembershipStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, status, reason }: { membershipId: number; status: MembershipStatus; reason?: string }) =>
      api<{ id: number; status: string }>(`/memberships/${membershipId}/status`, {
        method: "POST",
        body: { status, reason },
      }),
    onSuccess: () => invalidateMembership(qc),
  });
}

/** Move a member to a different plan, at that plan's current prices. */
export function useChangeMembershipPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, planId }: { membershipId: number; planId: number }) =>
      api<{ id: number }>(`/memberships/${membershipId}/plan`, { method: "POST", body: { planId } }),
    onSuccess: () => invalidateMembership(qc),
  });
}

export function useUpdateMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      membershipId,
      ...values
    }: {
      membershipId: number;
      autoBillDues?: boolean;
      notes?: string | null;
      agreementOnFile?: boolean;
      agreementDocumentId?: number | null;
    }) => api<{ id: number }>(`/memberships/${membershipId}`, { method: "PATCH", body: values }),
    onSuccess: () => invalidateMembership(qc),
  });
}

export function useBillMembershipJoinFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: number) =>
      api<{ id: number; invoiceId: number }>(`/memberships/${membershipId}/joinFee`, { method: "POST" }),
    onSuccess: () => invalidateMembershipAndMoney(qc),
  });
}

/**
 * Bill the next dues period.
 *
 * WHICH period is decided by the server from the membership's own cursor, deliberately
 * not sent from here. A client that could name the period could bill the same month twice.
 */
export function useBillMembershipDues() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: number) =>
      api<{ chargeId: number; invoiceId: number | null }>(`/memberships/${membershipId}/dues`, { method: "POST" }),
    onSuccess: () => invalidateMembershipAndMoney(qc),
  });
}

/** Waive the next period, a comped month, a leave of absence. */
export function useSkipMembershipDues() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, reason }: { membershipId: number; reason?: string }) =>
      api<{ chargeId: number }>(`/memberships/${membershipId}/dues/skip`, { method: "POST", body: { reason } }),
    onSuccess: () => invalidateMembership(qc),
  });
}

/** One plan's per-aircraft rate overrides. Empty means the plan bills every tail as published. */
export function useMembershipPlanRates(planId: number | undefined, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["membership", "plan-rates", planId],
    queryFn: () => api<MembershipPlanRate[]>(`/memberships/plans/${planId}/rates`),
    enabled: planId != null && opts?.enabled !== false,
  });
}

/**
 * Set or clear one plan's rate for one aircraft.
 *
 * Sending both rates null CLEARS the override, so the aircraft returns to its published
 * rate. Idempotent on (plan, aircraft), it is a PUT, not a POST.
 */
export function useSetMembershipPlanRate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      planId,
      resourceId,
      dryRate,
      wetRate,
    }: {
      planId: number;
      resourceId: number;
      dryRate?: number | null;
      wetRate?: number | null;
    }) =>
      api<{ id: number } | null>(`/memberships/plans/${planId}/rates/${resourceId}`, {
        method: "PUT",
        body: { dryRate, wetRate },
      }),
    onSuccess: () => invalidateMembership(qc),
  });
}

/** Whether the organization has AerScheduler find its ADs. Admin-only on the server. */
export function useAdTracking(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["ad-tracking"],
    queryFn: () => api<AdTrackingState>("/organizations/adTracking"),
    ...opts,
  });
}

export function useSetAdTracking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { enabled: boolean }) =>
      api<AdTrackingState>("/organizations/adTracking", { method: "PATCH", body: input }),
    onSuccess: (data) => {
      qc.setQueryData(["ad-tracking"], data);
      //Every AD surface reads the setting to decide what to show.
      qc.setQueryData(["ad-mode"], data);
      void qc.invalidateQueries({ queryKey: ["aircraft-ads"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reminder-templates"] });
    },
  });
}

// ---------------------------------------------------------------- work orders

export type WorkOrderListFilter = {
  /** open (the job board, the default), closed, or all. */
  state?: "open" | "closed" | "all";
  /** One aircraft, or several (sent comma-separated). */
  resourceId?: number | number[];
  /** Each of these takes one id or several, and matches a job on any of them. */
  billToOrgUserId?: number | number[];
  ownerOrgUserId?: number | number[];
  technicianOrgUserId?: number | number[];
  locationId?: number | number[];
  /** The job a maintenance booking holds. */
  reservationId?: number | number[];
  q?: string;
};

/**
 * One page of the shop's jobs. Keyed under ["workOrders"], the root the server's billing
 * channel invalidates, so a job moved on another desk (or paid by webhook) refreshes here.
 */
export function useWorkOrdersPage(filter: WorkOrderListFilter | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<WorkOrder>(["workOrders"], "/work-orders", paging, filter, opts);
}

/** The whole (small) list, for an aircraft's panel and the In the shop chips. */
export function useWorkOrders(filter?: WorkOrderListFilter, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "all", filter ?? {}],
    queryFn: () => api<WorkOrder[]>("/work-orders", { query: filter as Record<string, string | number | boolean | undefined> }),
    ...opts,
  });
}

/**
 * Each aircraft's current job, for the In the shop chip: the open job with the aircraft
 * actually here wins over one merely expected. `undefined` until loaded, so a chip never
 * claims "Not in the shop" before it knows.
 */
export function useCurrentJobs(opts?: QueryOpts): Map<number, WorkOrder> | undefined {
  const q = useWorkOrders({ state: "open" }, opts);
  return useMemo(() => {
    if (!q.data) return undefined;
    const here = new Set(["received", "in_progress", "waiting_owner", "waiting_parts", "ready"]);
    const out = new Map<number, WorkOrder>();
    for (const w of q.data) {
      const prev = out.get(w.aircraft.id);
      if (!prev || (here.has(w.status) && !here.has(prev.status))) out.set(w.aircraft.id, w);
    }
    return out;
  }, [q.data]);
}

/** One job, in full. Under the same root, so every work order write reaches it by prefix. */
export function useWorkOrder(id: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "one", id],
    queryFn: () => api<WorkOrder>(`/work-orders/${id}`),
    enabled: id != null,
    ...opts,
  });
}

export function useCreateWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WorkOrderInput & { resourceId: number }) =>
      api<WorkOrder>("/work-orders", { method: "POST", body: input }),
    onSuccess: (job) => {
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
      if (job.aircraftTimes) {
        void qc.invalidateQueries({ queryKey: ["resources"] });
        void qc.invalidateQueries({ queryKey: ["resource"] });
      }
    },
  });
}

/** A job opened by mistake. Admins only, and never one that has been invoiced. */
export function useDeleteWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/work-orders/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["workOrders"] }),
  });
}

export function useUpdateWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: WorkOrderInput & { id: number }) =>
      api<WorkOrder>(`/work-orders/${id}`, { method: "PATCH", body: patch }),
    onSuccess: (job) => {
      // The job page shows the saved value at once, before the refetch lands.
      qc.setQueryData(["workOrders", "one", job.id], job);
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
      // The readings went on the aircraft's meter log and may have moved its times.
      if (job.aircraftTimes) {
        void qc.invalidateQueries({ queryKey: ["resources"] });
        void qc.invalidateQueries({ queryKey: ["resource"] });
      }
    },
  });
}

/** A job's items, in order. Under the ["workOrders"] root, so every job write refreshes them. */
export function useWorkOrderItems(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "items", workOrderId],
    queryFn: () => api<WorkOrderItem[]>(`/work-orders/${workOrderId}/items`),
    enabled: workOrderId != null,
    ...opts,
  });
}

/** The phone calls recorded on a job, newest first. */
export function useWorkOrderApprovals(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "approvals", workOrderId],
    queryFn: () => api<WorkOrderApproval[]>(`/work-orders/${workOrderId}/approvals`),
    enabled: workOrderId != null,
    ...opts,
  });
}

function useWorkOrderWrite<I, O = unknown>(fn: (input: I) => Promise<O>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => void qc.invalidateQueries({ queryKey: ["workOrders"] }) });
}

export function useAddWorkOrderItem() {
  return useWorkOrderWrite(
    ({ workOrderId, ...body }: { workOrderId: number; source: WorkOrderItem["source"]; description: string; maintenanceReminderId?: number; squawkId?: number }) =>
      api<WorkOrderItem>(`/work-orders/${workOrderId}/items`, { method: "POST", body })
  );
}

/** "ADs to review": the aircraft's undecided ADs and its due AD inspections, as items. */
export function useAddWorkOrderAdItems() {
  return useWorkOrderWrite(({ workOrderId }: { workOrderId: number }) =>
    api<{ added: number; items: WorkOrderItem[] }>(`/work-orders/${workOrderId}/items/ads`, { method: "POST" })
  );
}

/**
 * Optimistic: ticking an item done shows at once, and goes back with the server's error if the
 * server says no. A tick that waited a round trip read as a click that had not landed.
 */
export function useUpdateWorkOrderItem() {
  const qc = useQueryClient();
  type Input = { workOrderId: number; itemId: number; description?: string; done?: boolean };
  return useMutation({
    mutationFn: ({ workOrderId, itemId, ...body }: Input) => api<WorkOrderItem>(`/work-orders/${workOrderId}/items/${itemId}`, { method: "PATCH", body }),
    onMutate: async ({ workOrderId, itemId, done, description }: Input) => {
      const key = ["workOrders", "items", workOrderId];
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<WorkOrderItem[]>(key);
      if (before) {
        qc.setQueryData<WorkOrderItem[]>(
          key,
          before.map((i) =>
            i.id !== itemId
              ? i
              : {
                  ...i,
                  ...(description !== undefined ? { description } : {}),
                  ...(done !== undefined ? { done, doneAt: done ? new Date().toISOString() : null, doneBy: done ? i.doneBy : null } : {}),
                }
          )
        );
      }
      return { key, before };
    },
    onError: (_e, _input, ctx) => {
      if (ctx?.before) qc.setQueryData(ctx.key, ctx.before);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["workOrders"] }),
  });
}

export function useRemoveWorkOrderItem() {
  return useWorkOrderWrite(({ workOrderId, itemId }: { workOrderId: number; itemId: number }) =>
    api(`/work-orders/${workOrderId}/items/${itemId}`, { method: "DELETE" })
  );
}

export function useRecordOwnerAnswer() {
  return useWorkOrderWrite(
    ({
      workOrderId,
      ...body
    }: {
      workOrderId: number;
      contactName: string;
      contactedAt?: string;
      spendLimitCents?: number | null;
      notes?: string | null;
      decisions: { itemId: number; decision: NonNullable<WorkOrderItem["decision"]> }[];
    }) => api<RecordOwnerAnswerResult>(`/work-orders/${workOrderId}/approvals`, { method: "POST", body })
  );
}

/** A job's lines, in order. */
export function useWorkOrderLines(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "lines", workOrderId],
    queryFn: () => api<WorkOrderLine[]>(`/work-orders/${workOrderId}/lines`),
    enabled: workOrderId != null,
    ...opts,
  });
}

export function useAddWorkOrderLine() {
  return useWorkOrderWrite(({ workOrderId, ...body }: WorkOrderLineInput & { workOrderId: number }) =>
    api<WorkOrderLine>(`/work-orders/${workOrderId}/lines`, { method: "POST", body })
  );
}

export function useUpdateWorkOrderLine() {
  return useWorkOrderWrite(({ workOrderId, lineId, ...body }: WorkOrderLineInput & { workOrderId: number; lineId: number }) =>
    api<WorkOrderLine>(`/work-orders/${workOrderId}/lines/${lineId}`, { method: "PATCH", body })
  );
}

export function useRemoveWorkOrderLine() {
  return useWorkOrderWrite(({ workOrderId, lineId }: { workOrderId: number; lineId: number }) =>
    api(`/work-orders/${workOrderId}/lines/${lineId}`, { method: "DELETE" })
  );
}

/** The shop's rates. Keyed apart from the jobs: a job write does not change them. */
/** The shop's saved parts, live ones unless `archived`. Every shop role reads them. */
export function useShopParts(params: { q?: string; archived?: boolean } = {}, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["shopParts", params.q ?? "", !!params.archived],
    queryFn: () => {
      const search = new URLSearchParams();
      if (params.q?.trim()) search.set("q", params.q.trim());
      if (params.archived) search.set("archived", "true");
      const qs = search.toString();
      return apiList<ShopPart>(`/work-orders/parts${qs ? `?${qs}` : ""}`).then((r) => r.data);
    },
    ...opts,
  });
}

function useShopPartWrite<I, O = unknown>(fn: (input: I) => Promise<O>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => void qc.invalidateQueries({ queryKey: ["shopParts"] }) });
}

export function useCreateShopPart() {
  return useShopPartWrite((body: ShopPartInput) => api<ShopPart>("/work-orders/parts", { method: "POST", body }));
}

export function useUpdateShopPart() {
  return useShopPartWrite(({ id, ...body }: ShopPartInput & { id: number }) => api<ShopPart>(`/work-orders/parts/${id}`, { method: "PATCH", body }));
}

/** Parts already used on jobs and not yet saved. Shop pricing only. */
export function useShopPartSuggestions(opts?: QueryOpts) {
  return useQuery({ queryKey: ["shopParts", "suggestions"], queryFn: () => api<ShopPartSuggestion[]>("/work-orders/parts/suggestions"), ...opts });
}

export function useImportShopParts() {
  return useShopPartWrite((parts: ShopPartInput[]) =>
    api<{ created: ShopPart[]; skipped: number }>("/work-orders/parts/import", { method: "POST", body: { parts } })
  );
}

export function useWorkOrderSettings(opts?: QueryOpts) {
  return useQuery({ queryKey: ["workOrderSettings"], queryFn: () => api<WorkOrderSettings>("/work-orders/settings"), ...opts });
}

export function useSetWorkOrderSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<WorkOrderSettings>) => api<WorkOrderSettings>("/work-orders/settings", { method: "PUT", body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["workOrderSettings"] }),
  });
}

/**
 * The job's bill as the server would raise it now. Keyed under ["workOrders"] so a line added
 * anywhere re-prices it. Shared by the work table, completion prompt and invoice preview.
 */
export function useWorkOrderInvoicePreview(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "invoicePreview", workOrderId],
    queryFn: () => api<WorkOrderInvoicePreview>(`/work-orders/${workOrderId}/invoice/preview`, { method: "POST" }),
    enabled: workOrderId != null,
    retry: false,
    ...opts,
  });
}

/**
 * Who Send to owner would reach on a job right now, sending nothing, so the button is disabled
 * and says why before anybody presses it into an error (Tony, 2026-10-05). Keyed under
 * ["workOrders"] so the job's own changes refresh it; an owner added on the aircraft page
 * refreshes it there (`useAddResourceOwner`).
 */
export function useWorkOrderSendAudience(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: workOrderSendAudienceKey(workOrderId),
    queryFn: () => fetchWorkOrderSendAudience(workOrderId!),
    enabled: workOrderId != null,
    ...opts,
  });
}
export const workOrderSendAudienceKey = (workOrderId: number | null) => ["workOrders", "sendAudience", workOrderId] as const;
export const fetchWorkOrderSendAudience = (workOrderId: number) => api<WorkOrderSendAudience>(`/work-orders/${workOrderId}/send-to-owner`);

export function useRaiseWorkOrderInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      workOrderId,
      ...body
    }: {
      workOrderId: number;
      expectedTotal?: number;
      expectedDetails?: string;
      dueIn?: number;
      includeUnsent?: boolean;
      includeUnanswered?: boolean;
    }) =>
      api(`/work-orders/${workOrderId}/invoice`, { method: "POST", body }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
  });
}

// ---------------------------------------------------------------- shop profiles

/** What the shop keeps about an aircraft. Shop roles only; pass `enabled` for them alone. */
export function useAircraftProfile(resourceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "profile", resourceId],
    queryFn: () => api<AircraftProfile>(`/resources/${resourceId}/profile`),
    ...opts,
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

export function useUpdateAircraftProfile(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<AircraftProfile, "airframeTotalNowTenths" | "updatedAt">>) =>
      api<AircraftProfile>(`/resources/${resourceId}/profile`, { method: "PATCH", body: patch }),
    onSuccess: (data) => qc.setQueryData(["resources", "profile", resourceId], data),
  });
}

/**
 * An aircraft's life-limited components (Murray spec 5). Read by the shop roles; pass `enabled`
 * for them. `removed` includes the ones that came off.
 */
export function useAircraftComponents(resourceId: number | null, opts?: QueryOpts & { removed?: boolean }) {
  return useQuery({
    queryKey: ["resources", "components", resourceId, { removed: !!opts?.removed }],
    queryFn: () => api<AircraftComponent[]>(`/resources/${resourceId}/components`, { query: opts?.removed ? { removed: "true" } : undefined }),
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

/**
 * Add, change (including "came off") or delete a component. Each moves the linked inspections on
 * the server, so the inspection lists and the aircraft are refreshed with the components.
 */
export function useSaveAircraftComponent(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: AircraftComponentInput & { id?: number }) =>
      id == null
        ? api<AircraftComponent>(`/resources/${resourceId}/components`, { method: "POST", body })
        : api<AircraftComponent>(`/resources/${resourceId}/components/${id}`, { method: "PATCH", body }),
    onSettled: () => invalidateComponentDependents(qc),
  });
}

export function useDeleteAircraftComponent(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/resources/${resourceId}/components/${id}`, { method: "DELETE" }),
    onSettled: () => invalidateComponentDependents(qc),
  });
}

/** A component write can create, move or retire an inspection and ground or release the aircraft. */
function invalidateComponentDependents(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["resources"] });
  void qc.invalidateQueries({ queryKey: ["resource"] });
  void qc.invalidateQueries({ queryKey: ["reminders"] });
  void qc.invalidateQueries({ queryKey: ["reminder"] });
  void qc.invalidateQueries({ queryKey: ["reminder-templates"] });
  void qc.invalidateQueries({ queryKey: ["maintenance"] });
}

/** What the shop keeps about a customer. Owners, admins and technicians; pass `enabled` for them. */
export function useCustomerProfile(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["members", "customer", orgUserId],
    queryFn: () => api<CustomerProfile>(`/orgUsers/${orgUserId}/customer`),
    ...opts,
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

export function useUpdateCustomerProfile(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<CustomerProfile, "updatedAt">>) =>
      api<CustomerProfile>(`/orgUsers/${orgUserId}/customer`, { method: "PATCH", body: patch }),
    onSuccess: (data) => {
      qc.setQueryData(["members", "customer", orgUserId], data);
      // A customer's rates price the next line on every open job billed to them.
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
    },
  });
}

// ---------------------------------------------------------------- work order files

/** A job's photos and documents. Keyed under ["workOrders"], so the billing channel refreshes it. */
export function useWorkOrderFiles(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["workOrders", "files", workOrderId],
    queryFn: () => apiList<WorkOrderFile>(`/work-orders/${workOrderId}/files`).then((r) => r.data),
    ...opts,
    enabled: (opts?.enabled ?? true) && workOrderId != null,
    // The links last 15 minutes: fetch fresh ones before they die on an open page.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  });
}

/** Attach files to a job (or one item): the rows first, then each file to its presigned POST. */
export function useAttachWorkOrderFiles(workOrderId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { files: File[]; itemId?: number | null; visibility?: "shop" | "owner" }) => {
      const res = await apiRaw<{ data: WorkOrderFile[]; signedUrlData?: PresignedPost[] }>(`/work-orders/${workOrderId}/files`, {
        method: "POST",
        body: { fileNames: input.files.map((f) => f.name), itemId: input.itemId ?? null, visibility: input.visibility ?? "shop" },
      });
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, input.files);
      return { data: res.data, uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["workOrders", "files", workOrderId] }),
  });
}

export function useUpdateWorkOrderFile(workOrderId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fileId, ...patch }: { fileId: number; label?: string | null; visibility?: "shop" | "owner"; itemId?: number | null }) =>
      api<WorkOrderFile>(`/work-orders/${workOrderId}/files/${fileId}`, { method: "PATCH", body: patch }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["workOrders", "files", workOrderId] }),
  });
}

export function useRemoveWorkOrderFile(workOrderId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileId: number) => api<void>(`/work-orders/${workOrderId}/files/${fileId}`, { method: "DELETE" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["workOrders", "files", workOrderId] }),
  });
}

// ---------------------------------------------------------------- invoice files

/**
 * Files on an invoice (the vendor's invoice, a receipt, an 8130-3). Admins get every file; the
 * person billed gets only the ones shown to them (the server decides). Keyed under ["invoices"],
 * so the billing channel refreshes it.
 */
export function useInvoiceFiles(invoiceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["invoices", "files", invoiceId],
    queryFn: () => apiList<InvoiceFile>(`/invoices/${invoiceId}/files`).then((r) => r.data),
    ...opts,
    enabled: (opts?.enabled ?? true) && invoiceId != null,
    // The links last 15 minutes: fetch fresh ones before they die on an open panel.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  });
}

/** Attach files to an invoice: the rows first, then each file to its presigned POST. */
export function useAttachInvoiceFiles(invoiceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { files: File[]; visibility?: "shop" | "owner" }) => {
      const res = await apiRaw<{ data: InvoiceFile[]; signedUrlData?: PresignedPost[] }>(`/invoices/${invoiceId}/files`, {
        method: "POST",
        body: { fileNames: input.files.map((f) => f.name), visibility: input.visibility ?? "shop" },
      });
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, input.files);
      return { data: res.data, uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["invoices", "files", invoiceId] }),
  });
}

/** Copy the job's files onto its invoice (every one not already there). Nothing is uploaded. */
export function useAddInvoiceFilesFromJob(invoiceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<InvoiceFile[]>(`/invoices/${invoiceId}/files/from-job`, { method: "POST", body: {} }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["invoices", "files", invoiceId] }),
  });
}

export function useUpdateInvoiceFile(invoiceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fileId, ...patch }: { fileId: number; label?: string | null; visibility?: "shop" | "owner" }) =>
      api<InvoiceFile>(`/invoices/${invoiceId}/files/${fileId}`, { method: "PATCH", body: patch }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["invoices", "files", invoiceId] }),
  });
}

export function useRemoveInvoiceFile(invoiceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileId: number) => api<void>(`/invoices/${invoiceId}/files/${fileId}`, { method: "DELETE" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["invoices", "files", invoiceId] }),
  });
}

/** An aircraft's meter log (Murray spec section 4): recorded readings beside close-outs. */
export function useMeterLog(resourceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["resources", "meters", resourceId],
    queryFn: () => api<MeterLog>(`/resources/${resourceId}/meters`),
    // Photo links are signed for 15 minutes.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    ...opts,
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

/**
 * Record a reading. A 409 (`METER_LOWER`, `MAINTENANCE_TRIGGER`) is thrown for the caller to
 * confirm and send again with the matching flag. The photo uploads after the row exists.
 */
export function useRecordMeterReading(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      hobbsTime: number | null;
      tachTime: number | null;
      readAt?: string | null;
      note?: string | null;
      photo?: File | null;
      confirmLower?: boolean;
      /** The meter was replaced: carries the airframe's total time forward from the new one. */
      meterReplaced?: boolean;
      confirmMaintenanceTrigger?: boolean;
    }) => {
      const { photo, ...body } = input;
      const res = await apiRaw<{ data: MeterLogEntry; appliedToAircraft?: boolean; signedUrlData?: PresignedPost[] }>(`/resources/${resourceId}/meters`, {
        method: "POST",
        body: { ...body, fileName: photo?.name ?? null },
      });
      const uploadError = photo ? await uploadSquawkAttachments(res.signedUrlData, [photo]) : null;
      // The reading row points at the photo before the bytes arrive: one that never did is
      // taken off, so the log never shows a link to nothing.
      if (uploadError) await api<void>(`/resources/${resourceId}/meters/${res.data.id}/photo`, { method: "DELETE" }).catch(() => undefined);
      return { data: res.data, appliedToAircraft: res.appliedToAircraft !== false, uploadError };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["resources"] });
      void qc.invalidateQueries({ queryKey: ["resource"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}

// ── The owner's side of the shop ─────────────────────────────────────────────────────────

/** The aircraft the signed-in member owns here (empty for nearly everybody). */
export function useOwnerAircraft(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["owner", "aircraft"],
    queryFn: () => api<OwnerAircraft[]>("/owner/aircraft"),
    staleTime: 60_000,
    ...opts,
  });
}

export function useOwnerAircraftDetail(resourceId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["owner", "aircraft", resourceId],
    queryFn: () => api<OwnerAircraftDetail>(`/owner/aircraft/${resourceId}`),
    ...opts,
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

export function useOwnerJob(workOrderId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["owner", "job", workOrderId],
    queryFn: () => api<OwnerJob>(`/owner/work-orders/${workOrderId}`),
    // File links are signed for 15 minutes.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    ...opts,
    enabled: (opts?.enabled ?? true) && workOrderId != null,
  });
}

/** The owner asks for work: a Requested job on the shop's board. */
export function useRequestWork(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      files,
      ...input
    }: {
      request: string;
      wantedBy?: string | null;
      preferredFrom?: string | null;
      preferredTo?: string | null;
      grounded?: boolean | null;
      location?: string | null;
      hobbsTime?: number | null;
      tachTime?: number | null;
      confirmLower?: boolean;
      confirmMaintenanceTrigger?: boolean;
      /** Photos or documents sent with it, uploaded once the job exists. */
      files?: File[];
    }) => {
      const res = await apiRaw<{ data: { id: number; label: string; aircraftTimes?: "updated" | "logged" | null }; signedUrlData?: PresignedPost[] }>(
        `/owner/aircraft/${resourceId}/requests`,
        { method: "POST", body: { ...input, ...(files?.length ? { fileNames: files.map((f) => f.name) } : {}) } }
      );
      const uploadError = files?.length ? await uploadSquawkAttachments(res.signedUrlData, files) : null;
      return { ...res.data, uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["owner"] }),
  });
}

/**
 * The owner answers the shop's found items, each naming the send it answers (`askedAt`, from the
 * job): a finding reworded since is refused with a 409, and the job is read again either way.
 */
export function useAnswerItems(workOrderId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (decisions: { itemId: number; decision: "approved" | "declined" | "deferred"; askedAt: string | null }[]) =>
      api<unknown>(`/owner/work-orders/${workOrderId}/answers`, { method: "POST", body: { decisions } }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["owner"] }),
  });
}

/** The owner records a customer aircraft's times (the meter log's 409s are thrown to confirm). */
export function useOwnerRecordTimes(resourceId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { hobbsTime: number | null; tachTime: number | null; readAt?: string | null; note?: string | null; photo?: File | null; confirmLower?: boolean; meterReplaced?: boolean; confirmMaintenanceTrigger?: boolean }) => {
      const { photo, ...body } = input;
      const res = await apiRaw<{ data: MeterLogEntry; appliedToAircraft?: boolean; signedUrlData?: PresignedPost[] }>(`/owner/aircraft/${resourceId}/meters`, {
        method: "POST",
        body: { ...body, fileName: photo?.name ?? null },
      });
      const uploadError = photo ? await uploadSquawkAttachments(res.signedUrlData, [photo]) : null;
      return { data: res.data, appliedToAircraft: res.appliedToAircraft !== false, uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["owner"] }),
  });
}

/** The owner attaches photos or documents to their job, shown to both sides. */
export function useOwnerAttach(workOrderId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (files: File[]) => {
      const res = await apiRaw<{ data: WorkOrderFile[]; signedUrlData?: PresignedPost[] }>(`/owner/work-orders/${workOrderId}/files`, {
        method: "POST",
        body: { fileNames: files.map((f) => f.name) },
      });
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, files);
      return { uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["owner", "job", workOrderId] }),
  });
}

// ── Aircraft history and invoices, account files (Murray spec sections 3, 16, 17) ───────────

/** Everything done to an aircraft, newest first, paged on the server. Staff and technicians. */
export function useAircraftHistoryPage(resourceId: number | null, filter: { kind?: AircraftHistoryKind[] }, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<AircraftHistoryEntry>(
    ["aircraft-history", resourceId],
    `/resources/${resourceId}/history`,
    paging,
    { kind: filter.kind?.length ? filter.kind.join(",") : undefined },
    { ...opts, enabled: (opts?.enabled ?? true) && resourceId != null }
  );
}

/** Every invoice tied to an aircraft. Admins only, like every organization-wide invoice list. */
export function useAircraftInvoicesPage(resourceId: number | null, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<AircraftInvoice>(["aircraft-invoices", resourceId], `/resources/${resourceId}/invoices`, paging, {}, {
    ...opts,
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

/** What has been done to one of the owner's own aircraft: sign-offs and finished jobs. */
export function useOwnerAircraftHistoryPage(resourceId: number | null, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<AircraftHistoryEntry>(["owner", "aircraft-history", resourceId], `/owner/aircraft/${resourceId}/history`, paging, {}, {
    ...opts,
    enabled: (opts?.enabled ?? true) && resourceId != null,
  });
}

/** The files on a customer's account, as the shop sees them. A short list: one page holds it. */
export function useCustomerFiles(orgUserId: number | null, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["customerFiles", orgUserId],
    queryFn: () => apiList<CustomerFile>(`/orgUsers/${orgUserId}/files`).then((r) => r.data),
    enabled: (opts?.enabled ?? true) && orgUserId != null,
  });
}

export function useAddCustomerFiles(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { files: File[]; visibility: "shop" | "owner"; label?: string | null }) => {
      const res = await apiRaw<{ data: CustomerFile[]; signedUrlData?: PresignedPost[] }>(`/orgUsers/${orgUserId}/files`, {
        method: "POST",
        body: { fileNames: input.files.map((f) => f.name), visibility: input.visibility, label: input.label ?? null },
      });
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, input.files);
      return { data: res.data, uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["customerFiles", orgUserId] }),
  });
}

export function useUpdateCustomerFile(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fileId, ...patch }: { fileId: number; visibility?: "shop" | "owner"; label?: string | null }) =>
      api<CustomerFile>(`/orgUsers/${orgUserId}/files/${fileId}`, { method: "PATCH", body: patch }),
    // Optimistic: the tag flips on the click, and rolls back if the server says no.
    onMutate: async ({ fileId, ...patch }) => {
      await qc.cancelQueries({ queryKey: ["customerFiles", orgUserId] });
      const before = qc.getQueryData<CustomerFile[]>(["customerFiles", orgUserId]);
      if (before) qc.setQueryData<CustomerFile[]>(["customerFiles", orgUserId], before.map((f) => (f.id === fileId ? { ...f, ...patch } : f)));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(["customerFiles", orgUserId], ctx.before);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["customerFiles", orgUserId] }),
  });
}

export function useRemoveCustomerFile(orgUserId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileId: number) => api<void>(`/orgUsers/${orgUserId}/files/${fileId}`, { method: "DELETE" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["customerFiles", orgUserId] }),
  });
}

/** The owner's own account files: what the shop shows them, and what they added. */
export function useOwnFiles(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["owner", "files"],
    queryFn: () => apiList<OwnFile>(`/owner/files`).then((r) => r.data),
    enabled: opts?.enabled ?? true,
  });
}

export function useAddOwnFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (files: File[]) => {
      const res = await apiRaw<{ data: OwnFile[]; signedUrlData?: PresignedPost[] }>(`/owner/files`, {
        method: "POST",
        body: { fileNames: files.map((f) => f.name) },
      });
      const uploadError = await uploadSquawkAttachments(res.signedUrlData, files);
      return { uploadError };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["owner", "files"] }),
  });
}

export function useRemoveOwnFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileId: number) => api<void>(`/owner/files/${fileId}`, { method: "DELETE" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["owner", "files"] }),
  });
}

/**
 * One AD from the library by number, for the AD number field. `null` data means it is not in
 * the library (not loaded, or not published yet), which is an ordinary answer, not an error.
 */
export function useAdLookup(adNumber: string | null) {
  return useQuery({
    queryKey: ["ad-library", adNumber],
    enabled: !!adNumber,
    staleTime: 60 * 60_000,
    retry: false,
    queryFn: async () => {
      try {
        return await api<import("@/types/api").AirworthinessDirective>(`/maintenance/airworthiness-directives/${encodeURIComponent(adNumber!)}`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
  });
}

/** Whether the organization finds its ADs, readable by any member. */
export function useAdMode(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["ad-mode"],
    queryFn: () => api<AdTrackingState>("/maintenance/ad-tracking-mode"),
    staleTime: 5 * 60_000,
    ...opts,
  });
}

/** The ADs to review for one aircraft, with the decisions made. */
export function useAircraftAds(resourceId: number, opts?: QueryOpts) {
  return useQuery({
    queryKey: ["aircraft-ads", resourceId],
    queryFn: () => api<import("@/types/api").AircraftAdList>(`/maintenance/resources/${resourceId}/airworthiness-directives`),
    ...opts,
  });
}

/** Every aircraft's ADs, for Maintenance > Fleet ADs. Under `aircraft-ads` so a decision refreshes it. */
export function useFleetAds(opts?: QueryOpts) {
  return useQuery({
    queryKey: ["aircraft-ads", "fleet"],
    queryFn: () => api<import("@/types/api").FleetAds>("/maintenance/airworthiness-directives/fleet"),
    ...opts,
  });
}

/** The AD library, searched and paged on the server (Maintenance > AD library). */
export function useAdLibraryPage(filter: { q?: string; productType?: string } | undefined, paging: PagingState, opts?: QueryOpts) {
  return usePagedList<import("@/types/api").AdLibraryRow>(["ad-library-search"], "/maintenance/airworthiness-directives", paging, filter, opts);
}

/** Decide an AD for an aircraft, or (with `undo`) put it back to review. Answers with that aircraft's new list. */
export function useDecideAd() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { resourceId: number; adNumber: string; undo?: boolean; status?: "applies" | "not_applicable"; reason?: string | null; note?: string | null }) =>
      api<import("@/types/api").AircraftAdList>(
        `/maintenance/resources/${input.resourceId}/airworthiness-directives/${encodeURIComponent(input.adNumber)}`,
        input.undo ? { method: "DELETE" } : { method: "PUT", body: { status: input.status, reason: input.reason ?? null, note: input.note ?? null } }
      ),
    onSuccess: (data, input) => {
      qc.setQueryData(["aircraft-ads", input.resourceId], data);
      void qc.invalidateQueries({ queryKey: ["aircraft-ads", "fleet"] });
      // Deciding an AD completes its "Review AD" item on an open job for the aircraft.
      void qc.invalidateQueries({ queryKey: ["workOrders"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}
