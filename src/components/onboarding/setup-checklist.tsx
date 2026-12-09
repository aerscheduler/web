/**
 * The setup checklist, rendered wherever setup is still in progress.
 *
 * Two variants of one component, never two components: the wizard's last screen shows
 * the first few items as a send-off, the dashboard shows the whole list as the
 * school's standing to-do. Same registry, same completion logic, same copy, so an
 * item added to `lib/onboarding-checklist.ts` turns up in both without being written
 * twice, and the two can never disagree about what's done.
 */

import * as React from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, MoreHorizontal, Sparkles, Undo2, X } from "lucide-react";
import { useChecklist, resolveCopy, type ChecklistEntry } from "@/features/onboarding";
import { flowFor } from "@/components/onboarding/flows";
import { isShopOrg, type OrgType } from "@/lib/onboarding-checklist";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Outstanding items shown before "Show more" when there is no campaign track. */
const COLLAPSED_DEFAULT = 4;

/**
 * The wash that makes white text legible over the photograph.
 *
 * Lifted from the marketing site's module band, minus the part that does not
 * belong here. That band tints from six time-of-day phases off the visitor's
 * clock, because it sits under a hero whose whole idea is that it changes with
 * the light. There is no such system in the console and inventing one for a
 * card that retires itself after a week would be a lot of machinery for a
 * dozen page views, so this is the same idea held still.
 *
 * Two layers rather than one flat tint, for the reason the site gives: the
 * horizontal keeps the left edge dark enough for the heading at any crop, while
 * the right stays light enough that the photograph is still a photograph. The
 * vertical exists because this image has a bright sky exactly where the section
 * headings land.
 *
 * WHY A PHOTOGRAPH IS HERE AND NOWHERE ELSE ON THIS PAGE: everything else on
 * the dashboard is a figure somebody has to read precisely, and a photograph
 * behind a number is contrast you cannot guarantee, because it changes with the
 * crop. This card is the one thing on the page that is not data. It is the
 * product talking to a school that has not finished setting up, it is temporary
 * by construction, and being visibly a different kind of object is the point.
 */
function ChecklistScrim() {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
      <div className="absolute inset-0 bg-gradient-to-r from-[#0d1f38] via-[#0d1f38]/85 to-[#0d1f38]/45" />
      <div className="absolute inset-0 bg-gradient-to-b from-[#0d1f38]/70 via-transparent to-[#0d1f38]/60" />
    </div>
  );
}

