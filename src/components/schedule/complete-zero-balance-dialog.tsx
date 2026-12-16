import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ResponsiveModal } from "@/components/responsive-modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const NOTE_MAX_LENGTH = 255;

/**
 * Confirmation dialog for administratively completing a zero-balance reservation
 * without waiting for pilot PIN sign-offs.
 */
export function CompleteZeroBalanceDialog({
  open,
  onOpenChange,
  onConfirm,
  isBusy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (note: string | null) => void;
  isBusy?: boolean;
}) {
  const [note, setNote] = useState("");

  useEffect(() => {
    if (open) setNote("");
  }, [open]);

  const trimmed = note.trim();

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title="Complete (no charge)?"
      description="Marks this zero-balance reservation complete without waiting for pilot sign-offs. No invoice or ledger charge will be created, and any incomplete-flight grounding on rostered members will clear."
      footer={
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isBusy}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => onConfirm(trimmed.length > 0 ? trimmed : null)}
            disabled={isBusy}
          >
            {isBusy && <Loader2 className="size-4 animate-spin" />}
            Complete (no charge)
          </Button>
        </div>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="zero-balance-note">Reason (optional)</Label>
        <Textarea
          id="zero-balance-note"
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX_LENGTH))}
          placeholder="Reason (optional), e.g. weather scrub"
          rows={3}
          autoFocus
        />
        <p className="text-xs text-muted-foreground">
          Saved on this reservation&rsquo;s record alongside your name.
        </p>
      </div>
    </ResponsiveModal>
  );
}
