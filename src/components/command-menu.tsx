import * as React from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  ChevronRight,
  ExternalLink,
  Loader2,
  LogOut,
  Search as SearchIcon,
  X,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { isDeveloperSync, useAuth } from "@/lib/auth";
import { shortcutLabel } from "@/lib/platform";
import { commandPages, type CommandPage } from "@/lib/nav-items";
import { orgCan } from "@/lib/entitlements";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTimeZone } from "@/lib/use-timezone";
import {
  useGlobalSearch,
  useOrgLedgerSettings,
  useTimeZonePreferences,
} from "@/features/queries";
import { highlightMatch } from "@/lib/highlight-match";
import {
  docsResultPath,
  docsResultUrl,
  docsSnippet,
  loadDocsIndex,
  openDocsPage,
  searchDocs,
  type DocsSearchEngine,
  type DocsSearchRecord,
} from "@/lib/docs-search";
import {
  SEARCH_TYPE_ICON,
  SEARCH_TYPE_LABEL,
  SEARCH_TYPE_ORDER,
  searchLinkFor,
} from "@/lib/search-links";
import type { Role, SearchEntityType, SearchResult } from "@/types/api";
import { cn } from "@/lib/utils";

type CommandMenuContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
};

const CommandMenuContext = React.createContext<CommandMenuContextValue | null>(null);

/** Access the global search (e.g. ⌘K from anywhere). */
export function useCommandMenu() {
  const ctx = React.useContext(CommandMenuContext);
  if (!ctx) throw new Error("useCommandMenu must be used within CommandMenuProvider");
  return ctx;
}

/**
 * How many "Go to" hits to show at once.
 *
 * There are now dozens of destinations (every rail page, the personal section, and each
 * nested Settings / Training / Maintenance / Facilities / Profile pane), so an unbounded
 * list buries the record hits under a wall of pages the moment somebody types a common
 * letter. Ranked by how well they match (see {@link rankPages}) and cut here.
 */
const NAV_RESULT_LIMIT = 5;

/**
 * Stripe-style suggested filters. Selecting one scopes `GET /search` to that
 * type (already supported server-side). Keywords drive when the suggestion
 * appears as you type, same idea as Stripe surfacing `date:` for "da".
 */
const TYPE_FILTERS: {
  type: SearchEntityType;
  syntax: string;
  description: string;
  keywords: string[];
}[] = [
  {
    type: "person",
    syntax: "people:",
    description: "search people only",
    keywords: ["people", "person", "member", "student", "instructor"],
  },
  {
    type: "resource",
    syntax: "aircraft:",
    description: "search aircraft only",
    keywords: ["aircraft", "plane", "fleet", "resource", "n-number"],
  },
  {
    type: "reservation",
    syntax: "flights:",
    description: "search by people, aircraft, or type",
    keywords: ["flight", "flights", "reservation", "booking", "schedule", "dual", "solo", "instruction"],
  },
  {
    type: "flight_log",
    syntax: "logbook:",
    description: "search personal flight log entries",
    keywords: ["logbook", "log", "flight log", "tail", "route", "icao", "hours", "foreflight"],
  },
  {
    type: "workorder",
    syntax: "jobs:",
    description: "search work orders only",
    // Lower case: the typed prefix is lower-cased before it is compared.
    keywords: ["work order", "work orders", "job", "jobs", "wo", "shop"],
  },
  {
    type: "squawk",
    syntax: "squawks:",
    description: "search squawks only",
    keywords: ["squawk", "squawks", "maintenance", "defect"],
  },
  {
    type: "currency",
    syntax: "currencies:",
    description: "search currencies only",
    keywords: ["currency", "currencies", "medical", "bfr", "endorsement"],
  },
  {
    type: "document",
    syntax: "documents:",
    description: "search documents only",
    keywords: ["document", "documents", "license", "cert"],
  },
  {
    type: "announcement",
    syntax: "announcements:",
    description: "search announcements only",
    keywords: ["announcement", "announcements", "news"],
  },
  {
    type: "location",
    syntax: "locations:",
    description: "search locations only",
    keywords: ["location", "locations", "facility", "airport", "base"],
  },
  {
    type: "rating",
    syntax: "ratings:",
    description: "search ratings only",
    keywords: ["rating", "ratings", "rate", "rates"],
  },
  {
    type: "enrollment",
    syntax: "training:",
    description: "search training records",
    keywords: ["training", "enrollment", "enrollments", "record", "records", "progress", "student"],
  },
  {
    type: "course",
    syntax: "courses:",
    description: "search courses only",
    keywords: ["course", "courses", "syllabus", "syllabi", "curriculum", "part 141", "part 61"],
  },
  {
    type: "endorsement",
    syntax: "endorsements:",
    description: "search endorsements only",
    keywords: ["endorsement", "endorsements", "solo", "signoff", "sign off", "61.65"],
  },
];

