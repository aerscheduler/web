import * as React from "react";
import { createPortal } from "react-dom";
import {
  CircleCheck,
  ClipboardCheck,
  Loader2,
  Lock,
  RotateCcw,
  PlaneLanding,
  PlaneTakeoff,
  ExternalLink,
  Receipt,
  SlidersHorizontal,
  SquarePen,
  Tag,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import type { Invoice, Reservation } from "@/types/api";
import { WhoPaysSection } from "./who-pays-section";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import {
  useBilling,
  useCompleteZeroBalance,
  useCreateReservationInvoice,
  useOrgLedgerSettings,
  useReopenCloseOut,
  useReservationInvoice,
  useEnsurePrepaidInvoice,
  useRecordPrepaidOffline,
} from "@/features/queries";
import { useTimeZone } from "@/lib/use-timezone";
import { OvernightMinimumNotice } from "./overnight-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExplainedButton } from "@/components/explained-button";
import { Separator } from "@/components/ui/separator";
import { DocsHint } from "@/components/docs-hint";
import { formatMoney } from "@/lib/utils";
import {
  adminCompletedByName,
  canCompleteZeroBalance,
  canCorrectReviewTimes,
  loggedNoTime,
  canCreateReservationInvoice,
  canOverridePricesInOrg,
  canOverrideReservationPayment,
  canReviewGuest,
  canRampReservation,
  canReopenCloseOut,
  canViewReservationInvoice,
  guestCloseOutLabel,
  hasLiveInvoice,
  hasStandingPrepaid,
  isAdminCompleted,
  isGuestReservation,
  isSignedOff,
  liveLedgerStakes,
  closeOutStep,
  prepaidIsCollected,
  prepaidNeedsCollection,
  packageInvoiceMissing,
  canCollectPackageOnBooking,
  readsMeters,
  usesBriefingNotMeters,
  confirmationCount,
  hasConfirmedReview,
  isReservationPersonnel,
  reviewerCount,
} from "./close-out";
import { LogSquawkModal } from "@/components/maintenance/log-squawk-modal";
import { CompleteZeroBalanceDialog } from "./complete-zero-balance-dialog";
import { ReopenCloseOutDialog } from "./reopen-close-out-dialog";
import { CloseOutCard } from "./close-out-card";
import { CloseOutRail } from "./close-out-rail";
import { CloseOutReadings } from "./close-out-readings";
import { RampModal } from "./ramp-modal";
import { ConfirmReviewModal } from "./confirm-review-modal";
import { ConfirmGuestReviewModal } from "./confirm-guest-review-modal";
import { CorrectTimesModal } from "./correct-times-modal";
import { OverridePaymentModal } from "./override-payment-modal";

/**
 * Role-aware close-out flow for a reservation, walking the state machine:
 * ramp out → ramp in → confirm review → (auto) invoice.
 *
 * TWO SHAPES, ONE STATE MACHINE.
 *
 * `full` is the booking's record page, where the close-out is the work: readings, who pays
 * what, corrections, hand-typed rates, the invoice.
 *
 * `panel` is the peek beside the board. It says WHERE the booking is and offers the ONE
 * action that step is asking for, and that button is portalled into the panel's sticky
 * footer rather than drawn in the middle of the body. Everything that is a form or a
 * decision is left to the record page.
 *
 * The split is deliberately a branch in here rather than a second component: the step
 * rules, the permission predicates and the modals are the fiddly part, and two copies of
 * them would drift the first time a step was added.
 */
export function CloseOutSection({
  reservation,
  variant = "full",
  actionSlot,
}: {
  reservation: Reservation;
  variant?: "full" | "panel";
  /**
   * Where the panel's primary action is drawn. The detail panel owns a sticky footer and
   * this section owns the decision about what belongs in it, so the button is portalled
   * across rather than the whole state machine being lifted into the sheet.
   */
  actionSlot?: HTMLElement | null;
}) {
  const { orgUserId, roles, isStaff, organization, permissions } = useAuth();
  //"Ramp any flight out and in" can be given to anybody (`dispatchAnyFlight`).
  const grants = React.useMemo(
    () => (permissions?.granted ? new Set<string>(permissions.granted) : null),
    [permissions?.granted]
  );
  const tz = useTimeZone();
  const r = reservation;
  const step = closeOutStep(r);
  //THE AIRCRAFT IS STILL OUT ON ANOTHER BOOKING. Ramp out could only fail ("already ramped
  //out"), and at NexwingAero it failed again and again with nothing saying why. Say it on
  //the button instead. The server names the booking if one is pressed anyway.
  const planeState = (r.resource as { type?: { plane?: { rampedIn?: boolean; tailNumber?: string } | null } | null } | null)
    ?.type?.plane;
  const aircraftOut = planeState?.rampedIn === false;
  const aircraftOutReason = `${planeState?.tailNumber ?? "This aircraft"} is still out on another booking. Ramp it in there first, then ramp this one out.`;
  //Only needed while there is still a minimum to disclose; once billed the invoice speaks.
  const billingQ = useBilling({ enabled: step !== "invoiced" });
  //`enabled` + `stripeEnabled` decide whether a rate override or a manual invoice can do
  //anything at all. The session's copy of the org carries the same two flags, so the money
  //actions below appear immediately rather than popping in when the fetch lands.
  const billing = billingQ.data ?? organization?.billing ?? null;
  //Ledger mode: same endpoint posts a flight_charge, but the copy must not say "invoice".
  const ledgerQ = useOrgLedgerSettings();
  const ledgerMode = ledgerQ.data?.enabled === true;
  //Whether THIS booking would post to the ledger, which is not the same as whether the
  //school is in ledger mode: a guest has no member account, so a guest flight always bills
  //through Stripe. Mirrors the app's `Reservation.expectsLedgerCharge`.
  const expectsLedger = ledgerMode && r.type !== "guest";

  const [rampMode, setRampMode] = React.useState<"out" | "in" | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [guestConfirmOpen, setGuestConfirmOpen] = React.useState(false);
  const [correctOpen, setCorrectOpen] = React.useState(false);
  const [overrideOpen, setOverrideOpen] = React.useState(false);
  const [squawkOpen, setSquawkOpen] = React.useState(false);
  const [reopenOpen, setReopenOpen] = React.useState(false);
  const [zeroCompleteOpen, setZeroCompleteOpen] = React.useState(false);

  const invoiceQ = useReservationInvoice(r.id, {
    enabled:
      step === "invoiced" &&
      hasLiveInvoice(r) &&
      canViewReservationInvoice(r, orgUserId, isStaff),
  });
  //The detail fetch is authoritative. Falling back to the row, take the first LIVE
  //invoice: on a split booking this is one payer's share rather than the booking's bill,
  //which is why the summary beside it reports the whole set instead.
  const invoice = invoiceQ.data ?? (r.invoices ?? []).find((i) => !i.voidedAt) ?? null;
  //How many people were billed. Shown beside the invoice so a group close-out doesn't
  //present one student's share as though it were the whole class's bill.
  const invoiceCount = (r.invoices ?? []).filter((i) => !i.voidedAt).length;
  const ledgerStakeCount = liveLedgerStakes(r).length;

  // A pilot on the flight may confirm, but only once. The server rejects a second
  // confirmation from the same person, so after signing off they wait on their
  // counterpart rather than being offered a button that can only 400.
  const alreadyConfirmed = hasConfirmedReview(r, orgUserId);
  const canConfirm = isReservationPersonnel(r, orgUserId) && !alreadyConfirmed;
  // Ramp out/in mirrors Flutter's !viewOnly: staff (admin/dispatcher), a pilot
  // assigned to this reservation, or anybody given "Ramp any flight out and in".
  const canRamp = canRampReservation(r, roles, orgUserId, grants);
  const isAdmin = roles.some((role) => role === "owner" || role === "admin");
  const canConfirmGuest = canReviewGuest(r, orgUserId, isAdmin);
  const guestName = r.personnel?.guests?.[0]?.name ?? "the guest";
  const needed = reviewerCount(r);
  const done = confirmationCount(r);

  // The three things the phone could do here and the console could not: retype a rate,
  // fix a reading, and bill a flight that closed out without an invoice. Each predicate
  // mirrors the server guard it will meet (see close-out.ts).
  const canOverride = canOverrideReservationPayment(r, roles, organization?.preferences, billing, orgUserId);
  const canCorrect = canCorrectReviewTimes(r, roles, orgUserId, grants);
  const noTime = loggedNoTime(r);
  const adminCompleted = isAdminCompleted(r);
  const completedByName = adminCompletedByName(r);
  const canZeroComplete = canCompleteZeroBalance(r, roles);
  const showZeroCompleteAction =
    canZeroComplete &&
    (step === "confirm" ||
      step === "confirmGuest" ||
      (step === "reviewed" && isSignedOff(r)));
  const canInvoice = canCreateReservationInvoice(r, roles, billing);
  const canReopen = canReopenCloseOut(r, roles, orgUserId);
  // Somebody who could have adjusted this booking, on a booking the BILL has now closed.
  // Worth one sentence: otherwise the action simply vanishes and reads as a permissions
  // problem.
  //
  // Keyed on `invoiced` rather than `reviewed`, which is the change. Sign-offs no longer
  // lock anything, so the old wording ("everyone has signed off, so the rates and readings
  // are now fixed") was being shown on bookings that were in fact perfectly adjustable, and
  // shown INSTEAD of the buttons that would have adjusted them.
  //ANYBODY WHO COULD HAVE ADJUSTED THIS, not just anybody who could have RE-PRICED it.
  //`canCorrectReviewTimes` is open to whoever can ramp the flight, which is a much wider
  //set than the admins and preference-holding instructors who may retype a rate. Gating the
  //explanation on the pricing rule meant a dispatcher, or a student on their own booking,
  //watched "Correct times" disappear the moment the flight was billed with nothing saying
  //why, which reads as a permissions problem rather than as a rule.
  const couldHaveAdjusted =
    canOverridePricesInOrg(roles, organization?.preferences) || canRampReservation(r, roles, orgUserId, grants);
  const pricesLocked =
    step === "invoiced" &&
    !canOverride &&
    !canCorrect &&
    r.type !== "maintenance" &&
    couldHaveAdjusted;
  // What has been typed by hand on this booking, in cents per hour. Only present on the
  // hydrated detail record (the board's list select omits the whole relation).
  const overrides = r.paymentOverrides ?? null;
  const hasOverrides =
    overrides != null &&
    (overrides.resourceRateOverride != null || overrides.instructorRateOverride != null);

  const createInvoice = useCreateReservationInvoice(r.id);
  const reopen = useReopenCloseOut(r.id);
  const completeZeroBalance = useCompleteZeroBalance(r.id);

  /**
   * A WAY BACK, which this flow has never had.
   *
   * Every step of the close-out moves forward and shuts behind it, and the last two shut
   * within a tap of each other on a single-pilot booking: the person typing the Hobbs in is
   * the only person who has to sign it off. A school that spotted a mistake afterwards had
   * one move left, which was to leave the wrong booking on the board and create a second one
   * carrying the real hours.
   *
   * Rendered at BOTH the sign-off step and the reviewed step, because a signature is worth
   * taking back the moment one exists. Keeping it in the `reviewed` branch alone hid it in
   * the case the feature's own rationale names: on a two-pilot dual the student signs off by
   * mistake at 1 of 2, and the wrong PIN could not be removed until the instructor also
   * signed off.
   *
   * Quiet, and last. It is the rare action at either step.
   */
  const reopenAction = canReopen ? (
    <Button
      variant="ghost"
      size="sm"
      //`full` is the record page, where a page-width ghost bar reads as a mistake.
      className="w-full text-muted-foreground sm:w-auto"
      onClick={() => setReopenOpen(true)}
      disabled={reopen.isPending}
    >
      {reopen.isPending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <RotateCcw className="size-4" />
      )}
      Reopen to make a correction
    </Button>
  ) : null;


  /**
   * Take the sign-offs back off a closed-out flight.
   *
   * Behind a confirm because it discards other people's signatures, and the dialog SAYS how
   * many, so nobody clears three pilots' PINs thinking they are undoing their own.
   */
  async function reopenCloseOut(reason: string) {
    try {
      await reopen.mutateAsync(reason);
      setReopenOpen(false);
      toast.success("Close-out reopened. Correct what you need to, then confirm again.");
    } catch (e) {
      //The server's refusal names the specific way out (void the invoice, or reverse the
      //ledger charge), so it is shown verbatim rather than flattened to a generic failure.
      toast.error(e instanceof ApiError ? e.message : "Couldn't reopen this close-out");
    }
  }

  async function submitCompleteZeroBalance(note: string | null) {
    try {
      await completeZeroBalance.mutateAsync({ note });
      setZeroCompleteOpen(false);
      toast.success("Completed (no charge).");
    } catch (e) {
      toast.error(
        e instanceof ApiError ? e.message : "Couldn't complete this zero-balance reservation"
      );
    }
  }

  async function raiseInvoice() {
    try {
      const { invoices, warnings } = await createInvoice.mutateAsync();
      //Says HOW MANY people were billed. A group close-out reporting "Invoice sent" leaves
      //a dispatcher unsure whether the rest of the class was charged at all.
      //Ledger mode posts flight_charges through the same endpoint — wording must match.
      toast.success(
        expectsLedger
          ? invoices.length === 1
            ? "Charged to account ledger"
            : `${invoices.length} ledger charges posted, one per person`
          : invoices.length === 1
            ? "Invoice sent"
            : `${invoices.length} invoices sent, one per person`
      );
      //A partial fan-out is a success AND a problem: invoices 1 and 3 are real money in
      //Stripe, and number 2 is not. Both have to be said.
      for (const warning of warnings) toast.warning(warning);
    } catch (e) {
      toast.error(
        e instanceof ApiError
          ? e.message
          : expectsLedger
            ? "Couldn't post the ledger charge"
            : "Couldn't create the invoice"
      );
    }
  }

  // A cancelled reservation is off the board, nothing to dispatch or close out.
  if (r.cancelledAt) return null;

  // A lesson with no aircraft is never dispatched and never ramps. It has one figure to
  // record (the instruction time) and then the sign-offs, so it gets its own wording all
  // the way through this section rather than being told to wait for an aeroplane that
  // isn't on the booking. Same helper the ramp modal and the Flutter app key on.
  const noMeters = usesBriefingNotMeters(r);
  const railKind =
    r.type === "maintenance" ? "maintenance" : r.type === "sim" || r.resource?.type?.simulator ? "simulator" : "flight";

  // Before the aircraft is ramped out the flight is simply scheduled, frame it
  // as "Dispatch", not "Close-out" (which only makes sense once it has flown).
  // Mirrors the Flutter detail view, which shows a neutral "Not Started" status
  // and a plain "Ramp Out" action rather than an overdue close-out prompt.
  const heading = step === "rampOut" && !noMeters ? "Dispatch" : "Close-out";

  /**
   * THE SQUAWK THE CONSOLE NEVER ASKED FOR.
   *
   * Close a flight out on the phone and the app opens a squawk form the moment the readings
   * are in, every time. The console asked nobody, ever, and worse: the whole Maintenance
   * area is hidden from instructors, students and renters, so the people who actually find
   * the discrepancy had no way to file one from a desk at all. Our own help page said as
   * much out loud, in the words "if you are one of those, use the app".
   *
   * `POST /maintenance/squawks` has always been `isOrgUser`. The restriction was never a
   * permission, it was a missing button, and this is the screen where the pilot is already
   * standing.
   *
   * Aircraft only. A squawk is a discrepancy on an aeroplane; a classroom has none, and the
   * modal's own tail field would have nothing to put in it.
   */
  const canSquawk = canRamp && r.resource?.type?.plane != null;

  //What the Adjustments card says while it is shut. Silent when there is nothing to report
  //beyond the buttons themselves, which is the ordinary case.
  const adjustmentsSummary = [
    hasOverrides ? "priced by hand" : null,
    pricesLocked ? "locked" : null,
  ]
    .filter(Boolean)
    .join(", ");

  /**
   * THE ONE THING THIS BOOKING IS ASKING FOR, for the panel's sticky footer.
   *
   * Null when the reader can only watch (a student looking at somebody else's flight, a
   * booking already billed). The footer then carries nothing but the link to the record
   * page, which is honest: there is no action here for this person right now.
   *
   * Every entry is a single click that opens a dialog or fires one mutation. Anything that
   * is a FORM (who pays what, a hand-typed rate, a correction, grading) is deliberately
   * absent, and lives on the record page instead.
   */
  const panelAction: {
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    disabled?: boolean;
    explain?: string;
  } | null = (() => {
    if (step === "rampOut" && canRamp) {
      return noMeters
        ? {
            label: "Review times",
            icon: <ClipboardCheck className="size-4" />,
            onClick: () => setRampMode("out"),
          }
        : {
            label: "Ramp out",
            icon: <PlaneTakeoff className="size-4" />,
            onClick: () => setRampMode("out"),
            disabled: aircraftOut,
            explain: aircraftOut ? aircraftOutReason : undefined,
          };
    }
    if (step === "rampIn" && canRamp) {
      return {
        label: "Ramp in",
        icon: <PlaneLanding className="size-4" />,
        onClick: () => setRampMode("in"),
      };
    }
    if (step === "confirm" && canConfirm) {
      return {
        label: "Confirm review",
        icon: <ClipboardCheck className="size-4" />,
        onClick: () => setConfirmOpen(true),
      };
    }
    if (step === "confirm" && canZeroComplete) {
      return {
        label: "Complete (no charge)",
        icon: completeZeroBalance.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <CircleCheck className="size-4" />
        ),
        onClick: () => setZeroCompleteOpen(true),
        disabled: completeZeroBalance.isPending,
      };
    }
    if (step === "confirmGuest" && canConfirmGuest) {
      return {
        label: guestCloseOutLabel(r),
        icon: <Receipt className="size-4" />,
        onClick: () => setGuestConfirmOpen(true),
      };
    }
    if (step === "confirmGuest" && canZeroComplete) {
      return {
        label: "Complete (no charge)",
        icon: completeZeroBalance.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <CircleCheck className="size-4" />
        ),
        onClick: () => setZeroCompleteOpen(true),
        disabled: completeZeroBalance.isPending,
      };
    }
    if (step === "reviewed" && adminCompleted) {
      return null;
    }
    if (step === "reviewed" && showZeroCompleteAction) {
      return {
        label: "Complete (no charge)",
        icon: completeZeroBalance.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <CircleCheck className="size-4" />
        ),
        onClick: () => setZeroCompleteOpen(true),
        disabled: completeZeroBalance.isPending,
      };
    }
    if (step === "reviewed" && noTime && !expectsLedger) {
      if (canCorrect) {
        return {
          label: noMeters ? "Correct instruction time" : "Correct times",
          icon: <SquarePen className="size-4" />,
          onClick: () => setCorrectOpen(true),
        };
      }
      return null;
    }
    if (step === "reviewed" && canInvoice && (!noTime || expectsLedger)) {
      return {
        label: expectsLedger ? "Post to ledger" : "Create invoice",
        icon: createInvoice.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Receipt className="size-4" />
        ),
        onClick: () => void raiseInvoice(),
        disabled: createInvoice.isPending,
      };
    }
    return null;
  })();

  /** Where the booking stands, in one sentence, for the panel. */
  const panelStatus = (() => {
    switch (step) {
      case "rampOut":
        if (!canRamp) return "Not started yet.";
        return noMeters
          ? "Record the instruction time once the lesson is done."
          : "Ready to dispatch. Ramp out when the aircraft departs.";
      case "rampIn":
        return readsMeters(r)
          ? "Ramped out, record the ending readings when the aircraft is back."
          : "Ramped out. Ramp in when the aircraft is back.";
      case "confirm":
        return `${noMeters ? "Times recorded. Needs sign-off." : "Flown. Needs pilot sign-off."} ${done} of ${needed} confirmed.`;
      case "confirmGuest":
        return hasStandingPrepaid(r)
          ? `Flown. Close out this guest flight for ${guestName}. The package invoice is already on file.`
          : `Flown. This guest flight needs to be closed out and billed to ${guestName}.`;
      case "reviewed":
        if (adminCompleted) {
          return completedByName
            ? `Completed (no charge) by ${completedByName}.`
            : "Completed (no charge).";
        }
        if (r.type === "maintenance") return "Maintenance complete. This booking isn't billed.";
        if (noTime && !expectsLedger) {
          return canCorrect
            ? "Review complete. Nothing billed because no flight time was logged. Use Correct times if it flew."
            : "Review complete. Nothing billed because no flight time was logged.";
        }
        return expectsLedger
          ? "Review complete. No ledger charge has been posted yet."
          : "Review complete. No invoice has been raised yet.";
      case "invoiced":
        if (prepaidNeedsCollection(r)) {
          const amount = r.prepaidInvoice?.total;
          return amount != null
            ? `Unpaid. Collect ${formatMoney(amount)} from ${guestName}.`
            : `Unpaid. Collect payment from ${guestName}.`;
        }
        if (prepaidIsCollected(r) && r.prepaidInvoice?.paidAt) {
          return `Paid · ${formatMoney(r.prepaidInvoice.total)}`;
        }
        if (prepaidIsCollected(r) && !r.prepaidInvoice) {
          return "Charged to the account ledger.";
        }
        if (ledgerStakeCount > 0) {
          return ledgerStakeCount > 1
            ? `Charged to the account ledger, split ${ledgerStakeCount} ways.`
            : "Charged to the account ledger.";
        }
        return invoiceCount > 1
          ? `Billed. ${invoiceCount} invoices, one per person.`
          : invoice
            ? `Invoice #${invoice.id} · ${formatMoney(invoice.total)}`
            : "This flight has been invoiced.";
    }
  })();

  if (variant === "panel") {
    return (
      <>
        <Separator />
        {/* `close-out-not-started` stays on the panel because that is the shot the help
            docs take of a booking waiting to be dispatched. The button it used to contain
            now sits in the footer, so the crop is the rail and the sentence. */}
        <section data-doc-shot="close-out-not-started" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {heading}
            </h3>
            {step === "invoiced" ? (
              <MoneyBadge r={r} invoice={invoice} />
            ) : adminCompleted ? (
              <Badge variant="secondary">Completed (no charge)</Badge>
            ) : null}
          </div>

          <CloseOutRail step={step} noMeters={noMeters} kind={railKind} />

          <div
            data-doc-shot={step === "confirm" ? "reservation-detail-awaiting-signoff" : undefined}
            className="space-y-2"
          >
            <p className="text-sm text-muted-foreground">{panelStatus}</p>
            {adminCompleted && r.adminCompletedNote?.trim() && (
              <p className="text-xs text-muted-foreground">
                Note: {r.adminCompletedNote.trim()}
              </p>
            )}
            <PackagePaymentCallout r={r} />
            {/* The one status worth a second line: you have signed, and the flight is
                waiting on somebody else, so there is nothing for you to do but wait. */}
            {step === "confirm" && !canConfirm && alreadyConfirmed && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
                <span>You&rsquo;ve signed off. Waiting on the other pilot to sign off.</span>
              </p>
            )}
            {showZeroCompleteAction && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {(step === "confirm" && canConfirm) ||
                (step === "confirmGuest" && canConfirmGuest) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setZeroCompleteOpen(true)}
                    disabled={completeZeroBalance.isPending}
                  >
                    {completeZeroBalance.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <CircleCheck className="size-4" />
                    )}
                    Complete (no charge)
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Zero balance: staff can complete with no charge.
                  </span>
                )}
                <DocsHint topic="zero-charge-closeout" />
              </div>
            )}
          </div>

          {/* What is on the record so far. Renders nothing before the booking has flown. */}
          <CloseOutReadings r={r} />

          {/* Money the school is owed that the readings alone do not explain. Rare, and
              wrong to fold away: somebody is being charged for a night the aircraft sat. */}
          {step !== "invoiced" && (
            <OvernightMinimumNotice
              start={new Date(r.start)}
              end={new Date(r.end)}
              timeZone={tz.zone}
              resource={r.resource ?? undefined}
              orgMinimumTenths={billingQ.data?.overnightMinimumTenths ?? null}
              graceMinutes={billingQ.data?.overnightGraceMinutes ?? null}
            />
          )}

          {/* A booking priced by hand does not cost what the rate card says, and that is
              true whether or not the reader ever opens the record page. The figures, and
              the buttons that change them, are over there. */}
          {hasOverrides && (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Tag className="mt-0.5 size-4 shrink-0" />
              <span>Priced by hand. The organization&rsquo;s rate card does not apply here.</span>
            </p>
          )}
        </section>

        {actionSlot &&
          panelAction &&
          createPortal(
            <ExplainedButton
              className="w-full"
              onClick={panelAction.onClick}
              disabled={panelAction.disabled}
              explain={panelAction.explain}
              summary={panelAction.explain}
            >
              {panelAction.icon}
              {panelAction.label}
            </ExplainedButton>,
            actionSlot
          )}

        <RampModal
          open={rampMode !== null}
          onOpenChange={(o) => !o && setRampMode(null)}
          reservation={r}
          mode={rampMode ?? "out"}
        />
        <ConfirmReviewModal open={confirmOpen} onOpenChange={setConfirmOpen} reservation={r} canCorrect={canCorrect} />
        <ConfirmGuestReviewModal
          open={guestConfirmOpen}
          onOpenChange={setGuestConfirmOpen}
          reservation={r}
        />
        <CompleteZeroBalanceDialog
          open={zeroCompleteOpen}
          onOpenChange={setZeroCompleteOpen}
          onConfirm={(note) => void submitCompleteZeroBalance(note)}
          isBusy={completeZeroBalance.isPending}
        />
      </>
    );
  }

  return (
    <>
      <Separator />
      <section data-doc-shot="close-out-not-started" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {heading}
          </h3>
          {/* Only the money state, which the rail cannot carry: an invoice can be paid or
              voided long after the flight is over. Everything before billing is the rail's
              to say, and saying it twice in different words was half of what made this
              section noisy. */}
          {step === "invoiced" ? (
            <MoneyBadge r={r} invoice={invoice} />
          ) : adminCompleted ? (
            <Badge variant="secondary">Completed (no charge)</Badge>
          ) : null}
        </div>

        <CloseOutRail step={step} noMeters={noMeters} kind={railKind} />

        {/* What is on the record so far. Renders nothing before the booking has flown. */}
        <CloseOutReadings r={r} />

        {step === "rampOut" &&
          (canRamp ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {noMeters
                  ? "Record the instruction time once the lesson is done."
                  : aircraftOut
                    ? aircraftOutReason
                    : "Ready to dispatch. Ramp out when the aircraft departs."}
              </p>
              <ExplainedButton
                className="w-full sm:w-auto"
                onClick={() => setRampMode("out")}
                disabled={!noMeters && aircraftOut}
                explain={!noMeters && aircraftOut ? aircraftOutReason : undefined}
              >
                {noMeters ? (
                  <>
                    <ClipboardCheck className="size-4" /> Review times
                  </>
                ) : (
                  <>
                    <PlaneTakeoff className="size-4" /> Ramp out
                  </>
                )}
              </ExplainedButton>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Not started yet.</p>
          ))}

        {step === "rampIn" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {/* A glider has no ending readings, so telling the desk to record some sends
                  them looking for a box the ramp sheet deliberately does not have. */}
              {readsMeters(r)
                ? "Ramped out, record the ending readings when the aircraft is back."
                : "Ramped out. Ramp in when the aircraft is back."}
            </p>
            {canRamp && (
              <Button className="w-full sm:w-auto" onClick={() => setRampMode("in")}>
                <PlaneLanding className="size-4" /> Ramp in
              </Button>
            )}
          </div>
        )}

        {step === "confirm" && (
          <div data-doc-shot="reservation-detail-awaiting-signoff" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {noMeters ? "Times recorded. Needs sign-off." : "Flown. Needs pilot sign-off."}{" "}
              <span className="tnum text-foreground">
                {done} of {needed}
              </span>{" "}
              confirmed.
            </p>
            {canConfirm ? (
              <Button className="w-full sm:w-auto" onClick={() => setConfirmOpen(true)}>
                <ClipboardCheck className="size-4" /> Confirm review
              </Button>
            ) : alreadyConfirmed ? (
              <div className="flex items-start gap-2 text-sm text-muted-foreground">
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
                <span>You&rsquo;ve signed off. Waiting on the other pilot to sign off.</span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Waiting for the assigned pilot(s) to sign off.
              </p>
            )}
            {canZeroComplete && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant={canConfirm ? "outline" : "default"}
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={() => setZeroCompleteOpen(true)}
                  disabled={completeZeroBalance.isPending}
                >
                  {completeZeroBalance.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CircleCheck className="size-4" />
                  )}
                  Complete (no charge)
                </Button>
                <DocsHint topic="zero-charge-closeout" />
              </div>
            )}
            {reopenAction}
          </div>
        )}

        {step === "confirmGuest" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {hasStandingPrepaid(r)
                ? "Flown: close out this guest flight for "
                : "Flown: this guest flight needs to be closed out and billed to "}
              <span className="text-foreground">{guestName}</span>
              {hasStandingPrepaid(r) ? ". The invoice is already on file." : "."}
            </p>
            {canConfirmGuest ? (
              <Button className="w-full sm:w-auto" onClick={() => setGuestConfirmOpen(true)}>
                <Receipt className="size-4" /> {guestCloseOutLabel(r)}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                An admin or the assigned instructor can close this out.
              </p>
            )}
            {canZeroComplete && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant={canConfirmGuest ? "outline" : "default"}
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={() => setZeroCompleteOpen(true)}
                  disabled={completeZeroBalance.isPending}
                >
                  {completeZeroBalance.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CircleCheck className="size-4" />
                  )}
                  Complete (no charge)
                </Button>
                <DocsHint topic="zero-charge-closeout" />
              </div>
            )}
          </div>
        )}

        <PackagePaymentCallout r={r} />

        {/* The overnight minimum, from dispatch through to sign-off. Deliberately shown at
            every step before the invoice exists rather than only at ramp-in: the person who
            ramps the aircraft back in is often not the person who booked it and saw the
            notice on the form, and after "invoiced" the invoice itself is the honest answer.

            Renders nothing for a same-day booking or a school with no minimum, which is
            almost every booking. */}
        {step !== "invoiced" && (
          <OvernightMinimumNotice
            start={new Date(r.start)}
            end={new Date(r.end)}
            timeZone={tz.zone}
            resource={r.resource ?? undefined}
            orgMinimumTenths={billingQ.data?.overnightMinimumTenths ?? null}
            graceMinutes={billingQ.data?.overnightGraceMinutes ?? null}
          />
        )}

        {/* Anything wrong with the aeroplane, from the person who just flew it. */}
        {canSquawk && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-muted-foreground sm:w-auto"
            onClick={() => setSquawkOpen(true)}
          >
            <Wrench className="size-4" /> Report a squawk
          </Button>
        )}

        {/* Who pays what, on a booking with more than one person on it. Offered from the
            moment the flight is back until it's billed, after that the charges describe
            the shares they were computed from, and the server refuses to change them.

            Renders nothing for a one-person booking, which is the overwhelming majority. */}
        {step !== "invoiced" && canRamp && <WhoPaysSection r={r} />}
        {step === "invoiced" && canRamp && (r.payers?.length ?? 0) >= 2 && (
          <p className="text-sm text-muted-foreground">
            Who pays what is locked
            {ledgerStakeCount > 0
              ? " — this flight was charged to the ledger"
              : " — see the invoice(s) above for each share"}
            .
          </p>
        )}

        {/* Corrections and hand-typed prices. Both were phone-only until now, which meant a
            dispatcher at a desk with a mistyped Hobbs reading in front of them had to pick
            up an iPhone to fix it.

            They live together because they are the same act from the pilots' point of view:
            each rewrites what the flight costs, and each discards every PIN already
            entered. */}
        {(canCorrect || canOverride || hasOverrides || pricesLocked) && (
          <CloseOutCard
            title="Adjustments"
            icon={SlidersHorizontal}
            summary={adjustmentsSummary || undefined}
            docShot="close-out-adjustments"
          >
          <div className="space-y-2">
            {hasOverrides && (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
                <Tag className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="text-muted-foreground">
                  Priced by hand:{" "}
                  <span className="tnum text-foreground">
                    {[
                      overrides?.resourceRateOverride != null
                        ? `${formatMoney(overrides.resourceRateOverride)}/hr aircraft`
                        : null,
                      overrides?.instructorRateOverride != null
                        ? `${formatMoney(overrides.instructorRateOverride)}/hr instruction`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                  . The organization&rsquo;s rate card does not apply to this booking.
                </span>
              </div>
            )}

            {(canCorrect || canOverride) && (
              <div className="flex flex-wrap gap-2">
                {canCorrect && (
                  <Button variant="outline" size="sm" onClick={() => setCorrectOpen(true)}>
                    <SquarePen className="size-4" />
                    {noMeters ? "Correct instruction time" : "Correct times"}
                  </Button>
                )}
                {canOverride && (
                  <Button variant="outline" size="sm" onClick={() => setOverrideOpen(true)}>
                    <Tag className="size-4" />
                    {hasOverrides ? "Change rates" : "Override payment"}
                  </Button>
                )}
              </div>
            )}

            {/* The one moment worth explaining rather than silently hiding a button: the
                server refuses both actions once money is standing against the booking, and a
                dispatcher who watched the option disappear would otherwise reasonably
                conclude their permissions had changed.

                It names the way back, because there is one now. Voiding the invoice (or
                reversing the ledger charge) reopens every adjustment on this card, which is
                what the product's own error message has always claimed and could not
                deliver. */}
            {pricesLocked && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" />
                <span>
                  This flight has been billed, so its rates and readings are fixed while that
                  bill stands.{" "}
                  {/* HOW THIS BOOKING WAS BILLED, not what mode the school is in today.
                      Keyed on `ledgerMode` it told a school that had switched to the ledger
                      to "reverse the ledger charge" on a flight carrying a Stripe invoice
                      and no ledger stake, which is an instruction with nothing to act on.
                      A school can switch modes, and old bookings keep the bill they were
                      given. Same reasoning as the server's `liveBillRefusal`. */}
                  {hasLiveInvoice(r)
                    ? "Void the invoice to reopen them, or adjust the money on the invoice instead."
                    : "Reverse the ledger charge on the member\u2019s billing tab to reopen them, or adjust the money there instead."}
                </span>
              </p>
            )}
          </div>
          </CloseOutCard>
        )}

        {step === "reviewed" && adminCompleted && (
          <div className="space-y-3">
            <div
              data-testid="admin-completed-status"
              className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm"
            >
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">Completed (no charge)</span>
                  <DocsHint topic="zero-charge-closeout" />
                </div>
                <p className="text-muted-foreground">
                  {completedByName
                    ? `Closed out administratively by ${completedByName}. No invoice or ledger charge was created.`
                    : "Closed out administratively. No invoice or ledger charge was created."}
                </p>
                {r.adminCompletedNote?.trim() && (
                  <p className="text-xs text-muted-foreground">
                    Note: {r.adminCompletedNote.trim()}
                  </p>
                )}
              </div>
            </div>
            {reopenAction}
          </div>
        )}

        {step === "reviewed" && !adminCompleted && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
              <span>
                {/* Maintenance is never billed (pricing refuses the type outright), so
                    promising an invoice or a ledger charge that is never coming is simply
                    wrong. It reads as a bill still in flight on a booking that has none. */}
                {/* A GUEST is always billed by Stripe, whatever mode the school is in:
                    `shouldPostReservationToLedger` refuses the moment a guest is the payer.
                    Reading `ledgerMode` alone promised a ledger-mode school that a charge
                    would appear on a discovery flight where none can ever post. The app has
                    carried this carve-out all along, in `expectsLedgerCharge`. */}
                {r.type === "maintenance"
                  ? "Maintenance complete. This booking isn't billed."
                  : //Readings in equal readings out: there is nothing to bill, and Create
                    //invoice would only be refused for a zero total. Usually a scrubbed
                    //flight (Murray, 20 in 90 days to 2026-10-13).
                    //A LEDGER school closes a zero-time flight with a 0.00 charge (the server
                    //posts one at sign-off since 2026-11-17). Reaching this line means it has
                    //not, which is every booking signed off before then: offer the post.
                    noTime && expectsLedger && canInvoice
                    ? "Review complete. No flight time was logged. Post it to the ledger at 0.00 to close it out."
                  : noTime
                    ? canCorrect
                      ? "Review complete. Nothing billed: no flight time was logged. If it flew, use Correct times under Adjustments and sign off again; it bills then."
                      : "Review complete. Nothing billed: no flight time was logged."
                  : canInvoice
                    ? expectsLedger
                      ? "Review complete, and this flight has no ledger charge yet. Post one when you're ready."
                      : "Review complete, and this flight has no invoice against it. Raise one when you're ready."
                    : expectsLedger
                      ? //DO NOT PROMISE A BILL NOBODY IS GOING TO RAISE. This read "will appear
                        //here once it's posted" whenever the button was hidden, which is
                        //exactly when nothing is coming: the automatic fan-out has already run
                        //and failed, and this viewer cannot retry it. A school watched that
                        //sentence on a flown flight for as long as they cared to.
                        "Review complete, and no ledger charge has been posted. An admin can raise one."
                      : "Review complete, and no invoice has been raised against this flight. An admin can raise one."}
              </span>
            </div>
            {/* The bill normally mints itself the moment the last pilot signs off. When
                that fails (Stripe unreachable, a rate missing at the time) the booking sits
                here reviewed and unbilled, and until now the only way to bill it was the
                phone. Admin only, because the endpoint is. Ledger mode posts a
                flight_charge through the same route — label must not say "invoice". */}
            {canInvoice && (!noTime || expectsLedger) && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  {expectsLedger ? "Post to ledger" : "Create invoice"}
                  {expectsLedger && <DocsHint topic="post-to-ledger" />}
                </div>
                <Button
                  className="w-full sm:w-auto"
                  onClick={() => void raiseInvoice()}
                  disabled={createInvoice.isPending}
                >
                  {createInvoice.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />{" "}
                      {expectsLedger ? "Posting charge…" : "Creating invoice…"}
                    </>
                  ) : (
                    <>
                      <Receipt className="size-4" />{" "}
                      {expectsLedger ? "Post to ledger" : "Create invoice"}
                    </>
                  )}
                </Button>
              </div>
            )}
            {showZeroCompleteAction && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant={canInvoice && (!noTime || expectsLedger) ? "outline" : "default"}
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={() => setZeroCompleteOpen(true)}
                  disabled={completeZeroBalance.isPending}
                >
                  {completeZeroBalance.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CircleCheck className="size-4" />
                  )}
                  Complete (no charge)
                </Button>
                <DocsHint topic="zero-charge-closeout" />
              </div>
            )}
            {reopenAction}
          </div>
        )}

        {step === "invoiced" && (
          <div className="space-y-3">
            {/* Mixed voided-invoice leftovers + live ledger stake, or a true split across
                invoice + ledger: show every live money artifact, not only the first invoice. */}
            {ledgerStakeCount > 0 && (
              <LedgerChargeSummary
                splitAcross={ledgerStakeCount > 1 ? ledgerStakeCount : null}
              />
            )}
            {invoiceCount > 0 && (
              <InvoiceSummary
                invoice={invoice}
                loading={invoiceQ.isLoading && !invoice}
                splitAcross={invoiceCount > 1 ? invoiceCount : null}
              />
            )}
          </div>
        )}
      </section>

      <RampModal
        open={rampMode !== null}
        onOpenChange={(o) => !o && setRampMode(null)}
        reservation={r}
        mode={rampMode ?? "out"}
      />
      <ConfirmReviewModal open={confirmOpen} onOpenChange={setConfirmOpen} reservation={r} canCorrect={canCorrect} />
      <ConfirmGuestReviewModal
        open={guestConfirmOpen}
        onOpenChange={setGuestConfirmOpen}
        reservation={r}
      />
      <CorrectTimesModal open={correctOpen} onOpenChange={setCorrectOpen} reservation={r} />
      {/* The tail comes from the booking, so the modal never asks for it. That also keeps
          it usable by a student: the fleet list behind its picker is staff-only, and this
          way nothing fetches it. */}
      {canSquawk && (
        <LogSquawkModal
          open={squawkOpen}
          onOpenChange={setSquawkOpen}
          fixedResource={r.resource ?? null}
        />
      )}
      <ReopenCloseOutDialog
        open={reopenOpen}
        onOpenChange={setReopenOpen}
        onConfirm={(reason) => void reopenCloseOut(reason)}
        signOffCount={done}
        isGuest={isGuestReservation(r)}
        isAdminCompleted={adminCompleted}
        isBusy={reopen.isPending}
      />
      <CompleteZeroBalanceDialog
        open={zeroCompleteOpen}
        onOpenChange={setZeroCompleteOpen}
        onConfirm={(note) => void submitCompleteZeroBalance(note)}
        isBusy={completeZeroBalance.isPending}
      />
      <OverridePaymentModal
        open={overrideOpen}
        onOpenChange={setOverrideOpen}
        reservation={r}
        defaultInstructorRateCents={billing?.defaultInstructorRate}
      />
    </>
  );
}

