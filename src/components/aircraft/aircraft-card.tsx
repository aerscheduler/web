import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plane as PlaneIcon,
  PlaneTakeoff,
  ShieldCheck,
  TowerControl,
  Wrench,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { MaintenanceReminder, Resource, WorkOrder } from "@/types/api";
import { planeRate, planeStatus, planeTitle } from "@/components/aircraft/lib";
import { AircraftSilhouette } from "@/components/aircraft/aircraft-silhouette";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { canGroundResources, canManageResources } from "@/lib/permissions";
import { cn, formatMoney } from "@/lib/utils";

export type AircraftActions = {
  onEdit: (r: Resource) => void;
  onToggleGround: (r: Resource) => void;
  onApprove: (r: Resource) => void;
  onDetails: (r: Resource) => void;
};

export type AircraftCardHealth = {
  openSquawks: number;
  groundingSquawks: number;
  nextReminder: MaintenanceReminder | null;
};

function formatReminderBrief(rem: MaintenanceReminder): {
  label: string;
  tone: "overdue" | "soon" | "ok";
} | null {
  const due = rem.due;
  if (!due || due.status === "resolved" || due.status === "notApplicable") return null;
  const name = due.name || rem.template?.name || "Inspection";
  const tone: "overdue" | "soon" | "ok" =
    due.status === "overdue" ? "overdue" : due.status === "dueSoon" ? "soon" : "ok";

  if (due.hoursRemaining != null) {
    const hrs = Math.abs(due.hoursRemaining / 10).toFixed(1);
    return {
      label: due.hoursRemaining < 0 ? `${name} ${hrs} h overdue` : `${name} in ${hrs} h`,
      tone,
    };
  }
  if (due.daysRemaining != null) {
    const days = Math.abs(Math.round(due.daysRemaining));
    return {
      label:
        due.daysRemaining < 0
          ? `${name} ${days} d overdue`
          : due.daysRemaining === 0
            ? `${name} due today`
            : `${name} in ${days} d`,
      tone,
    };
  }
  return { label: name, tone };
}

