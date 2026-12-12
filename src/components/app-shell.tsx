import { useEffect, useState, type ReactNode } from "react";
import { COMPOSE_ID, MessagesDockProvider, useMessagesDock } from "@/components/messages/messages-dock";
import { InboxMenu } from "@/components/nav/inbox-menu";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  BookOpen,
  CircleHelp,
  CalendarPlus,
  Check,
  ClipboardPlus,
  FilePlus2,
  PlaneTakeoff,
  ChevronsUpDown,
  LogOut,
  MessageCircle,
  Menu,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
  TerminalSquare,
  User as UserIcon,
  UserPlus,
  Wrench,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useRealtime } from "@/lib/realtime";
import {
  canCreateReservation,
  canManageBilling,
  canManageMembers,
  canManageResources,
  canOpenWorkOrders,
  canSelfBook,
  isAdmin,
  isStaff,
  isTechnician,
  selfBookableTypes,
} from "@/lib/permissions";
import { SidebarNav, useRecordRecentPage } from "@/components/nav/sidebar-nav";
import { CommandMenuProvider, CommandMenuSearch } from "@/components/command-menu";
import { ConfirmProvider } from "@/components/confirm-dialog";
import { DetailPanelOutlet, DetailPanelProvider } from "@/components/detail-panel";
import { QuickCreateProvider, useQuickCreate } from "@/components/quick-create";
import { LogoMark } from "@/components/logo";
import { ImpersonationBanner } from "@/components/developer/impersonation-banner";
import { DemoBanner } from "@/components/demo/demo-banner";
import { FeedbackModal } from "@/components/feedback/feedback-modal";
import { WhatsNewCard } from "@/components/whats-new/whats-new-card";
import { WhatsNewWindowHost } from "@/components/whats-new/whats-new-window";
import { whatsNewWindow } from "@/components/whats-new/whats-new-store";
import { useWhatsNew } from "@/features/whats-new";
import { initials } from "@/lib/utils";
import { armSecondPress, ROW_CONTROLS } from "@/lib/use-second-press";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InviteModal } from "@/components/people/invite-modal";
import { WorkOrderFormModal } from "@/components/maintenance/work-order-form-modal";
import { LogSquawkModal } from "@/components/maintenance/log-squawk-modal";
import { AircraftFormModal } from "@/components/aircraft/aircraft-form";
import { CreateInvoiceDialog } from "@/components/billing/create-invoice-dialog";
import { useLocations, useOwnerAircraft } from "@/features/queries";
import { RequestWorkModal } from "@/components/owner/owner-parts";
import type { OwnerAircraft } from "@/types/api";
import { useTheme } from "@/components/theme-provider";
import type { Theme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function AppShell({ children }: { children: ReactNode }) {
  // Recorded here rather than in the rail so history keeps accruing while the
  // rail is closed (mobile), nav lives in `components/nav/sidebar-nav`.
  useRecordRecentPage();

  const { organization } = useAuth();
  useOpenBookingOnDoubleClick();
  useRealtime({
    enabled: organization?.id != null,
    // `messages`: addressed per person on the server, so this socket hears only its own conversations.
    channels: ["notifications", "billing", "messages"],
    // While this console is in use, message pushes to the same person's phone hold off.
    presence: true,
    orgId: organization?.id ?? null,
  });

  return (
    <ConfirmProvider>
      <CommandMenuProvider>
        <QuickCreateProvider>
         <DetailPanelProvider>
          {/* Messages: the launcher and floating panel in the bottom-right of every page. */}
          <MessagesDockProvider>
          <SidebarProvider className="h-svh overflow-hidden print:h-auto print:overflow-visible">
            <AppSidebar />
            <SidebarEdgeToggle />
            <WhatsNewWindowHost />
            {/* Floats over the bottom-left corner on a desktop; inside the drawer on a phone. */}
            {organization && <WhatsNewCard placement="floating" />}
            {/* `min-w-0` as much as `min-h-0`: the inset is a flex item beside the
                rail and defaults to `min-width:auto`, so it will not shrink below its
                content's min-content width. The detail panel is a fixed 384px that
                cannot shrink, so without this the inset grows to rail + content +
                panel and the panel is silently clipped off the right of the window. */}
            <SidebarInset className="min-h-0 min-w-0 print:min-h-0 print:overflow-visible">
              {/* The detail panel is a sibling of the WHOLE content column, banners
                  and topbar included, so opening a record pushes the nav in beside
                  it rather than sliding under it. The panel then runs the full height
                  of the window and the topbar's right-hand icons stop sitting on top
                  of it. `min-h-0` here is what keeps `main` a bounded scroll container
                  once the panel is beside it. */}
              <div className="flex min-h-0 min-w-0 flex-1 print:block">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col print:block">
              {/* Above the topbar and inside the content column, the desktop rail
                  is `fixed`, so a banner spanning the full window would sit under
                  it and lose its first words. */}
              <ImpersonationBanner />
              <DemoBanner />
              <Topbar />
              {/* main is the scroll container; the content wrapper adapts per page:
                  • Normal pages → `min-h-full`: fills the viewport when short and
                    GROWS with tall content, so the py-8 bottom padding is always
                    honored on overflow (a fixed `h-full` box lets overflowing
                    content spill past its padding → last section touches the edge).
                  • Full-height table pages → a <TableView>/<DataTable fill> tags
                    itself `data-fill-page`; the :has() rule then switches the
                    wrapper to a DEFINITE `h-full` so the flex-1 table is bounded
                    and its rows scroll internally. (min-height alone is indefinite,
                    so the table would expand to full content and scroll the whole
                    page, the regression this rule prevents.)
                    md+ ONLY, and that gate is the point: a phone has no room to
                    spend on chrome, so a pinned header, a title, four stat cards,
                    a filter bar, can consume the whole viewport and leave the
                    bounded rows a two-line sliver (Billing's invoice list did
                    exactly that). Below md nothing is bounded, so the page simply
                    scrolls, which is what a phone wants anyway. */}
              {/* `min-w-0` matters as much as `min-h-0`: main is a flex item beside
                  the sidebar, and a flex item defaults to `min-width:auto`, so it
                  refuses to shrink below its content's min-content width. A page with
                  a wide table (Reports) then pushes main past the viewport, where the
                  wrapper's `overflow-hidden` silently CLIPS the right-hand columns
                  rather than letting them scroll. Shrinking is what lets each page's
                  own scroll container do its job, and it is equally what lets the
                  detail panel push the content in rather than sit on top of it. */}
              {/* A fill page hands its bottom padding to the fill column itself
                  (`md:pb-8` on <TableView>), so this wrapper drops its own, hence
                  `pb-0`. The wrapper is a fixed `h-full` box, and a column that
                  outgrows one (a header too tall to leave the table its floor)
                  paints straight past the wrapper's padding, which is how the last
                  row ended up flush against the window. Padding carried by the
                  overflowing element travels with it. Note this can't be solved by
                  moving the padding out to `main` either: a scroll container's end
                  padding is not re-applied after descendant overflow. */}
              <main className="min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto print:overflow-visible">
                {/* 1280px. This was briefly 1680, filling a 1920 monitor edge to edge,
                    and edge to edge turned out to be the problem: a header's title and
                    its buttons ended up a desk apart, and a table spread its columns
                    rather than showing more of them. The gutter is not wasted, the docked
                    record panel spends it. Keep in step with `PAGE_MAX_PX`. */}
                <div className="mx-auto flex min-h-full w-full min-w-0 max-w-[1280px] flex-col px-4 py-5 md:px-10 md:py-8 md:[&:has([data-fill-page])]:h-full md:[&:has([data-fill-page])]:pb-0 print:block print:h-auto print:max-w-none print:p-0">
                  {children}
                </div>
              </main>
              </div>
              {/* Deliberately OUTSIDE the max-w-[1280px] wrapper: on a wide monitor
                  the panel spends the empty gutter, so the list barely narrows.
                  Zero-width until a page docks a record into it. */}
              <DetailPanelOutlet />
              </div>
            </SidebarInset>
          </SidebarProvider>
          </MessagesDockProvider>
         </DetailPanelProvider>
        </QuickCreateProvider>
      </CommandMenuProvider>
    </ConfirmProvider>
  );
}


function AppSidebar() {
  const { organization } = useAuth();
  return (
    <Sidebar collapsible="offcanvas" className="print:hidden">
      <SidebarHeader className="px-2 py-2">
        <OrgSwitcher />
      </SidebarHeader>

      <SidebarContent>
        <SidebarNav />
      </SidebarContent>
      {/* What's new on a phone, at the foot of the drawer. On a desktop the card floats instead
          (rendered in AppShell). Renders nothing unless the server picks an update. */}
      <SidebarFooter className="empty:hidden">
        {organization && <WhatsNewCard placement="drawer" />}
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * Stripe-style collapse handle, a slim floating vertical line sitting a few px
 * to the right of the rail's border. Faintly visible at rest; on hover it tints
 * and grows a little, with a "Collapse" tooltip. When collapsed it sits flush at
 * the screen's left edge (flipping to "Expand") so it stays reachable. The hit
 * area is wider than the line for easy clicking. Desktop only; mobile uses the
 * topbar hamburger.
 */
function SidebarEdgeToggle() {
  const { state, toggleSidebar } = useSidebar();
  const collapsed = state === "collapsed";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          // Left edge of the (invisible, wider) hit area sits on the rail border;
          // pl-[3px] floats the visible line a few px into the content area.
          style={{ left: collapsed ? 0 : "var(--sidebar-width)" }}
          className="group/edge fixed top-1/2 z-30 hidden h-16 w-4 -translate-y-1/2 items-center justify-start pl-[3px] transition-[left] duration-200 ease-linear md:flex print:hidden"
        >
          <span className="h-7 w-[3px] rounded-full bg-border transition-all duration-150 group-hover/edge:h-9 group-hover/edge:bg-muted-foreground/70" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {collapsed ? "Expand" : "Collapse"}
      </TooltipContent>
    </Tooltip>
  );
}

function OrgSwitcher() {
  const { user, organization, organizations, switchOrg, logout, roles, isDeveloper } = useAuth();
  const { theme, setTheme } = useTheme();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [inviteOpen, setInviteOpen] = useState(false);
  const admin = isAdmin(roles);
  const canInvite = canManageMembers(roles);
  // Same reason as the rail's links: this menu lives INSIDE the mobile drawer,
  // so following one of these would leave the drawer over the page it opened.
  const { isMobile, setOpenMobile } = useSidebar();
  const dismiss = () => isMobile && setOpenMobile(false);
  const whatsNew = useWhatsNew({ enabled: organization != null });

  async function onSwitch(id: number) {
    if (id === organization?.id) return;
    await switchOrg(id);
    qc.clear();
    // Full reload to home, the new org's token drives a clean context, and "/"
    // routes to the right landing page (dashboard for staff, My day for members).
    window.location.assign("/");
  }

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                className="h-8 gap-2 py-1.5 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              >
                {/* Always-white tile so the navy wing stays visible in both themes.
                    `onLight` pins the light-surface mark; the default would swap to
                    the white-wing variant under `.dark` and that wing would vanish. */}
                <div className="flex aspect-square size-5 shrink-0 items-center justify-center overflow-hidden rounded-md border border-sidebar-border bg-white">
                  {organization?.profileImage ? (
                    <img
                      src={organization.profileImage}
                      alt={organization.name}
                      className="size-full object-cover"
                    />
                  ) : (
                    <LogoMark onLight className="size-full p-px" />
                  )}
                </div>
                <span className="truncate text-[13px] font-medium">
                  {organization?.name ?? "Personal logbook"}
                </span>
                <ChevronsUpDown className="ml-auto size-3.5 opacity-50" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-56" align="start" side="bottom" sideOffset={6}>
              {user?.email && (
                <>
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    {user.email}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              {admin && (
                <DropdownMenuItem asChild>
                  <Link to="/settings" onClick={dismiss}>
                    <Settings />
                    Settings
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link to="/me/profile" onClick={dismiss}>
                  <UserIcon />
                  Account
                </Link>
              </DropdownMenuItem>
              {canInvite && (
                <DropdownMenuItem
                  onClick={() => {
                    dismiss();
                    setInviteOpen(true);
                  }}
                >
                  <UserPlus />
                  Invite people
                </DropdownMenuItem>
              )}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  {theme === "dark" ? <Moon /> : theme === "light" ? <Sun /> : <Monitor />}
                  Theme
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup
                    value={theme}
                    onValueChange={(value) => setTheme(value as Theme)}
                  >
                    <DropdownMenuRadioItem value="light">
                      <Sun />
                      Light
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark">
                      <Moon />
                      Dark
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="system">
                      <Monitor />
                      System
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Switch organization</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-52">
                  {organizations.map((o) => (
                    <DropdownMenuItem
                      key={o.id}
                      onClick={() => void onSwitch(o.id)}
                      className="gap-2"
                    >
                      <div className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-card text-[10px] font-semibold">
                        {o.profileImage ? (
                          <img src={o.profileImage} alt="" className="size-full object-cover" />
                        ) : (
                          initials(o.name)
                        )}
                      </div>
                      <span className="truncate">{o.name}</span>
                      {o.id === organization?.id && <Check className="ml-auto size-4" />}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to={organization ? "/join" : "/onboarding"} onClick={dismiss}>
                      {organization ? "Join another organization" : "Join or create a school"}
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {organization && (
                <DropdownMenuItem asChild>
                  <Link to="/me/notifications" onClick={dismiss}>
                    <Bell />
                    Notification settings
                  </Link>
                </DropdownMenuItem>
              )}
              {whatsNew.data && whatsNew.data.entries.length > 0 && (
                <DropdownMenuItem
                  onClick={() => {
                    dismiss();
                    whatsNewWindow.open(null, "console_menu");
                  }}
                >
                  <Sparkles />
                  What's new
                  {whatsNew.data.unreadCount > 0 && (
                    <span className="ml-auto size-[7px] rounded-full bg-primary" aria-label={`${whatsNew.data.unreadCount} unread`} />
                  )}
                </DropdownMenuItem>
              )}
              {isDeveloper && (
                <DropdownMenuItem asChild>
                  <Link to="/developer" onClick={dismiss}>
                    <TerminalSquare />
                    Developer
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  logout();
                  qc.clear();
                  navigate({ to: "/login" });
                }}
              >
                <LogOut />
                Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
      {canInvite && <InviteModal open={inviteOpen} onOpenChange={setInviteOpen} />}
    </>
  );
}

function Topbar() {
  const { organization, roles, outsideOwner } = useAuth();
  const { openMessages } = useMessagesDock();
  const { toggleSidebar } = useSidebar();
  const { openNewReservation } = useQuickCreate();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // The + makes anything the person can make, not only bookings (Tony, 2026-09-30): each form
  // opens here over whatever page they are on, and mounts only while it is open.
  const [creating, setCreating] = useState<"workOrder" | "squawk" | "aircraft" | "invite" | "invoice" | null>(null);
  // Anybody who owns an aircraft here can ask the shop for work on it, from wherever they are.
  const ownedQ = useOwnerAircraft({ enabled: organization != null });
  const askable = (ownedQ.data ?? []).filter((a) => a.owns);
  const [asking, setAsking] = useState<OwnerAircraft | null>(null);
  const locationsQ = useLocations({ enabled: organization != null && creating === "aircraft" });
  const close = (o: boolean) => !o && setCreating(null);
  const make = {
    reservation: organization != null && isStaff(roles),
    book: organization != null && canSelfBook(roles),
    workOrder: organization != null && canOpenWorkOrders(roles),
    // Anybody who flies in an org can write up a squawk.
    squawk: organization != null,
    aircraft: organization != null && canManageResources(roles),
    invite: organization != null && canManageMembers(roles),
    invoice: organization != null && canManageBilling(roles),
  };

  return (
    <header className="sticky top-0 z-50 shrink-0 bg-background print:hidden">
      {/* Inner row shares the content's max-width + gutters so the search aligns
          with the page's left edge and the icons with its right edge. */}
      <div className="mx-auto flex h-12 w-full max-w-[1280px] items-center gap-2 px-4 md:px-10">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggleSidebar}
          aria-label="Open navigation"
          className="md:hidden"
        >
          <Menu className="size-4" />
        </Button>

        {/* Stripe-style search, results drop down from this field. Not for an aircraft owner
            from outside the organization: there is nothing of the school's to find. */}
        {outsideOwner ? <div className="flex-1" /> : <CommandMenuSearch />}

        <div className="flex-1" />

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Send feedback"
          onClick={() => setFeedbackOpen(true)}
        >
          <CircleHelp className="size-4" />
        </Button>
        {organization && <InboxMenu />}
        {organization && isAdmin(roles) && (
          <Button asChild variant="ghost" size="icon" aria-label="Settings">
            <Link to="/settings">
              <Settings className="size-4" />
            </Link>
          </Button>
        )}

        {/* Stripe-style accent quick-create: everything this person can make, grouped. For an
            outside owner that is one thing: asking the shop for work. */}
        {(!outsideOwner || askable.length > 0) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" aria-label="Create" className="ml-1 rounded-full">
              <Plus className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56">
            {!organization ? (
              <DropdownMenuItem asChild>
                <Link to="/me/logbook">
                  <BookOpen />
                  Open flight log
                </Link>
              </DropdownMenuItem>
            ) : outsideOwner ? (
              <RequestWorkItems aircraft={askable} onPick={setAsking} />
            ) : (
            <>
            {/* Messages is every member's, and the most everyday thing to start, so it leads,
                as in the app's + menu. Opens the panel on New message. */}
            <DropdownMenuItem onClick={() => openMessages(COMPOSE_ID)}>
              <MessageCircle />
              New message
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {(make.reservation || (make.book && canCreateReservation(roles))) && (
              <>
                <DropdownMenuLabel className="text-xs text-muted-foreground">Schedule</DropdownMenuLabel>
                {make.reservation && (
                  <DropdownMenuItem onClick={openNewReservation}>
                    <CalendarPlus />
                    New reservation
                  </DropdownMenuItem>
                )}
                {make.book && canCreateReservation(roles) && (
                  <DropdownMenuItem asChild>
                    <Link to="/me/book">
                      <CalendarPlus />
                      {/* A technician isn't booking a flight, they're pulling an
                          aircraft off the line. */}
                      {selfBookableTypes(roles).length === 1 && isTechnician(roles)
                        ? "Schedule maintenance"
                        : "Book a flight"}
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuLabel className="text-xs text-muted-foreground">Maintenance</DropdownMenuLabel>
            {make.workOrder && (
              <DropdownMenuItem onClick={() => setCreating("workOrder")}>
                <Wrench />
                Open a work order
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setCreating("squawk")}>
              <ClipboardPlus />
              Log a squawk
            </DropdownMenuItem>
            {make.aircraft && (
              <DropdownMenuItem onClick={() => setCreating("aircraft")}>
                <PlaneTakeoff />
                Add aircraft
              </DropdownMenuItem>
            )}
            {(make.invite || make.invoice) && <DropdownMenuSeparator />}
            {make.invite && (
              <DropdownMenuItem onClick={() => setCreating("invite")}>
                <UserPlus />
                Invite people
              </DropdownMenuItem>
            )}
            {make.invoice && (
              <DropdownMenuItem onClick={() => setCreating("invoice")}>
                <FilePlus2 />
                New invoice
              </DropdownMenuItem>
            )}
            {askable.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">Your aircraft</DropdownMenuLabel>
                <RequestWorkItems aircraft={askable} onPick={setAsking} />
              </>
            )}
            </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        )}
      </div>
      {creating === "workOrder" && <WorkOrderFormModal open onOpenChange={close} />}
      {creating === "squawk" && <LogSquawkModal open onOpenChange={close} />}
      {creating === "aircraft" && <AircraftFormModal open onOpenChange={close} locations={locationsQ.data ?? []} />}
      {creating === "invite" && <InviteModal open onOpenChange={close} />}
      {creating === "invoice" && <CreateInvoiceDialog open onOpenChange={close} />}
      {asking && <RequestWorkModal open onOpenChange={(o) => !o && setAsking(null)} aircraft={asking} />}
      <FeedbackModal open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </header>
  );
}

/** "Request work" in the + menu: straight to the form with one aircraft, a choice with several. */
function RequestWorkItems({ aircraft, onPick }: { aircraft: OwnerAircraft[]; onPick: (a: OwnerAircraft) => void }) {
  if (aircraft.length === 1) {
    return (
      <DropdownMenuItem onClick={() => onPick(aircraft[0])}>
        <Wrench />
        Request work on {aircraft[0].tailNumber ?? "your aircraft"}
      </DropdownMenuItem>
    );
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Wrench />
        Request work
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {aircraft.map((a) => (
          <DropdownMenuItem key={a.id} onClick={() => onPick(a)}>
            <span className="font-mono">{a.tailNumber ?? "Aircraft"}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/**
 * A double click on a booking, wherever one is drawn (the schedule's lanes, week and month grids,
 * an agenda row), opens the full booking, the page its panel links to: opening the panel only to
 * click through it was the slow way (Tony, 2026-09-30). One listener for every view, keyed on the
 * `data-reservation-id` the booking blocks carry. A double click on a control inside a block (its
 * menu) is that control's.
 */
function useOpenBookingOnDoubleClick() {
  const navigate = useNavigate();
  useEffect(() => {
    // The FIRST press names the booking: the first click opens the panel and the schedule moves
    // (or goes inert), so the second press may land anywhere (see use-second-press.ts).
    let disarm: (() => void) | null = null;
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.detail > 1) return;
      const target = e.target as Element | null;
      const block = target?.closest<HTMLElement>("[data-reservation-id]");
      const id = block?.dataset.reservationId;
      if (!block || !id) return;
      const control = target?.closest(ROW_CONTROLS);
      if (control && control !== block && block.contains(control)) return;
      disarm?.();
      disarm = armSecondPress(() => void navigate({ to: "/schedule/reservations/$reservationId", params: { reservationId: id } }));
    };
    document.addEventListener("mousedown", onMouseDown, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      disarm?.();
    };
  }, [navigate]);
}
