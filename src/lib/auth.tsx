import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { pendingOAuthRequest } from "./oauth-pending";
import { apiRaw, beaconDemoExit, getToken, isTokenExpired, setToken } from "./api";
import { identify, resetIdentity } from "./analytics";
import { signInWithGoogle } from "./google";
import { signInWithApple } from "./apple";
import { reportSignupIfNew } from "./signup-conversion";
import { TERMS_VERSION } from "./legal";
import {
  clearDevStash,
  decodeImpersonatedBy,
  isDeveloperEmail,
  readDevStash,
  writeDevStash,
} from "./developer";
import {
  clearDemo,
  decodeDemoOrgId,
  getDemoMeta,
  getDemoSessionRaw,
  isDemoTab,
  setDemoMeta,
  setDemoSessionRaw,
  setDemoToken,
  type DemoMeta,
} from "./demo";
import {
  rolesOf,
  type GrantName,
  type Organization,
  type OrganizationPreferences,
  type OrganizationUser,
  type Role,
  type SessionPermissions,
  type User,
} from "@/types/api";
import { queryClient } from "./query";
import { clearOnboardingSticky } from "./onboarding-sticky";
import { normalizeBillingCurrency, setActiveBillingCurrency } from "./billing-currency";

interface AuthEnvelope {
  auth: { accessToken: string };
  data: {
    user: User;
    organization?: Organization | null;
    organizations?: Organization[];
  };
}

interface SessionState {
  user: User | null;
  organization: Organization | null;
  organizations: Organization[];
  /**
   * What this member may do, resolved by the server.
   *
   * Stored beside the session rather than fetched per guard because `guardRoute` runs in
   * TanStack's `beforeLoad`, synchronously, before React renders. Optional on purpose: a
   * session saved before this shipped has no field, and the fetch below can fail. Both
   * cases fall back to the role rules, which today give the identical answer, and
   * `permissions.test.ts` asserts that for every role combination in production.
   */
  permissions?: SessionPermissions | null;
}

const SESSION_KEY = "aer.session";

/**
 * A demo tab keeps its session in per-tab sessionStorage instead, so a visitor
 * trying the demo never overwrites their own signed-in session in another tab.
 * Same reasoning as the token split in lib/api.ts, see lib/demo.ts.
 */
function loadSession(): SessionState {
  try {
    const raw = isDemoTab() ? getDemoSessionRaw() : localStorage.getItem(SESSION_KEY);
    if (raw) return JSON.parse(raw) as SessionState;
  } catch {
    /* ignore */
  }
  return { user: null, organization: null, organizations: [] };
}

// First paint must already format money in the stored organization's billing currency,
// before AuthProvider renders (router guards and loaders run earlier than that). Guarded:
// storage can be missing (tests, a locked-down browser), and usd is the right fallback.
try {
  setActiveBillingCurrency(getToken() ? loadSession().organization?.billingCurrency : null);
} catch {
  setActiveBillingCurrency(null);
}

