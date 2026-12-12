import * as React from "react";
import { pendingOAuthRequest } from "@/lib/oauth-pending";

import { createFileRoute, redirect, useNavigate, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { isAuthenticated, needsEmailVerification, useAuth, isStaffSync, isAdminSync, isDemoSync, setPersonalPilotMode } from "@/lib/auth";
import {
  clearOnboardingSticky,
  readStickyStep,
  writeStickyStep,
} from "@/lib/onboarding-sticky";
import { typedAirportIdent } from "@/lib/airport-ident";
import { AirportField, countryName, subdivisionOf } from "@/components/facilities/airport-field";
import { Combobox } from "@/components/combobox";
import { DEVICE_TIME_ZONE, isValidTimeZone, timeZoneOptions } from "@/lib/timezone";
import type { AirportMatch } from "@/types/api";
import { addDays, startOfDay } from "date-fns";
import {
  useConnectStripe,
  useCreateLocation,
  useCreatePlane,
  usePlanes,
  useReservations,
  useSubscription,
  useSubscriptionCheckout,
  useUpdateLocation,
  useUpdateOrganization,
  useUpdateOrgUserPreferences,
} from "@/features/queries";
import { api, apiList, ApiError } from "@/lib/api";
import {
  attributionChannel,
  attributionPayload,
  attributionSource,
  clearAttribution,
  readAttribution,
} from "@/lib/attribution";
import {
  SETUP_INTENTS,
  HEARD_FROM_OPTIONS,
  SCHEDULED_WITH_OPTIONS,
  SHOP_SCHEDULED_WITH_OPTIONS,
  SELF_ROLE_OPTIONS,
  inferredIntent,
  pickerIntentFromSource,
  resolveSetupSource,
  type SetupIntent,
} from "@/lib/onboarding-intent";
import { track } from "@/lib/analytics";
import { trackAdConversion } from "@/lib/ads";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TailNumberField } from "@/components/aircraft/tail-number-field";
import {
  AIRCRAFT_CATEGORIES,
  CLASSES_BY_CATEGORY,
  meterModeForCategory,
  label as vocabLabel,
  type AircraftCategory,
  type AircraftClass,
} from "@/components/aircraft/vocabulary";
import { Checkbox } from "@/components/ui/checkbox";
import { MoneyInput } from "@/components/money-input";
import { AUTH_CONTROL, AuthShell } from "@/components/auth-shell";
import { PeopleGroupsEmptyGraphic } from "@/components/empty-graphics/people-groups";
import { InstructorsEmptyGraphic } from "@/components/empty-graphics/instructors";
import { AircraftEmptyGraphic } from "@/components/empty-graphics/aircraft";
import { LocationsEmptyGraphic } from "@/components/empty-graphics/locations";
import { MaintenanceEmptyGraphic } from "@/components/empty-graphics/maintenance";
import { CustomerAircraftStep, FirstJobStep, ShopRatesStep } from "@/components/onboarding/shop-steps";
import { ReservationForm } from "@/components/schedule/reservation-form";
import { civilDateInZone } from "@/lib/timezone";
import { useTimeZone } from "@/lib/use-timezone";
import { DocsHint } from "@/components/docs-hint";
import { ChipQuestion, Field, MultiChipQuestion, Nav, Step } from "@/components/onboarding/wizard-parts";
import {
  StandingPreferenceFields,
  useStandingPreferenceForm,
} from "@/components/slot-offers/standby-forms";
import { orgSlotOffersEnabled } from "@/lib/slot-offers-enabled";
import { canStandBy, isOwner } from "@/lib/permissions";
import { PerPlanePricingNote } from "@/components/subscription/plan";
import { TrialTerms } from "@/components/subscription/gate";
import { subscriptionStatus } from "@/lib/subscription";
import { toast } from "sonner";

export const Route = createFileRoute("/onboarding")({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: "/login" });
    if (needsEmailVerification()) throw redirect({ to: "/verify-email" });
  },
  validateSearch: (search: Record<string, unknown>): { restart?: boolean; card?: "added" | "cancelled" } => {
    const restart = search.restart === true || search.restart === "1" || search.restart === "true";
    //Where Stripe sends them back from the card step: `added` on success, `cancelled` on Back.
    const card = search.card === "added" || search.card === "cancelled" ? search.card : undefined;
    return { ...(restart ? { restart: true } : {}), ...(card ? { card } : {}) };
  },
  component: Onboarding,
});

/** Replay the wizard from the persona picker. Local `npm run dev` only. */
function useWizardRestart() {
  const { restart } = Route.useSearch();
  return Boolean(import.meta.env.DEV && restart);
}

// ---------------------------------------------------------------- shared

type Persona = "student" | "instructor" | "school" | "owner" | "shop" | "pilot";
type OrgType =
  | "flight_school"
  | "flying_club"
  | "rental"
  | "solo_instructor"
  | "aircraft_owner"
  | "maintenance_shop";

const EMPTY_ADDRESS = {
  streetAddress1: "",
  streetAddress2: "",
  city: "",
  state: "",
  zipCode: "",
  country: "",
};

// The server accepts these exact category/class strings; a free-text box lets typos
// through and 400s, so "Other" uses a dropdown of these.

function apiErr(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong. Your entries are safe. Try again.";
}

/** First airport/site id for this org, or null when the list is empty. Throws on a failed GET. */
async function firstLocationId(): Promise<number | null> {
  const { data } = await apiList<{ id: number }>("/locations");
  const id = data[0]?.id;
  return typeof id === "number" && Number.isFinite(id) ? id : null;
}

// ---------------------------------------------------------------- orchestrator

function Onboarding() {
  const { organization } = useAuth();
  const navigate = useNavigate();
  const restart = useWizardRestart();
  const [persona, setPersona] = React.useState<Persona | null>(null);
  const sticky = readStickyStep(organization?.id);

  React.useEffect(() => {
    if (restart) clearOnboardingSticky();
  }, [restart]);

  // A student who just joined HAS an organization now, and every branch below reads that
  // as "an operator mid-setup" or "a member done here". Keep them in their own flow, which
  // asks when they fly and then sends them to book.
  if (persona === "student") return <StudentFlow onBack={() => setPersona(null)} />;

  // Never let a public demo session enter the live onboarding wizard (avoids
  // mutating demo org onboarding state, firing ad conversions, or hitting Stripe 403).
  if (organization && isDemoSync()) {
    return <AllSet name={organization.name} />;
  }
  // Complete, and this tab is not mid-wizard. sticky 2 keeps billing; sticky 1
  // keeps aircraft after Back. A new tab has no sticky, so complete → AllSet.
  // `?restart=1` on the local dev server ignores that so the wizard can be walked
  // again without reseeding.
  if (!restart && organization?.preferences?.newOrgOnboardingComplete && sticky == null) {
    return <AllSet name={organization.name} />;
  }
  // A member who joined an incomplete school is not an operator. Create operation,
  // Add aircraft, and Continue-with-an-org-already (PATCH) all require admin, and
  // local `?restart=1` must not punch through that.
  if (organization && !isAdminSync()) {
    return <AllSet name={organization.name} />;
  }
  // Org already exists (refresh after Create operation). Skip the persona picker
  // so they cannot mint a second school; resume aircraft or billing from sticky.
  if (!restart && organization && !persona) {
    const resume: Exclude<Persona, "student" | "pilot"> =
      organization.organizationType === "solo_instructor"
        ? "instructor"
        : organization.organizationType === "aircraft_owner"
          ? "owner"
          : organization.organizationType === "maintenance_shop"
            ? "shop"
            : "school";
    return <OperationFlow persona={resume} onBack={() => setPersona(null)} />;
  }
  if (!persona)
    return (
      <PersonaRouter
        onPick={(p) => {
          // The first branch in the funnel. A campaign that sends mostly students when
          // you are trying to sell to schools is a targeting problem, not a copy problem,
          // and this is the only event that shows it.
          track("onboarding_persona_selected", { persona: p, channel: attributionChannel() });
          if (p === "pilot") {
            setPersonalPilotMode(true);
            void navigate({ to: pendingOAuthRequest() ? "/oauth/authorize" : "/me/logbook" });
            return;
          }
          setPersona(p);
        }}
      />
    );
  return <OperationFlow persona={persona as Exclude<Persona, "student" | "pilot">} replay={restart} onBack={() => setPersona(null)} />;
}