export function AircraftCard({
  r,
  actions,
  priority = false,
  job,
  health,
}: {
  r: Resource;
  actions: AircraftActions;
  /** A customer's aircraft's current job, when the viewer can see jobs. See `planeStatus`. */
  job?: WorkOrder | null;
  /** The grid's LCP candidate: the first card that actually has a photo. */
  priority?: boolean;
  /** Fleet-level squawk and inspection summary when the viewer can see maintenance. */
  health?: AircraftCardHealth;
}) {
  const { roles } = useAuth();
  const p = r.type?.plane;
  if (!p) return null;

  const status = planeStatus(p, r.use, job);
  const rate = planeRate(p);
  // Nothing meters this airframe, so nothing charges it by the hour.
  const meterless = p.meterMode === "none";
  const isShop = r.use === "shop";
  const hasPhoto = Boolean(r.featuredImage);
  const homeBase = r.location?.ident || r.location?.name || null;
  const nextInspection = health?.nextReminder ? formatReminderBrief(health.nextReminder) : null;

  const statusBadge =
    status.variant === "danger" && p.groundedReason ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="pointer-events-auto relative z-10 inline-flex">
            <Badge variant={status.variant}>{status.label}</Badge>
          </span>
        </TooltipTrigger>
        <TooltipContent>{p.groundedReason}</TooltipContent>
      </Tooltip>
    ) : (
      <Badge variant={status.variant}>{status.label}</Badge>
    );

  const actionMenu = (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="pointer-events-auto relative z-10 -mr-1.5 -mt-1 size-8 shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={`Actions for ${p.tailNumber}`}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        {canManageResources(roles) && (
          <DropdownMenuItem onSelect={() => actions.onEdit(r)}>
            <Pencil className="size-4" /> Edit
          </DropdownMenuItem>
        )}
        {canGroundResources(roles) && (
          <DropdownMenuItem onSelect={() => actions.onToggleGround(r)}>
            {p.grounded ? (
              <>
                <PlaneTakeoff className="size-4" /> Return to service
              </>
            ) : (
              <>
                <TowerControl className="size-4" /> Ground aircraft
              </>
            )}
          </DropdownMenuItem>
        )}
        {canManageResources(roles) && !isShop && (
          <DropdownMenuItem onSelect={() => actions.onApprove(r)}>
            <ShieldCheck className="size-4" /> Approve members
          </DropdownMenuItem>
        )}
        {(canManageResources(roles) || canGroundResources(roles)) && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => actions.onDetails(r)}>
          <PlaneIcon className="size-4" /> View details
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <Card
      className={cn(
        "group relative flex flex-col overflow-hidden pt-0 transition-all hover:border-foreground/20 hover:bg-accent/25 focus-within:ring-2 focus-within:ring-ring",
        p.grounded && "border-destructive/30"
      )}
    >
      {/* Full-card accessible link overlay; interactive buttons lift above it with z-10. */}
      <Link
        to="/aircraft/$resourceId"
        params={{ resourceId: String(r.id) }}
        className="absolute inset-0 z-0 rounded-xl"
        aria-label={`${p.tailNumber}, aircraft detail`}
      />

      {hasPhoto ? (
        <div className="pointer-events-none relative h-32 bg-muted">
          <img
            src={r.featuredImage!}
            alt={p.tailNumber}
            width={600}
            height={168}
            decoding="async"
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
          <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/45 to-transparent" />
          <div className="absolute left-3 top-3">
            <span className="inline-flex rounded-full bg-background/90 backdrop-blur-sm">
              {statusBadge}
            </span>
          </div>
          {homeBase && (
            <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-background/85 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground backdrop-blur-sm">
              <MapPin className="size-3 text-muted-foreground" />
              {homeBase}
            </div>
          )}
        </div>
      ) : null}

      <div className="pointer-events-none flex flex-1 flex-col p-4">
        {/* Top row for photo-less cards: status, home base, and actions sit right in the card */}
        {!hasPhoto && (
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {statusBadge}
              {homeBase && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                  <MapPin className="size-3" />
                  {homeBase}
                </span>
              )}
            </div>
            {actionMenu}
          </div>
        )}

        {/* Aviation placard: tail number, make/model, and subtle category silhouette */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <div className="font-mono text-xl font-bold tracking-tight text-foreground">
                {p.tailNumber}
              </div>
            </div>
            <div className="mt-0.5 truncate text-sm text-muted-foreground">{planeTitle(p)}</div>
            {p.categoryClass && (
              <div className="mt-2">
                <span className="inline-flex items-center rounded-md bg-muted/70 px-2 py-0.5 text-[11px] font-medium capitalize text-muted-foreground">
                  {p.categoryClass}
                </span>
              </div>
            )}
          </div>

          {hasPhoto ? (
            actionMenu
          ) : (
            <div className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-gradient-to-br from-muted/80 via-muted/40 to-transparent text-foreground/45 transition-colors group-hover:text-foreground/65">
              <AircraftSilhouette categoryClass={p.categoryClass} className="h-10 w-12" />
            </div>
          )}
        </div>

        {/* Operational health strip: open squawks + next inspection due */}
        {health && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/60 pt-3 text-xs">
            {health.openSquawks > 0 ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 font-medium",
                  health.groundingSquawks > 0 ? "text-destructive" : "text-foreground"
                )}
              >
                {health.groundingSquawks > 0 ? (
                  <AlertTriangle className="size-3.5 text-destructive" />
                ) : (
                  <Wrench className="size-3.5 text-muted-foreground" />
                )}
                {health.openSquawks} open {health.openSquawks === 1 ? "squawk" : "squawks"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-[var(--success)]" />
                No open squawks
              </span>
            )}

            {nextInspection && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 truncate",
                  nextInspection.tone === "overdue"
                    ? "font-medium text-destructive"
                    : nextInspection.tone === "soon"
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                )}
              >
                <Clock className="size-3 shrink-0" />
                <span className="truncate">{nextInspection.label}</span>
              </span>
            )}
          </div>
        )}

        {/* Footer: meters + hourly rate */}
        <div className="-mx-4 mt-auto flex items-end justify-between gap-4 border-t border-border/70 px-4 pt-3.5">
          {meterless ? (
            <div className="text-xs text-muted-foreground">No meters, invoiced by hand</div>
          ) : (
            <div className="flex gap-4 text-xs text-muted-foreground">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="pointer-events-auto relative z-10 inline-flex items-baseline gap-1">
                    <span className="tnum text-[13px] font-semibold text-foreground">
                      {(p.hobbsTime / 10).toFixed(1)}
                    </span>
                    <span>Hobbs</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Hobbs meter time</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="pointer-events-auto relative z-10 inline-flex items-baseline gap-1">
                    <span className="tnum text-[13px] font-semibold text-foreground">
                      {(p.tachTime / 10).toFixed(1)}
                    </span>
                    <span>tach</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Tachometer time</TooltipContent>
              </Tooltip>
            </div>
          )}

          {!meterless && !isShop && (
            rate && rate.cents > 0 ? (
              <div className="text-right text-sm">
                <span className="tnum font-semibold text-foreground">{formatMoney(rate.cents)}</span>
                <span className="text-xs text-muted-foreground">
                  {" "}
                  {rate.basis}
                  {rate.per}
                </span>
              </div>
            ) : (
              <div className="text-right text-xs text-muted-foreground">Rate not set</div>
            )
          )}
        </div>
      </div>
    </Card>
  );
}
