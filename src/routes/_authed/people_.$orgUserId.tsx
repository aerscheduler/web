import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  CalendarClock,
  FileCheck2,
  FileText,
  GraduationCap,
  KeyRound,
  Hash,
  Plane,
  Mail,
  Phone,
  Receipt,
  UserRound,
  Wallet,
  Wrench,
} from "lucide-react";
import { rolesOf, type OrganizationUser } from "@/types/api";
import { useCustomerFiles, useMember, useOrgLedgerSettings, useOwnedAircraft } from "@/features/queries";
import { CustomerFilesCard } from "@/components/people/detail/customer-files";
import { PersonApprovedAircraft } from "@/components/people/detail/person-approved-aircraft";
import { useAuth } from "@/lib/auth";
import { staffGroundedReasonLabel } from "@/lib/grounding";
import { canOpenWorkOrders, canSeeShop, isAdmin, personViewAccess, seesMemberContacts, type PersonViewAccess } from "@/lib/permissions";
import { TaxExemptionCard } from "@/components/people/detail/tax-exemption-card";
import { PersonPermissions } from "@/components/people/detail/person-permissions";
import { cn, formatDate } from "@/lib/utils";
import { formatPhone } from "@/lib/phone";
import { ErrorState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { RolesMenuBadge } from "@/components/role-badges";
import { DateRangePicker } from "@/components/billing/date-range-picker";
import {
  CardEmpty,
  DetailBack,
  DetailCard,
  DetailHeader,
  KeyValue,
  KeyValueList,
  MetaItem,
  RecordNotFound,
  isMissingRecord,
  useDetailTitle,
} from "@/components/detail/detail-page";
import { useDetailRange } from "@/components/detail/use-detail-range";
import { EditRolesModal } from "@/components/people/edit-roles-modal";
import { MemberRowActions } from "@/components/people/member-row-actions";
import { MemberPhoto } from "@/components/people/member-photo";
import { MemberInstructionSection } from "@/components/people/member-instruction-section";
import { PersonMetrics } from "@/components/people/detail/person-metrics";
import { PersonTraining } from "@/components/people/detail/person-training";
import { EndorsementsCard } from "@/components/training/endorsements-card";
import { PersonContact } from "@/components/people/detail/person-contact";
import { PersonFlights } from "@/components/people/detail/person-flights";
import { PersonInvoices } from "@/components/people/detail/person-invoices";
import { PersonWorkOrders } from "@/components/people/detail/person-work-orders";
import { CustomerDetailsCard, OwnerAircraftList, OwnerContactCard, OwnerWorkOrdersList, useOwnerJobs } from "@/components/people/detail/owner-record";
import { CustomerRatesCard } from "@/components/maintenance/work-order-rates";
import { PersonLedger } from "@/components/people/detail/person-ledger";
import { PersonMembership } from "@/components/people/detail/person-membership";
import {
  PersonCurrencies,
  PersonDocuments,
} from "@/components/people/detail/person-compliance";
import { memberEmail, memberName } from "@/components/people/util";
import { TableView } from "@/components/table-view";
import { RAIL_ROW, SectionRail, type RailSection } from "@/components/section-rail";

/**
 * One person, in full.
 *
 * Not nested under `/people` (hence the `people_` filename): the roster is a
 * full-height table page that owns its own scroll container, and making it a
 * layout for this one would mean rendering the table underneath every profile.
 * The URL is still `/people/:id`, so browser Back and the explicit back link
 * both land on the roster.
 *
 * Access is NOT the same for everyone who can open it. See `personViewAccess`.
 * every section below is the client half of a guard the server already enforces,
 * and the two are meant to be read together.
 *
 * Sections sit in a left rail (same shell as aircraft / Settings) so the page
 * can grow without stacking every card into one scroll.
 */
export const Route = createFileRoute("/_authed/people_/$orgUserId")({
  validateSearch: (s: Record<string, unknown>): { tab?: string } => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
  }),
  component: PersonPage,
});

