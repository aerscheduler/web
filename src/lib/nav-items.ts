import {
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarX2,
  ChartColumnBig,
  FileText,
  GraduationCap,
  Home,
  LayoutDashboard,
  Megaphone,
  MessagesSquare,
  MonitorPlay,
  PlaneTakeoff,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  TerminalSquare,
  User as UserIcon,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import type { Role } from "@/types/api";
import { canAccess, canOpenWorkOrders, canSelfBook, fixesAircraftOnly, isAdmin, isInstructor, isStaff } from "@/lib/permissions";
import { settingsSectionsFor } from "@/lib/settings-sections";
import { TRAINING_TABS } from "@/lib/training-sections";
import { MAINTENANCE_SECTIONS, WORK_ORDER_VIEWS } from "@/lib/maintenance-sections";
import { FACILITIES_TABS } from "@/lib/facilities-sections";
import { PROFILE_TABS } from "@/lib/profile-sections";
import { MY_TRAINING_TABS } from "@/lib/my-training-sections";
import { ME_SCHEDULE_TABS } from "@/lib/me-schedule-sections";
import { REPORTS_FIXED_PANES } from "@/lib/reports-sections";

export type NavIcon = typeof LayoutDashboard;
export type NavItem = {
  to: string;
  label: string;
  icon: NavIcon;
  /**
   * Other words for this page, for the command palette only, the rail never reads them.
   *
   * They exist because people search for what a page DOES, not what the tab is called:
   * "go no go" finds Compliance, ", syllabus" finds Training, ", squawk" finds Maintenance.
   * A page with no keywords is only findable by its own label, which for half this list
   * is a word the searcher would have to already know.
   */
  keywords?: string[];
};

/**
 * Every org-level destination, as ONE flat bucket in its default order. There
 * used to be four micro-groups here (Operations / Money / Compliance /
 * Maintenance), three of which held a single link, which reads as taxonomy
 * rather than navigation. The rail now shows the first five and tucks the rest
 * behind "More"; the split point is a position in this list, not a category, so
 * a user who drags Maintenance to the top simply gets it in their five.
 *
 * Order matters twice over: it is the out-of-the-box nav, and it is the fallback
 * position for any item a user hasn't explicitly placed (see `mergeNavOrder`).
 * Calendar and Reports sit together near the top, the board and the numbers
 * that follow from it, with Maintenance also in the visible five.
 */
const OPERATIONS: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, keywords: ["home", "overview", "today"] },
  {
    to: "/schedule",
    label: "Calendar",
    icon: CalendarDays,
    keywords: ["schedule", "flights", "bookings", "reservations", "ramp", "board", "dispatch"],
  },
  {
    to: "/reports",
    label: "Reports",
    icon: ChartColumnBig,
    keywords: ["utilization", "revenue", "metrics", "analytics", "saved views"],
  },
  {
    to: "/maintenance",
    label: "Maintenance",
    icon: Wrench,
    keywords: ["squawks", "defects", "grounded", "inspections", "reminders"],
  },
  { to: "/people", label: "People", icon: Users, keywords: ["members", "roster", "students", "instructors", "renters", "checkout", "approved aircraft"] },
  { to: "/aircraft", label: "Aircraft", icon: PlaneTakeoff, keywords: ["planes", "fleet", "resources", "n-number", "tail", "checkout", "approve members"] },
  { to: "/billing", label: "Billing", icon: Receipt, keywords: ["invoices", "payments", "money", "revenue"] },
  { to: "/compliance", label: "Go / No-Go", icon: ShieldCheck, keywords: ["gng", "go no go", "currency", "medical", "documents"] },
  {
    to: "/training",
    label: "Training",
    icon: GraduationCap,
    keywords: ["courses", "syllabus", "curriculum", "enrollments", "lessons", "part 141", "part 61", "endorsements"],
  },
  { to: "/facilities", label: "Facilities", icon: MonitorPlay, keywords: ["simulators", "classrooms", "rooms", "locations"] },
  {
    to: "/offerings",
    label: "Booking links",
    icon: CalendarRange,
    keywords: [
      "discovery",
      "discovery flight",
      "public booking",
      "offering",
      "offerings",
      "guest booking",
      "intro flight",
      "booking links",
    ],
  },
  { to: "/operations/announcements", label: "Announcements", icon: Megaphone, keywords: ["notices", "posts", "news"] },
  { to: "/operations/cancellations", label: "Cancellations", icon: CalendarX2, keywords: ["cancelled", "cancel", "no show"] },
  { to: "/audit-logs", label: "Audit Logs", icon: ScrollText, keywords: ["history", "who changed", "activity", "trail"] },
];

