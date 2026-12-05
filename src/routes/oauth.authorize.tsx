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
  redirectHost: string | null;
  scope: string;
};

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

  const [orgId, setOrgId] = useState<string>(() => (organization?.id ? String(organization.id) : ""));
  useEffect(() => {
    if (!orgId && organizations.length > 0) setOrgId(String(organizations[0].id));
  }, [orgId, organizations]);

  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentBack, setSentBack] = useState(false);

  const appName = details.data?.client.name ?? "An AI app";
  const orgName = organizations.find((o) => String(o.id) === orgId)?.name ?? "your organization";

  async function answer(approve: boolean) {
    setError(null);
    setBusy(approve ? "allow" : "deny");
    try {
      const { redirectTo } = await api<{ redirectTo: string }>("/oauth/authorize/decision", {
        method: "POST",
        body: { request, organizationId: Number(orgId), approve },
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
          <Link to={signedIn ? "/dashboard" : "/login"}>{signedIn ? "Go to AerScheduler" : "Sign in"}</Link>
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
          {appName} wants to work in AerScheduler for you: your schedule, aircraft, maintenance and billing. Create an
          account, or sign in, and you will come straight back here to approve it.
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
        <AppClaimNote name={appName} host={details.data?.redirectHost ?? null} />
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

  // Signed in with no organization yet: set one up first, then come back.
  if (organizations.length === 0) {
    return (
      <AuthShell>
        <h1 className="text-[28px] font-semibold tracking-tight sm:text-[32px]">Set up your organization first</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          {appName} works inside an organization: your school, club, shop or your own aircraft. Create one, or join one
          with its code, and you will come back here to finish connecting.
        </p>
        <Button asChild size="lg" className={`mt-8 w-full ${AUTH_CONTROL}`}>
          <Link to="/onboarding">Set up my organization</Link>
        </Button>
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
      <Destination host={details.data?.redirectHost ?? null} />
      <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
        {appName} will be able to do what you can do in {orgName}, with your roles: read and change the schedule, aircraft,
        maintenance, people and billing as far as your roles allow. It can't change your password, create API keys or delete
        your account.
      </p>

      {organizations.length > 1 && (
        <div className="mt-8 space-y-1.5">
          <Label htmlFor="oauth-org">Organization</Label>
          <Select value={orgId} onValueChange={setOrgId}>
            <SelectTrigger id="oauth-org" className={`w-full ${AUTH_CONTROL}`}>
              <SelectValue placeholder="Pick an organization" />
            </SelectTrigger>
            <SelectContent>
              {organizations.map((o) => (
                <SelectItem key={o.id} value={String(o.id)}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {error && <p className="mt-6 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="outline" size="lg" className={AUTH_CONTROL} disabled={!!busy} onClick={() => void answer(false)}>
          {busy === "deny" && <Loader2 className="size-4 animate-spin" />}
          Cancel
        </Button>
        <Button size="lg" className={AUTH_CONTROL} disabled={!!busy || !orgId} onClick={() => void answer(true)}>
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
      <AppClaimNote name={appName} host={details.data?.redirectHost ?? null} />
    </AuthShell>
  );
}

/**
 * Where approving sends the person, right under the heading. The app's name is its own claim
 * (anyone can register an app called anything); the destination is not, so it is what to
 * check. Every app here registered itself, hence "unverified".
 */
function Destination({ host }: { host: string | null }) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">Unverified app</span>
      {host ? (
        <span>
          Sends you back to <span className="font-medium text-foreground">{host}</span>
        </span>
      ) : null}
    </p>
  );
}

/** The name is the app's own claim; say so, and say where approving sends the person. */
function AppClaimNote({ name, host }: { name: string; host: string | null }) {
  return (
    <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
      &ldquo;{name}&rdquo; is the name the app gave itself.{host ? ` Approving sends you back to ${host}.` : ""} Only connect apps
      you started from yourself.
    </p>
  );
}
