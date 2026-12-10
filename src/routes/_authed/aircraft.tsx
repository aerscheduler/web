import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  MapPin,
  PlaneTakeoff,
  Plus,
  Sparkles,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchResourceHolds,
  pageRows,
  useCurrentJobs,
  useLocations,
  useMaintenanceReminders,
  usePlanesPage,
  useResources,
  useSquawks,
} from "@/features/queries";
import { TablePagination } from "@/components/table-pagination";
import { usePaging } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  canManageResources,
  canOpenWorkOrders,
  canSeeShop,
  canViewSquawks,
} from "@/lib/permissions";
import { returnToServiceDescription } from "@/lib/outstanding-holds";
import type { MaintenanceReminder, Resource } from "@/types/api";
import {
  AircraftCard,
  type AircraftActions,
  type AircraftCardHealth,
} from "@/components/aircraft/aircraft-card";
import { AircraftSilhouette } from "@/components/aircraft/aircraft-silhouette";
import { Badge } from "@/components/ui/badge";
import { DOCS_TOPICS, docsUrl } from "@/lib/docs-links";
import { AircraftListRow } from "@/components/aircraft/aircraft-list-row";
import { AircraftFormModal } from "@/components/aircraft/aircraft-form";
import { GroundModal } from "@/components/aircraft/ground-modal";
import { ApproveRentersSheet } from "@/components/aircraft/approve-renters-sheet";
import { PageHeader } from "@/components/page-header";
import { TableView } from "@/components/table-view";
import { ViewModeToggle, type ViewMode } from "@/components/view-mode-toggle";
import { ListSearchBar, type FacetDef } from "@/components/list-filters";
import { AIRCRAFT_CATEGORIES, label as vocabLabel } from "@/components/aircraft/vocabulary";
import { usePersistedState } from "@/hooks/use-persisted-state";
import {
  useListQueryState,
  asFacetInts,
  asFacetStrings,
  validateListSearch,
  type ListQueryState,
} from "@/lib/list-query-state";
import { CardGridSkeleton, EmptyState, ErrorState } from "@/components/states";
import { useConfirm } from "@/components/confirm-dialog";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const FACET_KEYS = ["grounded", "locationId"] as const;

/**
 * The school's own aeroplanes, or the customers' aeroplanes it is working on.
 *
 * A switch rather than a filter, because these are two different lists of two different
 * things: one is the fleet you fly and bill for, the other is work in the hangar that
 * belongs to somebody else. Filters narrow a list; this changes which list you are on.
 * It lives in the URL so a shop can keep the tab open on the work.
 */
type Scope = "fleet" | "shop";

export const Route = createFileRoute("/_authed/aircraft")({
  //`scope` is carried alongside the list state rather than inside it: it is not a facet,
  //and the list-state helpers would drop any key they do not recognise. Undefined for the
  //fleet so the ordinary case has a clean URL.
  validateSearch: (s): ListQueryState & { scope?: "shop" } => ({
    ...validateListSearch(s, [...FACET_KEYS]),
    //Only present when it is the shop, so `scope` stays OPTIONAL in the route's search
    //type. Returning `scope: undefined` makes the key required, and every existing
    //`<Link to="/aircraft">` in the product stops compiling.
    ...(s.scope === "shop" ? { scope: "shop" as const } : {}),
  }),
  component: AircraftPage,
});