/**
 * The org bucket for these roles. Filtered through the same `canAccess`
 * (ROUTE_ACCESS) the route guards use, so the rail can never offer a link that
 * would bounce the user straight back out.
 */
export function operationsNav(roles: string[]): NavItem[] {
  return OPERATIONS.filter((item) => canAccess(item.to, roles as Role[]));
}

/**
 * The personal section, every member gets this, and it is deliberately NOT
 * reorderable or capped: it is short, and its whole value is that a pilot always
 * finds their own things in the same place. Payment methods and availability live
 * as tabs under Profile (the account menu at the foot of the rail owns that page).
 */
export function youNav(
  roles: string[],
  opts?: {
    ledgerBilling?: boolean;
    outsideOwner?: boolean;
    /** False for standalone personal-pilot accounts with no active organization yet. */
    hasOrganization?: boolean;
    /** Somebody who only fixes aircraft keeps Invoices when they have been billed (an aircraft they own here). */
    hasBills?: boolean;
    /** And Currencies when the organization has put them on one. */
    hasCurrencies?: boolean;
  }
): NavItem[] {
  // Standalone personal pilot (no active school/club): show personal logbook, Part 61 goals,
  // and a clear link to join or create an organization later.
  if (opts?.hasOrganization === false) {
    return [
      {
        to: "/me/logbook",
        label: "Flight log",
        icon: BookOpen,
        keywords: ["my hours", "logbook", "foreflight", "myflightbook", "currency", "8710", "import", "export"],
      },
      {
        to: "/me/training",
        label: "Part 61 goals",
        icon: GraduationCap,
        keywords: ["private pilot", "instrument", "commercial", "faa goal", "hours"],
      },
      {
        to: "/me/profile",
        label: "Profile",
        icon: UserIcon,
        keywords: ["account", "pin", "settings"],
      },
      {
        to: "/onboarding",
        label: "Join or start a school",
        icon: PlaneTakeoff,
        keywords: ["join", "organization", "school", "club", "setup"],
      },
    ];
  }
  const R = roles as Role[];
  // A technician who never flies here has no flight bills and no medical or flight review: the
  // two pages were always empty for them (none of the 9 in production had either, 2026-10-05).
  const shopOnly = fixesAircraftOnly(R);
  const invoices: NavItem = {
    to: "/me/invoices",
    // Ledger mode: the page is account balance + charges, not a Stripe invoice list.
    label: opts?.ledgerBilling ? "Billing" : "Invoices",
    icon: Wallet,
    keywords: ["my bill", "pay", "balance", "statement", "ledger", "invoices"],
  };
  // An aircraft owner from outside the organization: their home (their aircraft are on it) and
  // their bills. Nothing about flying, because they do not fly here.
  if (opts?.outsideOwner) {
    return [{ to: "/me", label: "Home", icon: Home, keywords: ["my home", "my plane", "my aircraft", "work orders", "request work"] }, invoices];
  }
  return [
    { to: "/me", label: "Home", icon: Home, keywords: ["my home", "personal"] },
    { to: "/me/schedule", label: "Schedule", icon: CalendarDays, keywords: ["my flights", "my bookings"] },
    // Only roles that can actually be seated on a booking, a pure dispatcher
    // books from the board, not here.
    ...(canSelfBook(R)
      ? [{ to: "/me/book", label: "Book", icon: CalendarPlus, keywords: ["book a flight", "new booking", "reserve", "open slots"] }]
      : []),
    ...(shopOnly
      ? []
      : [
          {
            to: "/me/logbook",
            label: "Flight log",
            icon: BookOpen,
            keywords: ["my hours", "logbook", "foreflight", "myflightbook", "hobbs", "export", "total time"],
          },
        ]),
    ...(shopOnly && !opts?.hasBills ? [] : [invoices]),
    // Only for people who can actually be on a syllabus. A dispatcher or technician
    // has no training record, and an empty page in their personal nav reads as broken.
    ...(R.includes("student") || R.includes("instructor")
      ? [
          {
            to: "/me/training",
            label: "My training",
            icon: GraduationCap,
            keywords: ["my record", "my course", "progress", "my endorsements", "lessons"],
          },
        ]
      : []),
    ...(shopOnly && !opts?.hasCurrencies
      ? []
      : [{ to: "/me/currencies", label: "Currencies", icon: ShieldCheck, keywords: ["my medical", "bfr", "flight review"] }]),
    { to: "/me/documents", label: "Documents", icon: FileText, keywords: ["my license", "certificate", "upload"] },
  ];
}