/**
 * The money state of a billed booking, and only that.
 *
 * Every earlier state used to be duplicated here as a second badge beside a heading that
 * already changed word, and a sentence of prose that changed with both. The rail carries
 * those now. What it cannot carry is what happened to the invoice afterwards: an invoice is
 * paid or voided days later, with the flight itself unchanged.
 */
function StepBadge({ invoice }: { invoice: Invoice | null }) {
  if (invoice?.paidAt) return <Badge variant="success">Paid</Badge>;
  if (invoice?.voidedAt) return <Badge variant="outline">Void</Badge>;
  return <Badge variant="warning">Billed</Badge>;
}

function MoneyBadge({ r, invoice }: { r: Reservation; invoice: Invoice | null }) {
  if (prepaidNeedsCollection(r)) return <Badge variant="warning">Collect payment</Badge>;
  if (prepaidIsCollected(r)) {
    return <Badge variant="success">{r.prepaidInvoice?.paidAt ? "Paid" : "Charged"}</Badge>;
  }
  return <StepBadge invoice={invoice} />;
}

function PackagePaymentCallout({ r }: { r: Reservation }) {
  const { orgUserId, roles } = useAuth();
  const canCollect = canCollectPackageOnBooking(r, orgUserId, roles);
  const ensure = useEnsurePrepaidInvoice();
  const offline = useRecordPrepaidOffline();
  const missing = packageInvoiceMissing(r);
  const invoice = r.prepaidInvoice;
  const unpaid = prepaidNeedsCollection(r);
  const amount = invoice?.total != null ? formatMoney(invoice.total) : null;
  const payLink = invoice?.stripePaymentLink ?? null;
  const busy = ensure.isPending || offline.isPending;

  const record = async (method: "cash" | "check") => {
    try {
      const body = await offline.mutateAsync({ reservationId: r.id, method });
      if (body.warning) toast.warning(body.warning);
      else toast.success(method === "check" ? "Recorded check." : "Recorded cash.");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not record that payment");
    }
  };

  const retryInvoice = async () => {
    try {
      await ensure.mutateAsync(r.id);
      toast.success("Invoice sent");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not create the invoice");
    }
  };

  const showMissing = missing && canCollect;
  if (!showMissing && !hasStandingPrepaid(r)) return null;

  const title = showMissing
    ? "Invoice did not go out"
    : unpaid
      ? amount
        ? `Collect payment · ${amount}`
        : "Collect payment"
      : invoice?.paidAt
        ? amount
          ? `Paid · ${amount}`
          : "Paid"
        : "Charged to account";
  const detail = showMissing
    ? "Send the Stripe invoice, or record a check or cash. Close-out will not bill Hobbs twice."
    : unpaid
      ? "They can pay any time. Close-out records Hobbs and does not bill again."
      : "Close-out records Hobbs and does not bill again.";

  const actions = showMissing ? (
    <>
      <Button size="sm" disabled={busy} onClick={() => void retryInvoice()}>
        Send invoice
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void record("check")}>
        Record check
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void record("cash")}>
        Record cash
      </Button>
    </>
  ) : unpaid && canCollect ? (
    <>
      {payLink ? (
        <Button asChild variant="outline" size="sm">
          <a href={payLink} target="_blank" rel="noreferrer">
            <ExternalLink className="size-4" /> Open pay link
          </a>
        </Button>
      ) : null}
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void record("check")}>
        Record check
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void record("cash")}>
        Record cash
      </Button>
    </>
  ) : unpaid && payLink ? (
    <Button asChild variant="outline" size="sm">
      <a href={payLink} target="_blank" rel="noreferrer">
        <ExternalLink className="size-4" /> Open pay link
      </a>
    </Button>
  ) : null;

  return (
    <div
      data-testid={showMissing ? "package-payment-missing" : "package-payment-callout"}
      data-doc-shot={
        showMissing
          ? "package-payment-missing"
          : unpaid
            ? "package-payment-collect"
            : invoice?.paidAt
              ? "package-payment-paid"
              : undefined
      }
      className="rounded-lg border border-border bg-muted/40 p-3"
    >
      <div className="flex items-start gap-2 text-sm">
        <Receipt className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-medium">
            {title}
            <DocsHint topic="collection-style" />
          </div>
          <p className="mt-0.5 text-muted-foreground">{detail}</p>
          {actions ? <div className="mt-2 flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      </div>
    </div>
  );
}