function AircraftPage() {
  const locationsQ = useLocations();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const { roles } = useAuth();
  const routeSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const { search, setSearch, debouncedQ, facets, setFacets } = useListQueryState({
    storageKey: "aircraft",
    search: routeSearch,
    navigate: navigate as Parameters<typeof useListQueryState>[0]["navigate"],
    facetKeys: [...FACET_KEYS],
  });

  // A second navigate: `Route.useNavigate()` above is bound to this route's own
  // search params, which the detail route doesn't have.
  const goTo = useNavigate();

  const [view, setView] = usePersistedState<ViewMode>("view:aircraft", "grid");
  //A pilot never sees the shop, and never sees its tab. The server refuses the scope for
  //them too, so a hand-typed ?scope=shop lands on the fleet rather than on an error.
  const maySeeShop = canSeeShop(roles);
  const scope: Scope = maySeeShop && routeSearch.scope === "shop" ? "shop" : "fleet";
  const setScope = (next: Scope) =>
    void navigate({ search: (prev: Record<string, unknown>) => ({ ...prev, scope: next === "fleet" ? undefined : next }) });
  // DOES THIS SCHOOL DO SHOP WORK AT ALL? Almost none of them do, and a tab for a thing you
  // have never had is a question you have to answer every time you open the page. So the
  // second list appears once there is something in it, and until then the only trace of the
  // feature is one item in the Add menu.
  const shopProbe = useResources({ scope: "shop" }, { enabled: maySeeShop });
  const hasShopAircraft = (shopProbe.data?.length ?? 0) > 0;
  const showScopeTabs = maySeeShop && (hasShopAircraft || scope === "shop");

  const [addOpen, setAddOpen] = React.useState(false);
  //Which KIND the add form opens on. Set by where you clicked, not by a toggle inside it.
  const [addUse, setAddUse] = React.useState<"fleet" | "shop">("fleet");
  const [editing, setEditing] = React.useState<Resource | null>(null);
  const [grounding, setGrounding] = React.useState<Resource | null>(null);
  const [approving, setApproving] = React.useState<Resource | null>(null);
  const [inFlightOnly, setInFlightOnly] = React.useState(false);

  const locations = locationsQ.data ?? [];
  const locationIds = asFacetInts(facets.locationId);

  const categories = asFacetStrings(facets.category);

  const fleetFilter = {
    scope,
    q: debouncedQ,
    grounded: typeof facets.grounded === "boolean" ? facets.grounded : undefined,
    locationId: locationIds,
    //Comma-separated, matching how locationId travels. A school flying helicopters and
    //airplanes wants to look at one kind at a time.
    category: categories?.length ? categories.join(",") : undefined,
  };
  const paging = usePaging({ resetKey: fleetFilter });
  const q = usePlanesPage(fleetFilter, paging);
  // What each customer's aircraft is here for, if anything: the chip reads the job, not the
  // fact that the aircraft is a customer's. Only fetched on that tab, and only for the shop.
  // Jobs only for those who may open them; a dispatcher's chip then says "Customer aircraft".
  const jobs = useCurrentJobs({ enabled: scope === "shop" && canOpenWorkOrders(roles) });
  const jobFor = (id: number) => (scope === "shop" && jobs ? (jobs.get(id) ?? null) : undefined);
  const { rows: rawPlanes, total } = pageRows(q);
  const planes = React.useMemo(
    () =>
      inFlightOnly
        ? rawPlanes.filter((r) => {
            const p = r.type?.plane;
            return p != null && !p.grounded && p.rampedIn === false;
          })
        : rawPlanes,
    [rawPlanes, inFlightOnly]
  );
  const lcpIndex = planes.findIndex((p) => p.featuredImage);

  // Unfiltered fleet list so the quick-filter summary pills stay accurate and visible
  // even while a status filter is active.
  const allFleetQ = useResources({ scope: "fleet" }, { enabled: scope === "fleet" });
  const allFleetPlanes = React.useMemo(
    () => (allFleetQ.data ?? []).filter((r) => r.type?.plane != null),
    [allFleetQ.data]
  );

  const canSeeMaint = canViewSquawks(roles);
  const hasAnyFleet = total > 0 || allFleetPlanes.length > 0;
  const openSquawksQ = useSquawks({ resolved: false }, { enabled: canSeeMaint && hasAnyFleet });
  const remindersQ = useMaintenanceReminders({ resolved: false }, { enabled: canSeeMaint && hasAnyFleet });

  const healthByResourceId = React.useMemo(() => {
    if (!canSeeMaint) return null;
    const map = new Map<number, AircraftCardHealth>();
    for (const r of [...allFleetPlanes, ...rawPlanes]) {
      if (!map.has(r.id)) {
        map.set(r.id, { openSquawks: 0, groundingSquawks: 0, nextReminder: null });
      }
    }
    for (const sq of openSquawksQ.data ?? []) {
      const rid = sq.resource?.id;
      if (rid == null) continue;
      const entry = map.get(rid);
      if (!entry) continue;
      entry.openSquawks += 1;
      if (sq.grounding) entry.groundingSquawks += 1;
    }
    const remindersByResource = new Map<number, MaintenanceReminder[]>();
    for (const rem of remindersQ.data ?? []) {
      const rid = rem.resource?.id;
      if (rid == null || !rem.due) continue;
      if (rem.due.status === "resolved" || rem.due.status === "notApplicable") continue;
      const list = remindersByResource.get(rid) ?? [];
      list.push(rem);
      remindersByResource.set(rid, list);
    }
    for (const [rid, list] of remindersByResource) {
      const entry = map.get(rid);
      if (!entry) continue;
      list.sort((a, b) => (a.due?.urgency ?? 999) - (b.due?.urgency ?? 999));
      entry.nextReminder = list[0] ?? null;
    }
    return map;
  }, [canSeeMaint, allFleetPlanes, rawPlanes, openSquawksQ.data, remindersQ.data]);

  const fleetSummary = React.useMemo(() => {
    const source = allFleetPlanes.length > 0 ? allFleetPlanes : rawPlanes;
    if (scope !== "fleet" || source.length === 0) return null;
    let available = 0;
    let inFlight = 0;
    let grounded = 0;
    let openSquawks = 0;
    let dueSoonOrOverdue = 0;
    for (const r of source) {
      const p = r.type?.plane;
      if (!p) continue;
      if (p.grounded) grounded += 1;
      else if (p.rampedIn === false) inFlight += 1;
      else available += 1;
      const h = healthByResourceId?.get(r.id);
      if (h) {
        openSquawks += h.openSquawks;
        const st = h.nextReminder?.due?.status;
        if (st === "overdue" || st === "dueSoon") dueSoonOrOverdue += 1;
      }
    }
    return { total: source.length, available, inFlight, grounded, openSquawks, dueSoonOrOverdue };
  }, [scope, allFleetPlanes, rawPlanes, healthByResourceId]);

  const filtersActive =
    !!debouncedQ ||
    facets.grounded !== undefined ||
    inFlightOnly ||
    (categories?.length ?? 0) > 0 ||
    (locationIds?.length ?? 0) > 0;

  const facetDefs = React.useMemo<FacetDef[]>(
    () => [
      {
        kind: "boolean",
        key: "grounded",
        label: "Status",
        trueLabel: "Grounded",
        falseLabel: "Available",
      },
      {
        kind: "select",
        key: "category",
        label: "Category",
        allLabel: "All categories",
        multiple: true,
        options: AIRCRAFT_CATEGORIES.map((c) => ({ value: c, label: vocabLabel(c) })),
      },
      {
        kind: "select",
        key: "locationId",
        label: "Location",
        allLabel: "All locations",
        multiple: true,
        options: locations.map((l) => ({ value: String(l.id), label: l.name })),
      },
    ],
    [locations]
  );

  // A one-shot patch against an arbitrary id, since the shared hook is fixed-id. The
  // dedicated grounding route, NOT the generic resource PATCH this used to call: that one is
  // admin-only, so a technician could ground a tail from this menu and then get a 403 trying
  // to release it, and it writes `grounded` straight to the row, which never reaches
  // `ResourceService.unground` and so never told anyone holding a booking the tail was back.
  const unground = useMutation({
    mutationFn: (id: number) =>
      api<Resource>(`/resources/${id}/grounding`, { method: "PATCH", body: { grounded: false } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["resources"] }),
  });

  const actions: AircraftActions = {
    onEdit: (r) => setEditing(r),
    onApprove: (r) => setApproving(r),
    onDetails: (r) =>
      void goTo({ to: "/aircraft/$resourceId", params: { resourceId: String(r.id) } }),
    onToggleGround: async (r) => {
      const p = r.type?.plane;
      if (!p) return;
      if (p.grounded) {
        // The same question the aircraft record asks before a release. Fetched here rather
        // than subscribed to, so it costs two requests for the one tail somebody reached for
        // instead of two for every grounded row on the page.
        const outstanding = await fetchResourceHolds(qc, r.id).catch(() => null);
        const ok = await confirm({
          title: `Return ${p.tailNumber} to service?`,
          // A check that failed must not read as an all-clear: say nothing about what is
          // open rather than claiming nothing is.
          description: outstanding
            ? returnToServiceDescription(outstanding)
            : "This aircraft will be schedulable again.",
          confirmLabel: "Return to service",
          destructive: !!outstanding?.length,
        });
        if (!ok) return;
        unground.mutate(r.id, {
          onSuccess: () => toast.success(`${p.tailNumber} returned to service`),
          onError: (err) =>
            toast.error(err instanceof Error ? err.message : "Couldn't update aircraft"),
        });
      } else {
        setGrounding(r);
      }
    },
  };

  const openAdd = (use: "fleet" | "shop") => {
    setAddUse(use);
    setAddOpen(true);
  };

  // Creating aircraft is admin-only on the server; hide the trigger otherwise.
  //
  // THE BUTTON ADDS WHAT YOU ARE LOOKING AT. Adding one of the school's own aeroplanes is
  // the overwhelming case, so it is the click; a customer's aircraft is one item in a menu
  // beside it. The form no longer asks: it opens on the kind you chose here, which is also
  // how a school that has never done shop work never meets the idea at all.
  const addButton = !canManageResources(roles) ? null : !maySeeShop ? (
    <Button onClick={() => openAdd("fleet")}>
      <Plus className="size-4" /> Add aircraft
    </Button>
  ) : (
    <div className="flex items-center">
      <Button className="rounded-r-none" onClick={() => openAdd(scope === "shop" ? "shop" : "fleet")}>
        <Plus className="size-4" /> {scope === "shop" ? "Add customer aircraft" : "Add aircraft"}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="rounded-l-none border-l border-primary-foreground/25 px-2" aria-label="More ways to add an aircraft">
            <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="flex-col items-start gap-0.5" onSelect={() => openAdd("fleet")}>
            One of yours
            <span className="text-xs text-muted-foreground">Schedulable, and counted on your plan.</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="flex-col items-start gap-0.5" onSelect={() => openAdd("shop")}>
            A customer&rsquo;s aircraft
            <span className="text-xs text-muted-foreground">In your shop for maintenance. Not scheduled, not billed.</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <TableView>
      <TableView.Header>
        <PageHeader
          title="Aircraft"
          subtitle={
            q.data
              ? scope === "shop"
                ? `${total.toLocaleString()} customer ${total === 1 ? "aircraft" : "aircraft"}`
                : `${total.toLocaleString()} ${total === 1 ? "tail" : "tails"} in the fleet`
              : scope === "shop"
                ? "Aeroplanes you look after for somebody else"
                : "Your fleet"
          }
          actions={
            <>
              {(total > 0 || filtersActive) && (
                <ViewModeToggle value={view} onChange={setView} />
              )}
              {addButton}
            </>
          }
        />
        {/* Two lists, not one list with a filter: the fleet is what the school flies and
            bills for, the other is work in the hangar that belongs to somebody else.
            "Customer aircraft" rather than "In the shop", which is trade language for a
            place and says nothing about whose aeroplanes are in it. */}
        {showScopeTabs && (
          <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)}>
            <TabsList>
              <TabsTrigger value="fleet">Fleet</TabsTrigger>
              <TabsTrigger value="shop">Customer aircraft</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <ListSearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search tail, make, model…"
          aria-label="Search aircraft"
          facets={facetDefs}
          filterValues={facets}
          onFilterChange={setFacets}
        />
        {fleetSummary && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setInFlightOnly(false);
                if (facets.grounded === false && !inFlightOnly) {
                  setFacets({ ...facets, grounded: undefined });
                } else {
                  setFacets({ ...facets, grounded: false });
                }
              }}
              aria-pressed={facets.grounded === false && !inFlightOnly}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors",
                facets.grounded === false && !inFlightOnly
                  ? "border-primary/40 bg-primary/10 text-foreground"
                  : "border-border bg-muted/30 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              <span className="size-2 rounded-full bg-[var(--success)]" />
              <span className="tnum font-medium text-foreground">{fleetSummary.available}</span> available
            </button>
            {fleetSummary.inFlight > 0 && (
              <button
                type="button"
                onClick={() => {
                  const next = !inFlightOnly;
                  setInFlightOnly(next);
                  if (next && facets.grounded !== undefined) {
                    setFacets({ ...facets, grounded: undefined });
                  }
                }}
                aria-pressed={inFlightOnly}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors",
                  inFlightOnly
                    ? "border-primary/40 bg-primary/10 text-foreground"
                    : "border-border bg-muted/30 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
              >
                <span className="size-2 rounded-full bg-primary" />
                <span className="tnum font-medium text-foreground">{fleetSummary.inFlight}</span> in flight
              </button>
            )}
            {fleetSummary.grounded > 0 && (
              <button
                type="button"
                onClick={() => {
                  setInFlightOnly(false);
                  setFacets({ ...facets, grounded: facets.grounded === true ? undefined : true });
                }}
                aria-pressed={facets.grounded === true}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors",
                  facets.grounded === true
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-border bg-muted/30 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
              >
                <span className="size-2 rounded-full bg-destructive" />
                <span className="tnum font-medium text-destructive">{fleetSummary.grounded}</span> grounded
              </button>
            )}
            {canSeeMaint && fleetSummary.openSquawks > 0 && (
              <Link
                to="/maintenance"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <Wrench className="size-3" />
                <span className="tnum font-medium text-foreground">{fleetSummary.openSquawks}</span> open{" "}
                {fleetSummary.openSquawks === 1 ? "squawk" : "squawks"}
              </Link>
            )}
            {canSeeMaint && fleetSummary.dueSoonOrOverdue > 0 && (
              <Link
                to="/maintenance"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <AlertTriangle className="size-3 text-destructive" />
                <span className="tnum font-medium text-foreground">{fleetSummary.dueSoonOrOverdue}</span> inspection
                {fleetSummary.dueSoonOrOverdue === 1 ? "" : "s"} due
              </Link>
            )}
          </div>
        )}
      </TableView.Header>

      {q.isPending ? (
        <TableView.Body>
          <CardGridSkeleton />
        </TableView.Body>
      ) : q.isError ? (
        <Card className="flex flex-col min-h-0 flex-1">
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : total === 0 && !filtersActive ? (
        scope === "shop" ? (
          <Card className="flex flex-col min-h-0 flex-1">
            <EmptyState
              graphic="aircraft"
              title="No customer aircraft"
              body="Aircraft you are working on for somebody else live here. They keep their own inspections and history, they cannot be booked to fly, and they are not counted toward your plan."
              docs="work-on-a-customers-aircraft"
              action={addButton}
            />
          </Card>
        ) : (
          <FleetEmptyShowcase action={addButton} />
        )
      ) : planes.length === 0 ? (
        <Card className="flex flex-col min-h-0 flex-1">
          <EmptyState
            icon={PlaneTakeoff}
            title="No aircraft match"
            body="Try a different tail number, make, or model."
          />
        </Card>
      ) : (
        <>
          <TableView.Body>
            {view === "grid" ? (
              <div className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", q.isFetching && "opacity-60")}>
                {planes.map((r, i) => (
                  <AircraftCard
                    key={r.id}
                    r={r}
                    actions={actions}
                    priority={i === lcpIndex}
                    job={jobFor(r.id)}
                    health={healthByResourceId?.get(r.id)}
                  />
                ))}
              </div>
            ) : (
              <Card className={cn("divide-y divide-border overflow-hidden", q.isFetching && "opacity-60")}>
                {planes.map((r) => (
                  <AircraftListRow key={r.id} r={r} actions={actions} job={jobFor(r.id)} />
                ))}
              </Card>
            )}
          </TableView.Body>
          <TablePagination paging={paging} total={total} returned={planes.length} loading={q.isFetching} />
        </>
      )}

      <AircraftFormModal
        open={addOpen}
        onOpenChange={setAddOpen}
        locations={locations}
        //Adding while looking at the shop means adding a customer's aircraft.
        defaultUse={addUse}
      />
      <AircraftFormModal
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        resource={editing}
        locations={locations}
      />
      <GroundModal
        open={!!grounding}
        onOpenChange={(o) => !o && setGrounding(null)}
        resource={grounding}
      />
      <ApproveRentersSheet
        open={!!approving}
        onOpenChange={(o) => !o && setApproving(null)}
        resource={approving}
      />
    </TableView>
  );
}

