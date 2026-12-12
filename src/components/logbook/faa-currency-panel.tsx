import { CheckCircle2, Clock, Compass, Moon, ShieldAlert, Sun } from "lucide-react";
import type { FaaCurrencySnapshot, FaaCurrencyStatus } from "@/lib/flight-log";
import { formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

function statusBadge(status: FaaCurrencyStatus) {
  switch (status) {
    case "current":
      return (
        <Badge className="gap-1 bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-400">
          <CheckCircle2 className="size-3" /> Current
        </Badge>
      );
    case "expiring_soon":
      return (
        <Badge className="gap-1 bg-sky-600/15 text-sky-700 hover:bg-sky-600/15 dark:text-sky-400">
          <Clock className="size-3" /> Expiring soon
        </Badge>
      );
    case "grace":
      return (
        <Badge variant="outline" className="gap-1">
          <Clock className="size-3" /> 6-mo grace period
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="gap-1 text-muted-foreground">
          <ShieldAlert className="size-3" /> Not current
        </Badge>
      );
  }
}

function fmtYmd(ymd: string | null): string {
  if (!ymd) return "None logged";
  return formatDate(`${ymd}T12:00:00.000Z`, "MMM d, yyyy");
}

export function FaaCurrencyPanel({ currency }: { currency: FaaCurrencySnapshot }) {
  const dayPct = Math.min(100, Math.round((currency.dayVfr.count / currency.dayVfr.required) * 100));
  const nightPct = Math.min(
    100,
    Math.round((currency.nightVfr.count / currency.nightVfr.required) * 100)
  );
  const ifrApproachPct = Math.min(
    100,
    Math.round((currency.ifr.approaches / currency.ifr.requiredApproaches) * 100)
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {/* Day VFR */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sun className="size-4 text-primary" /> Day VFR Passenger
              </CardTitle>
              <CardDescription>{currency.dayVfr.citation} · 3 takeoffs & landings in 90 days</CardDescription>
            </div>
            {statusBadge(currency.dayVfr.status)}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium tabular-nums">
                {currency.dayVfr.count} / {currency.dayVfr.required} landings
              </span>
              <span className="text-xs text-muted-foreground">
                {currency.dayVfr.expiresAt
                  ? `Expires ${fmtYmd(currency.dayVfr.expiresAt)}`
                  : `Need ${currency.dayVfr.remaining} more to carry passengers`}
              </span>
            </div>
            <Progress value={dayPct} className="h-2" />
          </CardContent>
        </Card>

        {/* Night VFR */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Moon className="size-4 text-primary" /> Night VFR Passenger
              </CardTitle>
              <CardDescription>
                {currency.nightVfr.citation} · 3 full-stop night takeoffs & landings in 90 days
              </CardDescription>
            </div>
            {statusBadge(currency.nightVfr.status)}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium tabular-nums">
                {currency.nightVfr.count} / {currency.nightVfr.required} night FS landings
              </span>
              <span className="text-xs text-muted-foreground">
                {currency.nightVfr.expiresAt
                  ? `Expires ${fmtYmd(currency.nightVfr.expiresAt)}`
                  : `Need ${currency.nightVfr.remaining} more full-stop night landings`}
              </span>
            </div>
            <Progress value={nightPct} className="h-2" />
          </CardContent>
        </Card>

        {/* IFR Currency */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Compass className="size-4 text-primary" /> IFR Currency (6 HITS)
              </CardTitle>
              <CardDescription>
                {currency.ifr.citation} · 6 approaches & holding in 6 calendar months, or IPC
              </CardDescription>
            </div>
            {statusBadge(currency.ifr.status)}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium tabular-nums">
                {currency.ifr.approaches} / {currency.ifr.requiredApproaches} approaches ·{" "}
                {currency.ifr.holds} / {currency.ifr.requiredHolds} holds
              </span>
              <span className="text-xs text-muted-foreground">
                {currency.ifr.expiresAt && currency.ifr.status !== "expired" && currency.ifr.status !== "grace"
                  ? `Current through ${fmtYmd(currency.ifr.expiresAt)}`
                  : currency.ifr.status === "grace"
                    ? currency.ifr.graceExpiresAt
                      ? `Regain with safety pilot by ${fmtYmd(currency.ifr.graceExpiresAt)}`
                      : "Regain with safety pilot or simulator before IPC required"
                    : "IPC or 6 approaches + hold required"}
              </span>
            </div>
            <Progress value={ifrApproachPct} className="h-2" />
            {currency.ifr.lastIpcDate ? (
              <p className="text-xs text-muted-foreground">
                Last IPC / checkride: {fmtYmd(currency.ifr.lastIpcDate)}
              </p>
            ) : null}
          </CardContent>
        </Card>

        {/* Flight Review */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <CheckCircle2 className="size-4 text-primary" /> Flight Review (BFR)
              </CardTitle>
              <CardDescription>
                {currency.flightReview.citation} · 24 calendar months from Flight Review or checkride
              </CardDescription>
            </div>
            {statusBadge(currency.flightReview.status)}
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Last completed</span>
              <span className="font-medium tabular-nums">
                {fmtYmd(currency.flightReview.lastDate)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Expires end of month</span>
              <span className="font-medium tabular-nums">
                {fmtYmd(currency.flightReview.expiresAt)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Currency is computed automatically from the takeoffs, full-stop landings, instrument
        approaches, holds, Flight Reviews, IPCs, and checkrides logged in your AerScheduler flight
        log. Click any flight to add or update landings and approaches.
      </p>
    </div>
  );
}