function saveSession(s: SessionState) {
  if (isDemoTab()) {
    setDemoSessionRaw(JSON.stringify(s));
    return;
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

/** Read synchronously, used by the router guard before React renders.
 *
 *  A token whose own `exp` has passed counts as signed out: the server would
 *  reject it anyway, and catching it here means an expired tab goes to /login
 *  instead of rendering the app and failing on the first request. */
export function isAuthenticated(): boolean {
  const token = getToken();
  return Boolean(token) && !isTokenExpired(token);
}

/** The caller's roles in the active org, read synchronously from the stored
 * session, used by router guards before React renders. */
/**
 * The caller's resolved grants, or null when we do not know them yet.
 *
 * Null is meaningful and must not be flattened to "holds nothing": a member whose session
 * predates this field, or whose permissions fetch failed, would then be locked out of
 * every guarded page. Callers fall back to the role rules instead.
 */
export function grantsFromSession(): Set<GrantName> | null {
  const granted = loadSession().permissions?.granted;
  return granted ? new Set(granted) : null;
}

/**
 * Re-read the caller's permissions and merge them into the stored session.
 *
 * Deliberately NOT awaited by `apply()`: sign-in should not wait on a second round trip,
 * and the role fallback covers the gap until this lands. A failure leaves the previous
 * answer in place rather than blanking it, so a flaky network cannot sign somebody out of
 * their own pages.
 */
export async function refreshPermissions(): Promise<SessionPermissions | null> {
  //Somebody signed in but not in an organization yet (just signed up, or between an
  //invite and joining) has no permissions to read: the server refuses them, and it did
  //about 40 times in a week (2026-10-14). Their pages are onboarding, which needs none.
  if (!loadSession().organization) return null;
  try {
    const res = await apiRaw<{ data: SessionPermissions }>("/me/permissions");
    const next = { ...loadSession(), permissions: res.data };
    saveSession(next);
    return res.data;
  } catch {
    return null;
  }
}

export function rolesFromSession(): Role[] {
  const s = loadSession();
  const ous = s.user?.orgUsers ?? [];
  // The server's /auth scopes `user.orgUsers` to the ACTIVE org (org switch does a
  // full reload), so the first (only) entry is the caller's active-org membership.
  // We can't match on FK_organizationId, the server strips every FK_* field.
  const membership = ous[0];
  return membership ? rolesOf(membership) : [];
}

/** An aircraft owner signed in from outside the organization (see `outsideOwner`). */
export function isOutsideOwnerSync(): boolean {
  const membership = loadSession().user?.orgUsers?.[0] as { external?: boolean } | undefined;
  return membership?.external === true;
}

/** Synchronous staff check from the stored session (owner/admin/dispatcher). */
export function isStaffSync(): boolean {
  return rolesFromSession().some((r) => r === "owner" || r === "admin" || r === "dispatcher");
}

/**
 * Owner or admin in the active org. Narrower than `isStaffSync`: dispatchers are
 * staff but the server still 403s them on PATCH /organizations and POST /resources.
 */
export function isAdminSync(): boolean {
  return rolesFromSession().some((r) => r === "owner" || r === "admin");
}

/** Synchronous developer check from the stored session, for the /developer route
 *  guard. Cosmetic: the server enforces the same allowlist on every request. */
export function isDeveloperSync(): boolean {
  return isDeveloperEmail(loadSession().user?.email);
}

/** True if the stored session has an active organization. */
export function hasActiveOrg(): boolean {
  return loadSession().organization != null;
}

const PERSONAL_PILOT_PREFIX = "aer.personalPilot.";

/** Persist that this org-less user chose the standalone Personal Pilot logbook flow. */
export function setPersonalPilotMode(enabled: boolean): void {
  try {
    const uid = loadSession().user?.id;
    if (!uid) return;
    const key = `${PERSONAL_PILOT_PREFIX}${uid}`;
    if (enabled) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    /* ignore storage errors */
  }
}

export function isPersonalPilotMode(): boolean {
  try {
    const uid = loadSession().user?.id;
    if (!uid) return false;
    return localStorage.getItem(`${PERSONAL_PILOT_PREFIX}${uid}`) === "1";
  } catch {
    return false;
  }
}

/** True if the signed-in user has verified their email. Read synchronously from
 *  the stored session for router guards, mirrors the Flutter app, which already
 *  blocks unverified users after signup. */
export function isEmailVerifiedSync(): boolean {
  return Boolean(loadSession().user?.emailVerifiedAt);
}

/** True when the current token was minted by `POST /developer/loginAs`. Read from
 *  the token itself so it survives a refresh. */
export function isImpersonatingSync(): boolean {
  return decodeImpersonatedBy(getToken()) !== null;
}

/** True when this tab is driving the public demo sandbox. Read from the token so
 *  it survives a refresh, and used by router guards before React renders. */
export function isDemoSync(): boolean {
  return decodeDemoOrgId(getToken()) !== null;
}

/** Whether the email-verification gate should apply. Bypassed on local dev
 *  (`npm run dev`) so onboarding is testable without a real verification link.
 *  the dev server talks to the prod API, which never auto-verifies. Enforced in
 *  every built (preview/prod) bundle.
 *
 *  Also bypassed while impersonating: /verify-email is a dead end for a developer
 *  (you cannot click a link sent to someone else's inbox), and troubleshooting an
 *  unverified account is exactly when you need to get in and look.
 *
 *  And bypassed in the demo, for the sharper version of the same reason: a demo
 *  account's address is at a reserved domain that can never receive mail, so
 *  /verify-email would be a wall with no door. The seed marks them verified, so
 *  this is belt and braces rather than the only thing holding it up. */
export function needsEmailVerification(): boolean {
  return !import.meta.env.DEV && !isEmailVerifiedSync() && !isImpersonatingSync() && !isDemoSync();
}

/** Where to send a user right after authenticating, based on the fresh session. */
export function postLoginPath():
  | "/verify-email"
  | "/onboarding"
  | "/dashboard"
  | "/me"
  | "/me/logbook"
  | "/oauth/authorize" {
  if (needsEmailVerification()) return "/verify-email";
  // An AI app was waiting for this person to finish signing in or signing up
  // (lib/oauth-pending.ts): take them back to approve it (works for org-less personal pilots too).
  if (pendingOAuthRequest()) return "/oauth/authorize";
  if (!hasActiveOrg()) return isPersonalPilotMode() ? "/me/logbook" : "/onboarding";
  return isStaffSync() ? "/dashboard" : "/me";
}

interface AuthContextValue extends SessionState {
  /** The caller's membership row (OrganizationUser) in the active org. */
  membership: OrganizationUser | null;
  /** The caller's roles in the active org. */
  roles: Role[];
  /** OrganizationUser.id in the active org (personnel/invoices id space). */
  orgUserId: number | null;
  /** User.id (person id space). */
  userId: number | null;
  /** True if the caller can manage the org (owner/admin/dispatcher). */
  isStaff: boolean;
  /**
   * True if the caller is an owner/admin. Narrower than `isStaff` on purpose: the server
   * gates admin-only document work on the `adminRole` relation, which dispatchers lack.
   */
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  /** Sign in / sign up with Google (opens the Google account chooser). */
  googleLogin: () => Promise<void>;
  /** Sign in / sign up with Apple (opens the Apple popup). */
  appleLogin: () => Promise<void>;
  logout: () => void;
  /** Merge `newOrgOnboardingComplete` into the stored session after the PATCH lands. */
  markOrgOnboardingComplete: () => void;
  switchOrg: (orgId: number) => Promise<void>;
  /** Create a new org (caller becomes owner+admin). Swaps the active token. */
  createOrganization: (input: Record<string, unknown>) => Promise<Organization>;
  /**
   * Join a school by its code. Returns "joined" (public/invited, token swapped to the new org)
   * or "requested" (private school, a join request was sent for an admin to approve).
   */
  joinByCode: (code: string) => Promise<"joined" | "requested">;
  /** Re-send the account verification email to the signed-in user. */
  resendVerificationEmail: () => Promise<void>;
  /** Re-reads the session; resolves to the signed-in user, or null. */
  rehydrate: () => Promise<User | null>;
  /**
   * Make the session organization's billing currency match the server's. Pass the currency
   * when it is already known (a fresh `GET /organizations/billingCurrency`); omit it to fetch.
   * Never throws.
   */
  reconcileBillingCurrency: (known?: string | null) => Promise<void>;
  /**
   * An aircraft owner signed in from outside the organization (`orgUser.external`): they see
   * their own aircraft, jobs and bills and nothing else. The server refuses them everything
   * else regardless; this keeps the console from offering it.
   */
  outsideOwner: boolean;
  /** True if this user's email is on the developer allowlist (UI gating only.
   *  the server independently enforces it on every /developer request). */
  isDeveloper: boolean;
  /** True if the active session came from "log in as" rather than a real login. */
  isImpersonating: boolean;
  /** While impersonating: the developer account to return to. */
  impersonatorEmail: string | null;
  /** Developer only: swap this session for `email`'s. Parks the developer session
   *  so `stopImpersonating()` can put it back. */
  loginAs: (email: string) => Promise<void>;
  /** Restore the parked developer session. Returns false if there wasn't one. */
  stopImpersonating: () => boolean;

  /** True if this tab is driving the public demo sandbox. */
  isDemo: boolean;
  /** The sandbox's roles, clock and ids, null outside a demo. */
  demo: DemoMeta | null;
  /** Start a demo in THIS TAB. Anything already signed in elsewhere is untouched. */
  startDemo: () => Promise<void>;
  /** Become a different role inside the same sandbox. */
  switchDemoRole: (orgUserId: number) => Promise<void>;
  /** Rebuild the sandbox and pick up a fresh session for it. */
  resetDemo: () => Promise<void>;
  /** Leave the demo, dropping every trace of it from this tab. */
  exitDemo: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** In-flight `POST /demo/session`, shared across every caller, see startDemo. */
let demoStartInFlight: Promise<AuthEnvelope & { demo: DemoMeta }> | null = null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>(() =>
    getToken() ? loadSession() : { user: null, organization: null, organizations: [] }
  );

  // The billing currency follows the session organization. Assigned during render (it is
  // idempotent) rather than in an effect, so the children rendered from this same pass,
  // after a sign-in, org switch, rehydrate or sign-out, already format in the new currency.
  setActiveBillingCurrency(session.organization?.billingCurrency);

  /**
   * Re-resolve permissions when the app boots on a session that already existed.
   *
   * `apply()` only runs when a session is ESTABLISHED, so without this a stored session
   * would keep whatever grants it was given at sign-in, for as long as the person stays
   * signed in. Somebody granted an authority this morning would not see it until they
   * signed out and back in, which is exactly the "why can't I see it, I was told I could"
   * support call this whole change is meant to prevent.
   *
   * This is the floor, not the mechanism: it closes the gap on reload, and a live
   * invalidation over the realtime channel is what closes it while a tab stays open.
   */
  useEffect(() => {
    if (!getToken() || isTokenExpired()) return;
    void refreshPermissions().then((permissions) => {
      if (permissions) setSession((prev) => ({ ...prev, permissions }));
    });
  }, []);

  // Declared above `apply` because a real sign-in has to be able to end the demo,
  // see the `demo` branch in apply().
  const [demo, setDemo] = useState<DemoMeta | null>(() => getDemoMeta());

  const apply = useCallback((env: AuthEnvelope, opts?: { demo?: boolean }) => {
    // Whatever was on screen belongs to the session that just ended, most of
    // all the "you've been signed out" toast, which is actively wrong now.
    toast.dismiss();

    // A REAL sign-in in this tab means this tab is no longer a demo tab, and this
    // has to happen BEFORE setToken/saveSession, because both of them branch on
    // `isDemoTab()`. Without it, signing up from the tab you tried the demo in
    // wrote the new account's token and session into the DEMO sessionStorage keys:
    // the tab stayed a demo tab forever, every event it sent carried
    // `is_demo: true`, `logout()` took the demo branch, and, worst of it, the real
    // session lived in per-tab storage, so closing the tab silently signed a
    // brand-new customer out of the account they had just created. This is the
    // path a visitor takes when the demo does its job, so it was the newest
    // accounts that got the worst of it.
    if (!opts?.demo && isDemoTab()) {
      // Hand the sandbox back now rather than at lease expiry; the pool is small.
      beaconDemoExit();
      clearDemo();
      setDemo(null);
    }

    setToken(env.auth.accessToken);
    const orgs =
      env.data.organizations ??
      (env.data.organization ? [env.data.organization] : []);
    const next: SessionState = {
      user: env.data.user,
      organization: env.data.organization ?? orgs[0] ?? null,
      organizations: orgs,
    };
    // Fleet, locations, reservations and members are all org-scoped, but React Query
    // keys like `["resources", "all"]` are not. Without clearing on org change, a
    // switch leaves the previous school's aircraft in cache and the booking form can
    // POST a resource id that does not exist in the active org.
    setSession((prev) => {
      const prevOrgId = prev.organization?.id;
      const nextOrgId = next.organization?.id;
      if (prevOrgId != null && nextOrgId != null && prevOrgId !== nextOrgId) {
        queryClient.clear();
      }
      return next;
    });
    saveSession(next);

    // Fire and forget. The roles in `next` already answer every guard correctly today, so
    // there is no window where a page is wrongly denied; this replaces that answer with
    // the server's own the moment it arrives.
    void refreshPermissions().then((permissions) => {
      if (permissions) setSession((prev) => ({ ...prev, permissions }));
    });
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const env = await apiRaw<AuthEnvelope>("/auth", {
        method: "POST",
        body: { email, password },
      });
      apply(env);
    },
    [apply]
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const env = await apiRaw<AuthEnvelope>("/users", {
        method: "POST",
        // The version of the Terms the signup form displayed. The server records it
        // against the row, so we can prove what this account actually accepted
        // rather than inferring it from createdAt.
        body: { name, email, password, termsVersion: TERMS_VERSION },
      });
      apply(env);
    },
    [apply]
  );

  const googleLogin = useCallback(async () => {
    const profile = await signInWithGoogle();
    const env = await apiRaw<AuthEnvelope>("/auth/google", {
      method: "POST",
      body: {
        accessToken: profile.accessToken,
        name: profile.name,
        profileImage: profile.profileImage,
        termsVersion: TERMS_VERSION,
      },
    });
    apply(env);
    reportSignupIfNew(env.data.user, "google");
  }, [apply]);

  const appleLogin = useCallback(async () => {
    const profile = await signInWithApple();
    const env = await apiRaw<AuthEnvelope>("/auth/apple", {
      method: "POST",
      body: {
        authCode: profile.authCode,
        name: profile.name,
        web: true,
        termsVersion: TERMS_VERSION,
      },
    });
    apply(env);
    reportSignupIfNew(env.data.user, "apple");
  }, [apply]);

  const switchOrg = useCallback(
    async (orgId: number) => {
      const env = await apiRaw<AuthEnvelope>(`/organizations/switch/${orgId}`, {
        method: "POST",
      });
      apply(env);
    },
    [apply]
  );

  const createOrganization = useCallback(
    async (input: Record<string, unknown>) => {
      const env = await apiRaw<AuthEnvelope>("/organizations/", {
        method: "POST",
        body: input,
      });
      apply(env);
      return env.data.organization as Organization;
    },
    [apply]
  );

  const joinByCode = useCallback(
    async (code: string): Promise<"joined" | "requested"> => {
      const res = await apiRaw<Partial<AuthEnvelope> & { message?: string }>(
        `/organizations/join/${encodeURIComponent(code.trim())}`,
        { method: "POST" }
      );
      // Public school / pending invite ⇒ we get a fresh token scoped to the org.
      if (res?.auth?.accessToken && res.data) {
        apply(res as AuthEnvelope);
        return "joined";
      }
      // Private school ⇒ 201 with just a message; an admin must approve.
      return "requested";
    },
    [apply]
  );

  const resendVerificationEmail = useCallback(async () => {
    await apiRaw("/auth/resendVerificationEmail", { method: "POST" });
  }, []);

  const rehydrate = useCallback(async (): Promise<User | null> => {
    if (!getToken()) return null;
    try {
      const env = await apiRaw<AuthEnvelope>("/auth/", {});
      // A refresh of the SAME session, never a new sign-in. Without `demo`, apply() took the
      // sign-in handoff in a demo tab: it handed the sandbox back to the pool, cleared the
      // demo keys and wrote the token to localStorage, and that ran on every load (since
      // 2026-10-18) and after many settings saves, so a reload ended the demo mid-visit.
      apply(env, { demo: isDemoTab() });
      return env.data.user;
    } catch {
      /* token invalid, the route guard will redirect to /login */
      return null;
    }
  }, [apply]);

  /**
   * The billing currency can change without this tab doing it: the Stripe webhook sets it when
   * the school connects Stripe, and an owner can change it from another tab or browser. The
   * console only knows it from the stored session, so without this a tab kept formatting
   * every amount in the old currency until the next sign-in.
   *
   * Cheap on purpose: the plain `GET /organizations/billingCurrency` (no Stripe lookup). Only
   * when it disagrees is the session rehydrated; if that fails the currency is patched into the
   * stored session directly, so the amounts on screen are right either way.
   */
  const reconcileBillingCurrency = useCallback(
    async (known?: string | null): Promise<void> => {
      try {
        if (!getToken() || isTokenExpired()) return;
        const org = loadSession().organization;
        if (!org) return;

        let serverCurrency = known ?? null;
        if (!serverCurrency) {
          const res = await apiRaw<{ data?: { currency?: string | null } }>("/organizations/billingCurrency");
          serverCurrency = res?.data?.currency ?? null;
        }
        if (!serverCurrency) return;
        const next = normalizeBillingCurrency(serverCurrency);

        // Re-read after the await: a sign-out or org switch in the meantime wins.
        const stored = loadSession().organization;
        if (!getToken() || !stored || stored.id !== org.id) return;
        if (normalizeBillingCurrency(stored.billingCurrency) === next) return;

        const user = await rehydrate();
        const after = loadSession().organization;
        if (user && after?.id === org.id && normalizeBillingCurrency(after.billingCurrency) === next) return;
        if (!getToken() || (after != null && after.id !== org.id)) return;

        // Rehydrate failed (or the session it returned still disagrees): patch it in.
        setActiveBillingCurrency(next);
        setSession((prev) => {
          if (!prev.organization || prev.organization.id !== org.id) return prev;
          const organization = { ...prev.organization, billingCurrency: next };
          const patched: SessionState = {
            ...prev,
            organization,
            organizations: prev.organizations.map((o) => (o.id === org.id ? { ...o, billingCurrency: next } : o)),
          };
          saveSession(patched);
          return patched;
        });
      } catch {
        /* best effort: the stored currency stays until the next check */
      }
    },
    [rehydrate]
  );

  // On boot (and on every sign-in or org switch), then whenever the tab comes back into view,
  // at most once a minute.
  const lastCurrencyCheck = useRef(0);
  const sessionOrgId = session.organization?.id ?? null;
  useEffect(() => {
    if (sessionOrgId == null) return;
    lastCurrencyCheck.current = Date.now();
    void reconcileBillingCurrency();
  }, [sessionOrgId, reconcileBillingCurrency]);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastCurrencyCheck.current < 60_000) return;
      lastCurrencyCheck.current = now;
      void reconcileBillingCurrency();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [reconcileBillingCurrency]);

  /**
   * The organization and the member row come from the session saved at sign-in, so anything
   * changed elsewhere (a logo uploaded from the app, a photo another admin set, a rename in
   * another tab) stayed out of this tab until the next sign-in. Refreshed once when the console
   * loads, then when the tab comes back into view, at most every five minutes: `/auth/` carries
   * the whole organization, so it is not something to ask for on every focus.
   */
  const lastSessionRefresh = useRef(0);
  useEffect(() => {
    //Only a session restored from storage: one that a sign-in just produced is already fresh.
    lastSessionRefresh.current = Date.now();
    if (getToken() && !isTokenExpired() && loadSession().user) void rehydrate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the console loads
  }, []);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "hidden" || !getToken() || isTokenExpired()) return;
      const now = Date.now();
      if (now - lastSessionRefresh.current < 5 * 60_000) return;
      lastSessionRefresh.current = now;
      void rehydrate();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [rehydrate]);

  /**
   * Keep analytics pointed at whoever is actually signed in.
   *
   * Driven off session state rather than called from each of login/register/OAuth/
   * switchOrg, so a future sign-in path cannot forget to do it. Signing out resets the
   * identity, which matters on the shared front-desk computer every flight school has.
   * without it, the next person's events would be attributed to the last one.
   */
  useEffect(() => {
    if (!session.user) {
      resetIdentity();
      return;
    }
    // Roles are the single most useful property on a person here. A student, an
    // instructor and a dispatcher use almost disjoint halves of this console, so any
    // usage number that isn't split by role is an average of three unrelated things.
    const roles = rolesFromSession();
    identify(
      session.user.id,
      {
        email: session.user.email,
        name: session.user.name,
        roles,
        primary_role: roles[0] ?? "none",
        org_count: session.organizations.length,
      },
      session.organization
        ? { id: session.organization.id, name: session.organization.name }
        : undefined
    );
  }, [session.user, session.organization, session.organizations.length]);

  const logout = useCallback(() => {
    // Wizard resume is tab-local. Leaving it behind after logout lets a same-tab
    // re-login skip AllSet and reopen the Stripe nudge for a finished school.
    clearOnboardingSticky();
    // In a demo tab this must clear the DEMO session and nothing else. The
    // localStorage session belongs to a real account the same person may have
    // open in another tab, and signing out of a sandbox is not a reason to sign
    // them out of their own school. Guarded here rather than at the call sites so
    // no future caller has to remember.
    if (isDemoTab()) {
      clearDemo();
      setSession({ user: null, organization: null, organizations: [] });
      return;
    }

    setToken(null);
    localStorage.removeItem(SESSION_KEY);
    // Signing out means signing out, never leave a parked developer token behind
    // in storage for the next person at this browser.
    clearDevStash();
    queryClient.clear();
    setSession({ user: null, organization: null, organizations: [] });
  }, []);

  const markOrgOnboardingComplete = useCallback(() => {
    setSession((prev) => {
      if (!prev.organization) return prev;
      const preferences = {
        ...prev.organization.preferences,
        newOrgOnboardingComplete: true,
      } as OrganizationPreferences;
      const organization = { ...prev.organization, preferences };
      const next: SessionState = {
        ...prev,
        organization,
        organizations: prev.organizations.map((o) =>
          o.id === organization.id ? { ...o, preferences } : o
        ),
      };
      saveSession(next);
      return next;
    });
  }, []);

  /**
   * Sign in as another user (developer only, the server enforces it).
   *
   * The developer's own token is parked first so the swap is reversible. Note the
   * resulting session is a *real* session for that user: every request after this
   * carries their permissions, and anything done here is done as them.
   */
  const loginAs = useCallback(
    async (email: string) => {
      const priorToken = getToken();
      const priorSession = localStorage.getItem(SESSION_KEY);
      const priorEmail = session.user?.email ?? "";

      // Request first: a failed lookup must leave the developer exactly where
      // they were, with nothing parked.
      const env = await apiRaw<AuthEnvelope>("/developer/loginAs", {
        method: "POST",
        body: { email: email.trim().toLowerCase() },
      });

      // Park only the FIRST hop. If a session is somehow already impersonated,
      // "exit" must still land on the developer, not on the previous target.
      if (priorToken && priorSession && !readDevStash()) {
        writeDevStash({ token: priorToken, session: priorSession, developerEmail: priorEmail });
      }

      apply(env);
    },
    [apply, session.user?.email]
  );

  //-------------------------------------------------------------------------------
  // The public demo sandbox.
  //
  // Every one of these writes through the same `apply()` the real sign-in paths
  // use (the server returns the identical envelope on purpose) so the demo needs
  // no parallel session handling. The only demo-specific part is WHERE the token
  // lands, and that is settled once, in getToken/setToken and loadSession/
  // saveSession, by whether this tab is a demo tab. The one place that reads back
  // the other way is apply()'s handoff branch, which is how a tab STOPS being a
  // demo tab when a real account signs in.
  //-------------------------------------------------------------------------------

  /** Apply a demo envelope. The token has to be stored BEFORE apply() runs. */
  const applyDemo = useCallback(
    (env: AuthEnvelope & { demo: DemoMeta }) => {
      // Order matters: `isDemoTab()` is derived from the presence of the demo
      // token, and apply() calls setToken()/saveSession(), which both branch on
      // it. Writing the token first is what makes this tab a demo tab in time for
      // the session to be stored beside it rather than over the real one.
      setDemoToken(env.auth.accessToken);
      setDemoMeta(env.demo);
      setDemo(env.demo);
      apply(env, { demo: true });
    },
    [apply]
  );

  const startDemo = useCallback(async () => {
    // Collapse concurrent starts into ONE request, at module scope rather than in
    // a component ref.
    //
    // The entry route guards with a ref, and that is not enough: a ref survives
    // re-renders but not REMOUNTS, and applying the session re-renders the auth
    // provider that sits above the router, which remounts the route that just
    // asked for the session. Measured seven mints for one visit before this. That
    // is mostly wasted work, but it also spends a per-IP budget deliberately set
    // low, so the failure mode is a visitor locked out of the demo by the act of
    // opening it.
    //
    // Same shape as the session probe in lib/api.ts, for the same reason: the
    // request is the thing that must be de-duplicated, not the caller.
    if (!demoStartInFlight) {
      demoStartInFlight = apiRaw<AuthEnvelope & { demo: DemoMeta }>("/demo/session", { method: "POST" }).finally(
        () => {
          demoStartInFlight = null;
        }
      );
    }
    applyDemo(await demoStartInFlight);
  }, [applyDemo]);

  const switchDemoRole = useCallback(
    async (orgUserId: number) => {
      const env = await apiRaw<AuthEnvelope & { demo: DemoMeta }>("/demo/switch", {
        method: "POST",
        body: { orgUserId },
      });
      applyDemo(env);
    },
    [applyDemo]
  );

  const resetDemo = useCallback(async () => {
    const env = await apiRaw<AuthEnvelope & { demo: DemoMeta }>("/demo/reset", { method: "POST" });
    applyDemo(env);
  }, [applyDemo]);

  const exitDemo = useCallback(() => {
    // Tell the server first, while the token is still here to authenticate with, so
    // the pool gets this sandbox back now rather than at lease expiry. Best-effort and
    // fire-and-forget, see beaconDemoExit; the reaper reclaims it either way.
    beaconDemoExit();
    clearDemo();
    setDemo(null);
    // Not `logout()`: that clears the LOCALSTORAGE session, which in a demo tab
    // belongs to a real account this visitor may well have open next door.
    // Leaving the demo must leave that alone.
    setSession({ user: null, organization: null, organizations: [] });
  }, []);

  const stopImpersonating = useCallback(() => {
    const stash = readDevStash();
    if (!stash) return false;

    let restored: SessionState;
    try {
      restored = JSON.parse(stash.session) as SessionState;
    } catch {
      // The parked session is unreadable, drop it rather than restore garbage.
      // The caller falls back to sending the developer to /login.
      clearDevStash();
      return false;
    }

    setToken(stash.token);
    localStorage.setItem(SESSION_KEY, stash.session);
    clearDevStash();
    setSession(restored);
    return true;
  }, []);

  const derived = useMemo(() => {
    const ous = session.user?.orgUsers ?? [];
    // /auth already scopes orgUsers to the active org (see rolesFromSession).
    const membership = ous[0] ?? null;
    const roles = membership ? rolesOf(membership) : [];
    const isStaff = roles.some((r) => r === "owner" || r === "admin" || r === "dispatcher");
    const isAdmin = roles.some((r) => r === "owner" || r === "admin");
    // Read from the token, not from state, so a refresh mid-impersonation still
    // shows the banner. `session` is in the dep list because every path that
    // swaps the token also sets session.
    const isImpersonating = decodeImpersonatedBy(getToken()) !== null;
    return {
      membership,
      roles,
      orgUserId: membership?.id ?? null,
      userId: session.user?.id ?? null,
      isStaff,
      isAdmin,
      outsideOwner: (membership as { external?: boolean } | null)?.external === true,
      isDeveloper: isDeveloperEmail(session.user?.email),
      isImpersonating,
      impersonatorEmail: isImpersonating ? (readDevStash()?.developerEmail ?? null) : null,
      // From the token, like `isImpersonating` and for the same reason: the banner
      // is the only thing telling the visitor that none of this is real, so it has
      // to survive a refresh.
      isDemo: decodeDemoOrgId(getToken()) !== null,
    };
  }, [session]);

  return (
    <AuthContext
      value={{
        ...session,
        ...derived,
        login,
        register,
        googleLogin,
        appleLogin,
        logout,
        markOrgOnboardingComplete,
        switchOrg,
        createOrganization,
        joinByCode,
        resendVerificationEmail,
        rehydrate,
        reconcileBillingCurrency,
        loginAs,
        stopImpersonating,
        demo,
        startDemo,
        switchDemoRole,
        resetDemo,
        exitDemo,
      }}
    >
      {children}
    </AuthContext>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
