import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardCheck, KeyRound, Loader2, TriangleAlert } from "lucide-react";
import { loggedNoTime } from "./close-out";
import { useConfirmReview, useSetPin } from "@/features/queries";
import type { Reservation } from "@/types/api";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ResponsiveModal } from "@/components/responsive-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DocsHint } from "@/components/docs-hint";
import { Label } from "@/components/ui/label";

const PIN_LENGTH = 4;

function isAlreadyReviewedError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 400 &&
    /already reviewed/i.test(err.message)
  );
}

/**
 * Sign off a flight review with the caller's PIN. When the last required pilot confirms,
 * the server finalizes the review and auto-generates the invoice.
 *
 * Typing a PIN is itself the deliberate act, so there is no second confirm dialog on top
 * of this one, chaining them made signing off a three-click sequence through two buttons
 * reading "Confirm review". The consequence is stated inline instead.
 */
export function ConfirmReviewModal({
  open,
  onOpenChange,
  reservation,
  canCorrect = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservation: Reservation | null;
  /** May this viewer use Correct times? Decides what the no-time notice tells them to do. */
  canCorrect?: boolean;
}) {
  const qc = useQueryClient();
  const confirmReview = useConfirmReview(reservation?.id ?? 0);
  const setPinMutation = useSetPin();
  const { organization } = useAuth();
  // A school can turn the PIN off (Settings > Organization > Close-out). Missing reads as on.
  const pinRequired = organization?.preferences?.requirePinToSignOff !== false;
  const [pin, setPin] = React.useState("");
  const [showResetPin, setShowResetPin] = React.useState(false);
  const [newPin, setNewPin] = React.useState("");
  // Synchronous double-submit guard so rapid double-clicks never fire a second confirmReview.
  const submittingRef = React.useRef(false);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setPin("");
      setShowResetPin(false);
      setNewPin("");
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [open]);

  const valid = !pinRequired || pin.length === PIN_LENGTH;
  const newPinValid = newPin.length === PIN_LENGTH;
  const noTime = reservation != null && loggedNoTime(reservation);
  const busy = submitting || confirmReview.isPending;

  async function submit() {
    if (!reservation || !valid || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await confirmReview.mutateAsync(pinRequired ? { pin } : {});
      toast.success(noTime ? "Review confirmed. Nothing billed: no time logged" : "Review confirmed");
      onOpenChange(false);
    } catch (e) {
      if (isAlreadyReviewedError(e)) {
        void qc.invalidateQueries({ queryKey: ["reservations"] });
        void qc.invalidateQueries({ queryKey: ["invoices"] });
        toast.info("Your sign-off is already recorded.");
        onOpenChange(false);
        return;
      }
      toast.error(e instanceof ApiError ? e.message : "Couldn't confirm the review");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleInlinePinReset() {
    if (!newPinValid || setPinMutation.isPending) return;
    try {
      await setPinMutation.mutateAsync(newPin);
      setPin(newPin);
      setNewPin("");
      setShowResetPin(false);
      toast.success("PIN updated. You can sign off now.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't update PIN");
    }
  }

  return (
    <ResponsiveModal
      footer={
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="modal-confirm-review-modal"
            disabled={!valid || busy}
          >
            {busy ? "Confirming..." : pinRequired ? "Confirm review" : "Sign off"}
          </Button>
        </div>
      }
      open={open}
      onOpenChange={onOpenChange}
      title="Confirm review"
      description={
        pinRequired
          ? "Enter your confirmation PIN to sign off this flight."
          : "Check the readings, then sign off this flight."
      }
    >
      <form
        id="modal-confirm-review-modal"
        data-doc-shot="confirm-review-pin-modal"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {pinRequired && (
          <div className="space-y-2">
            {/* `block` matters: the PIN input is only w-28, so an inline <label> would
                let it sit on the same line, jammed against the label text. */}
            <Label htmlFor="review-pin" className="flex items-center gap-1.5">
              Confirmation PIN
              <DocsHint topic="confirmation-pin" />
            </Label>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                id="review-pin"
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.slice(0, PIN_LENGTH))}
                inputMode="text"
                maxLength={PIN_LENGTH}
                autoComplete="off"
                placeholder="1234"
                aria-invalid={pin.length > 0 && !valid}
                className="w-28 font-mono tracking-[0.4em]"
              />
              <button
                type="button"
                onClick={() => {
                  setShowResetPin((prev) => !prev);
                  setNewPin("");
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <KeyRound className="size-3.5" />
                {showResetPin ? "Hide PIN reset" : "Forgot your PIN? Reset it here"}
              </button>
            </div>
            {pin.length > 0 && !valid && (
              <p className="text-xs text-destructive">
                PIN must be exactly {PIN_LENGTH} characters.
              </p>
            )}

            {showResetPin && (
              <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
                <Label htmlFor="inline-reset-pin" className="text-xs font-medium">
                  Set a new {PIN_LENGTH}-character PIN
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="inline-reset-pin"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.slice(0, PIN_LENGTH))}
                    inputMode="text"
                    maxLength={PIN_LENGTH}
                    autoComplete="off"
                    placeholder="1234"
                    aria-invalid={newPin.length > 0 && !newPinValid}
                    className="w-28 font-mono tracking-[0.4em] bg-background"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!newPinValid || setPinMutation.isPending}
                    onClick={() => void handleInlinePinReset()}
                  >
                    {setPinMutation.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                    Save new PIN
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Saves immediately to your account and fills it in above so you can sign off right away.
                </p>
              </div>
            )}

            {!showResetPin && (
              <p className="text-xs text-muted-foreground">
                You can also manage your {PIN_LENGTH}-character PIN under Account &rarr; Security.
              </p>
            )}
          </div>
        )}

        {noTime ? (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3 text-sm"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              <span className="font-medium">No flight time logged.</span> The readings in
              match the readings out, so signing off bills nothing.{" "}
              {canCorrect
                ? "If it flew, close this and use Correct times (under Adjustments) first."
                : "If it flew, ask an admin or the instructor to correct the times first."}
            </span>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            <ClipboardCheck className="mt-0.5 size-4 shrink-0" />
            <span>
              {pinRequired
                ? "Your PIN is your signature on this flight record. "
                : "Signing off is your signature on this flight record. "}
              Once every assigned pilot has
              signed off, the invoice is generated automatically. It can be reopened before
              then, by an admin or the instructor on the booking.
            </span>
          </div>
        )}
      </form>
    </ResponsiveModal>
  );
}