/** Parse `people: jane` → { type: person, text: "jane" }. */
function parseTypedQuery(raw: string): { typeFilter: SearchEntityType | null; text: string } {
  const trimmed = raw.trim();
  const match = /^([a-z][\w-]*):\s*(.*)$/i.exec(trimmed);
  if (!match) return { typeFilter: null, text: raw };

  const prefix = match[1]!.toLowerCase();
  const rest = match[2] ?? "";
  const filter = TYPE_FILTERS.find(
    (f) =>
      f.syntax.replace(":", "").toLowerCase() === prefix ||
      f.keywords.some((k) => k === prefix) ||
      SEARCH_TYPE_LABEL[f.type].toLowerCase() === prefix
  );
  if (!filter) return { typeFilter: null, text: raw };
  return { typeFilter: filter.type, text: rest };
}

/**
 * `Jul 28` this year, `Jan 30, 2028` in any other.
 *
 * The console's short format drops the year, which is fine on a schedule you're
 * already looking at but wrong here: a medical "Expires Jan 30" reads as weeks
 * away when it is really two years out. The year appears only when it changes
 * the answer, so the common case stays short.
 */
function formatResultDate(iso: string, timeZone: string): string {
  const date = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = { timeZone, month: "short", day: "numeric" };
  try {
    const thisYear = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(new Date());
    const thatYear = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(date);
    if (thisYear !== thatYear) opts.year = "numeric";
    return new Intl.DateTimeFormat("en-US", opts).format(date);
  } catch {
    // An unknown zone (a stale row, a typo in org settings) must not blank the row.
    return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: undefined, year: "numeric" }).format(date);
  }
}

/**
 * How each server-sent badge should read. Grounded and expired are hard stops;
 * an open squawk is work outstanding; cancelled is neither, it's just a state,
 * and colouring it red implies something went wrong when usually nothing did.
 */
const BADGE_VARIANT: Record<string, React.ComponentProps<typeof Badge>["variant"]> = {
  Grounded: "danger",
  Expired: "danger",
  Expiring: "warning",
  "Not signed off": "warning",
  Open: "warning",
  Resolved: "warning",
  Verified: "success",
  Cancelled: "outline",
  // Training. Graduating is the good ending and reads as one; the other three are states
  // rather than problems, a terminated enrollment is a record, not a failure to fix.
  Graduated: "success",
  "In training": "secondary",
  Terminated: "outline",
  Transferred: "outline",
  Archived: "outline",
};

/**
 * The pages matching `q`, best first.
 *
 * Every token has to match SOMETHING (label, breadcrumb or keyword), so "booking pref"
 * finds Booking preferences and "xyz booking" finds nothing. Ranking then decides which
 * five survive: a page whose own name starts with what you typed beats one that merely
 * mentions it in a keyword, which is what stops "cost" offering Settings → Billing above
 * Settings → Cost splitting.
 *
 * With no query at all this is the browse list, and it stays in registry order, the rail's
 * own order, so the first things offered are the first things on screen.
 */
function rankPages(pages: CommandPage[], q: string): CommandPage[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return pages.slice(0, NAV_RESULT_LIMIT);

  const tokens = needle.split(/\s+/).filter(Boolean);

  const scored = pages
    .map((page, index) => {
      const label = page.label.toLowerCase();
      const hay = [page.label, ...page.path, ...page.keywords].join(" ").toLowerCase();
      if (!tokens.every((token) => hay.includes(token))) return null;

      const score =
        label === needle ? 0 : label.startsWith(needle) ? 1 : label.includes(needle) ? 2 : hay.startsWith(needle) ? 3 : 4;
      return { page, score, index };
    })
    .filter((entry): entry is { page: CommandPage; score: number; index: number } => entry !== null);

  return scored
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, NAV_RESULT_LIMIT)
    .map((entry) => entry.page);
}

