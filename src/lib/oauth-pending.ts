/**
 * An AI app's connection request, held while the person signs up, verifies their email
 * and creates their organization.
 *
 * The consent page (`/oauth/authorize`) is where self-onboarding from ChatGPT or Claude
 * lands. Somebody arriving from an agent with no account goes through the ordinary
 * sign-up, email verification and onboarding wizard, each of which ends by navigating
 * somewhere of its own. Rather than thread a return path through all of them, the
 * request waits here and `postLoginPath()` and the wizard's finish send the person back
 * to it.
 *
 * localStorage, not sessionStorage: the email-verification link opens in a new tab, and
 * the request has to survive into it. It expires with the server's signed request (30
 * minutes), after which the agent has to start the connection again anyway.
 */
const KEY = "aer.oauth.pending";
const MAX_AGE_MS = 30 * 60 * 1000;

export function savePendingOAuth(request: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ request, at: Date.now() }));
  } catch {
    // Private mode or storage blocked: the page still works in one sitting.
  }
}

export function pendingOAuthRequest(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { request, at } = JSON.parse(raw) as { request?: unknown; at?: unknown };
    if (typeof request !== "string" || typeof at !== "number" || Date.now() - at > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return request;
  } catch {
    return null;
  }
}

export function clearPendingOAuth() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
