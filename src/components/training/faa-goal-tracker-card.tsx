import * as React from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Compass, Plus } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import {
  EMPTY_PRIOR_HOURS,
  FAA_CERTIFICATE_OPTIONS,
  formatRemainingHours,
  formatTenths,
  hasAnyPriorHours,
  hoursStringToTenths,
  loadFaaGoalPrefs,
  saveFaaGoalPrefs,
  tenthsToHoursString,
  useMyFaaGoal,
  type FaaCertificateId,
  type FaaGoalRequirement,
  type PriorHoursInput,
} from "@/lib/faa-goal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

export function FaaGoalTrackerCard({
  className,
}: {
  className?: string;
}) {
  const { user, orgUserId } = useAuth();
  const userId = user?.id ?? null;
  const prefsKey = userId ?? orgUserId ?? null;
  const [certificate, setCertificate] = React.useState<FaaCertificateId>(() =>
    loadFaaGoalPrefs(prefsKey, undefined, { userId, legacyOrgUserId: orgUserId }).certificate
  );
  const [prior, setPrior] = React.useState<PriorHoursInput>(() =>
    loadFaaGoalPrefs(prefsKey, undefined, { userId, legacyOrgUserId: orgUserId }).prior
  );
  const [priorOpen, setPriorOpen] = React.useState(false);

  const [totalDraft, setTotalDraft] = React.useState("");
  const [dualDraft, setDualDraft] = React.useState("");
  const [soloDraft, setSoloDraft] = React.useState("");

  // Reload saved preferences when switching accounts or schools.
  React.useEffect(() => {
    const loaded = loadFaaGoalPrefs(prefsKey, undefined, { userId, legacyOrgUserId: orgUserId });
    setCertificate(loaded.certificate);
    setPrior(loaded.prior);
  }, [prefsKey, userId, orgUserId]);

  const goalQuery = useMyFaaGoal({
    certificate,
    prior,
    enabled: prefsKey != null,
  });

  function selectCertificate(next: FaaCertificateId) {
    setCertificate(next);
    saveFaaGoalPrefs(prefsKey, { certificate: next, prior }, undefined, { userId });
  }

  function openPriorEditor() {
    if (!priorOpen) {
      setTotalDraft(tenthsToHoursString(prior.priorTotalTenths));
      setDualDraft(tenthsToHoursString(prior.priorDualTenths));
      setSoloDraft(tenthsToHoursString(prior.priorSoloTenths));
    }
    setPriorOpen((prev) => !prev);
  }

  function savePrior(e: React.FormEvent) {
    e.preventDefault();
    const nextPrior: PriorHoursInput = {
      priorTotalTenths: hoursStringToTenths(totalDraft),
      priorDualTenths: hoursStringToTenths(dualDraft),
      priorSoloTenths: hoursStringToTenths(soloDraft),
    };
    setPrior(nextPrior);
    saveFaaGoalPrefs(prefsKey, { certificate, prior: nextPrior }, undefined, { userId });
    setPriorOpen(false);
  }

  function clearPrior() {
    const nextPrior = { ...EMPTY_PRIOR_HOURS };
    setPrior(nextPrior);
    setTotalDraft("");
    setDualDraft("");
    setSoloDraft("");
    saveFaaGoalPrefs(prefsKey, { certificate, prior: nextPrior }, undefined, { userId });
    setPriorOpen(false);
  }

  const data = goalQuery.data;
  const activeOption = FAA_CERTIFICATE_OPTIONS.find((o) => o.id === certificate) ?? FAA_CERTIFICATE_OPTIONS[0];
  const anyPrior = hasAnyPriorHours(prior);

  return (
    <Card className={cn("overflow-hidden", className)} data-doc-shot="part-61-goal-tracker">
      <CardHeader className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Compass className="size-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">Part 61 FAA Goal Tracker</CardTitle>
                <Badge variant="secondary" className="font-normal">
                  {data?.citation ?? activeOption.citation}
                </Badge>
              </div>
              <CardDescription className="mt-0.5">
                Track your logged flight time against FAA hour minimums.
              </CardDescription>
            </div>
          </div>

          {data && (
            <div className="text-right">
              <div className="text-2xl font-semibold tabular-nums leading-none">
                {data.overallPercent}%
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.flightsCount} {data.flightsCount === 1 ? "flight" : "flights"} logged
              </div>
            </div>
          )}
        </div>

        {/* Segmented certificate selector */}
        <div
          role="tablist"
          aria-label="FAA certificate goal"
          className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1"
        >
          {FAA_CERTIFICATE_OPTIONS.map((opt) => {
            const active = opt.id === certificate;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectCertificate(opt.id)}
                className={cn(
                  "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {goalQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-2.5 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : goalQuery.isError ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
            <span>Could not load your Part 61 goal progress.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void goalQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : data ? (
          <>
            {/* Overall readiness bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Overall minimum hours readiness</span>
                <span className="tabular-nums text-muted-foreground">{data.overallPercent}%</span>
              </div>
              <Progress value={data.overallPercent} className="h-2.5" />
            </div>

            {/* Per-requirement rows */}
            <div className="divide-y divide-border rounded-lg border border-border">
              {data.requirements.map((req) => (
                <RequirementRow key={req.key} req={req} />
              ))}
            </div>

            {/* Endorsements and currency summary strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-muted px-2 py-1">
                  Active endorsements:{" "}
                  <span className="font-medium text-foreground tabular-nums">
                    {data.endorsements.activeCount}
                  </span>
                  {data.endorsements.expiringSoonCount > 0 && (
                    <span> ({data.endorsements.expiringSoonCount} expiring soon)</span>
                  )}
                </span>
                {data.currency.totalCount > 0 && (
                  <span className="rounded-md bg-muted px-2 py-1">
                    Currency:{" "}
                    <span className="font-medium text-foreground">
                      {data.currency.status === "current"
                        ? "Current"
                        : data.currency.status === "expiring_soon"
                          ? `${data.currency.expiringSoonCount} expiring soon`
                          : `${data.currency.expiredCount} expired`}
                    </span>
                  </span>
                )}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={openPriorEditor}
                className="h-7 gap-1 px-2 text-xs"
              >
                {anyPrior ? (
                  <>
                    Edit prior hours
                    {priorOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5" />
                    Add prior hours
                  </>
                )}
              </Button>
            </div>

            {/* Collapsible prior hours form for transfer students */}
            {priorOpen && (
              <form
                onSubmit={savePrior}
                className="space-y-3 rounded-lg border border-border bg-muted/30 p-3.5"
              >
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Hours flown before AerScheduler
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Saved on this browser and combined with your logged flights above.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="faa-prior-total" className="text-xs">
                      Prior total (hr)
                    </Label>
                    <Input
                      id="faa-prior-total"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.0"
                      value={totalDraft}
                      onChange={(e) => setTotalDraft(e.target.value)}
                      className="h-8 bg-background text-sm tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="faa-prior-dual" className="text-xs">
                      Prior dual (hr)
                    </Label>
                    <Input
                      id="faa-prior-dual"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.0"
                      value={dualDraft}
                      onChange={(e) => setDualDraft(e.target.value)}
                      className="h-8 bg-background text-sm tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="faa-prior-solo" className="text-xs">
                      Prior solo (hr)
                    </Label>
                    <Input
                      id="faa-prior-solo"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.0"
                      value={soloDraft}
                      onChange={(e) => setSoloDraft(e.target.value)}
                      className="h-8 bg-background text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {anyPrior ? (
                    <Button type="button" variant="ghost" size="sm" onClick={clearPrior} className="h-7 text-xs">
                      Clear prior hours
                    </Button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPriorOpen(false)}
                      className="h-7 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" className="h-7 text-xs">
                      Save prior hours
                    </Button>
                  </div>
                </div>
              </form>
            )}

            <p className="text-xs text-muted-foreground">
              Tracks your AerScheduler flights against FAA Part 61 hour minimums. Your instructor still verifies official logbook endorsements.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function RequirementRow({ req }: { req: FaaGoalRequirement }) {
  const hasTarget = req.targetTenths > 0;
  return (
    <div className="space-y-1.5 px-3.5 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-medium text-foreground">{req.label}</span>
          {req.informational && (
            <span className="text-[11px] text-muted-foreground">(tracked)</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs tabular-nums">
          <span className="font-medium text-foreground">
            {formatTenths(req.combinedTenths)}
            {hasTarget ? ` / ${formatTenths(req.targetTenths)} hr` : " hr"}
          </span>
          {hasTarget && !req.informational && (
            req.met ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5" />
                Met
              </span>
            ) : (
              <span className="text-muted-foreground">
                {formatRemainingHours(req.remainingTenths)}
              </span>
            )
          )}
        </div>
      </div>

      {hasTarget && (
        <Progress
          value={req.percentComplete}
          className={cn("h-1.5", req.informational && "opacity-60")}
        />
      )}

      {req.priorTenths > 0 && (
        <p className="text-[11px] text-muted-foreground tabular-nums">
          {formatTenths(req.schoolTenths)} hr logged + {formatTenths(req.priorTenths)} hr prior
        </p>
      )}
    </div>
  );
}
