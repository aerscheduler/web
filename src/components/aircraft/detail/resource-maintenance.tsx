import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Paperclip, Plus } from "lucide-react";
import type { MaintenanceReminder, Resource, Squawk } from "@/types/api";
import { useMaintenanceReminders, useSquawks } from "@/features/queries";
import { useAuth } from "@/lib/auth";
import { canViewSquawks } from "@/lib/permissions";
import {
  alsoLabel,
  dueAmount,
  dueBadge,
  dueDetail,
  duePercent,
  dueTone,
  fleetSummary,
  sourceBadge,
  sourceLabel,
} from "@/lib/maintenance";
import { useClientPage, usePaging } from "@/lib/paging";
import { cn, formatDate } from "@/lib/utils";
import { DataTable } from "@/components/data-table";
import { CardEmpty, CardSkeleton, DetailCard } from "@/components/detail/detail-page";
import { AddInspectionsModal } from "@/components/maintenance/add-inspections-modal";
import { WorkTag, inspectionSentence } from "@/components/maintenance/inspection-list";
import { ReminderFilesButton, ReminderFilesSheet } from "@/components/maintenance/reminder-files-sheet";
import { LogSquawkModal } from "@/components/maintenance/log-squawk-modal";
import { ResolveReminderModal } from "@/components/maintenance/resolve-reminder-modal";
import { ResolveSquawkModal } from "@/components/maintenance/resolve-squawk-modal";
import { SquawkDetailSheet } from "@/components/maintenance/squawk-detail-sheet";
import { SquawkPaperclip } from "@/components/maintenance/squawk-attachments";
import { VerifySquawkModal } from "@/components/maintenance/verify-squawk-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const SHOWN = 6;

const RAIL: Record<string, string> = {
  danger: "bg-[var(--warning)]",
  warning: "bg-[var(--warning)]",
  success: "bg-[var(--success)]",
  muted: "bg-primary",
};

const FIGURE: Record<string, string> = {
  danger: "font-semibold text-warning",
  warning: "text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]",
  success: "text-muted-foreground",
  muted: "text-foreground",
};

/**
 * Open discrepancies on this tail, rendered with our standard DataTable.
 */