/**
 * Owns ⌘K open state. The actual Stripe-style search bar lives in the topbar
 * via {@link CommandMenuSearch}, this provider only shares open/close.
 */
export function CommandMenuProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <CommandMenuContext.Provider value={{ open, setOpen }}>
      {children}
    </CommandMenuContext.Provider>
  );
}

/**
 * Stripe-style search: sits in the topbar on desktop (dropdown), and goes
 * full-screen on mobile so the keyboard + results have room.
 */
export function CommandMenuSearch() {
  const { open, setOpen } = useCommandMenu();
  const isMobile = useIsMobile();
  const [query, setQuery] = React.useState("");
  /** Scopes search to one entity type, from a suggested filter or `people:` syntax. */
  const [typeFilter, setTypeFilter] = React.useState<SearchEntityType | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { logout, organization, roles, orgUserId } = useAuth();
  const R = roles as Role[];
  const ledgerQ = useOrgLedgerSettings({ enabled: open && !!organization });
  const ledgerBilling = ledgerQ.data?.enabled === true;
  const tz = useTimeZone();
  // "Show the schedule in my zone" is an explicit opt-out of airport time, and it
  // has to win over a reservation's own zone, otherwise the palette quietly
  // contradicts the board the member is looking at.
  const prefersOwnZone = useTimeZonePreferences({ enabled: organization != null }).data?.scheduleTimeZoneMode === "user";
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Promote `people: jane` into a People chip + query "jane" so the syntax
  // doesn't sit duplicated next to the chip (org members only).
  React.useEffect(() => {
    if (!organization || typeFilter) return;
    const { typeFilter: parsed, text } = parseTypedQuery(query);
    if (!parsed) return;
    setTypeFilter(parsed);
    setQuery(text);
  }, [organization, query, typeFilter]);

  // Closing should reset; opening should focus the field (⌘K from anywhere).
  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setTypeFilter(null);
      return;
    }
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  // The help documentation, fetched from the public site the first time the
  // palette opens and kept for the rest of the session. Off the critical path
  // on purpose: it is a few hundred KB from another origin, so it loads beside
  // the palette rather than in front of it, and a failure (www down, an offline
  // laptop, a missing CORS header) leaves the group absent and everything else
  // working. Never surfaced as an error, because nobody opened search to hear
  // about the marketing site.
  const [docsEngine, setDocsEngine] = React.useState<DocsSearchEngine | null>(null);
  React.useEffect(() => {
    if (!open || docsEngine) return;
    let cancelled = false;
    loadDocsIndex()
      .then((engine) => {
        if (!cancelled) setDocsEngine(engine);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, docsEngine]);

  // Lock background scroll while the mobile full-screen sheet is up.
  React.useEffect(() => {
    if (!open || !isMobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, isMobile]);

  const highlightQuery = query.trim();

  // One server call behind everything below. Debounced so a fast typist sends
  // a handful of requests rather than one per keystroke; `enabled` keeps the
  // palette from fetching on pages where it was never opened.
  const debouncedQuery = useDebouncedValue(query, 200);
  const debouncedFilter = useDebouncedValue(typeFilter, 200);
  const search = useGlobalSearch(
    debouncedQuery,
    debouncedFilter ? { types: [debouncedFilter] } : undefined,
    { enabled: open }
  );

  const run = React.useCallback(
    (fn: () => void) => {
      setOpen(false);
      fn();
    },
    [setOpen]
  );

  const openResult = React.useCallback(
    (result: SearchResult) => {
      const link = searchLinkFor(result, orgUserId);
      run(() =>
        navigate({
          to: link.to,
          // People and aircraft resolve to a detail route, which needs its path
          // param, without this the palette navigates to a literal `$orgUserId`.
          ...(link.params ? { params: link.params } : {}),
          ...(link.search ? { search: link.search } : {}),
        } as Parameters<typeof navigate>[0])
      );
    },
    [navigate, orgUserId, run]
  );

  /**
   * A documentation hit opens in a NEW TAB.
   *
   * These pages live on www, not in the console, so navigating to one would
   * unload the app: the half-filled reservation somebody was on when the
   * question came up, plus every query in the cache. The question is usually
   * asked mid-task, and the answer is meant to be read beside the task.
   */
  const openDocsResult = React.useCallback(
    (record: DocsSearchRecord) => {
      run(() => openDocsPage(docsResultUrl(record)));
    },
    [run]
  );

  const applyFilter = React.useCallback((type: SearchEntityType) => {
    setTypeFilter(type);
    // Clear the typed hint ("peo"), the chip is the filter now.
    setQuery("");
  }, []);

  const clearFilter = React.useCallback(() => {
    setTypeFilter(null);
  }, []);

  // Group hits by type, in the palette's display order rather than the server's.
  const grouped = React.useMemo(() => {
    const byType = new Map<SearchEntityType, SearchResult[]>();
    for (const result of search.data?.results ?? []) {
      const list = byType.get(result.type);
      if (list) list.push(result);
      else byType.set(result.type, [result]);
    }
    return SEARCH_TYPE_ORDER.filter((type) => byType.has(type)).map((type) => ({
      type,
      results: byType.get(type)!,
    }));
  }, [search.data]);

  const typed = highlightQuery.length > 0;
  const permittedTypes = search.data?.types ?? SEARCH_TYPE_ORDER;

  // Every page this member can open, from the same registry the rail renders.
  const pages = React.useMemo(
    () =>
      commandPages(R, {
        isDeveloper: isDeveloperSync(),
        slotOffersEnabled: organization?.slotOfferSettings?.enabled !== false,
        ledgerBilling,
        enterprise: orgCan(organization, "api"),
        hasOrganization: organization != null,
      }),
    [R, organization, ledgerBilling]
  );
  const navItems = React.useMemo(() => rankPages(pages, highlightQuery), [pages, highlightQuery]);

  // Suggested filters: keyword prefix match (Stripe "da" → date:), limited to
  // types this caller may actually search. Hidden once a filter is already on.
  const suggestedFilters = React.useMemo(() => {
    if (!organization || typeFilter || !typed) return [];
    const q = highlightQuery.toLowerCase();
    return TYPE_FILTERS.filter((f) => {
      if (!permittedTypes.includes(f.type)) return false;
      const labels = [f.syntax.replace(":", ""), SEARCH_TYPE_LABEL[f.type].toLowerCase(), ...f.keywords];
      return labels.some((k) => k.startsWith(q));
    }).slice(0, 4);
  }, [typeFilter, typed, highlightQuery, permittedTypes]);

  /**
   * Documentation hits, and only once something has been typed.
   *
   * A type chip suppresses them: `people: jane` is an explicit "only people",
   * and answering it with an article is the palette arguing with the filter.
   * Single letters are skipped too, since prefix matching makes "b" match a
   * third of the corpus and the org's own records are what matter first.
   */
  const docsResults = React.useMemo(
    () =>
      docsEngine && !typeFilter && highlightQuery.length >= 2
        ? searchDocs(docsEngine, highlightQuery)
        : [],
    [docsEngine, typeFilter, highlightQuery]
  );

  const hasResults = grouped.length > 0;
  const actionQ = highlightQuery.toLowerCase();
  const showActions =
    !typed || "sign out".includes(actionQ) || "logout".includes(actionQ) || "signout".includes(actionQ);
  // Only claim "nothing found" once the answer is actually in, a debounce gap
  // would otherwise flash "No results" over hits that are one tick away.
  const settled = !search.isFetching;
  const showEmpty =
    settled &&
    !hasResults &&
    navItems.length === 0 &&
    suggestedFilters.length === 0 &&
    docsResults.length === 0 &&
    !showActions;

  const browsing = !typed && !typeFilter;

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    // Backspace on an empty query clears the type chip, same muscle
    // memory as Stripe/Notion filter tokens.
    if (e.key === "Backspace" && query === "" && typeFilter) {
      e.preventDefault();
      clearFilter();
    }
  };

  const results = (
    <SearchResults
      showEmpty={showEmpty}
      typed={typed}
      highlightQuery={highlightQuery}
      suggestedFilters={suggestedFilters}
      navItems={navItems}
      grouped={grouped}
      docsResults={docsResults}
      browsing={browsing}
      showActions={showActions}
      fallbackZone={tz.zone}
      prefersOwnZone={prefersOwnZone}
      onApplyFilter={applyFilter}
      onNavigate={(page) =>
        run(() =>
          navigate({
            to: page.to,
            // Nested panes share one route and differ only by a search param.
            ...(page.search ? { search: page.search } : {}),
          } as Parameters<typeof navigate>[0])
        )
      }
      onOpenResult={openResult}
      onOpenDocs={openDocsResult}
      onSignOut={() =>
        run(() => {
          logout();
          qc.clear();
          navigate({ to: "/login" });
        })
      }
    />
  );

  const filterChip = typeFilter ? (
    <button
      type="button"
      onClick={clearFilter}
      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/15"
    >
      {SEARCH_TYPE_LABEL[typeFilter]}
      <X className="size-3 opacity-70" />
    </button>
  ) : null;

  // , ,  Mobile: topbar trigger + full-screen sheet , , 
  if (isMobile) {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Search"
          className="flex h-8 w-full max-w-xs items-center gap-2 rounded-md bg-muted/70 px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted"
        >
          <SearchIcon className="size-4 shrink-0" />
          <span className="flex-1 text-left">Search</span>
        </button>

        {open &&
          createPortal(
            <div
              className="fixed inset-0 z-50 flex flex-col bg-background"
              style={{ paddingTop: "env(safe-area-inset-top)" }}
              role="dialog"
              aria-modal="true"
              aria-label="Search"
            >
              <Command shouldFilter={false} className="flex h-full flex-col overflow-hidden rounded-none">
                <div className="flex items-center gap-2 border-b px-3 py-2">
                  <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md bg-muted/70 px-2.5">
                    <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
                    {filterChip}
                    <CommandInput
                      ref={inputRef}
                      value={query}
                      onValueChange={setQuery}
                      placeholder={
                        typeFilter
                          ? `Search ${SEARCH_TYPE_LABEL[typeFilter].toLowerCase()}…`
                          : "Search…"
                      }
                      wrapperClassName="h-10 flex-1 border-0 px-0"
                      hideIcon
                      className="h-10 text-base placeholder:text-muted-foreground"
                      onKeyDown={onInputKeyDown}
                    />
                    {search.isFetching && typed && (
                      <Loader2
                        className="size-3.5 shrink-0 animate-spin text-muted-foreground"
                        aria-hidden
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="shrink-0 px-1.5 text-sm font-medium text-primary"
                  >
                    Cancel
                  </button>
                </div>

                <CommandList className="max-h-none flex-1 overscroll-contain">
                  {results}
                </CommandList>
              </Command>
            </div>,
            document.body
          )}
      </>
    );
  }

  // , ,  Desktop: inline field + floating dropdown , , 
  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40"
          aria-hidden
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen(false);
          }}
        />
      )}

      <div className={cn("relative z-50 w-full max-w-xs", open && "max-w-md")}>
        <Command shouldFilter={false} className="overflow-visible bg-transparent">
          <div
            className={cn(
              "flex h-8 items-center gap-2 rounded-md bg-muted/70 px-2.5 text-[13px] transition-[box-shadow,background-color]",
              open && "bg-card shadow-sm ring-1 ring-border"
            )}
          >
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
            {filterChip}
            <CommandInput
              ref={inputRef}
              value={query}
              onValueChange={(value) => {
                setQuery(value);
                if (!open) setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              placeholder={
                typeFilter
                  ? `Search ${SEARCH_TYPE_LABEL[typeFilter].toLowerCase()}…`
                  : "Search…"
              }
              wrapperClassName="h-8 flex-1 border-0 px-0"
              hideIcon
              className="h-8 text-[13px] placeholder:text-muted-foreground"
              onKeyDown={onInputKeyDown}
            />
            {search.isFetching && open && typed ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden />
            ) : (
              !open && (
                <kbd className="pointer-events-none hidden select-none items-center rounded bg-card px-1.5 font-mono text-[10px] font-medium text-muted-foreground shadow-sm sm:flex">
                  {shortcutLabel("K")}
                </kbd>
              )
            )}
          </div>

          {open && (
            <div
              className="absolute top-full left-0 z-50 mt-1.5 w-[min(36rem,calc(100vw-2rem))] overflow-hidden rounded-lg border bg-card text-popover-foreground shadow-lg"
              // Keep focus in the input when clicking results chrome.
              onMouseDown={(e) => e.preventDefault()}
            >
              <CommandList className="max-h-[min(420px,70vh)]">{results}</CommandList>

              <div className="flex items-center justify-between border-t bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Kbd>↑</Kbd>
                    <Kbd>↓</Kbd>
                    navigate
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Kbd>↵</Kbd>
                    open
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Kbd>esc</Kbd>
                    close
                  </span>
                </div>
                {typed && hasResults && (
                  <span className="tabular-nums">
                    {search.data?.results.length ?? 0}
                    {Object.keys(search.data?.counts ?? {}).length > 1 ? " results" : " matches"}
                  </span>
                )}
              </div>
            </div>
          )}
        </Command>
      </div>
    </>
  );
}