function PersonPage() {
  const { orgUserId: orgUserIdParam } = Route.useParams();
  const id = Number.parseInt(orgUserIdParam, 10);
  const { roles, orgUserId: viewerOrgUserId } = useAuth();

  const q = useMember(Number.isFinite(id) ? id : null);
  const ou = q.data ?? null;

  const isSelf = ou != null && viewerOrgUserId != null && ou.id === viewerOrgUserId;
  const access = personViewAccess(roles, isSelf);

  // A bad id, someone in another organization, and a removed member all land
  // here. The server answers 403 rather than 404, it can't say "no such
  // member" without confirming that member exists somewhere, so surfacing it
  // verbatim would tell a person who mistyped a URL that they aren't
  // authorized. This says the one true thing, and offers the way back.
  const missing =
    !Number.isFinite(id) ||
    isMissingRecord(q.error) ||
    // Nothing in flight and nothing to show. Any state that isn't "still
    // asking" and isn't a record is this page's not-found, whatever React
    // Query calls it internally.
    (!q.isLoading && !q.isError && ou == null);

  if (missing) {
    return (
      <PageFrame>
        <RecordNotFound
          icon={UserRound}
          title="Member not found"
          body="That link doesn't point at anyone in this organization, they may have been removed."
          backTo="/people"
          backLabel="Back to People"
        />
      </PageFrame>
    );
  }

  // `isLoading`, not `isPending`: in React Query v5 `isPending` means "no data",
  // which stays true for a query that has finished and has nothing to show.
  // so a skeleton keyed on it can outlive the answer and spin forever. This
  // page reproduced exactly that on a bad id. `isLoading` is `isPending &&
  // isFetching`, i.e. a request is genuinely in flight.
  if (q.isLoading) {
    return (
      <PageFrame>
        <div className="flex items-center gap-4">
          <Skeleton className="size-16 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-64" />
          </div>
        </div>
        {/* The real page is a rail beside one pane. This used to be a full-width row of
            four 96px tiles, which is a layout no tab on this page has ever rendered: it
            promised a stat grid that never arrived and ignored the rail entirely, so the
            content jumped sideways the moment the load finished. Mirror what is coming. */}
        <div className={RAIL_ROW}>
          <div className="hidden w-60 shrink-0 flex-col gap-2 lg:flex">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 rounded-md" />
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        </div>
      </PageFrame>
    );
  }

  if (q.isError || !ou) {
    return (
      <PageFrame>
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      </PageFrame>
    );
  }

  return <PersonBody ou={ou} isSelf={isSelf} access={access} />;
}

/**
 * An aircraft owner the shop wrote down gets TWO rails, not a member's seven.
 *
 * The mechanic reviewing this page put it plainly: an owner needs their phone, their
 * email, which tails are theirs, and what they owe. It showed Activity (they do not fly
 * here), a Ledger that can never hold anything (a charge to an outside party is always an
 * invoice), Training, Compliance and Permissions. Every one of those was empty for them,
 * and several offered actions the server refuses.
 */
function sectionsForOwner(
  access: PersonViewAccess,
  ledgerOn: boolean,
  shop: { aircraft: number | undefined; jobs: number | undefined; files: number | undefined; mayOpenJobs: boolean } | null
): RailSection[] {
  return [
    {
      items: [
        { value: "overview", label: "Overview", icon: UserRound },
        // Their aeroplanes and their jobs, each a tab of its own (Tony, 2026-09-30), for the
        // people who may see the shop.
        ...(shop
          ? [
              { value: "aircraft", label: "Aircraft", icon: Plane, count: shop.aircraft },
              ...(shop.mayOpenJobs ? [{ value: "work-orders", label: "Work orders", icon: Wrench, count: shop.jobs }] : []),
              // Their account's papers (Murray spec section 16), for the same people as the jobs.
              ...(shop.mayOpenJobs ? [{ value: "files", label: "Files", icon: FileText, count: shop.files }] : []),
            ]
          : []),
      ],
    },
    ...(access.money
      ? [{ items: [{ value: ledgerOn ? "invoices" : "billing", label: "Invoices", icon: Receipt }] }]
      : []),
  ];
}

function sectionsFor(access: PersonViewAccess, ledgerOn: boolean): RailSection[] {
  const top = [
    { value: "overview", label: "Overview", icon: UserRound },
    ...(access.metrics || access.flights
      ? [{ value: "activity", label: "Activity", icon: CalendarClock }]
      : []),
  ];
  const billing =
    access.money && ledgerOn
      ? [
          { value: "ledger", label: "Ledger", icon: Wallet },
          { value: "invoices", label: "Invoices", icon: Receipt },
        ]
      : access.money || access.membership
        ? [{ value: "billing", label: "Billing", icon: Receipt }]
        : [];
  const rest = [
    ...(access.instruction
      ? [{ value: "training", label: "Training", icon: GraduationCap }]
      : []),
    ...(access.currencies || access.documents || access.approvedAircraft
      ? [{ value: "compliance", label: "Compliance", icon: FileCheck2 }]
      : []),
    // Last, and on its own: it is the only pane that changes what somebody can DO, rather
    // than reporting what they have done.
    ...(access.permissions
      ? [{ value: "permissions", label: "Permissions", icon: KeyRound }]
      : []),
  ];
  return [
    { items: top },
    ...(billing.length
      ? [
          access.money && ledgerOn
            ? { label: "Billing", items: billing }
            : { items: billing },
        ]
      : []),
    ...(rest.length ? [{ items: rest }] : []),
  ];
}