function ItemGrid({
  entries,
  orgType,
  onDismiss,
  onOpenFlow,
}: {
  entries: ChecklistEntry[];
  orgType: OrgType;
  onDismiss: (id: string) => void;
  onOpenFlow: (id: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {entries.map((entry) => (
        <ItemCard
          key={entry.item.id}
          entry={entry}
          orgType={orgType}
          onDismiss={() => onDismiss(entry.item.id)}
          onOpenFlow={() => onOpenFlow(entry.item.id)}
        />
      ))}
    </div>
  );
}

export function SetupChecklist({ className }: { className?: string }) {
  const state = useChecklist();
  const [expanded, setExpanded] = React.useState(false);
  // The open flow lives HERE, not in the card that launched it. Finishing a task
  // removes its item from `remaining`, which unmounts that card, and a flow rendered
  // inside it would be torn down mid-success-screen, so the one screen confirming the
  // work actually happened is the one screen you'd never see.
  const [flowId, setFlowId] = React.useState<string | null>(null);
  const ActiveFlow = flowId ? flowFor(flowId) : undefined;

  if (!state.visible) return null;

  if (state.loading) {
    return (
      <Card className={cn("p-5", className)}>
        <Skeleton className="h-5 w-48" />
        <Skeleton className="mt-3 h-1.5 w-full" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      </Card>
    );
  }

  const outstanding = state.remaining;
  const leadSet = new Set(state.trackLeadIds);
  const hasTrack = state.trackLeadIds.length > 0;
  const startHere = hasTrack ? outstanding.filter((e) => leadSet.has(e.item.id)) : [];
  const also = hasTrack ? outstanding.filter((e) => !leadSet.has(e.item.id)) : outstanding;
  // Lead items always show. The rest stays behind "Also set up" when a track is active
  // and the lead still has work, so campaign tracks read differently at a glance. If
  // every lead item is already done, surface the rest immediately (nothing to lead with).
  const collapseAlso = hasTrack && startHere.length > 0;
  const alsoShown = collapseAlso
    ? expanded
      ? also
      : []
    : expanded
      ? also
      : also.slice(0, COLLAPSED_DEFAULT);
  const alsoHidden = collapseAlso ? also.length : Math.max(0, also.length - COLLAPSED_DEFAULT);
  const waived = state.entries.filter((e) => e.dismissed);
  // Before a flying operation has booked its first flight, lead with that single clear
  // next step instead of a discouraging "6% configured" bar, when the booking item is
  // actually surfaced (not dismissed and not hidden under a non-scheduling track).
  const needsFirstBooking =
    !isShopOrg(state.orgType) &&
    !state.hasReservations &&
    outstanding.some((e) => e.item.id === "reservation") &&
    (!hasTrack || leadSet.has("reservation"));

  return (
    // A photographic band rather than a card, borrowed from the marketing site's
    // five-module section. See `ChecklistScrim` for why it earns its place here
    // and nowhere else on the dashboard.
    <Card
      className={cn(
        "relative isolate gap-0 overflow-hidden border-0 p-6 text-white",
        className
      )}
      data-testid="setup-checklist"
    >
      {/* The SAME photograph as the marketing home page's module band, on
          purpose: the last thing somebody saw before they signed up is the
          first thing that greets them inside. `img` rather than a CSS
          background so it is fetched at the browser's own priority, and it is
          never fetched at all for a school past setup, because this whole
          component returns null before it renders.

          WebP at 1400px and quality 72, which is 133KB against the 259KB JPEG
          the marketing site serves. Smart subsampling because the crop is
          mostly dusk sky, and a chroma-subsampled gradient bands visibly once
          a scrim is laid over it. */}
      <img
        src="/photos/homepage-fleet.webp"
        alt=""
        aria-hidden
        className="absolute inset-0 -z-20 size-full object-cover"
      />
      <ChecklistScrim />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight">
            {needsFirstBooking ? "Next: book your first flight" : "Finish setting up"}
          </h2>
          <p className="mt-0.5 text-sm text-white/65" data-testid="setup-checklist-caption">
            {state.trackCaption ??
              (needsFirstBooking
                ? state.hasAircraft
                  ? "Your aircraft is on the schedule. Put one flight on the board, then set up the rest as you need it."
                  : "Add an aircraft and put your first flight on the board, then set up the rest as you need it."
                : "Each one makes the schedule, the money, or the paperwork work harder.")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!needsFirstBooking && (
            <span className="text-sm font-medium tabular-nums text-white/70">
              {state.percent}% configured
            </span>
          )}
          {/* Only ever holds undo. There is deliberately no "hide this for good":
              dismissing the items you don't want IS how the card goes away, and it
              retires itself once nothing outstanding is left. */}
          {waived.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Dismissed items"
                  className="text-white/70 hover:bg-white/10 hover:text-white"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {waived.map((e) => (
                  <DropdownMenuItem key={e.item.id} onSelect={() => state.restoreItem(e.item.id)}>
                    <Undo2 className="size-4" />
                    Bring back &ldquo;{resolveCopy(e.item.title, state.orgType)}&rdquo;
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* The default track is a light grey that vanishes on the photo, and the
          bar itself is brand blue against a blue-hour sky. White on a white
          scrim is the only pair that holds at every crop. Hidden before the
          first booking so a new school isn't greeted with a 6% bar. */}
      {!needsFirstBooking && (
        <Progress
          value={state.percent}
          aria-label="Setup progress"
          className="mt-4 h-1.5 bg-white/20 *:bg-white"
        />
      )}

      {/* Only what's LEFT. A list of things you already did is a trophy cabinet, not a
          checklist, the percentage already says how far along you are. */}
      {outstanding.length === 0 ? (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2.5 text-sm text-white backdrop-blur-sm">
          <Sparkles className="size-4" /> Everything on the list is done. Nice.
        </div>
      ) : (
        <div className="mt-4 space-y-5">
          {startHere.length > 0 && (
            <section data-testid="setup-checklist-start-here">
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-white/60">
                Start here
              </h3>
              <ItemGrid
                entries={startHere}
                orgType={state.orgType}
                onDismiss={state.dismissItem}
                onOpenFlow={setFlowId}
              />
            </section>
          )}

          {alsoShown.length > 0 && (
            <section data-testid="setup-checklist-also">
              {collapseAlso && (
                <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-white/60">
                  Also set up
                </h3>
              )}
              <ItemGrid
                entries={alsoShown}
                orgType={state.orgType}
                onDismiss={state.dismissItem}
                onOpenFlow={setFlowId}
              />
            </section>
          )}
        </div>
      )}

      {alsoHidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-3 inline-flex items-center gap-1 self-start text-xs text-white/65 hover:text-white"
          data-testid="setup-checklist-expand"
        >
          <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
          {expanded
            ? "Show less"
            : collapseAlso
              ? `Also set up (${alsoHidden})`
              : `Show ${alsoHidden} more`}
        </button>
      )}

      {ActiveFlow && <ActiveFlow onClose={() => setFlowId(null)} />}
    </Card>
  );
}

/**
 * The wizard's send-off: the same items, the top few, no dismissal.
 *
 * Someone thirty seconds into the product has no basis for deciding an outcome
 * doesn't apply to them, so waving items off is a dashboard affordance, once they've
 * seen the place. Here it's purely "this is what's next".
 */
export function SetupChecklistPreview({ limit = 4 }: { limit?: number }) {
  const state = useChecklist();
  const [flowId, setFlowId] = React.useState<string | null>(null);
  const ActiveFlow = flowId ? flowFor(flowId) : undefined;
  if (state.loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div>
      {state.trackCaption && (
        <p className="mb-3 text-sm text-muted-foreground">{state.trackCaption}</p>
      )}
      <div className="space-y-2">
        {state.remaining.slice(0, limit).map((entry) => (
          <ItemRow
            key={entry.item.id}
            entry={entry}
            orgType={state.orgType}
            onOpenFlow={() => setFlowId(entry.item.id)}
          />
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        The rest is waiting on your dashboard, nothing here blocks you from flying.
      </p>
      {ActiveFlow && <ActiveFlow onClose={() => setFlowId(null)} />}
    </div>
  );
}

/**
 * One outstanding item as a tile in the dashboard grid.
 *
 * Laid out top-to-bottom with the CTA pushed to the bottom by `mt-auto`, so a row of
 * these lines its buttons up however uneven the blurbs are. The blurb is clamped for
 * the same reason, one long line shouldn't set the height of the whole row.
 */
/**
 * The card CTA on the photographic band.
 *
 * `variant="outline"` alone paints a bordered button in the console's own
 * surface colours, which over a dusk photograph is a light-grey rectangle with
 * grey text: the one control on the card you are meant to press, and the least
 * visible thing on it.
 */
const ON_PHOTO_CTA =
  "w-full border-white/25 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 hover:text-white";

function ItemCard({
  entry,
  orgType,
  onDismiss,
  onOpenFlow,
}: {
  entry: ChecklistEntry;
  orgType: OrgType;
  onDismiss?: () => void;
  onOpenFlow: () => void;
}) {
  const { item } = entry;
  const Icon = item.icon;
  const title = resolveCopy(item.title, orgType);
  // A focused wizard when the outcome has one; a link when the destination already IS
  // the focused experience. See components/onboarding/flows/index.tsx.
  const hasFlow = !!flowFor(item.id);
  return (
    // Glass over the photograph, the marketing site's teaser card exactly: a
    // translucent white fill with a blurred backdrop, so the photo reads through
    // it without the copy ever sitting directly on the image.
    <div
      className="group relative flex flex-col rounded-xl border border-white/15 bg-white/[0.07] p-4 backdrop-blur-sm transition-colors hover:border-white/35 hover:bg-white/[0.12]"
      data-testid={`setup-checklist-item-${item.id}`}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/10 text-white">
        <Icon className="size-4.5" />
      </span>
      <div className="mt-3 text-balance text-sm font-medium leading-snug text-white">{title}</div>
      <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-white/65">
        {resolveCopy(item.blurb, orgType)}
      </p>
      {/* mt-auto on the wrapper, not a fixed margin on the button: a short blurb would
          otherwise pull its CTA up and the row of buttons would come out ragged. This
          pins every CTA to the floor of its card whatever the copy above it does. */}
      <div className="mt-auto pt-4">
        {hasFlow ? (
          <Button size="sm" variant="outline" className={ON_PHOTO_CTA} onClick={onOpenFlow}>
            {resolveCopy(item.cta, orgType)}
            <ArrowRight className="size-3.5" />
          </Button>
        ) : (
          <Button asChild size="sm" variant="outline" className={ON_PHOTO_CTA}>
            <Link
              to={item.to}
              search={item.search}
              onClick={
                item.id === "reservation"
                  ? () => track("first_booking_prompt_opened", { source: "dashboard_checklist" })
                  : undefined
              }
            >
              {resolveCopy(item.cta, orgType)}
              <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        )}
      </div>
      {onDismiss && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Dismiss ${title}`}
          title={`Hide "${title}". You can bring it back from the menu above`}
          className="absolute right-1.5 top-1.5 size-7 text-white/70 opacity-0 transition-opacity hover:bg-white/15 hover:text-white group-hover:opacity-100 focus-visible:opacity-100"
          onClick={onDismiss}
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

function ItemRow({
  entry,
  orgType,
  onDismiss,
  onOpenFlow,
}: {
  entry: ChecklistEntry;
  orgType: OrgType;
  onDismiss?: () => void;
  onOpenFlow: () => void;
}) {
  const { item } = entry;
  const Icon = item.icon;
  // Same rule as the dashboard card: a flow when there is one, so the wizard's last
  // screen can start a real task without navigating out of onboarding.
  const hasFlow = !!flowFor(item.id);
  return (
    <div className="group flex items-start gap-3 rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-accent/30">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{resolveCopy(item.title, orgType)}</div>
        <p className="mt-0.5 text-xs text-muted-foreground">{resolveCopy(item.blurb, orgType)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {hasFlow ? (
          <Button size="sm" variant="outline" onClick={onOpenFlow}>
            {resolveCopy(item.cta, orgType)}
            <ArrowRight className="size-3.5" />
          </Button>
        ) : (
          <Button asChild size="sm" variant="outline">
            <Link
              to={item.to}
              search={item.search}
              onClick={() => {
                if (item.id === "reservation") {
                  track("first_booking_prompt_opened", {
                    source: "dashboard_checklist",
                  });
                }
              }}
            >
              {resolveCopy(item.cta, orgType)}
              <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        )}
        {onDismiss && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Dismiss ${resolveCopy(item.title, orgType)}`}
            className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            onClick={onDismiss}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