function SearchResults({
  showEmpty,
  typed,
  highlightQuery,
  suggestedFilters,
  navItems,
  grouped,
  docsResults,
  browsing,
  showActions,
  fallbackZone,
  prefersOwnZone,
  onApplyFilter,
  onNavigate,
  onOpenResult,
  onOpenDocs,
  onSignOut,
}: {
  showEmpty: boolean;
  typed: boolean;
  highlightQuery: string;
  suggestedFilters: Array<(typeof TYPE_FILTERS)[number]>;
  navItems: CommandPage[];
  grouped: Array<{ type: SearchEntityType; results: SearchResult[] }>;
  docsResults: DocsSearchRecord[];
  browsing: boolean;
  showActions: boolean;
  fallbackZone: string;
  prefersOwnZone: boolean;
  onApplyFilter: (type: SearchEntityType) => void;
  onNavigate: (page: CommandPage) => void;
  onOpenResult: (result: SearchResult) => void;
  onOpenDocs: (record: DocsSearchRecord) => void;
  onSignOut: () => void;
}) {
  return (
    <>
      {showEmpty && (
        <CommandEmpty>
          {typed ? (
            <>
              No results for <span className="font-medium text-foreground">“{highlightQuery}”</span>
            </>
          ) : (
            "Nothing to show yet."
          )}
        </CommandEmpty>
      )}

      {suggestedFilters.length > 0 && (
        <CommandGroup heading="Suggested filters">
          {suggestedFilters.map((filter) => {
            const Icon = SEARCH_TYPE_ICON[filter.type];
            return (
              <CommandItem
                key={filter.type}
                value={`filter ${filter.syntax} ${filter.keywords.join(" ")}`}
                onSelect={() => onApplyFilter(filter.type)}
                className="gap-3"
              >
                <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-medium text-foreground">
                  {highlightMatch(filter.syntax, highlightQuery)}
                </span>
                <span className="flex-1 text-xs text-muted-foreground">{filter.description}</span>
                <Icon className="size-3.5! text-muted-foreground" />
              </CommandItem>
            );
          })}
        </CommandGroup>
      )}

      {navItems.length > 0 && (
        <>
          {suggestedFilters.length > 0 && <CommandSeparator />}
          <CommandGroup heading="Go to">
            {navItems.map((item) => (
              <CommandItem
                // Settings sections all live at `/settings`, so the tab is part of the key.
                key={item.search ? `${item.to}?${new URLSearchParams(item.search)}` : item.to}
                value={`nav ${item.label} ${item.path.join(" ")} ${item.keywords.join(" ")}`}
                onSelect={() => onNavigate(item)}
                className="gap-3"
              >
                <item.icon className="text-muted-foreground" />
                <NavPath path={item.path} query={highlightQuery} />
              </CommandItem>
            ))}
          </CommandGroup>
        </>
      )}

      {grouped.map(({ type, results }, index) => (
        <React.Fragment key={type}>
          {(index > 0 || navItems.length > 0 || suggestedFilters.length > 0) && <CommandSeparator />}
          <CommandGroup
            heading={
              browsing ? `Recent ${SEARCH_TYPE_LABEL[type].toLowerCase()}` : SEARCH_TYPE_LABEL[type]
            }
          >
            {results.map((result) => (
              <ResultItem
                key={`${type}-${result.id}`}
                result={result}
                query={highlightQuery}
                fallbackZone={fallbackZone}
                prefersOwnZone={prefersOwnZone}
                onSelect={onOpenResult}
              />
            ))}
          </CommandGroup>
        </React.Fragment>
      ))}

      {docsResults.length > 0 && (
        <>
          {(suggestedFilters.length > 0 || navItems.length > 0 || grouped.length > 0) && (
            <CommandSeparator />
          )}
          {/* Last, under the school's own records: somebody searching the console
              is usually after a booking or a person, and the article is the
              answer waiting underneath when they are not. */}
          <CommandGroup heading="Help docs">
            {docsResults.map((record) => (
              <DocsResultItem
                key={record.id}
                record={record}
                query={highlightQuery}
                onSelect={onOpenDocs}
              />
            ))}
          </CommandGroup>
        </>
      )}

      {showActions && (
        <>
          <CommandSeparator />
          {/* Theme switching is not a command-palette destination. */}
          <CommandGroup heading="Actions">
            <CommandItem value="sign out logout" onSelect={onSignOut}>
              <LogOut className="text-muted-foreground" />
              Sign out
            </CommandItem>
          </CommandGroup>
        </>
      )}
    </>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border bg-background px-1 py-px font-sans text-[10px] font-medium text-muted-foreground shadow-xs">
      {children}
    </kbd>
  );
}