function AllSet({ name }: { name: string }) {
  const home = isStaffSync() ? "/dashboard" : "/me";
  const label = home === "/me" ? "Go to Home" : "Go to dashboard";
  return (
    <Shell>
      <div className="text-left">
        <h1 className="text-[28px] font-semibold tracking-tight sm:text-[32px]">You&rsquo;re all set</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          {home === "/me"
            ? `${name} is ready.`
            : `${name} is ready. Remaining setup is on your dashboard.`}
        </p>
        <Button asChild size="lg" className={`mt-8 ${AUTH_CONTROL}`}>
          <Link to={home}>{label}</Link>
        </Button>
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- persona router

function PersonaRouter({ onPick }: { onPick: (p: Persona) => void }) {
  // Somebody who came from the shop side of the site sees the shop first. Everybody else
  // sees it last, after the flying operations it sits beside.
  const shopFirst = React.useMemo(() => inferredIntent(readAttribution()) === "shop", []);
  const shopCard = (
    <PersonaCard
      graphic={MaintenanceEmptyGraphic}
      title="I run a maintenance shop"
      blurb="An A&P shop or repair station. Work orders on customers' aircraft, billed to the owner."
      onClick={() => onPick("shop")}
    />
  );
  return (
    <Shell wide>
      <Step
        title="What brings you to AerScheduler?"
        sub="Join an organization with a code, or start your own operation. This picks the path, not a preference you can flip later."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shopFirst ? <div className="sm:col-span-2 lg:col-span-3 [&>button]:w-full">{shopCard}</div> : null}
          <PersonaCard
            graphic={PeopleGroupsEmptyGraphic}
            title="I'm joining an organization"
            blurb="A student or renter with a code from your organization or club."
            onClick={() => onPick("student")}
          />
          <PersonaCard
            graphic={AircraftEmptyGraphic}
            title="I'm tracking my personal flight log"
            blurb="Log personal flights, import ForeFlight or MyFlightbook CSVs, and track FAA currency and IACRA 8710 totals. No school required."
            onClick={() => onPick("pilot")}
          />
          <PersonaCard
            graphic={AircraftEmptyGraphic}
            title="I own an airplane"
            blurb="Just the tail and a home airport. No students, no front desk."
            onClick={() => onPick("owner")}
          />
          <PersonaCard
            graphic={InstructorsEmptyGraphic}
            title="I'm an independent instructor"
            blurb="Just you. If you teach at an organization, join with their code instead."
            onClick={() => onPick("instructor")}
          />
          <PersonaCard
            graphic={LocationsEmptyGraphic}
            title="I run a flight school, club, or FBO"
            blurb="Set up your fleet, team, and schedule."
            onClick={() => onPick("school")}
          />
          {shopFirst ? null : shopCard}
        </div>
      </Step>
    </Shell>
  );
}

function PersonaCard({
  graphic: Graphic,
  title,
  blurb,
  onClick,
  selected,
}: {
  graphic: React.ComponentType<{ className?: string }>;
  title: string;
  blurb: string;
  onClick: () => void;
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-full flex-col items-start gap-3 rounded-xl border p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/40 sm:p-5",
        selected && "border-primary bg-primary/5 ring-1 ring-primary"
      )}
    >
      <Graphic />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{blurb}</span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- student flow

function StudentFlow({ onBack }: { onBack: () => void }) {
  const { joinByCode } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [requested, setRequested] = React.useState(false);
  const [askStandby, setAskStandby] = React.useState(false);
  const { organization, roles } = useAuth();

  const goBook = React.useCallback(() => void navigate({ to: "/me/book" }), [navigate]);
  // Right after joining, the session may not have the new school yet. Wait for it rather
  // than skipping the question on a blank; then skip only where it cannot apply.
  const standbyStep =
    askStandby && organization != null && orgSlotOffersEnabled(organization) && canStandBy(roles);
  React.useEffect(() => {
    if (askStandby && organization != null && !standbyStep) goBook();
  }, [askStandby, organization, standbyStep, goBook]);

  async function submit() {
    if (!code.trim()) return setError("Enter the code your organization gave you.");
    setBusy(true);
    setError(null);
    try {
      const outcome = await joinByCode(code);
      if (outcome === "joined") {
        await qc.invalidateQueries();
        toast.success("You're in!");
        // One question before the first booking: when they usually fly, so a cancelled
        // slot that fits reaches them. Skipped where offers are off or they can't be seated.
        setAskStandby(true);
      } else {
        setRequested(true);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That code didn't work. Double-check it and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (standbyStep) {
    return (
      <Shell>
        <Step
          title="When are you usually free to fly?"
          sub="When someone cancels a time that fits you, we'll offer it to you first. You can always say no, and change this later on your profile."
        >
          <StandbyStep onDone={goBook} />
        </Step>
      </Shell>
    );
  }
  if (askStandby) {
    return (
      <Shell>
        <div className="grid place-items-center py-10">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      {requested ? (
        <div className="text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-[color-mix(in_oklch,var(--success)_15%,transparent)] text-success">
            <CheckCircle2 className="size-6" />
          </div>
          <h1 className="mt-4 text-lg font-semibold">Request sent</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            This is a private organization, so an admin needs to approve you. You&rsquo;ll get access as
            soon as they do.
          </p>
          <Button variant="outline" className="mt-5" onClick={onBack}>
            <ArrowLeft className="size-4" /> Back
          </Button>
        </div>
      ) : (
        <Step title="Join your organization" sub="Enter the code your flight school or club shared with you.">
          <Field id="join-code" label="Invite code" error={error ?? ""}>
            <Input
              id="join-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. MURRAY-AV"
              autoFocus
              autoComplete="off"
              className="text-center font-mono text-lg tracking-widest"
              aria-invalid={!!error}
            />
          </Field>
          <div className="flex items-center gap-2 pt-2">
            <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back" disabled={busy}>
              <ArrowLeft className="size-4" />
            </Button>
            <div className="flex-1" />
            <Button size="lg" className={AUTH_CONTROL} onClick={submit} disabled={busy || !code.trim()}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Join
              {!busy && <ArrowRight className="size-4" />}
            </Button>
          </div>
          <button
            type="button"
            onClick={onBack}
            disabled={busy}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            Don&rsquo;t have a code? Set up an operation instead.
          </button>
        </Step>
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- operation flow

const SUBTYPES: {
  key: OrgType;
  label: string;
  blurb: string;
  graphic: React.ComponentType<{ className?: string }>;
}[] = [
  {
    key: "flight_school",
    label: "Flight school",
    blurb: "Students, instructors, a training fleet.",
    graphic: AircraftEmptyGraphic,
  },
  {
    key: "flying_club",
    label: "Flying club",
    blurb: "Members share aircraft and split the costs.",
    graphic: PeopleGroupsEmptyGraphic,
  },
  {
    key: "rental",
    label: "Rental / FBO",
    blurb: "You rent aircraft to checked-out pilots.",
    graphic: LocationsEmptyGraphic,
  },
];

/**
 * Everyone who is starting an operation: solo CFI, school, club, FBO.
 *
 * One flow rather than two, because after the type is chosen they differ only in
 * wording. The operation itself is type, name and home airport, then what to set
 * up first, then a tail, then the first booking (reusing the real ReservationForm
 * modal), then optional Stripe Connect only after a booking exists, then product tips.
 * The rest of setup is a checklist on the dashboard, where it can be done in any order,
 * by any admin, on any day.
 */
function OperationFlow({
  persona,
  onBack,
  replay = false,
}: {
  persona: Exclude<Persona, "student">;
  onBack: () => void;
  /** Local `?restart=1`: start at type/name even though the org already exists. */
  replay?: boolean;
}) {
  const { user, organization, roles, createOrganization, markOrgOnboardingComplete, rehydrate } = useAuth();
  const canConnectBilling = isOwner(roles);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const updateOrg = useUpdateOrganization();
  const updateLocation = useUpdateLocation();
  const updatePrefs = useUpdateOrgUserPreferences();

  const solo = persona === "instructor";
  const owner = persona === "owner";
  //An A&P shop or repair station. Its type is decided by the card it picked and its first
  //thing to get working is the shop, so it skips both the type and the intent pages, and
  //after the name it walks its own steps: rates, the aircraft in the hangar, the first job.
  const shop = persona === "shop";
  const skipType = solo || owner || shop;
  //Set by the shop's aircraft and job steps, so the last screen can land on the job.
  const [shopAircraft, setShopAircraft] = React.useState<{ id: number; tail: string; hobbs: number; tach: number } | null>(null);
  const [firstJobId, setFirstJobId] = React.useState<number | null>(null);
  //Set by the flying operation's aircraft and first-booking steps.
  const [firstAircraft, setFirstAircraft] = React.useState<{ resourceId: number; tail: string } | null>(null);
  const [firstBookingId, setFirstBookingId] = React.useState<number | null>(null);
  const who = user?.name?.trim().split(" ")[0];
  const attribution = React.useMemo(() => readAttribution(), []);

  //Whether the school still owes its card (card-required trial, no card yet). Only used to
  //decide where Back lands; the card step reads the same answer itself.
  const subscription = useSubscription({ enabled: !!organization && !shop });
  const cardStillOwed = subscription.data?.state === "card_required";
  const existingPlanes = usePlanes(undefined, { enabled: !!organization && !shop });
  const onboardingWindow = React.useMemo(() => {
    const now = new Date();
    return {
      from: startOfDay(addDays(now, -45)).toISOString(),
      to: startOfDay(addDays(now, 60)).toISOString(),
    };
  }, []);
  const existingBookings = useReservations(
    onboardingWindow.from,
    onboardingWindow.to,
    undefined,
    { enabled: !!organization && !shop }
  );
  const resolvedFirstBookingId =
    firstBookingId ?? existingBookings.data?.[0]?.id ?? null;
  const firstTail =
    firstAircraft ??
    (existingPlanes.data && existingPlanes.data.length > 0
      ? {
          resourceId: existingPlanes.data[0].id,
          tail: existingPlanes.data[0].type?.plane?.tailNumber ?? "",
        }
      : null);

  const creating = React.useRef(false);
  const finishing = React.useRef(false);
  // Resume on aircraft if the org already exists (refresh after Create operation,
  // before billing). Sticky step 2 keeps a refresh on the Stripe nudge.
  const [step, setStep] = React.useState(() => {
    if (replay) return 0;
    const sticky = readStickyStep(organization?.id);
    if (sticky) {
      const clamped = Math.min(sticky, shop ? 4 : 5);
      if (!shop && clamped === 4 && !isOwner(roles)) return 5;
      return clamped;
    }
    return organization ? 1 : 0;
  });
  const [orgPage, setOrgPage] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [showErrors, setShowErrors] = React.useState(false);
  const [subtype, setSubtype] = React.useState<OrgType>(() => {
    const t = organization?.organizationType;
    if (
      t === "flight_school" ||
      t === "flying_club" ||
      t === "rental" ||
      t === "solo_instructor" ||
      t === "aircraft_owner" ||
      t === "maintenance_shop"
    ) {
      return t;
    }
    if (shop) return "maintenance_shop";
    if (owner) return "aircraft_owner";
    return solo ? "solo_instructor" : "flight_school";
  });
  const [orgName, setOrgName] = React.useState(
    organization?.name?.trim() ||
      (owner
        ? who
          ? `${who}'s Airplane`
          : "My Airplane"
        : solo
          ? who
            ? `${who}'s Flight Instruction`
            : "My Flight Instruction"
          : "")
  );
  const [airport, setAirport] = React.useState("");
  //Set only by choosing a row from the lookup. Everything derived from it (the address,
  //and the time zone every booking here will be read in) is absent for a typed-out field,
  //which is exactly what onboarding has always sent.
  const [airportPick, setAirportPick] = React.useState<AirportMatch | null>(null);
  //The school's time zone, asked for here because it is REQUIRED: hours and booking rules
  //are read on the airport's clock, so a school without one has its members refused when
  //they book (Holmes Aviation and S&S Aircraft, September 2026). It used to be set only as
  //a side effect of picking the airport from the lookup; typing it by hand left none.
  //Starts on this computer's zone, follows a picked airport, and stops following once the
  //person chooses one themselves. Always visible, so it is confirmed rather than guessed.
  const [zone, setZone] = React.useState<string>(() =>
    isValidTimeZone(organization?.timeZone)
      ? organization.timeZone
      : isValidTimeZone(DEVICE_TIME_ZONE)
        ? DEVICE_TIME_ZONE
        : ""
  );
  const [zoneFrom, setZoneFrom] = React.useState<"saved" | "airport" | "device" | "chosen">(() =>
    isValidTimeZone(organization?.timeZone) ? "saved" : "device"
  );
  const zoneTouched = React.useRef(false);
  const zoneOptions = React.useMemo(() => timeZoneOptions(), []);
  const [locationId, setLocationId] = React.useState<number | null>(null);
  const [homeLocation, setHomeLocation] = React.useState<{
    id: number;
    name: string;
    address?: {
      streetAddress1?: string;
      streetAddress2?: string | null;
      city?: string;
      state?: string;
      zipCode?: string;
      country?: string;
    } | null;
  } | null>(null);
  const [intent, setIntent] = React.useState<SetupIntent | null>(() =>
    shop ? "shop" : inferredIntent(attribution) ?? "scheduling"
  );
  const [heardFrom, setHeardFrom] = React.useState<string | null>(null);
  const [heardFromDetail, setHeardFromDetail] = React.useState("");
  const [scheduledWith, setScheduledWith] = React.useState<string | null>(null);
  /**
   * What the founder does here themselves, which becomes their own roles (owner and admin
   * are always given). Asked because a founder alone in a new organization could not book:
   * the booking form needs somebody to be the instructor, student or renter, and the
   * persona guess was wrong for an owner who also teaches or a school owner who only rents.
   * Preselected from the card they picked, so most people just read it and continue.
   */
  const [selfRoles, setSelfRoles] = React.useState<string[]>(() =>
    owner ? ["renter"] : shop ? ["technician"] : ["instructor"]
  );
  const [wantUpdates, setWantUpdates] = React.useState(true);
  const wantUpdatesRef = React.useRef(wantUpdates);
  wantUpdatesRef.current = wantUpdates;

  React.useEffect(() => {
    if (replay) return;
    if (!organization?.id || step < 1) return;
    writeStickyStep(organization.id, step);
  }, [organization?.id, step, replay]);

  React.useEffect(() => {
    if (!organization) return;
    let cancelled = false;
    void apiList<{
      id: number;
      name: string;
      address?: {
        streetAddress1?: string;
        streetAddress2?: string | null;
        city?: string;
        state?: string;
        zipCode?: string;
        country?: string;
      } | null;
    }>("/locations")
      .then(({ data: locs }) => {
        const row = locs[0];
        if (cancelled || !row) return;
        setLocationId(row.id);
        setHomeLocation(row);
        // A refresh on aircraft, then Back, remounts this form empty. Fill the airport
        // from the location we already created, without overwriting a typed value.
        setAirport((cur) => cur || row.name);
      })
      .catch(() => {
        // Best-effort fill after a refresh. Add aircraft can still create a location.
      });
    return () => {
      cancelled = true;
    };
  }, [organization]);

  const intentTouched = React.useRef(false);
  React.useEffect(() => {
    if (!organization?.id) return;
    let cancelled = false;
    void api<{ source?: string | null }>("/organizations/onboarding")
      .then((row) => {
        if (cancelled || intentTouched.current) return;
        const next = pickerIntentFromSource(row.source);
        if (next) setIntent(next);
      })
      .catch(() => {
        // Attribution was cleared at create. A failed read leaves the picker on
        // the inferred default; they can still pick before Continue.
      });
    return () => {
      cancelled = true;
    };
  }, [organization?.id]);

  function locationFields() {
    return {
      name: (airport.trim() || orgName.trim() || "Home").slice(0, 60),
      address: airportPick
        ? {
            ...EMPTY_ADDRESS,
            city: airportPick.municipality ?? "",
            state: subdivisionOf(airportPick),
            country: countryName(airportPick.isoCountry),
          }
        : { ...EMPTY_ADDRESS },
      timeZone: airportPick?.timeZone ?? null,
      ident: airportPick?.ident ?? typedAirportIdent(airport),
      coordinates: airportPick
        ? { lat: airportPick.latitude, lng: airportPick.longitude }
        : undefined,
    };
  }

  async function applyUpdatesPref(want: boolean) {
    // Always write, including true. A failed Finish after an opt-out would
    // otherwise leave the server on false when they re-check and retry.
    await updatePrefs.mutateAsync({
      notificationPreferences: {
        emailNotificationPreferences: { onboardingTips: want },
      },
    });
  }

  async function submitOrg() {
    if (creating.current) return;
    if (!orgName.trim()) {
      setShowErrors(true);
      document.getElementById("op-orgName")?.focus();
      return;
    }
    if (!intent) {
      setShowErrors(true);
      document.getElementById("op-intent")?.focus();
      return;
    }
    creating.current = true;
    setBusy(true);
    try {
      if (organization) {
        // Back from aircraft lands here. POST /organizations would mint a second school.
        // PATCH the one we already made, including the home airport.
        await updateOrg.mutateAsync({
          name: orgName.trim(),
          organizationType: subtype,
          ...(zone ? { timeZone: zone } : {}),
        });
        if (intentTouched.current && intent) {
          await api("/organizations/onboarding", {
            method: "PATCH",
            body: { source: intent },
          });
        }
        let locationWriteFailed = false;
        const locId = locationId ?? homeLocation?.id ?? (await firstLocationId());
        if (locId && airportPick) {
          const loc = locationFields();
          try {
            await updateLocation.mutateAsync({
              id: locId,
              name: loc.name,
              address: loc.address,
              //What they confirmed on this page, like the school's.
              timeZone: zone || loc.timeZone || null,
              ident: loc.ident ?? null,
              coordinates: { lat: airportPick.latitude, lng: airportPick.longitude },
            });
            setLocationId(locId);
            setHomeLocation({ id: locId, name: loc.name, address: loc.address });
          } catch (e) {
            if (!(e instanceof ApiError && (e.status === 403 || e.status === 404))) throw e;
            locationWriteFailed = true;
          }
        } else if (locId) {
          // Typed without a lookup row: rename the site, keep city/state, and carry the
          // zone they confirmed on this page. The airport's zone wins over the school's for
          // every booking there, so leaving the old one here would quietly ignore a change.
          // Sending an empty address here would wipe the airport we already saved.
          setLocationId(locId);
          type LocRow = {
            id: number;
            name: string;
            address?: {
              streetAddress1?: string;
              streetAddress2?: string | null;
              city?: string;
              state?: string;
              zipCode?: string;
              country?: string;
            } | null;
          };
          let saved: LocRow | null = homeLocation;
          if (!saved || saved.id !== locId) {
            try {
              const { data } = await apiList<LocRow>("/locations");
              saved = data.find((row) => row.id === locId) ?? data[0] ?? null;
            } catch {
              saved = null;
            }
          }
          const newName = (airport.trim() || orgName.trim()).slice(0, 60);
          //`organization` is still the school as it was before the PATCH above.
          const zoneChanged = Boolean(zone) && zone !== (organization.timeZone ?? "");
          if (saved && ((newName && newName !== saved.name) || zoneChanged)) {
            const existing = saved.address ?? {};
            const name = newName || saved.name;
            try {
              await updateLocation.mutateAsync({
                id: locId,
                name,
                address: {
                  streetAddress1: existing.streetAddress1 ?? "",
                  streetAddress2: existing.streetAddress2 ?? "",
                  city: existing.city ?? "",
                  state: existing.state ?? "",
                  zipCode: existing.zipCode ?? "",
                  country: existing.country ?? "",
                },
                ...(zoneChanged ? { timeZone: zone } : {}),
              });
              setHomeLocation({ id: locId, name, address: existing });
            } catch (e) {
              if (!(e instanceof ApiError && (e.status === 403 || e.status === 404))) throw e;
              locationWriteFailed = true;
            }
          }
        }
        if (locationWriteFailed) {
          setLocationId(null);
          toast.error("Could not update the home airport. Try again.");
          await rehydrate();
          return;
        }
        await rehydrate();
        setStep(1);
        return;
      }
      const source =
        resolveSetupSource({
          //The shop card is itself the answer to "what first", and outranks whatever page
          //they came from (a mechanic arriving from /features/maintenance is still a shop).
          intent: intentTouched.current || shop ? intent : null,
          src: attribution?.src,
          landingPath: attribution?.landingPath,
          utmCampaign: attribution?.utm_campaign,
          utmSource: attribution?.utm_source,
        }) ?? intent;
      const attributionBody = { ...attributionPayload(), ...surveyAnswers() };
      const loc = locationFields();
      const created = await createOrganization({
        name: orgName.trim(),
        organizationType: subtype,
        details: { email: user?.email ?? "", phone: "", address: { ...EMPTY_ADDRESS } },
        //A picked airport carries its city, state, country and zone. Typed by hand it is a
        //bare name against an empty address, exactly as before. The zone is the one that
        //matters: without it every booking at this school renders in whatever zone the
        //reader's device is in, rather than the field's.
        location: loc,
        //The zone they confirmed on the form. The server stamps it on the school and the
        //home airport, over whatever the airport lookup would have said.
        timeZone: zone || undefined,
        // Intent (or inferred campaign) orders the dashboard checklist.
        source,
        // Campaign tuple for spend reporting, plus optional human "how did you hear".
        attribution: attributionBody,
        // Their own roles. The server adds owner and admin.
        founderRoles: selfRoles,
      });
      writeStickyStep(created.id, 1);
      // The single most important event in the product: a school now exists. Everything
      // upstream is a cost, and this is the first thing that could become revenue.
      track("org_created", {
        org_type: subtype,
        persona,
        channel: attributionChannel(),
        campaign: source,
        intent,
        heard_from: heardFrom,
        scheduled_with: scheduledWith,
        founder_roles: selfRoles,
        marketing_updates: null,
      });
      clearAttribution();
      const locId = await firstLocationId();
      if (locId) setLocationId(locId);
      setStep(1);
    } catch (e) {
      toast.error(apiErr(e));
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }

  const persistStep = React.useCallback(
    (target: number) => {
      if (replay) return;
      writeStickyStep(organization?.id, target);
    },
    [replay, organization?.id]
  );

  /** Aircraft is done or skipped. The card step decides for itself whether it is needed
   *  (it moves straight on for a school whose trial does not require one). */
  function toCard() {
    persistStep(2);
    setStep(2);
  }

  /** After the first aircraft (and trial card if owed): offer the first booking right away.
   *  If they skipped adding an aircraft, skip straight to tips so Stripe never precedes booking. */
  function toFirstBookingOrUpdates() {
    if (firstAircraft || (existingPlanes.data?.length ?? 0) > 0) {
      persistStep(3);
      setStep(3);
    } else {
      toUpdates();
    }
  }

  /** Stripe Connect is offered only after the first booking is on the board (owners only). */
  function toBilling() {
    if (!canConnectBilling) {
      toUpdates();
      return;
    }
    persistStep(4);
    setStep(4);
  }

  function toUpdates() {
    const target = shop ? 4 : 5;
    persistStep(target);
    setStep(target);
  }

  async function finishUpdates() {
    if (finishing.current) return;
    finishing.current = true;
    setBusy(true);
    const want = wantUpdatesRef.current;
    try {
      await applyUpdatesPref(want);
      track("onboarding_updates_recorded", {
        marketing_updates: want,
        channel: attributionChannel(),
      });
      await updateOrg.mutateAsync({ preferences: { newOrgOnboardingComplete: true } });
      markOrgOnboardingComplete();
      finish();
    } catch (e) {
      toast.error(apiErr(e));
    } finally {
      finishing.current = false;
      setBusy(false);
    }
  }

  function finish() {
    clearOnboardingSticky();
    qc.clear();
    //Signed up from an AI app (ChatGPT, Claude): back to approve it, which is why they came.
    if (pendingOAuthRequest()) {
      void navigate({ to: "/oauth/authorize" });
      return;
    }
    if (shop) {
      //Straight onto the job they just opened, with the walkthrough of what a job holds. A
      //shop that skipped the job lands on the job board, which is its home.
      if (firstJobId != null) {
        void navigate({
          to: "/maintenance/work-orders/$workOrderId",
          params: { workOrderId: String(firstJobId) },
          search: { tour: true },
        });
      } else {
        void navigate({ to: "/maintenance", search: { view: "work-orders" } as never });
      }
      return;
    }
    if (!shop && resolvedFirstBookingId != null && isStaffSync()) {
      void navigate({ to: "/schedule", search: { reservation: resolvedFirstBookingId } as never });
      return;
    }
    void navigate({ to: isStaffSync() ? "/dashboard" : "/me" });
  }

  /** The two optional org-create questions, in the attribution blob's wire names. */
  function surveyAnswers(): Record<string, string> {
    const out: Record<string, string> = {};
    if (heardFrom) {
      out.heardFrom = heardFrom;
      if (heardFromDetail.trim()) out.heardFromDetail = heardFromDetail.trim().slice(0, 255);
    }
    if (scheduledWith) out.scheduledWith = scheduledWith;
    return out;
  }
  // School: type → name+airport → intent. Solo CFI and private owner skip type.
  const namePage = skipType ? 0 : 1;
  const intentPage = skipType ? 1 : 2;

  function goOrgNext() {
    if (orgPage === namePage) {
      if (!orgName.trim()) {
        setShowErrors(true);
        document.getElementById("op-orgName")?.focus();
        return;
      }
      if (!zone) {
        setShowErrors(true);
        document.getElementById("op-timezone")?.focus();
        return;
      }
      setShowErrors(false);
      //The shop has nothing to choose on the intent page: the card was the choice.
      if (shop) {
        void submitOrg();
        return;
      }
      setOrgPage(intentPage);
      return;
    }
    if (orgPage < intentPage) {
      setOrgPage((p) => p + 1);
      return;
    }
    void submitOrg();
  }

  function goOrgBack() {
    if (orgPage > 0) {
      setShowErrors(false);
      setOrgPage((p) => p - 1);
      return;
    }
    onBack();
  }

  return (
    <Shell stepKey={`${step}-${orgPage}`} wide={step === 0 && !skipType && orgPage === 0}>
      {step === 0 && !skipType && orgPage === 0 && (
        <Step
          title="What kind of operation?"
          sub="This just labels the organization. You can change it later."
        >
          <div className="grid gap-3 lg:grid-cols-3">
            {SUBTYPES.map((s) => (
              <PersonaCard
                key={s.key}
                graphic={s.graphic}
                title={s.label}
                blurb={s.blurb}
                selected={subtype === s.key}
                onClick={() => setSubtype(s.key)}
              />
            ))}
          </div>
          <Nav
            onBack={organization && !replay ? undefined : goOrgBack}
            onNext={goOrgNext}
            busy={busy}
          />
        </Step>
      )}

      {step === 0 && orgPage === namePage && (
        <Step
          title={
            owner
              ? "Name your airplane"
              : shop
                ? "Name your shop"
                : solo
                  ? "Name your operation"
                  : "Tell us about your operation"
          }
          sub={
            owner
              ? "A name and a home airport. That is enough to hang a schedule on the right clock."
              : shop
                ? "The name goes on your work orders and invoices. The airport and time zone set the clock your jobs and promised-back dates run on."
                : "Just enough to hang a schedule on. You can change any of it later."
          }
        >
          <Field
            id="op-orgName"
            label={shop ? "Shop name" : "Operation name"}
            error={showErrors && !orgName.trim() ? (shop ? "Give your shop a name." : "Give your operation a name.") : ""}
          >
            <Input
              id="op-orgName"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder={owner ? "N1624" : shop ? "Rocky Mountain Aero Repair" : solo ? undefined : "Blue Sky Aviation"}
              autoFocus
              aria-invalid={showErrors && !orgName.trim()}
            />
          </Field>
          {owner ? <DocsHint topic="own-an-airplane" /> : null}
          <Field
            id="op-airport"
            label="Home airport"
            hint="Search by identifier or name, e.g. KAPA or Centennial"
          >
            <AirportField
              id="op-airport"
              value={airport}
              //Typed by hand it stays uppercase, which is how identifiers are written and
              //what this field has always done. A picked row arrives already formatted as
              //"KAPA Centennial Airport", so leave that alone.
              onChange={(v) => {
                setAirportPick(null);
                setAirport(v.toUpperCase());
                //A zone that came from the airport they just un-picked no longer has a source.
                if (!zoneTouched.current && zoneFrom === "airport" && isValidTimeZone(DEVICE_TIME_ZONE)) {
                  setZone(DEVICE_TIME_ZONE);
                  setZoneFrom("device");
                }
              }}
              onPick={(m) => {
                setAirportPick(m);
                setAirport(`${m.ident} ${m.name}`.slice(0, 60));
                if (!zoneTouched.current && isValidTimeZone(m.timeZone)) {
                  setZone(m.timeZone);
                  setZoneFrom("airport");
                }
              }}
              //VarChar(60) on the server, which does not truncate.
              maxLength={60}
              placeholder="KAPA"
            />
          </Field>
          <Field
            id="op-timezone"
            label="Time zone"
            hint={
              zoneFrom === "airport" && airportPick
                ? `${airportPick.ident}'s time zone`
                : zoneFrom === "device"
                  ? "This computer's time zone"
                  : undefined
            }
            error={showErrors && !zone ? "Pick the time zone your airport is in." : ""}
          >
            <Combobox
              id="op-timezone"
              options={zoneOptions}
              value={zone}
              onChange={(v) => {
                zoneTouched.current = true;
                setZone(v);
                setZoneFrom("chosen");
              }}
              placeholder="Pick your airport's time zone"
              searchPlaceholder="Search time zones…"
              emptyText="No matching zone."
              className="h-11"
              invalid={showErrors && !zone}
            />
            <p className="text-xs text-muted-foreground">
              {shop
                ? "Jobs, promised-back dates and inspection reminders all run on this clock, wherever someone is reading them from."
                : "Lessons, flying hours and booking rules all run on this clock, wherever someone is reading the schedule from."}
            </p>
          </Field>
          {!organization ? (
            <>
              <MultiChipQuestion
                label="What do you do here yourself?"
                hint="So you can put yourself on a booking. You can change it later under People."
                options={SELF_ROLE_OPTIONS}
                value={selfRoles}
                onChange={setSelfRoles}
              />
              <ChipQuestion
                id="op-scheduled-with"
                label={shop ? "How do you run jobs today?" : "How do you schedule today?"}
                options={shop ? SHOP_SCHEDULED_WITH_OPTIONS : SCHEDULED_WITH_OPTIONS}
                value={scheduledWith}
                onChange={setScheduledWith}
              />
              <ChipQuestion
                id="op-heard"
                label="How did you hear about us?"
                options={HEARD_FROM_OPTIONS}
                value={heardFrom}
                onChange={(v) => {
                  setHeardFrom(v);
                  setHeardFromDetail("");
                }}
                detail={heardFromDetail}
                onDetailChange={setHeardFromDetail}
              />
            </>
          ) : null}
          <Nav
            onBack={organization && orgPage === 0 ? undefined : goOrgBack}
            onNext={goOrgNext}
            nextLabel={shop && !organization ? "Create shop" : undefined}
            busy={busy}
          />
        </Step>
      )}

      {step === 0 && orgPage === intentPage && (
        <Step
          title="What do you want working first?"
          sub="We will put that at the top of your setup checklist. Everything else stays available."
        >
          <div id="op-intent">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SETUP_INTENTS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    intentTouched.current = true;
                    setIntent(opt.id);
                  }}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-left transition-colors",
                    intent === opt.id
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "hover:bg-accent"
                  )}
                >
                  <div className="text-sm font-medium">{opt.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{opt.blurb}</div>
                </button>
              ))}
            </div>
            {showErrors && !intent ? (
              <p className="mt-1.5 text-xs text-destructive">Pick one so we know where to start.</p>
            ) : null}
          </div>

          <Nav
            onBack={goOrgBack}
            onNext={goOrgNext}
            nextLabel={skipType || organization ? "Continue" : "Create operation"}
            busy={busy}
          />
        </Step>
      )}

      {shop && step === 1 && (
        <ShopRatesStep
          onBack={() => {
            setOrgPage(0);
            setStep(0);
          }}
          onDone={() => setStep(2)}
        />
      )}

      {shop && step === 2 && (
        <CustomerAircraftStep
          locationId={locationId}
          fallbackLocationName={airport.trim() || orgName.trim() || organization?.name || "Home"}
          onBack={() => setStep(1)}
          onSkip={() => setStep(4)}
          onCreated={(created) => {
            setShopAircraft(created);
            setStep(3);
          }}
        />
      )}

      {shop && step === 3 && (
        <FirstJobStep
          aircraft={shopAircraft}
          onBack={() => setStep(2)}
          onSkip={() => setStep(4)}
          onCreated={(id) => {
            setFirstJobId(id);
            setStep(4);
          }}
        />
      )}

      {!shop && step === 1 && (
        <AircraftStep
          title={
            owner
              ? "Add your airplane"
              : solo
                ? "Add the aircraft you fly"
                : "Add your first aircraft"
          }
          sub={
            owner
              ? "One tail unlocks the board. Leave the rate at zero if you do not bill hours."
              : solo
                ? "Don't own an aircraft? Skip for now. You can add one anytime from the Aircraft page."
                : "One tail is all we need to make the schedule real. Add the rest later."
          }
          locationId={locationId}
          fallbackLocationName={airport.trim() || orgName.trim() || organization?.name || "Home"}
          rateOptional={owner}
          alreadyHasAircraft={firstTail != null}
          onBack={() => {
            setOrgPage(skipType ? 0 : 1);
            setStep(0);
          }}
          onSkip={() => {
            setFirstAircraft(null);
            toCard();
          }}
          onCreated={(resourceId, _locId, tail) => {
            setFirstAircraft({ resourceId, tail });
            toCard();
          }}
        />
      )}

      {!shop && step === 2 && (
        <TrialCardStep
          onBack={() => {
            persistStep(1);
            setStep(1);
          }}
          onDone={toFirstBookingOrUpdates}
        />
      )}

      {!shop && step === 3 && (
        <FirstBookingStep
          aircraft={firstTail}
          bookedId={resolvedFirstBookingId}
          onBack={() => {
            const target = cardStillOwed ? 2 : 1;
            persistStep(target);
            setStep(target);
          }}
          onSkip={toUpdates}
          onContinueAfterBooked={toBilling}
          onBooked={(reservationId) => {
            if (reservationId != null) setFirstBookingId(reservationId);
            toBilling();
          }}
        />
      )}

      {!shop && step === 4 && canConnectBilling && (
        <BillingStep
          onBack={() => {
            persistStep(3);
            setStep(3);
          }}
          onSkip={toUpdates}
          onConnectLeaving={() => persistStep(5)}
        />
      )}

      {step === (shop ? 4 : 5) && (
        <Step
          title="A few tips while you get going"
          sub={
            shop
              ? "If there is no job on the board yet or billing isn't connected, a short email with the next step. Not a newsletter, and not invoices. Turn them off anytime in notification settings."
              : "If the board is still empty or billing isn't connected, a short email with the next step. Not a newsletter, and not invoices. Turn them off anytime in notification settings."
          }
        >
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4">
            <Checkbox
              className="mt-0.5"
              checked={wantUpdates}
              onCheckedChange={(v) => setWantUpdates(v === true)}
            />
            <span>
              <span className="block text-sm font-medium">Send me those tips</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                The next useful step, not a product digest.
              </span>
            </span>
          </label>

          <Nav
            onBack={() => {
              const target = shop
                ? firstJobId != null
                  ? 3
                  : 2
                : resolvedFirstBookingId != null
                  ? canConnectBilling
                    ? 4
                    : 3
                  : firstTail != null
                    ? 3
                    : cardStillOwed
                      ? 2
                      : 1;
              persistStep(target);
              setStep(target);
            }}
            onNext={finishUpdates}
            nextLabel={
              shop && firstJobId != null
                ? "Open the work order"
                : !shop && resolvedFirstBookingId != null
                  ? "Open the schedule"
                  : "Finish"
            }
            busy={busy}
          />
        </Step>
      )}
    </Shell>
  );
}

/**
 * The card-required trial: add a card on Stripe's hosted Checkout, and the trial runs in
 * Stripe from there, converting to paid by itself when it ends. No Skip, on purpose:
 * the card IS the experiment (fewer trials, but ones that mean it), and the server blocks
 * a school without one anyway. See NEW_ORGS_REQUIRE_CARD in the server's billing-terms.
 *
 * Moves straight on, showing nothing, for a school that does not owe a card: one created
 * before the experiment, one whose card is already in, or one we waived by hand.
 */
function TrialCardStep({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = Route.useSearch();
  const sub = useSubscription();
  const planes = usePlanes();
  const checkout = useSubscriptionCheckout();
  const status = subscriptionStatus(sub.data, planes.data?.length ?? 0);

  //Read once: the param is stripped from the address bar straight away, and both the
  //conversion and the "no card was added" note below need it after that.
  const [returned] = React.useState(search.card);
  const [confirmTries, setConfirmTries] = React.useState(0);
  const advanced = React.useRef(false);
  const viewed = React.useRef(false);

  //Re-read on arrival. The wizard first fetched the status before the aircraft step, so
  //the cached one prices a fleet of zero and would tell a school that just added its
  //first tail that it has none.
  React.useEffect(() => {
    void qc.invalidateQueries({ queryKey: ["subscription"] });
    if (returned) void navigate({ to: "/onboarding", search: {}, replace: true });
  }, [returned, qc, navigate]);

  const owed = status?.state === "card_required";

  React.useEffect(() => {
    // Wait for `planes` to settle too so `toFirstBookingOrUpdates` sees the school's
    // aircraft after a full reload (e.g. returning from Stripe Checkout with ?card=added).
    if (!status || planes.isPending || owed || advanced.current) return;
    advanced.current = true;
    if (returned === "added") {
      track("trial_card_added", { channel: attributionChannel(), aircraft: status.planeCount });
      //The PRIMARY money conversion in Google Ads, as on the console's own checkout return
      //(components/subscription/gate.tsx): their real first year. A school with no
      //aircraft yet has no value to report, so nothing is sent rather than a made-up one.
      if (status.monthlyCents > 0) {
        trackAdConversion("subscribed", {
          value: (status.monthlyCents * 12) / 100,
          email: user?.email ?? undefined,
        });
      }
    }
    onDone();
  }, [status, planes.isPending, owed, returned, onDone, user?.email]);

  //Back from Stripe with a card, but the status read raced it. Checkout creates the
  //subscription before it redirects, so a couple of re-reads settle it.
  React.useEffect(() => {
    if (returned !== "added" || !owed || confirmTries >= 5) return;
    const t = window.setTimeout(() => {
      setConfirmTries((n) => n + 1);
      void sub.refetch();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [returned, owed, confirmTries, sub]);

  React.useEffect(() => {
    if (!owed || viewed.current) return;
    viewed.current = true;
    track("trial_card_step_viewed", { channel: attributionChannel(), aircraft: status?.planeCount ?? 0 });
  }, [owed, status?.planeCount]);

  async function addCard() {
    const back = `${window.location.origin}/onboarding`;
    track("trial_card_started", { channel: attributionChannel() });
    try {
      const { url } = await checkout.mutateAsync({
        successUrl: `${back}?card=added`,
        cancelUrl: `${back}?card=cancelled`,
      });
      if (url) window.location.assign(url);
      else toast.error("Couldn't open the card form. Please try again.");
    } catch (e) {
      toast.error(apiErr(e));
    }
  }

  if (!status || planes.isPending || !owed) {
    return (
      <Step title="Start your free trial">
        <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="onboarding-trial-card-wait">
          <Loader2 className="size-4 animate-spin" />
          {returned === "added" ? "Confirming your card…" : "One moment…"}
        </p>
      </Step>
    );
  }

  return (
    <div data-testid="onboarding-trial-card">
      <Step
        title="Start your free trial"
        //No day count here on purpose. The window runs from signup, so somebody who comes
        //back to this step a day later has 13 days, and Stripe's own page says so; the date
        //in the terms below is the promise, and it matches Stripe's to the second.
        sub="Add a card to start your free trial. Nothing is charged today."
      >
        {returned === "cancelled" ? (
          <p className="text-sm text-muted-foreground" role="status">
            No card was added and nothing was charged. Your trial starts when you add one.
          </p>
        ) : returned === "added" && confirmTries >= 5 ? (
          <p className="text-sm text-muted-foreground" role="status">
            We couldn't confirm your card yet. If you just added it, give it a moment and press Add a card again; you
            won't be charged twice.
          </p>
        ) : null}
        <TrialTerms status={status} />
        <Nav onBack={onBack} onNext={addCard} nextLabel="Add a card" busy={checkout.isPending} />
      </Step>
    </div>
  );
}

/**
 * Put the first flight on the schedule right after the first aircraft is added.
 * Reuses the one real ReservationForm modal (never forked), with the new aircraft
 * and lone owner preselected. Skipping goes straight past Stripe Connect so billing
 * setup never precedes the first booking.
 */
function FirstBookingStep({
  aircraft,
  bookedId,
  onBack,
  onSkip,
  onContinueAfterBooked,
  onBooked,
}: {
  aircraft: { resourceId: number; tail: string } | null;
  bookedId: number | null;
  onBack: () => void;
  onSkip: () => void;
  onContinueAfterBooked: () => void;
  onBooked: (reservationId: number | null) => void;
}) {
  const tz = useTimeZone();
  const [open, setOpen] = React.useState(false);
  const draft = React.useMemo(
    () => ({
      date: civilDateInZone(new Date(), tz.zone),
      resourceId: aircraft?.resourceId,
    }),
    [tz.zone, aircraft?.resourceId]
  );

  function openForm() {
    track("first_booking_prompt_opened", {
      source: "onboarding",
      channel: attributionChannel(),
    });
    setOpen(true);
  }

  return (
    <div data-testid="onboarding-first-booking">
      <Step
        title={bookedId != null ? "Your first flight is booked" : "Book your first flight"}
        sub={
          bookedId != null
            ? "Your flight is on the schedule. Continue to wrap up setup."
            : aircraft?.tail
              ? `${aircraft.tail} is ready on the schedule. Put a flight on the board now, or skip and book later from the calendar.`
              : "Put a flight on the board now, or skip and book later from the calendar."
        }
      >
        <Nav
          onBack={onBack}
          onNext={bookedId != null ? onContinueAfterBooked : openForm}
          nextLabel={bookedId != null ? "Continue" : "Book your first flight"}
          onSkip={bookedId != null ? undefined : onSkip}
        />
      </Step>

      <ReservationForm
        open={open}
        onOpenChange={setOpen}
        draft={draft}
        presentation="modal"
        onCreated={(created) => {
          const id =
            created?.id ??
            (created as unknown as { reservations?: number[] })?.reservations?.[0] ??
            null;
          onBooked(id);
        }}
      />
    </div>
  );
}

/**
 * Optional Stripe Connect, offered only after the first booking is created.
 *
 * Connect is what turns close-outs into money (invoices, card and ACH payments),
 * so it earns a place in the wizard once a flight is on the board. It stays
 * reachable from the dashboard checklist whenever skipped.
 */
function BillingStep({
  onBack,
  onSkip,
  onConnectLeaving,
}: {
  onBack: () => void;
  onSkip: () => void;
  /** Stripe takes them off-origin. Leave the wizard on the next step for when they return. */
  onConnectLeaving: () => void;
}) {
  const connect = useConnectStripe();
  const [error, setError] = React.useState<string | null>(null);

  async function startConnect() {
    setError(null);
    try {
      const { url } = await connect.mutateAsync();
      // Recorded before the redirect, because Stripe's hosted onboarding is a different
      // origin, once we hand off we cannot see whether they finished, only whether they
      // started. The completion shows up later as Connect being enabled on the org.
      track("stripe_connect_started", { channel: attributionChannel() });
      onConnectLeaving();
      window.location.href = url;
    } catch (e) {
      const message = apiErr(e);
      setError(message);
      toast.error(message);
    }
  }

  return (
    <div data-testid="onboarding-billing">
      <Step
        title="Get paid when you close out"
        sub="Connect Stripe so members pay invoices by card or ACH. Payouts go to your bank. You can do this later from the dashboard."
      >
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <Nav
          onBack={onBack}
          onNext={startConnect}
          nextLabel="Connect Stripe"
          busy={connect.isPending}
          onSkip={onSkip}
        />
      </Step>
    </div>
  );
}

// ---------------------------------------------------------------- shared steps

function AircraftStep({
  title,
  sub,
  locationId,
  fallbackLocationName,
  onCreated,
  onSkip,
  onBack,
  rateOptional = false,
  alreadyHasAircraft = false,
}: {
  title: string;
  sub: string;
  locationId: number | null;
  fallbackLocationName: string;
  onCreated: (resourceId: number, locationId: number, tail: string) => void;
  onSkip: () => void;
  onBack?: () => void;
  /** Private owners often do not bill hours. Default the rate to zero and prefer dry. */
  rateOptional?: boolean;
  /** Avoid double-firing `first_aircraft_added` when clicking Back and adding a second tail. */
  alreadyHasAircraft?: boolean;
}) {
  const createPlane = useCreatePlane();
  const createLocation = useCreateLocation();

  const [tail, setTail] = React.useState("");
  const [year, setYear] = React.useState("");
  const [hobbs, setHobbs] = React.useState("0");
  const [tach, setTach] = React.useState("0");
  const [rate, setRate] = React.useState(rateOptional ? 0 : 16500);
  // False while the rate field holds text that is not an amount; its own message explains.
  const [rateValid, setRateValid] = React.useState(true);
  const [rateBasis, setRateBasis] = React.useState<"wet" | "dry">(rateOptional ? "dry" : "wet");
  const [billByHobbs, setBillByHobbs] = React.useState(true);
  const [make, setMake] = React.useState("");
  const [model, setModel] = React.useState("");
  //Filled by the tail-number lookup only; there is no box for it, because three steps is
  //the point of this flow and nobody is walking out to the aeroplane mid-signup. It still
  //has to be carried, though: an AD's applicability is written against a serial number, and
  //this is the screen every school goes through, so a fleet's very first aircraft was the
  //one arriving without one.
  //
  //INVISIBLE STATE, SO IT IS CLEARED THE MOMENT THE TAIL IS TOUCHED. Nothing on this screen
  //shows the serial, which makes a stale one genuinely dangerous rather than merely untidy:
  //pick N172SP from the lookup, correct the tail to the aeroplane you actually meant, and
  //without this the school's first aircraft is created carrying a different airframe's data
  //plate. A wrong serial is worse than no serial, because the whole point of the field is
  //deciding whether an Airworthiness Directive applies. `TailNumberField` calls `onChange`
  //before `onPick` (see its `choose`), so clearing on every keystroke costs a genuine pick
  //nothing: the clear lands first, then the pick sets it.
  const [serial, setSerial] = React.useState("");
  //The wizard asks for category and class the same way the Aircraft page does, so a
  //helicopter school can finish setup. CATEGORY_CLASSES was a four-value list that could
  //not describe one. See components/aircraft/vocabulary.ts.
  const [category, setCategory] = React.useState<AircraftCategory>("airplane");
  const [aircraftClass, setAircraftClass] = React.useState<string>("single_engine_land");
  const [busy, setBusy] = React.useState(false);
  const submitting = React.useRef(false);
  const [showErrors, setShowErrors] = React.useState(false);
  //Reported with the activation event so we can see whether the registry lookup is
  //actually carrying people through this step or whether they still type it all out.
  const [prefilledFromRegistry, setPrefilledFromRegistry] = React.useState(false);
  const meterless = category === "glider" || category === "lighter_than_air";

  const tailErr = tail.trim() ? "" : "Enter a tail number.";
  //Optional here, exactly as on the Aircraft page: a year nobody knows must not stop
  //someone getting a tail onto the board.
  const yearErr = year.trim().length === 0 || year.trim().length === 4 ? "" : "Enter a 4-digit year.";
  const makeErr = make.trim() ? "" : "Enter the make.";
  const modelErr = model.trim() ? "" : "Enter the model.";

  async function submit() {
    if (!rateValid) return;
    const firstInvalid = tailErr ? "ac-tail" : yearErr ? "ac-year" : makeErr ? "ac-make" : modelErr ? "ac-model" : "";
    if (firstInvalid) {
      setShowErrors(true);
      document.getElementById(firstInvalid)?.focus();
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      let locId = locationId ?? (await firstLocationId());
      if (!locId) {
        //A name and nothing else. This used to 400 every time it ran: the server fed the
        //missing address straight to the geocoder, which threw, which read as "Address
        //does not seem to be valid." It went unnoticed because the branch only fires when
        //the org somehow has no location yet. The server now creates a location without
        //an address, which is the whole point of the field being optional.
        const loc = await createLocation.mutateAsync({
          name: (fallbackLocationName.trim() || "Home").slice(0, 60),
        });
        locId = loc.id;
      }
      const res = await createPlane.mutateAsync({
        location: { id: locId },
        type: {
          plane: {
            tailNumber: tail.trim().toUpperCase(),
            serialNumber: serial || undefined,
            make: make.trim(),
            model: model.trim(),
            year: year.trim(),
            category: category,
            aircraftClass: (aircraftClass || null) as AircraftClass | null,
            tachTime: Math.round((Number(tach) || 0) * 10),
            hobbsTime: Math.round((Number(hobbs) || 0) * 10),
            //THE WIZARD HAS TO SEND THIS OR IT CREATES A GLIDER WITH METERS.
            //
            //The column defaults to `hobbs_and_tach`, so leaving it off was not neutral:
            //a soaring club's very first aircraft, added on the one screen they cannot
            //skip, came out claiming a Hobbs and a tach. There is no Meters control here
            //on purpose (three steps is the point of this flow), so it is derived from the
            //category with the same helper the Aircraft page uses.
            meterMode: meterModeForCategory(category, "hobbs_and_tach"),
            fuelCapacity: 0,
            fuelMeasurement: "gallons",
            cost: {
              billByHobbsTime: billByHobbs,
              ...(rateBasis === "wet" ? { wetRate: rate } : { dryRate: rate }),
            },
          },
        },
      });
      // Activation. A school with no aircraft never books anything and never pays, so
      // this, not the signup, is the event a campaign should be judged on. Fire only
      // for the first aircraft so clicking Back and adding a second does not double-count.
      if (!alreadyHasAircraft) {
        track("first_aircraft_added", {
          prefilled: prefilledFromRegistry,
          channel: attributionChannel(),
          campaign: attributionSource() ?? null,
          rate_basis: rateBasis,
          bill_by_hobbs: billByHobbs,
        });
        // Reported to the ad platforms as `activated`, the same reasoning as the comment
        // above: a signup that never adds an aircraft is not worth bidding for. Secondary
        // in the Ads account, so it is observed rather than optimised toward.
        trackAdConversion("activated");
      }
      toast.success(`${tail.trim().toUpperCase()} is on the schedule.`);
      onCreated(res.id, locId, tail.trim().toUpperCase());
    } catch (e) {
      toast.error(apiErr(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Step title={title} sub={sub}>
      <Field id="ac-tail" label="Tail number" error={showErrors ? tailErr : ""}>
        <TailNumberField
          id="ac-tail"
          value={tail}
          onChange={(v) => {
            setTail(v);
            //See the `serial` declaration: it belongs to the tail that was picked, and this
            //screen never shows it, so it does not outlive an edit to that tail.
            setSerial("");
          }}
          onPick={(m) => {
            setTail(m.tailNumber);
            if (m.make) setMake(m.make);
            if (m.model) setModel(m.model);
            //Same rule as the make and the model: take the registry's value when the row
            //carries one, keep what is already there when it does not. A row with no serial
            //arrives as null, so this never blanks anything.
            if (m.serialNumber) setSerial(m.serialNumber);
            if (m.year) setYear(String(m.year));
            //Straight from the registry now, so a helicopter arrives as a rotorcraft
            //rather than leaving the pickers for the person to work out.
            if (m.category) setCategory(m.category as AircraftCategory);
            if (m.aircraftClass) setAircraftClass(m.aircraftClass);
            setPrefilledFromRegistry(true);
          }}
          invalid={showErrors && !!tailErr}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field id="ac-make" label="Make" error={showErrors ? makeErr : ""}>
          <Input
            id="ac-make"
            value={make}
            onChange={(e) => setMake(e.target.value)}
            placeholder="e.g. Cessna"
            aria-invalid={showErrors && !!makeErr}
          />
        </Field>
        <Field id="ac-model" label="Model" error={showErrors ? modelErr : ""}>
          <Input
            id="ac-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="e.g. 172"
            aria-invalid={showErrors && !!modelErr}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id="ac-cat" label="Category">
          <Select
            value={category}
            onValueChange={(v) => {
              const next = v as AircraftCategory;
              const allowed: string[] = CLASSES_BY_CATEGORY[next] ?? [];
              setCategory(next);
              if (!allowed.includes(aircraftClass)) setAircraftClass("");
            }}
          >
            <SelectTrigger id="ac-cat" className={`w-full ${AUTH_CONTROL}`}>
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              {AIRCRAFT_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {vocabLabel(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="ac-class" label="Class">
          <Select
            value={aircraftClass || undefined}
            onValueChange={(v) => {
              if (v && (CLASSES_BY_CATEGORY[category] ?? []).includes(v as never)) {
                setAircraftClass(v);
              }
            }}
            disabled={!CLASSES_BY_CATEGORY[category]?.length}
          >
            <SelectTrigger id="ac-class" className={`w-full ${AUTH_CONTROL}`}>
              <SelectValue
                placeholder={
                  CLASSES_BY_CATEGORY[category]?.length ? "Select class" : "Not applicable"
                }
              >
                {aircraftClass ? vocabLabel(aircraftClass) : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(CLASSES_BY_CATEGORY[category] ?? []).map((c) => (
                <SelectItem key={c} value={c}>
                  {vocabLabel(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Field id="ac-year" label="Year (optional)" error={showErrors ? yearErr : ""}>
          <Input placeholder="1978"
            id="ac-year"
            inputMode="numeric"
            maxLength={4}
            value={year}
            onChange={(e) => setYear(e.target.value.replace(/[^0-9]/g, ""))}
            className="tnum"
            aria-invalid={showErrors && !!yearErr}
          />
        </Field>
        <Field id="ac-hobbs" label="Hobbs">
          <Input placeholder="1234.5" id="ac-hobbs" inputMode="decimal" value={hobbs} onChange={(e) => setHobbs(e.target.value)} className="tnum" />
        </Field>
        <Field id="ac-tach" label="Tach">
          <Input placeholder="1234.5" id="ac-tach" inputMode="decimal" value={tach} onChange={(e) => setTach(e.target.value)} className="tnum" />
        </Field>
      </div>
      {!meterless && (
        <>
          <Field id="ac-rate" label="Rate">
            <MoneyInput id="ac-rate" cents={rate} onCentsChange={setRate} onValidityChange={setRateValid} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="ac-basis" label="Rate basis" hint={<DocsHint topic="rate-basis" />}>
              <Select value={rateBasis} onValueChange={(v) => setRateBasis(v as "wet" | "dry")}>
                <SelectTrigger id="ac-basis" className={`w-full ${AUTH_CONTROL}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="wet">Wet (fuel included)</SelectItem>
                  <SelectItem value="dry">Dry</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field id="ac-bill-by" label="Bill by">
              <Select
                value={billByHobbs ? "hobbs" : "tach"}
                onValueChange={(v) => setBillByHobbs(v === "hobbs")}
              >
                <SelectTrigger id="ac-bill-by" className={`w-full ${AUTH_CONTROL}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hobbs">Hobbs</SelectItem>
                  <SelectItem value="tach">Tach</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </>
      )}
      {meterless && (
        <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          This category has no meters, so flights are not invoiced automatically. Raise
          charges from Billing when you need them.
        </p>
      )}
      {rateOptional ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Leave the rate at zero if you do not bill hours. You can change it later on Aircraft.
        </p>
      ) : (
        <PerPlanePricingNote />
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        This is enough to put it on the schedule. On Aircraft you can add serial, fuel,
        seats, engine and gear, flying day, and inspections.
      </p>
      <Nav onBack={onBack} onNext={submit} nextLabel="Add aircraft" nextDisabled={!rateValid} busy={busy} onSkip={onSkip} />
    </Step>
  );
}


// ---------------------------------------------------------------- primitives

function Shell({
  stepKey,
  wide,
  children,
}: {
  stepKey?: string | number;
  wide?: boolean;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <AuthShell
      variant="page"
      scrollKey={stepKey}
      aside={
        user?.email ? (
          <div className="flex min-w-0 items-center justify-end gap-3">
            <span className="min-w-0 max-w-40 truncate sm:max-w-56" title={user.email}>
              {user.email}
            </span>
            <button
              type="button"
              className="shrink-0 font-medium text-foreground hover:text-primary"
              onClick={() => {
                logout();
                void navigate({ to: "/login" });
              }}
            >
              Sign out
            </button>
          </div>
        ) : undefined
      }
    >
      <div
        key={stepKey ?? "single"}
        className={cn("onboard-step-in", !wide && "mx-auto w-full max-w-xl")}
      >
        {children}
      </div>
    </AuthShell>
  );
}

/** The one question after joining: days and time, saved as a standing standby preference. */
function StandbyStep({ onDone }: { onDone: () => void }) {
  const form = useStandingPreferenceForm();
  return (
    <>
      <StandingPreferenceFields draft={form.draft} onChange={form.update} whenOnly />
      <Nav
        onNext={async () => {
          if (await form.save()) onDone();
        }}
        nextLabel="Save and book a lesson"
        nextDisabled={!form.draft.days.length}
        busy={form.saving}
        onSkip={onDone}
      />
    </>
  );
}
