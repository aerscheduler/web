import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { isAuthenticated, isDemoSync, isImpersonatingSync, needsEmailVerification, useAuth } from "@/lib/auth";
import { clearPendingOAuth, pendingOAuthRequest, savePendingOAuth } from "@/lib/oauth-pending";
import { AUTH_CONTROL, AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * "Connect ChatGPT to AerScheduler": the consent page of our OAuth server.
 *
 * An AI app connecting over MCP sends the person to api.aerscheduler.com/oauth/authorize,
 * which validates the request and sends them here with it signed (`request`). Here they
 * sign in or sign up, pick the organization, and say yes or no; the API answers with
 * where to send the browser, which is back to the app with a one-time code.
 *
 * This is also where self-onboarding from an agent happens. Somebody with no account
 * goes through the ordinary sign-up, verification and onboarding wizard; the request
 * waits in lib/oauth-pending.ts and those flows bring them back here at the end.
 */
export const Route = createFileRoute("/oauth/authorize")({
  component: OAuthAuthorizePage,
  validateSearch: (search: Record<string, unknown>): { request?: string } => ({
    request: typeof search.request === "string" ? search.request : undefined,
  }),
});

type Details = {
  client: { name: string; clientUri: string | null; logoUri: string | null };
  /** The domain that published the app's details (a Client ID Metadata Document), or null
   *  for an app that registered itself. */
  publishedBy?: string | null;
  redirectHost: string | null;
  /** Approving sends the code to a program on this computer (a loopback redirect). */
  redirectIsLocal?: boolean;
  scope: string;
};

const PERSONAL_SCOPE = "__personal__";

function OAuthAuthorizePage() {
  const { request: fromUrl } = Route.useSearch();
  const navigate = useNavigate();
  const { organization, organizations } = useAuth();

  // Read back the parked request when we return without it in the URL. It is parked ONLY
  // when a signed-out person chooses to sign up or sign in below, never just because this
  // page was opened: otherwise any site could bounce a visitor through here and have them
  // land on its consent page after their next sign-in (review, 2026-12-05).
  const request = useMemo(() => fromUrl ?? pendingOAuthRequest(), [fromUrl]);
  const park = () => {
    if (request) savePendingOAuth(request);
  };

  const signedIn = isAuthenticated();
  const unverified = signedIn && needsEmailVerification();

  useEffect(() => {
    if (unverified) void navigate({ to: "/verify-email" });
  }, [unverified, navigate]);

  const details = useQuery({
    queryKey: ["oauth-details", request],
    enabled: !!request,
    retry: false,
    queryFn: () => api<Details>("/oauth/authorize/details", { query: { request: request! }, anonymous: !signedIn }),
  });

  const [userPickedScope, setUserPickedScope] = useState(false);
  const [orgId, setOrgId] = useState<string>(() =>
    organization?.id ? String(organization.id) : organizations.length === 0 ? PERSONAL_SCOPE : ""
  );
  useEffect(() => {
    if (userPickedScope) return;
    if (organizations.length > 0 && (!orgId || orgId === PERSONAL_SCOPE)) {
      setOrgId(String(organization?.id ?? organizations[0].id));
    } else if (organizations.length === 0 && !orgId) {
      setOrgId(PERSONAL_SCOPE);
    }
  }, [orgId, organization?.id, organizations, userPickedScope]);

  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentBack, setSentBack] = useState(false);

  const isPersonal = orgId === PERSONAL_SCOPE || organizations.length === 0;
  const appName = details.data?.client.name ?? "An AI app";
  const orgName = organizations.find((o) => String(o.id) === orgId)?.name ?? "your organization";

  async function answer(approve: boolean) {
    setError(null);
    setBusy(approve ? "allow" : "deny");
    try {
      const { redirectTo } = await api<{ redirectTo: string }>("/oauth/authorize/decision", {
        method: "POST",
        body: {
          request,
          organizationId: isPersonal ? null : Number(orgId),
          approve,
        },
      });
      clearPendingOAuth();
      setSentBack(true);
      window.location.assign(redirectTo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't reach AerScheduler. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  // Nothing to approve: opened directly, or the request expired.
  if (!request || (details.isError && !details.data)) {
    const message =
      details.error instanceof ApiError
        ? details.error.message
        : "There is no connection waiting. Go back to the AI app and connect AerScheduler again.";
    if (request && details.isError) clearPendingOAuth();
    return (
      <AuthShell>
        <h1 className="text-[28px] font-semibold tracking-tight sm:text-[32px]">Connect an AI app</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{message}</p>
        <Button asChild variant="outline" size="lg" className={`mt-8 w-full ${AUTH_CONTROL}`}>
          <Link to={signedIn ? (organizations.length > 0 ? "/dashboard" : "/me/logbook") : "/login"}>
            {signedIn ? "Go to AerScheduler" : "Sign in"}
          </Link>
        </Button>
      </AuthShell>
    );
  }

  if (details.isLoading || unverified) {
    return (
      <AuthShell>
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      </AuthShell>
    );
  }

  // Signed out: the app is waiting for an account. Sign up is first, because an agent
  // that suggested AerScheduler is usually talking to somebody who has never used it.
  if (!signedIn) {
    return (
      <AuthShell
        aside={
          <>
            <span className="hidden sm:inline">Have an account? </span>
            <Link to="/login" search={{ redirect: "/oauth/authorize" }} onClick={park} className="font-medium text-foreground hover:text-primary">
              Sign in
            </Link>
          </>
        }
      >
        <h1 className="text-[28px] font-semibold tracking-tight sm:text-[32px]">Connect {appName} to AerScheduler</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          {appName} wants to work in AerScheduler for you: your personal flight log, FAA currency, or your flight
          school's schedule, aircraft, maintenance and billing. Create an account, or sign in, and you will come
          straight back here to approve it.
        </p>
        <div className="mt-8 space-y-3">
          <Button asChild size="lg" className={`w-full ${AUTH_CONTROL}`}>
            <Link to="/signup" onClick={park}>
              Create an account
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className={`w-full ${AUTH_CONTROL}`}>
            <Link to="/login" search={{ redirect: "/oauth/authorize" }} onClick={park}>
              Sign in
            </Link>
          </Button>
        </div>
        <AppClaimNote name={appName} details={details.data} />
      </AuthShell>
    );
  }

  if (isDemoSync() || isImpersonatingSync()) {
    return (
      <AuthShell>
        <h1 className="text-[28px] font-semibold tracking-tight sm:text-[32px]">Connect {appName} to AerScheduler</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          {isDemoSync()
            ? "The demo can't be connected to an AI app. Create a free account to connect one."
            : "A support session can't connect an app for somebody else."}
        </p>
      </AuthShell>
    );
  }

  if (sentBack) {
    return (
      <AuthShell>
        <div className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Check className="size-5" />
        </div>
        <h1 className="mt-5 text-[28px] font-semibold tracking-tight sm:text-[32px]">Sending you back to {appName}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          If nothing happens, return to {appName}; you can close this tab.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h1 className="text-[28px] font-semibold tracking-tight sm:text-[32px]">Connect {appName} to AerScheduler</h1>
      <Destination details={details.data} />
      <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
        {isPersonal ? (
          <>
            {appName} will be able to read and log flights in your <strong>personal flight log</strong>, check your FAA
            14 CFR §61.57 currency and IACRA 8710-1 totals, and view your Part 61 progress. It can't change your
            password or delete your account.
          </>
        ) : (
          <>
            {appName} will be able to do what you can do in {orgName}, with your roles: read and change the schedule,
            aircraft, maintenance, people, billing, and your flight log as far as your roles allow. It can't change
            your password, create API keys or delete your account.
          </>
        )}
      </p>

      {organizations.length >= 1 && (
        <div className="mt-8 space-y-1.5">
          <Label htmlFor="oauth-org">Access scope</Label>
          <Select
            value={orgId}
            onValueChange={(v) => {
              setUserPickedScope(true);
              setOrgId(v);
            }}
          >
            <SelectTrigger id="oauth-org" className={`w-full ${AUTH_CONTROL}`}>
              <SelectValue placeholder="Pick an organization" />
            </SelectTrigger>
            <SelectContent>
              {organizations.map((o) => (
                <SelectItem key={o.id} value={String(o.id)}>
                  {o.name}
                </SelectItem>
              ))}
              <SelectItem value={PERSONAL_SCOPE}>Personal flight log only (no school)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {organizations.length === 0 && (
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Connecting for a flight school, club, or shop instead?{" "}
          <Link to="/onboarding" onClick={park} className="font-medium text-foreground hover:text-primary">
            Set up or join an organization first
          </Link>
          .
        </p>
      )}

      {error && <p className="mt-6 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="outline" size="lg" className={AUTH_CONTROL} disabled={!!busy} onClick={() => void answer(false)}>
          {busy === "deny" && <Loader2 className="size-4 animate-spin" />}
          Cancel
        </Button>
        <Button size="lg" className={AUTH_CONTROL} disabled={!!busy || (!isPersonal && !orgId)} onClick={() => void answer(true)}>
          {busy === "allow" && <Loader2 className="size-4 animate-spin" />}
          Allow
        </Button>
      </div>

      <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
        Disconnect it any time in{" "}
        <Link to="/me/profile" search={{ tab: "security" }} className="font-medium text-foreground hover:text-primary">
          Profile &amp; account, Security
        </Link>
        .
      </p>
      <AppClaimNote name={appName} details={details.data} />
    </AuthShell>
  );
}

/**
 * Who vouches for the app, and where approving sends the person, right under the heading.
 * An app that registered itself could have called itself anything, hence "Unverified app".
 * One that publishes its details on its own domain (VS Code at vscode.dev, Claude at
 * claude.ai) shows that domain: its name is still its own words, but that domain put them
 * there. The destination is what to check either way.
 */
function Destination({ details }: { details?: Details }) {
  const host = details?.redirectHost ?? null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">
        {details?.publishedBy ? `Published by ${details.publishedBy}` : "Unverified app"}
      </span>
      {details?.redirectIsLocal ? (
        <span>Sends you back to an app on this computer</span>
      ) : host ? (
        <span>
          Sends you back to <span className="font-medium text-foreground">{host}</span>
        </span>
      ) : null}
    </p>
  );
}

/**
 * Whose words the name is, and where approving sends the person. A loopback destination is
 * a program on this computer, and any program can borrow a published app's identity and
 * listen there, so that case asks the person to be sure they started it.
 */
function AppClaimNote({ name, details }: { name: string; details?: Details }) {
  const host = details?.redirectHost ?? null;
  const whose = details?.publishedBy ? `is the name published at ${details.publishedBy}.` : "is the name the app gave itself.";
  return (
    <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
      &ldquo;{name}&rdquo; {whose}
      {details?.redirectIsLocal
        ? " Approving sends you back to a program on this computer. Any program could use this name, so continue only if you started connecting from it just now."
        : `${host ? ` Approving sends you back to ${host}.` : ""} Only connect apps you started from yourself.`}
    </p>
  );
}