/**
 * Messages (2026-10-16). Not in the rail: the launcher in the bottom-right corner of every page
 * is the way in (components/messages/messages-dock.tsx). Listed off-rail so the command menu
 * still finds it; /messages opens the Messages modal over the current page.
 */
const MESSAGES: NavItem = {
  to: "/messages",
  label: "Messages",
  icon: MessagesSquare,
  keywords: ["chat", "dm", "direct message", "conversation", "talk to", "message instructor"],
};

/**
 * Destinations that never appear in the rail but that a user can land on and
 * want back quickly, this is most of what makes "Recent" worth having, since
 * the rail itself already holds the org pages.
 */
const OFF_RAIL: NavItem[] = [
  MESSAGES,
  { to: "/settings", label: "Settings", icon: Settings, keywords: ["preferences", "config", "organization", "school"] },
  {
    to: "/me/training",
    label: "My training",
    icon: GraduationCap,
    keywords: ["my record", "my course", "progress", "my endorsements"],
  },
  { to: "/settings/integrations/quickbooks", label: "QuickBooks", icon: Receipt, keywords: ["qbo", "intuit", "accounting", "sync"] },
  { to: "/notifications", label: "Notifications", icon: Bell, keywords: ["alerts", "inbox", "messages"] },
  { to: "/me/profile", label: "Profile", icon: UserIcon, keywords: ["my account", "name", "password", "contact details"] },
  { to: "/me/notifications", label: "Notification settings", icon: Bell, keywords: ["email preferences", "turn off", "unsubscribe"] },
  { to: "/developer", label: "Developer", icon: TerminalSquare, keywords: ["internal", "support tools", "log in as"] },
];

/**
 * Where each off-rail page sits, for a breadcrumb. The two on-rail lists get their
 * section from the rail itself ("Operations", ", You"); these are the leftovers, and they
 * belong in several different places.
 */
const OFF_RAIL_PATH: Record<string, string[]> = {
  "/settings": ["Settings"],
  "/settings/integrations/quickbooks": ["Settings", "Integrations", "QuickBooks"],
  "/notifications": ["You", "Notifications"],
  "/me/training": ["You", "My training"],
  "/me/profile": ["You", "Profile"],
  "/me/notifications": ["You", "Profile", "Notification settings"],
  "/developer": ["Developer"],
};

/** Everything addressable, longest path first so prefix matching prefers the leaf. */
const ALL_PAGES: NavItem[] = [
  ...OPERATIONS,
  ...youNav(["owner", "instructor"]),
  ...OFF_RAIL,
].sort((a, b) => b.to.length - a.to.length);

/**
 * One destination the command palette can offer, with a Stripe-style breadcrumb.
 *
 * `search` is what makes nested rails work: Settings, Training, Facilities and the rest
 * share one route per page and are told apart only by a search param, so a palette entry
 * has to carry that param or every one of them lands on the default pane.
 */
export type CommandPage = {
  to: string;
  label: string;
  icon: NavIcon;
  path: string[];
  keywords: string[];
  search?: Record<string, string>;
};

const asCommandPages = (items: NavItem[], section: string): CommandPage[] =>
  items.map((item) => ({
    to: item.to,
    label: item.label,
    icon: item.icon,
    path: OFF_RAIL_PATH[item.to] ?? [section, item.label],
    keywords: item.keywords ?? [],
  }));

/**
 * Every page this member can actually open, the palette's whole "Go to" list.
 *
 * Derived from the SAME registry the rail renders, deliberately: the palette used to keep
 * its own hand-written list of eight destinations, and by the time Training, Reports,
 * Maintenance, Facilities, Audit Logs, Announcements and the entire personal section had
 * shipped, none of them could be reached by searching for them. A page added above is
 * findable here for free; a list that has to be updated twice only ever gets updated once.
 *
 * Access is the rail's rule too (`canAccess` → ROUTE_ACCESS), so the palette can never
 * offer a link that bounces the user straight back out. `/developer` is the exception the
 * route guard owns rather than ROUTE_ACCESS, so the caller passes that answer in.
 */
function pageKey(page: CommandPage): string {
  return page.search ? `${page.to}?${new URLSearchParams(page.search)}` : page.to;
}