function LedgerChargeSummary({ splitAcross }: { splitAcross: number | null }) {
  return (
    <div
      data-doc-shot="close-out-ledger-summary"
      className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm"
    >
      <Receipt className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div>
        <div className="inline-flex items-center gap-1.5 font-medium">
          Charged to account ledger
          <DocsHint topic="post-to-ledger" />
        </div>
        <p className="mt-0.5 text-muted-foreground">
          This flight was posted to the member&rsquo;s ledger
          {splitAcross ? ` (${splitAcross} shares)` : ""}. Open their billing tab for the
          receipt or to reassign the charge.
        </p>
      </div>
    </div>
  );
}

function InvoiceSummary({
  invoice,
  loading,
  splitAcross,
}: {
  invoice: Invoice | null;
  loading: boolean;
  /** How many people were billed, when it was more than one. */
  splitAcross: number | null;
}) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading invoice…
      </div>
    );
  }
  if (!invoice) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Receipt className="size-4 shrink-0" /> This flight has been invoiced.
      </div>
    );
  }

  //Says WHOSE share this is. Without it a group close-out shows one student's figures as
  //though they were the class's bill, which is the same mistake, in the UI, that the
  //server's old students[0] payer selection made in the money.
  const items = invoice.items ?? [];
  const subtotal = invoice.subtotal ?? items.reduce((s, it) => s + it.qty * it.unitPrice, 0);

  return (
    <div
      data-doc-shot="close-out-invoice-summary"
      className="space-y-3 rounded-lg border border-border bg-muted/40 p-3"
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <Receipt className="size-4 shrink-0 text-muted-foreground" />
        Invoice #{invoice.id}
        {splitAcross && (
          <span className="ml-1.5 font-normal text-muted-foreground">
            (one of {splitAcross} shares for this booking)
          </span>
        )}
      </div>

      {items.length > 0 && (
        <ul className="space-y-1 text-sm">
          {items.map((it) => (
            <li key={it.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                {it.name}
                {it.qty > 1 && <span className="text-muted-foreground"> × {it.qty}</span>}
              </span>
              <span className="tnum shrink-0">{formatMoney(it.qty * it.unitPrice)}</span>
            </li>
          ))}
        </ul>
      )}

      <Separator />
      <div className="space-y-1 text-sm">
        {invoice.tax != null && invoice.tax > 0 && (
          <div className="flex justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span className="tnum">{formatMoney(subtotal)}</span>
          </div>
        )}
        <div className="flex items-center justify-between font-semibold">
          <span>Total</span>
          <span className="tnum text-lg">{formatMoney(invoice.total)}</span>
        </div>
      </div>
    </div>
  );
}
