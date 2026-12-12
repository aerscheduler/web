import * as React from "react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  formatTenthsHours,
  useSignFlightLogEntry,
  type PendingFlightLogSignatureItem,
} from "@/lib/flight-log";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const CERT_STORAGE_KEY = "aer:cfi-cert-number";
const EXP_STORAGE_KEY = "aer:cfi-cert-expiry";

export function PendingSignaturesPanel({
  items,
}: {
  items: PendingFlightLogSignatureItem[];
}) {
  const { organization } = useAuth();
  const pinRequired = organization?.preferences?.requirePinToSignOff !== false;
  const signMut = useSignFlightLogEntry();
  const [active, setActive] = React.useState<PendingFlightLogSignatureItem | null>(null);
  const [certNumber, setCertNumber] = React.useState(() => {
    try {
      return localStorage.getItem(CERT_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [certExpiry, setCertExpiry] = React.useState(() => {
    try {
      return localStorage.getItem(EXP_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [remarks, setRemarks] = React.useState("");
  const [pin, setPin] = React.useState("");
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  function openSigner(item: PendingFlightLogSignatureItem) {
    setActive(item);
    setRemarks("");
    setPin("");
    setErrMsg(null);
  }

  async function handleSign(e: React.FormEvent) {
    e.preventDefault();
    if (!active) return;
    setErrMsg(null);
    const trimmedCert = certNumber.trim();
    if (!trimmedCert) {
      setErrMsg("Enter your CFI certificate number.");
      return;
    }

    try {
      try {
        localStorage.setItem(CERT_STORAGE_KEY, trimmedCert);
        if (certExpiry.trim()) localStorage.setItem(EXP_STORAGE_KEY, certExpiry.trim());
      } catch {
        // Ignore storage errors in private browsing.
      }
      await signMut.mutateAsync({
        logEntryId: active.logEntryId,
        certificateNumber: trimmedCert,
        certificateExpiry: certExpiry.trim() || null,
        instructorRemarks: remarks.trim() || null,
        pin: pinRequired ? pin.trim() || null : null,
      });
      toast.success(`Signed ${active.studentName}'s flight log entry.`);
      setActive(null);
    } catch (err) {
      setErrMsg(
        err instanceof ApiError ? err.message : "Could not record your CFI signature."
      );
    }
  }

  if (items.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            All caught up
          </CardTitle>
          <CardDescription>
            When students request a 14 CFR §61.51(h) digital logbook signature on a dual flight, it
            appears here for your review and sign-off.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => (
        <Card key={item.logEntryId}>
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm">{item.studentName}</span>
                <Badge variant="outline" className="tabular-nums text-[11px]">
                  {item.date}
                </Badge>
                {item.tailNumber ? (
                  <Badge variant="secondary" className="text-[11px]">
                    {item.tailNumber}
                  </Badge>
                ) : null}
                {item.isFlightReview ? <Badge variant="outline">BFR</Badge> : null}
                {item.isIpc ? <Badge variant="outline">IPC</Badge> : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>Total {formatTenthsHours(item.totalTenths)} hr</span>
                {item.dualReceivedTenths > 0 ? (
                  <span>Dual {formatTenthsHours(item.dualReceivedTenths)} hr</span>
                ) : null}
                {item.nightTenths > 0 ? (
                  <span>Night {formatTenthsHours(item.nightTenths)} hr</span>
                ) : null}
                {item.crossCountryTenths > 0 ? (
                  <span>XC {formatTenthsHours(item.crossCountryTenths)} hr</span>
                ) : null}
                {item.approachCount > 0 ? <span>{item.approachCount} approaches</span> : null}
                {item.route ? <span>{item.route}</span> : null}
              </div>
              {item.remarks ? (
                <p className="text-xs text-muted-foreground">{item.remarks}</p>
              ) : null}
            </div>

            <Button type="button" size="sm" onClick={() => openSigner(item)}>
              <ShieldCheck className="size-4" />
              Review &amp; sign
            </Button>
          </CardContent>
        </Card>
      ))}

      <Dialog open={active != null} onOpenChange={(o) => !o && setActive(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sign student logbook entry</DialogTitle>
            <DialogDescription>
              {active
                ? `${active.studentName} · ${active.date} · ${active.tailNumber ?? "Flight"} · ${formatTenthsHours(active.totalTenths)} hr total`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {errMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {errMsg}
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSign(e)} className="space-y-3.5">
            <div className="space-y-1">
              <Label htmlFor="cfi-cert">CFI certificate number</Label>
              <Input
                id="cfi-cert"
                placeholder="3918274CFI"
                value={certNumber}
                onChange={(e) => setCertNumber(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cfi-exp">Certificate expiration (optional)</Label>
              <Input
                id="cfi-exp"
                type="date"
                value={certExpiry}
                onChange={(e) => setCertExpiry(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cfi-remarks">Instructor remarks (optional)</Label>
              <Textarea
                id="cfi-remarks"
                rows={2}
                placeholder="Satisfactory steep turns, slow flight, and power-off stalls."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </div>

            {pinRequired ? (
              <div className="space-y-1">
                <Label htmlFor="cfi-pin">4-character sign-off PIN</Label>
                <Input
                  id="cfi-pin"
                  type="password"
                  maxLength={4}
                  autoComplete="off"
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                />
              </div>
            ) : null}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setActive(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={signMut.isPending}>
                {signMut.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Sign &amp; lock entry
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
