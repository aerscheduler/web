import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import {
  fetchExternalSignPreview,
  formatTenthsHours,
  submitExternalSign,
  type ExternalSignPreview,
} from "@/lib/flight-log";

export const Route = createFileRoute("/sign-flight/$token")({
  component: ExternalCfiSignFlightPage,
});

function ExternalCfiSignFlightPage() {
  const { token } = Route.useParams();
  const [preview, setPreview] = React.useState<ExternalSignPreview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadErr, setLoadErr] = React.useState<string | null>(null);

  const [signerName, setSignerName] = React.useState("");
  const [certNumber, setCertNumber] = React.useState("");
  const [certExpiry, setCertExpiry] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [submitErr, setSubmitErr] = React.useState<string | null>(null);
  const [signedDone, setSignedDone] = React.useState<{
    signerName: string;
    signerCertificateNumber: string;
  } | null>(null);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadErr(null);
    fetchExternalSignPreview(token)
      .then((data) => {
        if (!active) return;
        setPreview(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadErr(
          err instanceof ApiError
            ? err.message
            : "This signature link has expired or is no longer valid."
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitErr(null);
    if (!signerName.trim() || !certNumber.trim()) {
      setSubmitErr("Enter your full name and FAA CFI certificate number.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitExternalSign(token, {
        signerName: signerName.trim(),
        certificateNumber: certNumber.trim().toUpperCase(),
        certificateExpiry: certExpiry.trim() || null,
        instructorRemarks: remarks.trim() || null,
      });
      setSignedDone({
        signerName: res.signerName,
        signerCertificateNumber: res.signerCertificateNumber,
      });
    } catch (err) {
      setSubmitErr(
        err instanceof ApiError ? err.message : "Could not record your signature. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell variant="page">
      <div className={preview && !signedDone ? "mx-auto w-full max-w-4xl space-y-6" : "mx-auto w-full max-w-xl space-y-6"}>
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : loadErr ? (
          <div className="space-y-4 rounded-xl border bg-card p-6 text-center">
            <h1 className="text-lg font-semibold">Signature link unavailable</h1>
            <p className="text-sm text-muted-foreground">{loadErr}</p>
            <p className="text-xs text-muted-foreground">
              Ask the pilot to open the flight in AerScheduler and generate a fresh sign-off link.
            </p>
          </div>
        ) : signedDone ? (
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-start justify-between gap-3 border-b px-6 py-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
                  <h1 className="text-base font-semibold">Flight log entry signed and locked</h1>
                </div>
                <p className="text-xs text-muted-foreground">
                  Logged hours and training fields are now permanently locked per 14 CFR §61.51(h).
                </p>
              </div>
              <Badge variant="success">Locked</Badge>
            </div>

            <dl className="divide-y px-6 text-sm">
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs text-muted-foreground">Signing instructor</dt>
                <dd className="font-medium text-foreground">{signedDone.signerName}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs text-muted-foreground">FAA CFI certificate</dt>
                <dd className="font-mono text-xs font-medium text-foreground">
                  {signedDone.signerCertificateNumber}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs text-muted-foreground">Verification link</dt>
                <dd className="text-xs text-muted-foreground">Single-use token consumed</dd>
              </div>
            </dl>

            <div className="flex flex-col gap-2 border-t bg-muted/25 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Teaching independent students?</span>{" "}
                Free digital logbook and FAA currency on web, iOS, and Android.
              </div>
              <Link
                to="/signup"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Create a free AerScheduler account
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </div>
        ) : preview ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-5 text-primary" />
                <h1 className="text-xl font-semibold">Sign flight log entry</h1>
              </div>
              <p className="text-sm text-muted-foreground">
                <strong>{preview.pilotName}</strong> requested your 14 CFR §61.51(h) instructor
                signature for this flight. No AerScheduler account is required.
              </p>
            </div>

            <div className="grid items-start gap-6 lg:grid-cols-[0.95fr_1.05fr]">
            {/* Locked flight summary */}
            <div className="space-y-3 rounded-xl border bg-card p-5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="tabular-nums">
                  {preview.date}
                </Badge>
                {preview.tailNumber ? <Badge variant="secondary">{preview.tailNumber}</Badge> : null}
                {preview.makeModel ? (
                  <span className="text-xs text-muted-foreground">{preview.makeModel}</span>
                ) : null}
                <Badge variant="outline">{preview.categoryClass}</Badge>
                {preview.isFlightReview ? <Badge>Flight Review (BFR)</Badge> : null}
                {preview.isIpc ? <Badge>IPC (§61.57(d))</Badge> : null}
                {preview.isCheckride ? <Badge>Checkride</Badge> : null}
              </div>

              {preview.route ? (
                <div className="text-xs text-muted-foreground">
                  Route: <span className="font-medium text-foreground">{preview.route}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-3 text-xs tabular-nums sm:grid-cols-4">
                <div>
                  <div className="text-muted-foreground">Total</div>
                  <div className="font-semibold">{formatTenthsHours(preview.totalTenths)} hr</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Dual recv</div>
                  <div className="font-semibold">
                    {formatTenthsHours(preview.dualReceivedTenths)} hr
                  </div>
                </div>
                {preview.nightTenths > 0 ? (
                  <div>
                    <div className="text-muted-foreground">Night</div>
                    <div className="font-semibold">{formatTenthsHours(preview.nightTenths)} hr</div>
                  </div>
                ) : null}
                {preview.crossCountryTenths > 0 ? (
                  <div>
                    <div className="text-muted-foreground">XC</div>
                    <div className="font-semibold">
                      {formatTenthsHours(preview.crossCountryTenths)} hr
                    </div>
                  </div>
                ) : null}
                {preview.actualInstrumentTenths + preview.simulatedInstrumentTenths > 0 ? (
                  <div>
                    <div className="text-muted-foreground">Instrument</div>
                    <div className="font-semibold">
                      {formatTenthsHours(
                        preview.actualInstrumentTenths + preview.simulatedInstrumentTenths
                      )}{" "}
                      hr
                    </div>
                  </div>
                ) : null}
                {preview.approachCount > 0 ? (
                  <div>
                    <div className="text-muted-foreground">Approaches</div>
                    <div className="font-semibold">{preview.approachCount}</div>
                  </div>
                ) : null}
                {preview.dayLandingsFullStop + preview.nightLandingsFullStop > 0 ? (
                  <div>
                    <div className="text-muted-foreground">FS Landings</div>
                    <div className="font-semibold">
                      {preview.dayLandingsFullStop}D / {preview.nightLandingsFullStop}N
                    </div>
                  </div>
                ) : null}
              </div>

              {preview.remarks ? (
                <div className="text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Pilot notes:</span> {preview.remarks}
                </div>
              ) : null}
            </div>

            {submitErr ? (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {submitErr}
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 rounded-xl border bg-card p-5">
              <div className="space-y-1">
                <Label htmlFor="ext-cfi-name">Instructor full name</Label>
                <Input
                  id="ext-cfi-name"
                  placeholder="Sam Ortiz"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="ext-cfi-cert">CFI certificate #</Label>
                  <Input
                    id="ext-cfi-cert"
                    placeholder="3918274CFI"
                    value={certNumber}
                    onChange={(e) => setCertNumber(e.target.value.toUpperCase())}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ext-cfi-exp">Cert expiry (optional)</Label>
                  <Input
                    id="ext-cfi-exp"
                    type="date"
                    value={certExpiry}
                    onChange={(e) => setCertExpiry(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="ext-cfi-remarks">Training description &amp; remarks</Label>
                <Textarea
                  id="ext-cfi-remarks"
                  rows={2}
                  placeholder="Satisfactory Flight Review per 14 CFR §61.56 (1.0 hr ground, 1.5 hr flight)."
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                Sign &amp; lock entry (14 CFR §61.51(h))
              </Button>
            </form>
            </div>
          </>
        ) : null}
      </div>
    </AuthShell>
  );
}