function PersonBody({
  ou,
  isSelf,
  access,
}: {
  ou: OrganizationUser;
  isSelf: boolean;
  access: PersonViewAccess;
}) {
  const navigate = useNavigate();
  const routeNavigate = Route.useNavigate();
  const { roles, rehydrate } = useAuth();
  const { tab } = Route.useSearch();
  const { range, setRange, window } = useDetailRange(90);
  const [editingRoles, setEditingRoles] = useState<OrganizationUser | null>(null);
  const ledgerOn = useOrgLedgerSettings().data?.enabled === true;

  //An aircraft owner the shop wrote down has never signed up. See sectionsForOwner.
  // An aircraft owner from outside the organization, signed up or not: since 2026-10-01 an owner
  // who signs in stays outside (they see only their own aircraft), so their record keeps the
  // owner layout rather than turning into a member's with schedules and training.
  const outsideParty = !!(ou as { external?: boolean }).external;
  const seesShop = canSeeShop(roles);
  // A member who owns an aircraft here is a customer of the shop too (Murray's staff own theirs).
  const owned = useOwnedAircraft(ou.id, { enabled: seesShop });
  const ownerJobs = useOwnerJobs(ou.id);
  const customerFiles = useCustomerFiles(ou.id, { enabled: outsideParty && canOpenWorkOrders(roles) });
  const sections = outsideParty
    ? sectionsForOwner(
        access,
        ledgerOn,
        seesShop ? { aircraft: owned.data?.length, jobs: ownerJobs.data?.length, files: customerFiles.data?.length, mayOpenJobs: canOpenWorkOrders(roles) } : null
      )
    : sectionsFor(access, ledgerOn);
  const allowed = sections.flatMap((s) => s.items.map((i) => i.value));
  let active = tab && allowed.includes(tab) ? tab : "overview";
  // Accounts roster and older links still use ?tab=billing. Ledger orgs land on
  // the ledger pane; invoice-only orgs keep the single Billing item.
  if (tab === "billing" && ledgerOn && access.money) active = "ledger";
  if ((active === "ledger" || active === "invoices") && !ledgerOn) {
    active = access.money || access.membership ? "billing" : "overview";
  }
  const pick = (next: string) => {
    void routeNavigate({ search: (prev) => ({ ...prev, tab: next }), replace: true });
  };
  const moneyPane = active === "billing" || active === "ledger" || active === "invoices";
  /**
   * Panes that own their own scroll container instead of scrolling with the page.
   *
   * Anything with a search or filter row at the top has to be one, or the control scrolls
   * away from the list it filters. Same reason the money panes are: `panelClass` on
   * Facilities is this exact shape, a non-scrolling flex child for the controls and a
   * `min-h-0 flex-1 overflow-y-auto` child for the rows.
   */
  const scrollingPane = moneyPane || active === "permissions" || active === "aircraft" || active === "work-orders";

  const name = memberName(ou);
  useDetailTitle(name);
  const subjectRoles = rolesOf(ou);
  //An owner's login is a synthetic `@…internal` placeholder, so the address to show is the
  //one the shop typed; and they hold no roles and cannot be given one until they join, so
  //the roles editor would only offer a change the server refuses. This page used to show
  //them "Active" with the placeholder address, while the People list had been fixed.
  const email = memberEmail(ou);
  const phone = formatPhone(ou.user?.details?.phone, ou.user?.details?.phoneCountry);

  return (
    <TableView className="gap-5">
      <TableView.Header>
        <DetailBack to="/people" label="People" />

        <DetailHeader
          media={
            <MemberPhoto
              orgUserId={ou.id}
              name={name}
              image={ou.profileImage}
              editable={(isSelf || isAdmin(roles)) && !ou.archivedAt}
              className="size-16"
              fallbackClassName="text-lg"
              onChanged={isSelf ? rehydrate : undefined}
            />
          }
          title={name}
          badges={
            <>
              {ou.archivedAt ? (
                <Badge variant="secondary">Archived</Badge>
              ) : outsideParty && !(ou as { claimedAt?: string | null }).claimedAt ? (
                <Badge variant="outline" title="On your roster so you can bill them. They cannot sign in.">
                  Not signed up
                </Badge>
              ) : ou.grounded ? (
                <Badge variant="danger">Grounded</Badge>
              ) : (
                <Badge variant="outline">Active</Badge>
              )}
              {outsideParty && <Badge variant="secondary">{seesShop && owned.data?.length === 0 ? "Customer" : "Aircraft owner"}</Badge>}
              {isSelf && <Badge variant="secondary">You</Badge>}
              {!outsideParty && (
                <RolesMenuBadge
                  roles={subjectRoles}
                  canEdit={access.manage}
                  onEdit={() => setEditingRoles(ou)}
                />
              )}
            </>
          }
          meta={
            <>
              {email && <MetaItem icon={Mail}>{email}</MetaItem>}
              {phone && <MetaItem icon={Phone}>{phone}</MetaItem>}
              {ou.identifier && <MetaItem icon={Hash}>{ou.identifier}</MetaItem>}
            </>
          }
          actions={
            (access.manage || access.ground || isSelf) && (
              <MemberRowActions
                ou={ou}
                showBook={isSelf}
                onEditRoles={setEditingRoles}
                onRemoved={() => void navigate({ to: "/people" })}
              />
            )
          }
        />

        {/* Archived is stated first and instead of the grounding banner: for a retired
            member the grounding is history, and the fact that matters on this page is
            that nothing you do here will reach them. */}
        {ou.archivedAt ? (
          <div className="rounded-lg border bg-muted/50 px-3.5 py-2.5 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">Archived {formatDate(ou.archivedAt)}.</span>{" "}
            They're off the roster, can't be booked, and receive no email or notifications from you.
            Their history is kept, return them to the roster to undo this.
          </div>
        ) : (
          ou.grounded && (
            <div className="rounded-lg border border-[color-mix(in_oklch,var(--destructive)_30%,transparent)] bg-[color-mix(in_oklch,var(--destructive)_10%,transparent)] px-3.5 py-2.5 text-[13px] text-destructive">
              {/* A student or renter is sent no reason for anybody else's grounding, so "none
                  recorded" would be untrue for them (lib/permissions seesMemberContacts). */}
              {(() => {
                const rawReason = ou.groundedReason?.trim();
                const displayReason = isSelf
                  ? rawReason
                  : staffGroundedReasonLabel(ou.groundedReason);
                const reason =
                  displayReason ||
                  (isSelf || seesMemberContacts(roles) ? "No reason recorded." : null);
                return reason ? (
                  <>
                    <span className="font-medium">Grounded:</span> {reason}
                  </>
                ) : (
                  <span className="font-medium">Grounded.</span>
                );
              })()}
            </div>
          )
        )}
      </TableView.Header>

      <div className={RAIL_ROW}>
        <SectionRail label="Member" sections={sections} value={active} onChange={pick} />

        <div
          data-doc-shot={
            active === "activity"
              ? "person-activity-tab"
              : active === "training"
                ? "person-training-card"
                : undefined
          }
          className={cn(
            "min-h-0 min-w-0 flex-1",
            scrollingPane
              ? "flex flex-col gap-4 overflow-hidden"
              : "space-y-4 overflow-y-auto"
          )}
        >
          {active === "overview" && outsideParty && <OwnerContactCard ou={ou} owned={owned.data} />}
          {active === "overview" && outsideParty && <CustomerDetailsCard orgUserId={ou.id} />}
          {/* What jobs billed to them are priced at, when it is not the shop's (staff at cost). Never
              their own: the server refuses a person their own customer record. */}
          {active === "overview" && outsideParty && canOpenWorkOrders(roles) && (
            <CustomerRatesCard orgUserId={ou.id} name={ou.user?.name ?? null} editable={isAdmin(roles)} />
          )}
          {active === "aircraft" && outsideParty && <OwnerAircraftList owned={owned.data ?? []} loading={owned.isPending} />}
          {active === "work-orders" && outsideParty && <OwnerWorkOrdersList rows={ownerJobs.data ?? []} loading={ownerJobs.isPending} />}
          {active === "files" && outsideParty && <CustomerFilesCard orgUserId={ou.id} />}

          {active === "overview" && !outsideParty && (
            <>
              <DetailCard title="Details">
                <KeyValueList>
                  <KeyValue label="Member ID" mono>
                    #{ou.id}
                  </KeyValue>
                  <KeyValue label="Identifier" mono>
                    {ou.identifier || "–"}
                  </KeyValue>
                  <KeyValue label="Joined">{formatDate(ou.createdAt, "MMMM d, yyyy")}</KeyValue>
                  <KeyValue label="Last active">
                    {formatDate(ou.user?.lastActiveAt, "MMM d, yyyy")}
                  </KeyValue>
                </KeyValueList>
              </DetailCard>

              {/* Renders itself only when the server returned contact details, the
                  instructor-of-that-student rule can't be evaluated client-side, so
                  the payload IS the permission answer. See PersonContact. */}
              <PersonContact ou={ou} isSelf={isSelf} />
              {/* A member who owns an aircraft is billed for shop work too. */}
              <PersonWorkOrders orgUserId={ou.id} onlyIfAny />
              {canOpenWorkOrders(roles) && !isSelf && ((owned.data?.length ?? 0) > 0 || (ownerJobs.data?.length ?? 0) > 0) && (
                <CustomerRatesCard orgUserId={ou.id} name={ou.user?.name ?? null} editable={isAdmin(roles)} />
              )}
            </>
          )}

          {/* Admin-only on the server too. Not for the person themselves: whether a
              customer is exempt is the school's decision, backed by a certificate it holds. */}
          {active === "overview" && isAdmin(roles) && <TaxExemptionCard orgUserId={ou.id} />}

          {active === "activity" && (access.metrics || access.flights) && (
            <>
              {/* The window drives every number below it, so it sits above them all
                  rather than inside one card, two cards measuring different windows on
                  one page is how a page stops being believed. */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px] text-muted-foreground">
                  {access.metrics
                    ? "Activity and billing over the selected window."
                    : "Flights over the selected window."}
                </p>
                <DateRangePicker value={range} onChange={setRange} />
              </div>

              {access.metrics && (
                <PersonMetrics
                  orgUserId={ou.id}
                  subjectRoles={subjectRoles}
                  range={window}
                  showMoney={access.money}
                />
              )}

              {access.flights ? (
                <PersonFlights
                  userId={ou.user?.id ?? null}
                  range={window}
                  canBookFor={!isSelf}
                />
              ) : (
                <DetailCard
                  title="Activity"
                  description="Flights, hours and billing for this member."
                >
                  <CardEmpty>
                    Your role doesn&apos;t include this member&apos;s flight log. Admins see
                    everything here; instructors and dispatchers see the flying.
                  </CardEmpty>
                </DetailCard>
              )}
            </>
          )}

          {moneyPane && (access.money || access.membership) && (
            <>
              {/* Membership above money on purpose: a club treasurer opening somebody's
                  record is usually here for "are they paid up as a member", and the dues they
                  owe are the reason half the invoices below exist. Renders nothing at an
                  organization with no membership plans. */}
              {/*
                Not for an aircraft owner the shop wrote down. A membership plan is a monthly
                charge on a member's own card, and the server refuses to put an outside party
                on one ("That person is an aircraft owner, not a member"). Offering "Add to a
                plan" here only led to that refusal.
              */}
              {access.membership && !outsideParty && (
                <div className="shrink-0">
                  <PersonMembership orgUserId={ou.id} canManage={access.membership} />
                </div>
              )}
              {access.money && active === "ledger" && (
                <PersonLedger
                  outsideParty={outsideParty}
                  orgUserId={ou.id}
                  isSelf={isSelf}
                  canManage={access.manage}
                />
              )}
              {access.money && (active === "invoices" || active === "billing") && (
                <PersonInvoices orgUserId={ou.id} isSelf={isSelf} fill />
              )}
            </>
          )}

          {active === "training" && access.instruction && (
            <>
              <PersonTraining ou={ou} isSelf={isSelf} />
              {/* Beside training, because the question "can they solo today?" is answered by an
                  endorsement and its expiry, not by a progress bar. */}
              <EndorsementsCard orgUserId={ou.id} isSelf={isSelf} />
              <Card>
                <MemberInstructionSection ou={ou} bare />
              </Card>
            </>
          )}

          {active === "compliance" &&
            (access.currencies || access.documents || access.approvedAircraft) && (
              <>
                {access.currencies && <PersonCurrencies ou={ou} isSelf={isSelf} />}
                {access.documents && <PersonDocuments ou={ou} isSelf={isSelf} />}
                {access.approvedAircraft && (
                  <PersonApprovedAircraft
                    userId={ou.user?.id ?? null}
                    isSelf={isSelf}
                    canManage={access.manage}
                  />
                )}
              </>
            )}

          {active === "permissions" && access.permissions && ou.id != null && (
            <PersonPermissions orgUserId={ou.id} />
          )}
        </div>
      </div>

      <EditRolesModal
        member={editingRoles}
        open={!!editingRoles}
        onOpenChange={(o) => !o && setEditingRoles(null)}
      />
    </TableView>
  );
}

function PageFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-5 pb-8">
      <DetailBack to="/people" label="People" />
      {children}
    </div>
  );
}
