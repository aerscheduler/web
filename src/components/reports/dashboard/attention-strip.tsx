/**
 * Needs attention, a to-do list, not a statistic.
 *
 * The part of the Overview neither competitor has. Every entry is a real filter
 * over a real report, so the count is always clickable through to the exact rows
 * behind it: "Flown, not invoiced: 4" opens the flight log showing those four
 * flights. That is the difference between a dashboard that tells you something
 * is wrong and one that takes you to it.
 *
 * Items at zero are shown, greyed, rather than hidden. "No overdue invoices" is
 * a thing a school wants to see confirmed, and a strip that silently drops
 * everything healthy leaves you unsure whether it ran at all.
 */

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { OverviewAttention } from "@/types/reports";

const TONE: Record<OverviewAttention["tone"], { text: string; chip: string }> = {
  danger: {
    text: "text-destructive",
    chip: "bg-destructive/10 text-destructive",
  },
  warning: {
    text: "text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]",
    chip: "bg-[color-mix(in_oklch,var(--warning)_16%,transparent)] text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]",
  },
  info: { text: "text-primary", chip: "bg-primary/10 text-primary" },
};

export function AttentionStrip({
  items,
  loading,
  onOpen,
  density = "comfortable",
  unstyled = false,
}: {
  items: OverviewAttention[];
  loading?: boolean;
  onOpen: (item: OverviewAttention) => void;
  /**
   * How much room the strip is allowed to take.
   *
   * "comfortable" is the report pane, where this sits at the foot of a wide
   * board and can afford a grid of boxes with a line of explanation each.
   *
   * "compact" is the home page, where it sits in a narrow column beside the
   * schedule. The same eight items as boxes made a column twice the height of
   * everything next to it and turned the page into a wall of prose, so here it
   * is one row per item, count first, and the explanation moves to the row's
   * tooltip rather than being dropped: it is still the thing that tells you
   * what "Awaiting close-out" actually means.
   */
  density?: "comfortable" | "compact";
  /**
   * Render without the surrounding card and heading.
   *
   * For the dashboard tile, which already draws a card and puts the title in
   * its own header. Nesting the two drew a border inside a border and printed
   * "Needs attention" twice.
   */
  unstyled?: boolean;
}) {
  if (!loading && items.length === 0) return null;

  const compact = density === "compact";
  const outstanding = items.filter((i) => i.count > 0);
  const clear = items.filter((i) => i.count === 0);

  const body = (
    <>
        {loading ? (
          <div className={compact ? "space-y-1.5" : "grid gap-2 sm:grid-cols-2 2xl:grid-cols-3"}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className={compact ? "h-8" : "h-16"} />
            ))}
          </div>
        ) : (
          <>
            {outstanding.length === 0 ? (
              compact ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 py-2 text-center">
                  <span className="grid size-9 place-items-center rounded-full bg-[color-mix(in_oklch,var(--success)_14%,transparent)] text-[var(--success)]">
                    <CheckCircle2 className="size-4" />
                  </span>
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-foreground">All clear</div>
                    <div className="text-xs text-muted-foreground">
                      {clear.length} operational {clear.length === 1 ? "check" : "checks"} passing right now.
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-center gap-1.5 pt-0.5">
                    {["Schedule", "Billing", "Fleet", "Compliance"].map((area) => (
                      <span
                        key={area}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground"
                      >
                        <span className="size-1.5 rounded-full bg-[var(--success)]" />
                        {area}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="size-4 text-[var(--success)]" />
                  All clear. {clear.length} operational {clear.length === 1 ? "check" : "checks"} passing.
                </p>
              )
            ) : (
              // Two across until the pane is genuinely wide: at four columns
              // inside the report pane, "Awaiting close-out" truncates to
              // "Awaiting cl…", which is worse than a shorter grid.
              <div
                className={
                  compact ? "min-w-0 space-y-0.5" : "grid gap-2 sm:grid-cols-2 2xl:grid-cols-3"
                }
              >
                {outstanding.map((item) => {
                  const tone = TONE[item.tone];
                  return (
                    <AttentionItem
                      key={item.key}
                      item={item}
                      icon={AlertTriangle}
                      toneText={tone.text}
                      toneChip={tone.chip}
                      onOpen={onOpen}
                      compact={compact}
                    />
                  );
                })}
              </div>
            )}

            {outstanding.length > 0 && clear.length > 0 && (
              compact ? (
                <p
                  title={`Clear: ${clear.map((c) => c.label.toLowerCase()).join(", ")}`}
                  className="mt-3 flex items-center gap-1.5 border-t border-border pt-2.5 text-xs text-muted-foreground"
                >
                  <CheckCircle2 className="size-3.5 shrink-0 text-[var(--success)]" />
                  <span>
                    {clear.length} other {clear.length === 1 ? "check" : "checks"} clear
                  </span>
                </p>
              ) : (
                <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-3.5 shrink-0 text-[var(--success)]" />
                  Clear:
                  {clear.map((item, i) => (
                    <span key={item.key}>
                      {item.label.toLowerCase()}
                      {i < clear.length - 1 ? "," : ""}
                    </span>
                  ))}
                </p>
              )
            )}
          </>
        )}
    </>
  );

  if (unstyled) return body;

  return (
    <Card data-doc-shot="reports-overview-attention">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm">Needs attention</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">{body}</CardContent>
    </Card>
  );
}

function AttentionItem({
  item,
  icon: Icon,
  toneText,
  toneChip,
  onOpen,
  compact,
}: {
  item: OverviewAttention;
  icon: LucideIcon;
  toneText: string;
  toneChip: string;
  onOpen: (item: OverviewAttention) => void;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onOpen(item)}
        // The hint is not dropped, only moved. Without it "Awaiting close-out"
        // is a number attached to jargon.
        title={item.hint}
        className="group flex w-full min-w-0 items-center gap-2 rounded-md py-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Icon className={cn("size-3.5 shrink-0", toneText)} />
        <span className={cn("min-w-7 shrink-0 text-sm font-semibold tabular-nums", toneText)}>
          {item.count}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">{item.label}</span>
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      title={item.hint}
      className="group flex items-start gap-2.5 rounded-lg border border-border p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-md", toneChip)}>
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <span className={cn("text-lg font-semibold leading-none tabular-nums", toneText)}>
            {item.count}
          </span>
          {/* The label wraps rather than truncating: which thing needs attention
              is the entire point of the row, and "Maintenanc…" doesn't say it. */}
          <span className="text-sm font-medium leading-tight">{item.label}</span>
        </span>
        <span className="mt-1 block text-xs leading-snug text-muted-foreground">{item.hint}</span>
      </span>
      <ArrowRight className="mt-1 size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  );
}