const SAMPLE_FLEET_CARDS = [
  {
    tail: "N172SP",
    title: "2018 Cessna 172S",
    category: "Single-Engine Land",
    base: "KAPA",
    statusLabel: "Available",
    statusVariant: "success" as const,
    squawks: "No open squawks",
    inspection: "100-hr in 24.6 h",
    hobbs: "1,482.4",
    tach: "1,291.8",
    rate: "$175.00",
    per: "wet/Hobbs",
  },
  {
    tail: "N442PA",
    title: "2014 Piper PA-44 Seminole",
    category: "Multi-Engine Land",
    base: "KAPA",
    statusLabel: "In flight",
    statusVariant: "warning" as const,
    squawks: "1 open squawk",
    inspection: "Annual in 38 d",
    hobbs: "2,110.2",
    tach: "1,844.5",
    rate: "$320.00",
    per: "wet/Hobbs",
  },
];

function FleetEmptyShowcase({ action }: { action: React.ReactNode }) {
  const docsEntry = DOCS_TOPICS["add-an-aircraft"];

  return (
    <Card className="overflow-hidden p-6 sm:p-8">
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <Sparkles className="size-3.5 text-primary" />
            FAA N-number lookup built in
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Add your first aircraft
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              Type an N-number to pull make, model, and year automatically. Every aircraft anchors
              the dispatch schedule, inspection clocks, squawks, and hourly close-out billing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {action}
            {docsEntry && (
              <Button variant="ghost" size="sm" asChild>
                <a href={docsUrl(docsEntry.href)} target="_blank" rel="noreferrer">
                  How aircraft work
                </a>
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            <span>Example fleet view</span>
            <span>Replaces itself once you add a tail</span>
          </div>
          <div className="pointer-events-none grid select-none gap-3 sm:grid-cols-2" aria-hidden="true">
            {SAMPLE_FLEET_CARDS.map((card) => (
              <div
                key={card.tail}
                className="flex flex-col rounded-xl border border-dashed border-border/90 bg-muted/20 p-4 opacity-85"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge variant={card.statusVariant}>{card.statusLabel}</Badge>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-background/70 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                      <MapPin className="size-3" />
                      {card.base}
                    </span>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-lg font-bold tracking-tight text-foreground">
                      {card.tail}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{card.title}</div>
                    <div className="mt-2">
                      <span className="inline-flex rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                        {card.category}
                      </span>
                    </div>
                  </div>
                  <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/60 text-foreground/45">
                    <AircraftSilhouette categoryClass={card.category} className="h-9 w-10" />
                  </div>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    {card.squawks.startsWith("No ") ? (
                      <CheckCircle2 className="size-3 text-[var(--success)]" />
                    ) : (
                      <Wrench className="size-3 text-muted-foreground" />
                    )}
                    {card.squawks}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {card.inspection}
                  </span>
                </div>
                <div className="-mx-4 mt-3 flex items-end justify-between border-t border-border/60 px-4 pt-3 text-xs">
                  <div className="flex gap-3 text-muted-foreground">
                    <span>
                      <span className="tnum font-semibold text-foreground">{card.hobbs}</span> Hobbs
                    </span>
                    <span>
                      <span className="tnum font-semibold text-foreground">{card.tach}</span> tach
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="tnum font-semibold text-foreground">{card.rate}</span>{" "}
                    <span className="text-[11px] text-muted-foreground">{card.per}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