export function commandPages(
  roles: string[],
  opts: {
    isDeveloper: boolean;
    slotOffersEnabled?: boolean;
    ledgerBilling?: boolean;
    enterprise?: boolean;
    hasOrganization?: boolean;
  }
): CommandPage[] {
  if (opts.hasOrganization === false) {
    const personal: CommandPage[] = [
      {
        to: "/me/logbook",
        label: "Flight log",
        icon: BookOpen,
        path: ["You", "Flight log"],
        keywords: ["logbook", "hours", "currency", "8710", "foreflight", "myflightbook"],
      },
      {
        to: "/me/training",
        label: "Part 61 goals",
        icon: GraduationCap,
        path: ["You", "Part 61 goals"],
        keywords: ["faa", "goal", "private pilot", "instrument", "commercial", "hours"],
      },
      {
        to: "/me/profile",
        label: "Profile & account",
        icon: UserIcon,
        path: ["You", "Profile"],
        keywords: ["account", "security", "connected apps", "mcp", "password"],
      },
      {
        to: "/onboarding",
        label: "Join or create a school",
        icon: Building2,
        path: ["Organization", "Join or create a school"],
        keywords: ["school", "club", "organization", "join", "code"],
      },
    ];
    if (opts.isDeveloper) {
      personal.push({
        to: "/developer",
        label: "Developer",
        icon: TerminalSquare,
        path: ["Developer"],
        keywords: ["internal", "support tools"],
      });
    }
    return personal;
  }
  const R = roles as Role[];
  const pages = [
    ...asCommandPages(operationsNav(roles), "Operations"),
    ...asCommandPages(youNav(roles, { ledgerBilling: opts.ledgerBilling }), "You"),
    ...asCommandPages(
      OFF_RAIL.filter((item) => item.to !== "/developer" || opts.isDeveloper).filter((item) =>
        canAccess(item.to, R)
      ),
      "More"
    ),
  ];

  // `/me/training` is in both the personal nav and the off-rail list; the first wins.
  // Nested destinations share a path and differ by search params, so the key includes those.
  const seen = new Set<string>();
  const unique = pages.filter((page) => {
    const key = pageKey(page);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return [...unique, ...nestedCommandPages(R, opts.slotOffersEnabled !== false, opts.enterprise === true)];
}

/**
 * Nested rail/tab destinations that share a parent URL.
 *
 * Each parent page's access rule still applies (`canAccess` / role helpers), so the
 * palette never offers a pane the member cannot open. Settings established the pattern;
 * Training, Maintenance, Facilities, Reports, Profile and My training follow it.
 */
function nestedCommandPages(roles: Role[], slotOffersOn: boolean, enterprise: boolean): CommandPage[] {
  const out: CommandPage[] = [];

  if (canAccess("/settings", roles)) {
    // Admin-only panes (Plan) drop out for a member who reaches Settings on the
    // `manageOrgSettings` grant. The palette offering a destination that silently
    // redirects to Organization would read as a bug.
    out.push(...settingsPages(enterprise, isAdmin(roles)));
  }

  if (canAccess("/training", roles)) {
    for (const tab of TRAINING_TABS) {
      if (tab.canShow && !tab.canShow(roles)) continue;
      out.push({
        to: "/training",
        label: tab.label,
        icon: tab.icon,
        path: ["Operations", "Training", tab.label],
        keywords: ["training", ...(tab.keywords ?? [])],
        search: { tab: tab.value },
      });
    }
  }

  if (canAccess("/maintenance", roles)) {
    for (const section of MAINTENANCE_SECTIONS) {
      for (const view of section.items) {
        if (WORK_ORDER_VIEWS.includes(view.value) && !canOpenWorkOrders(roles)) continue;
        out.push({
          to: "/maintenance",
          label: view.label,
          icon: view.icon,
          // "Inspections › Inspections" says nothing twice: drop a view named like its section.
          path: ["Operations", "Maintenance", section.label, ...(view.label === section.label ? [] : [view.label])],
          keywords: ["maintenance", ...(view.keywords ?? [])],
          search: { view: view.value },
        });
      }
    }
  }

  if (canAccess("/facilities", roles)) {
    for (const tab of FACILITIES_TABS) {
      out.push({
        to: "/facilities",
        label: tab.label,
        icon: tab.icon,
        path: ["Operations", "Facilities", tab.label],
        keywords: ["facilities", ...(tab.keywords ?? [])],
        search: { tab: tab.value },
      });
    }
  }

  if (canAccess("/reports", roles)) {
    for (const pane of REPORTS_FIXED_PANES) {
      out.push({
        to: "/reports",
        label: pane.label,
        icon: pane.icon,
        path: ["Operations", "Reports", pane.label],
        keywords: ["reports", ...(pane.keywords ?? [])],
        search: { report: pane.value },
      });
    }
  }

  // Guests is a People facet, not a rail, but people search for it by name.
  if (canAccess("/people", roles) && (isStaff(roles) || isInstructor(roles))) {
    out.push({
      to: "/people",
      label: "Guests",
      icon: Users,
      path: ["Operations", "People", "Guests"],
      keywords: ["people", "guest", "visitor", "non member"],
      search: { type: "guests" },
    });
  }

  for (const tab of PROFILE_TABS) {
    if (tab.canShow && !tab.canShow(roles)) continue;
    if (tab.value === "standby" && !slotOffersOn) continue;
    out.push({
      to: "/me/profile",
      label: tab.label,
      icon: tab.icon,
      path: ["You", "Profile", tab.label],
      keywords: ["profile", ...(tab.keywords ?? [])],
      search: { tab: tab.value },
    });
  }

  // Slot offers used to be its own You-nav item; it is a Schedule tab now.
  for (const tab of ME_SCHEDULE_TABS) {
    if (tab.value === "schedule") continue;
    if (tab.value === "offers" && !slotOffersOn) continue;
    out.push({
      to: "/me/schedule",
      label: tab.label,
      icon: tab.icon,
      path: ["You", "Schedule", tab.label],
      keywords: ["schedule", ...(tab.keywords ?? [])],
      search: { tab: tab.value },
    });
  }

  // Same audience as the personal-nav My training link (student or instructor).
  if (roles.includes("student") || roles.includes("instructor")) {
    for (const tab of MY_TRAINING_TABS) {
      out.push({
        to: "/me/training",
        label: tab.label,
        icon: tab.icon,
        path: ["You", "My training", tab.label],
        keywords: ["my training", ...(tab.keywords ?? [])],
        search: { tab: tab.value },
      });
    }
  }

  return out;
}

/** Each Settings section as its own destination. See `CommandPage.search`. */
function settingsPages(enterprise: boolean, admin: boolean): CommandPage[] {
  return settingsSectionsFor(enterprise, admin).flatMap((section) =>
    section.tabs.map((tab) => ({
      to: "/settings",
      label: tab.label,
      icon: tab.icon,
      path: ["Settings", section.label, tab.label],
      keywords: ["settings", ...(tab.keywords ?? [])],
      search: { tab: tab.value },
    }))
  );
}

/**
 * Resolve a pathname to the page it belongs to, so Recent can name it. Sub-paths
 * fold into their page (`/settings/integrations/quickbooks` is its own entry;
 * `/settings/billing` folds into Settings), and `/me` only matches exactly:
 * every personal page starts with it.
 */
export function pageForPath(pathname: string): NavItem | null {
  return (
    ALL_PAGES.find(
      (p) => p.to === pathname || (p.to !== "/me" && pathname.startsWith(`${p.to}/`))
    ) ?? null
  );
}

/** Is `pathname` on the page `to` owns? Mirrors `pageForPath`'s prefix rule. */
export function isNavItemActive(to: string, pathname: string): boolean {
  if (to === "/me") return pathname === "/me";
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * Apply a user's saved order to the items they can actually see.
 *
 * Saved order is a list of paths, not the items themselves, so it survives roles
 * changing and pages coming and going. Anything the user has never placed
 * (a page we ship after they last dragged something) falls back to its default
 * position rather than being dumped at the end, which is what keeps a new
 * top-priority page from landing in "More" for every existing user.
 */
export function mergeNavOrder(items: NavItem[], order: string[]): NavItem[] {
  if (order.length === 0) return items;

  const placed = order.filter((to) => items.some((i) => i.to === to));
  const rest = items.filter((i) => !placed.includes(i.to));
  const merged = placed.map((to) => items.find((i) => i.to === to)!);

  // Re-insert unplaced items at their default index, so their neighbours are the
  // ones we shipped them next to.
  for (const item of rest) {
    const defaultIndex = items.indexOf(item);
    const before = items.slice(0, defaultIndex).map((i) => i.to);
    const at = merged.findIndex((i) => !before.includes(i.to));
    merged.splice(at === -1 ? merged.length : at, 0, item);
  }
  return merged;
}

/** Immutably move `from` → `to` in an array. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length) return list;
  const next = list.slice();
  const [moved] = next.splice(from, 1);
  next.splice(Math.min(to, next.length), 0, moved!);
  return next;
}

/** How many org links show before "More" takes over. */
export const NAV_VISIBLE_COUNT = 5;