/** Stripe-style breadcrumb path with match highlighting. */
function NavPath({ path, query }: { path: readonly string[]; query: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1 truncate">
      {path.map((segment, i) => (
        <React.Fragment key={`${segment}-${i}`}>
          {i > 0 && <ChevronRight className="size-3! shrink-0 text-muted-foreground/60" />}
          <span className={cn("truncate", i < path.length - 1 && "text-muted-foreground")}>
            {highlightMatch(segment, query)}
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}

function ResultItem({
  result,
  query,
  fallbackZone,
  prefersOwnZone,
  onSelect,
}: {
  result: SearchResult;
  query: string;
  fallbackZone: string;
  prefersOwnZone: boolean;
  onSelect: (result: SearchResult) => void;
}) {
  const Icon = SEARCH_TYPE_ICON[result.type];
  // A reservation carries the AIRPORT's zone and renders in it, the same rule
  // the board follows, unless this member asked to see schedules in their own.
  // Everything else has no clock of its own and uses the resolved zone.
  const zone = prefersOwnZone ? fallbackZone : result.timeZone ?? fallbackZone;
  const when = result.date ? formatResultDate(result.date, zone) : null;

  return (
    <CommandItem
      value={`${result.type}-${result.id} ${result.title} ${result.subtitle ?? ""}`}
      onSelect={() => onSelect(result)}
      className="items-start gap-3"
    >
      <Icon className="mt-0.5 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate">{highlightMatch(result.title, query)}</span>
          {result.badge && (
            <Badge variant={BADGE_VARIANT[result.badge] ?? "secondary"} className="shrink-0">
              {result.badge}
            </Badge>
          )}
        </div>
        {result.subtitle && (
          <p className="truncate text-xs text-muted-foreground">
            {highlightMatch(result.subtitle, query)}
          </p>
        )}
      </div>
      {when && (
        <span className="ml-auto shrink-0 self-center text-xs text-muted-foreground">
          {result.dateLabel} {when}
        </span>
      )}
    </CommandItem>
  );
}

/**
 * One help documentation hit.
 *
 * Shaped like {@link ResultItem} so the two read as one list, with two
 * differences that matter. The row carries an external-link glyph, because it
 * leaves the console and a person deserves to know that before they click. And
 * the second line leads with the breadcrumb: documentation is indexed one
 * record per heading, so a title alone is a fragment ("Reversing a charge")
 * with no way to tell which article it came out of.
 */
function DocsResultItem({
  record,
  query,
  onSelect,
}: {
  record: DocsSearchRecord;
  query: string;
  onSelect: (record: DocsSearchRecord) => void;
}) {
  const crumbs = docsResultPath(record).join(" › ");
  const snippet = docsSnippet(record);

  return (
    <CommandItem
      value={`docs-${record.id} ${record.title}`}
      onSelect={() => onSelect(record)}
      className="items-start gap-3"
    >
      <BookOpen className="mt-0.5 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <span className="block truncate">{highlightMatch(record.title, query)}</span>
        {(crumbs || snippet) && (
          <p className="truncate text-xs text-muted-foreground">
            {crumbs && <span className="text-muted-foreground/80">{crumbs}</span>}
            {crumbs && snippet && <span aria-hidden> · </span>}
            {snippet}
          </p>
        )}
      </div>
      <ExternalLink
        className="mt-1 ml-auto size-3.5! shrink-0 text-muted-foreground/60"
        aria-label="Opens in a new tab"
      />
    </CommandItem>
  );
}