export function ResourceSquawks({
  resource,
  canResolve,
  canReport,
  canOpenMaintenance = true,
}: {
  resource: Resource;
  canResolve: boolean;
  canReport: boolean;
  /** Staff can jump to the Maintenance board. Members cannot. */
  canOpenMaintenance?: boolean;
}) {
  const { roles } = useAuth();
  const canList = canViewSquawks(roles);
  const q = useSquawks({ resourceId: resource.id, resolved: false }, { enabled: canList });
  const [logOpen, setLogOpen] = useState(false);
  const [resolving, setResolving] = useState<Squawk | null>(null);
  const [verifying, setVerifying] = useState<Squawk | null>(null);
  const [viewing, setViewing] = useState<Squawk | null>(null);
  const navigate = useNavigate();

  const squawks = useMemo(() => {
    const source = canList ? (q.data ?? []) : (resource.squawks ?? []);
    return [...source].sort((a, b) => {
      if (!!a.grounding !== !!b.grounding) return a.grounding ? -1 : 1;
      return (b.reportedAt ?? b.createdAt ?? "").localeCompare(a.reportedAt ?? a.createdAt ?? "");
    });
  }, [canList, q.data, resource.squawks]);

  const shown = useMemo(
    () => (canOpenMaintenance ? squawks.slice(0, SHOWN) : squawks),
    [canOpenMaintenance, squawks]
  );

  const paging = usePaging({ pageSize: 25 });
  const paged = useClientPage(shown, paging);

  const step = (delta: -1 | 1) => {
    if (!viewing || shown.length === 0) return;
    const i = shown.findIndex((s) => s.id === viewing.id);
    if (i === -1) return;
    const next = shown[Math.min(shown.length - 1, Math.max(0, i + delta))];
    if (next) setViewing(next);
  };

  const columns = useMemo<ColumnDef<Squawk, unknown>[]>(() => {
    const base: ColumnDef<Squawk, unknown>[] = [
      {
        id: "squawk",
        header: "Squawk",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="flex min-w-0 max-w-[24rem] flex-wrap items-center gap-2">
              <span className="truncate text-[13px] font-medium">
                {s.title || "Untitled squawk"}
              </span>
              {s.grounding && <Badge variant="danger">Grounding</Badge>}
              <SquawkPaperclip has={s.hasAttachments} />
            </div>
          );
        },
      },
      {
        id: "reported",
        header: "Reported",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <span className="tnum whitespace-nowrap text-xs text-muted-foreground">
              {formatDate(s.reportedAt ?? s.createdAt)}
              {s.reportedBy?.user?.name ? ` · ${s.reportedBy.user.name}` : ""}
            </span>
          );
        },
      },
    ];

    if (canResolve) {
      base.push({
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => setResolving(s)}
              >
                Resolve
              </Button>
            </div>
          );
        },
      });
    }

    return base;
  }, [canResolve]);

  return (
    <>
      <DetailCard
        title="Open squawks"
        description="Discrepancies still outstanding on this aircraft."
        action={
          canReport ? (
            <Button variant="outline" size="sm" onClick={() => setLogOpen(true)}>
              <Plus className="size-4" /> Log
            </Button>
          ) : undefined
        }
      >
        {canList && q.isPending ? (
          <CardSkeleton rows={2} />
        ) : canList && q.isError ? (
          <CardEmpty>Couldn&apos;t load squawks.</CardEmpty>
        ) : squawks.length === 0 ? (
          <CardEmpty>Nothing outstanding. This aircraft is clean.</CardEmpty>
        ) : (
          <DataTable
            columns={columns}
            data={paged.rows}
            paging={paging}
            total={paged.total}
            emptyMessage="Nothing outstanding."
            onRowClick={(s) => setViewing(s)}
            onRowDoubleClick={(s) =>
              void navigate({ to: "/maintenance/squawks/$squawkId", params: { squawkId: String(s.id) } })
            }
            isRowSelected={(s) => viewing?.id === s.id}
            mobileCard={(s) => (
              <Card
                className={cn(
                  "cursor-pointer p-3 transition-colors",
                  viewing?.id === s.id && "bg-accent"
                )}
                onClick={() => setViewing(s)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-medium">
                        {s.title || "Untitled squawk"}
                      </span>
                      {s.grounding && <Badge variant="danger">Grounding</Badge>}
                      <SquawkPaperclip has={s.hasAttachments} />
                    </div>
                    <div className="tnum mt-0.5 text-xs text-muted-foreground">
                      Reported {formatDate(s.reportedAt ?? s.createdAt)}
                      {s.reportedBy?.user?.name ? ` by ${s.reportedBy.user.name}` : ""}
                    </div>
                  </div>
                  {canResolve && (
                    <div onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setResolving(s)}
                      >
                        Resolve
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            )}
          />
        )}
        {canOpenMaintenance && squawks.length > SHOWN ? (
          <p className="mt-3 text-[13px] text-muted-foreground">
            {squawks.length - SHOWN} more open,{" "}
            <Link to="/maintenance" className="underline underline-offset-2">
              see Maintenance
            </Link>
            .
          </p>
        ) : null}
      </DetailCard>

      <LogSquawkModal open={logOpen} onOpenChange={setLogOpen} fixedResource={resource} />
      <SquawkDetailSheet
        squawk={viewing}
        open={viewing != null}
        onOpenChange={(o) => !o && setViewing(null)}
        onResolve={
          canResolve
            ? (s) => {
                setViewing(null);
                setResolving(s);
              }
            : undefined
        }
        onVerify={
          canResolve
            ? (s) => {
                setViewing(null);
                setVerifying(s);
              }
            : undefined
        }
        onStep={step}
      />
      <ResolveSquawkModal
        squawk={resolving}
        open={resolving != null}
        onOpenChange={(o) => !o && setResolving(null)}
      />
      <VerifySquawkModal
        squawk={verifying}
        open={verifying != null}
        onOpenChange={(o) => !o && setVerifying(null)}
      />
    </>
  );
}

/**
 * What's due on this tail, and how much is left on each, rendered with DataTable.
 */
export function ResourceReminders({
  resourceId,
  resource,
  canManage,
}: {
  resourceId: number;
  /** Passed so "Add" can fix the tail rather than asking which one you meant. */
  resource?: Resource;
  /** Admin or technician: can add inspections and sign them off. */
  canManage: boolean;
}) {
  const q = useMaintenanceReminders({ resourceId, resolved: false });
  const [adding, setAdding] = useState(false);
  const navigateTo = useNavigate();
  const [resolving, setResolving] = useState<MaintenanceReminder | null>(null);
  const [filesFor, setFilesFor] = useState<MaintenanceReminder | null>(null);

  const reminders = useMemo(() => q.data ?? [], [q.data]);
  const summary = useMemo(() => fleetSummary(reminders), [reminders]);
  const shown = useMemo(() => reminders.slice(0, SHOWN), [reminders]);
  const paging = usePaging({ pageSize: 25 });
  const paged = useClientPage(shown, paging);

  const columns = useMemo<ColumnDef<MaintenanceReminder, unknown>[]>(() => {
    const base: ColumnDef<MaintenanceReminder, unknown>[] = [
      {
        id: "inspection",
        header: "Inspection",
        cell: ({ row }) => {
          const m = row.original;
          const due = m.due;
          const name = due?.name ?? m.template?.name ?? "Inspection";
          const badge = dueBadge(due);
          const src = sourceBadge(m.template ?? {});
          return (
            <div className="flex min-w-0 max-w-[20rem] flex-wrap items-center gap-1.5">
              <span className="truncate text-[13px] font-medium">{name}</span>
              {badge && (
                <Badge variant="warning" className="shrink-0">
                  {badge}
                </Badge>
              )}
              {src && (
                <Badge
                  variant="outline"
                  className="shrink-0"
                  title={sourceLabel(m.template ?? {}) ?? undefined}
                >
                  {src}
                </Badge>
              )}
              <WorkTag work={m.work} link={false} />
              {m.hasAttachments && (
                <Paperclip
                  className="size-3 shrink-0 text-muted-foreground"
                  aria-label="Has files"
                />
              )}
              {due?.grounds && due.status === "overdue" && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-warning"
                  title="This one grounds the aircraft."
                >
                  <AlertTriangle className="size-3" /> Grounds
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: "status",
        header: "Due / Interval",
        cell: ({ row }) => {
          const m = row.original;
          const due = m.due;
          const notApplicable = due?.status === "notApplicable";
          const also = alsoLabel(due);
          return (
            <span className="text-xs text-muted-foreground">
              {notApplicable ? inspectionSentence(m) : dueDetail(due)}
              {also && <span className="text-muted-foreground/70"> {also}.</span>}
            </span>
          );
        },
      },
      {
        id: "remaining",
        header: "Remaining",
        cell: ({ row }) => {
          const m = row.original;
          const due = m.due;
          const tone = dueTone(due);
          const notApplicable = due?.status === "notApplicable";
          const percent = notApplicable ? 0 : duePercent(due);
          return (
            <div className="min-w-[8.5rem] space-y-1">
              <div
                className={cn(
                  "text-[13px] font-semibold tabular-nums",
                  notApplicable ? "font-normal text-muted-foreground" : FIGURE[tone]
                )}
              >
                {dueAmount(due)}
              </div>
              {!notApplicable && (
                <div className="h-1 w-full overflow-hidden rounded-full bg-border">
                  <div
                    className={cn("h-full rounded-full transition-[width]", RAIL[tone])}
                    style={{ width: `${percent}%` }}
                  />
                </div>
              )}
            </div>
          );
        },
      },
    ];

    if (canManage) {
      base.push({
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div
              className="flex items-center justify-end gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <ReminderFilesButton reminder={m} onClick={() => setFilesFor(m)} />
              <Button variant="ghost" size="sm" onClick={() => setResolving(m)}>
                Sign off
              </Button>
            </div>
          );
        },
      });
    }

    return base;
  }, [canManage]);

  return (
    <>
      <DetailCard
        title="Inspections"
        description="What's tracked on this aircraft and how much is left."
        action={
          canManage ? (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Add
            </Button>
          ) : undefined
        }
      >
        {q.isPending ? (
          <CardSkeleton rows={3} />
        ) : q.isError ? (
          <CardEmpty>Couldn&apos;t load inspections.</CardEmpty>
        ) : reminders.length === 0 ? (
          <CardEmpty>
            Nothing tracked on this tail yet.
            {canManage && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="underline underline-offset-2"
                >
                  Add the standard AVIATES set
                </button>{" "}
                to get its annual, 100-hour and the rest on the clock.
              </>
            )}
          </CardEmpty>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {summary.overdue > 0 && (
                <Badge variant="danger">{summary.overdue} overdue</Badge>
              )}
              {summary.dueSoon > 0 && (
                <Badge variant="warning">{summary.dueSoon} due soon</Badge>
              )}
              {summary.overdue === 0 && summary.dueSoon === 0 && (
                <Badge variant="success">All current</Badge>
              )}
              <span className="text-xs text-muted-foreground">{summary.total} tracked</span>
            </div>

            <DataTable
              columns={columns}
              data={paged.rows}
              paging={paging}
              total={paged.total}
              emptyMessage="Nothing tracked on this tail yet."
              onRowClick={(m) =>
                void navigateTo({
                  to: "/maintenance/inspections/$inspectionId",
                  params: { inspectionId: String(m.id) },
                })
              }
              mobileCard={(m) => {
                const due = m.due;
                const tone = dueTone(due);
                const notApplicable = due?.status === "notApplicable";
                const name = due?.name ?? m.template?.name ?? "Inspection";
                const badge = dueBadge(due);
                return (
                  <Card
                    className="cursor-pointer p-3"
                    onClick={() =>
                      void navigateTo({
                        to: "/maintenance/inspections/$inspectionId",
                        params: { inspectionId: String(m.id) },
                      })
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{name}</span>
                          {badge && <Badge variant="warning">{badge}</Badge>}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {notApplicable ? inspectionSentence(m) : dueDetail(due)}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 text-[13px] font-semibold tabular-nums",
                          notApplicable ? "font-normal text-muted-foreground" : FIGURE[tone]
                        )}
                      >
                        {dueAmount(due)}
                      </span>
                    </div>
                    {canManage && (
                      <div
                        className="mt-2 flex items-center justify-end gap-1 border-t pt-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ReminderFilesButton reminder={m} onClick={() => setFilesFor(m)} />
                        <Button variant="ghost" size="sm" onClick={() => setResolving(m)}>
                          Sign off
                        </Button>
                      </div>
                    )}
                  </Card>
                );
              }}
            />

            {reminders.length > SHOWN && (
              <p className="text-[13px] text-muted-foreground">
                {reminders.length - SHOWN} more,{" "}
                <Link
                  to="/maintenance"
                  search={{ view: "reminders", resourceId: String(resourceId) }}
                  className="underline underline-offset-2"
                >
                  see all for this tail
                </Link>
                .
              </p>
            )}
          </div>
        )}
      </DetailCard>

      {canManage && (
        <>
          <AddInspectionsModal
            open={adding}
            onOpenChange={setAdding}
            fixedResource={resource ?? null}
          />
          <ResolveReminderModal
            reminder={resolving}
            open={resolving != null}
            onOpenChange={(o) => !o && setResolving(null)}
          />
          <ReminderFilesSheet
            reminder={filesFor}
            open={filesFor != null}
            onOpenChange={(o) => !o && setFilesFor(null)}
          />
        </>
      )}
    </>
  );
}
