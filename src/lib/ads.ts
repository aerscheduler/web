/**
 * Ad-platform conversion reporting for the console.
 *
 * ## Why this exists separately from `analytics.ts`
 *
 * PostHog answers "what did people do". This answers a narrower and more expensive
 * question: "which ad click should Google keep buying". They are deliberately not the
 * same module, because the event lists are not the same shape. PostHog wants every step
 * of the funnel; the ad platforms want the three or four moments worth bidding on, and
 * one extra conversion here teaches Google to buy the wrong visitor.
 *
 * ## Why the console at all, when the marketing site already has a tag
 *
 * The marketing site can only ever report the click. `aerscheduler.com` fires
 * `signup_started`, `demo_opened` and `contact_submitted`; every event after that
 * happens on `app.aerscheduler.com`, which had no tag at all. That left both of the
 * PRIMARY conversions in the Ads account, `signup_completed` and `subscribed`,
 * permanently at zero, so smart bidding had nothing to optimise toward and would have
 * fallen back to chasing signup-button clicks.
 *
 * ## Attribution across the domain hop
 *
 * gtag writes its `_gcl_*` linker cookies on the registrable domain
 * (`.aerscheduler.com`), so a `gclid` captured when the visitor landed on the marketing
 * site is still readable here. That is what lets a conversion fired on the console be
 * joined back to the ad click, and it is why nothing needs to be threaded through the
 * URL. `lib/attribution.ts` keeps its own first-party copy for our own reporting; the
 * two are independent on purpose, because ours has to survive an ad blocker eating this
 * one.
 *
 * ## Consent
 *
 * Meta follows the `aer_consent` cookie strictly: nothing is downloaded until consent
 * exists, so declining means no Meta code ever runs.
 *
 * **Google runs Consent Mode v2 instead**, and its tag loads immediately with all four
 * signals denied. Denied means no cookies and no identifiers, but a conversion still
 * leaves as a cookieless ping Google can model from. The old behaviour, gating the tag
 * itself, meant that a school which ignored the banner and signed up reported nothing
 * at all: three days of paid traffic, 25+ clicks, zero conversions in the Ads account,
 * and smart bidding left with no success signal to optimise against.
 *
 * Every function here degrades to a no-op when the ids are unset, so the console works
 * unchanged on a laptop, in preview builds, and for anyone who declined the banner.
 */

import { hasConsent, isPublicGuestBookingPath, redactSensitiveUrl } from "./analytics";
import { isDemoTab } from "./demo";

/**
 * Ad platform ids, injected at build time.
 *
 * These are `VITE_`-prefixed, so they are baked into the bundle and a change needs a
 * redeploy, not just a Vercel env edit. They are public identifiers, not secrets: the
 * conversion id is visible in the page source of every site that runs Google Ads.
 */
const GOOGLE_ADS_ID = import.meta.env.VITE_GOOGLE_ADS_ID as string | undefined;
const META_PIXEL_ID = import.meta.env.VITE_META_PIXEL_ID as string | undefined;

/**
 * The conversions this surface can report, in funnel order.
 *
 * Deliberately short, and deliberately the tail of the funnel: the head
 * (`signup_started`, `demo_opened`, `contact_submitted`) belongs to the marketing site
 * and must not be duplicated here, or one visitor counts twice.
 */
export type AdConversion = "signup_completed" | "activated" | "subscribed";

/**
 * Google identifies a conversion action as `AW-123456789/AbC-D_efGh`, so each one needs
 * its own label from the Ads UI. Unset label → that conversion silently does nothing,
 * which is the correct behaviour for a half-configured account.
 */
const GOOGLE_LABELS: Record<AdConversion, string | undefined> = {
  signup_completed: import.meta.env.VITE_GADS_LABEL_SIGNUP_COMPLETED as string | undefined,
  activated: import.meta.env.VITE_GADS_LABEL_ACTIVATED as string | undefined,
  subscribed: import.meta.env.VITE_GADS_LABEL_SUBSCRIBED as string | undefined,
};

/** Meta's standard event names, which its optimiser understands natively. */
const META_EVENTS: Record<AdConversion, string> = {
  signup_completed: "CompleteRegistration",
  activated: "Lead",
  subscribed: "Subscribe",
};

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
    fbq?: ((...args: any[]) => void) & { queue?: any[]; loaded?: boolean; version?: string };
    _fbq?: any;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

let started = false;
let googleLoaded = false;

/**
 * The four Consent Mode v2 signals. `ad_user_data` and `ad_personalization` are the two
 * v2 added; leaving them out is the usual way a migration silently keeps v1 behaviour.
 */
const DENIED = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
} as const;

const GRANTED = {
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
  analytics_storage: "granted",
} as const;

/**
 * Load Meta, if consented. Idempotent, so it is safe to call on every mount.
 *
 * Google is no longer here: `startConsentMode()` loads it unconditionally under denied
 * defaults, which is what lets an unconsented signup still be reported.
 */
export function startAds(): void {
  if (started || typeof window === "undefined" || isPublicGuestBookingPath() || !hasConsent()) return;
  started = true;
  loadMeta();
}

/**
 * Stop sending to the consent-gated platforms, and tell Google the answer changed.
 *
 * This cannot unring the bell for Meta: once its script is in the page it stays until
 * the next navigation, so this stops us *calling* it. Google is different, because
 * pushing a denied update genuinely does downgrade it to cookieless for the rest of the
 * visit.
 */
export function stopAds(): void {
  started = false;
  syncGoogleConsent();
}

/**
 * Install the Google tag with everything denied. Not gated on consent, deliberately.
 * Skipped on guest booking pages: the cookie banner is hidden there, and a cookieless
 * Ads ping on a school's share link or iframe is still a third-party tracker they did
 * not disclose.
 *
 * Order matters: dataLayer, then the consent default, then the script. A default pushed
 * after the tag initialises is ignored and the visitor falls back to platform defaults.
 */
export function startConsentMode(): void {
  if (googleLoaded || typeof window === "undefined" || isPublicGuestBookingPath()) return;
  if (!GOOGLE_ADS_ID || window.gtag) return;
  googleLoaded = true;

  window.dataLayer = window.dataLayer || [];
  // Must be a real `arguments`-forwarding function, not an arrow taking a rest
  // parameter: gtag reads `arguments` by identity and the spread form breaks it.
  function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  }
  window.gtag = gtag as unknown as (...args: unknown[]) => void;

  window.gtag("consent", "default", {
    ...(hasConsent() ? GRANTED : DENIED),
    // A returning visitor who already accepted should not be modelled for half a
    // second, hence reading consent above rather than always starting denied.
    wait_for_update: 500,
  });

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`;
  document.head.appendChild(script);

  window.gtag("js", new Date());
  // `conversion_linker` is what reads the `_gcl_*` cookie the marketing site wrote.
  // Without it a conversion fired here is unattributed, which is the whole point of
  // this module. page_location is redacted so a confirm-link token never lands in Ads.
  window.gtag("config", GOOGLE_ADS_ID, {
    conversion_linker: true,
    page_location: redactSensitiveUrl(window.location.href),
  });
}

/** Push the current answer to Google. Safe to call repeatedly, and in both directions. */
export function syncGoogleConsent(): void {
  if (typeof window === "undefined" || !window.gtag) return;
  window.gtag("consent", "update", hasConsent() ? { ...GRANTED } : { ...DENIED });
}

/** Console already loaded gtag; a later SPA visit to /book must not keep pinging Ads. */
export function pauseAdsOnGuestSurface(): void {
  if (typeof window === "undefined") return;
  started = false;
  if (window.gtag) window.gtag("consent", "update", { ...DENIED });
}

function loadMeta(): void {
  if (!META_PIXEL_ID || window.fbq) return;

  /* eslint-disable @typescript-eslint/no-explicit-any, prefer-rest-params */
  const n: any = function () {
    n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
  };
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  window.fbq = n;
  window._fbq = n;
  /* eslint-enable @typescript-eslint/no-explicit-any, prefer-rest-params */

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(script);

  // Called through the local reference rather than `window.fbq`, which TypeScript still
  // sees as optional even immediately after the assignment above.
  n("init", META_PIXEL_ID);
}

/**
 * Conversions that must only ever be counted once per browser.
 *
 * Google's conversion actions are all set to count "One" per click, so a duplicate is
 * mostly harmless there. This guard is for the cases the Ads UI cannot see: a Stripe
 * success redirect the user reloads, a signup form resubmitted after a network blip, or
 * an onboarding step revisited. Cheap insurance against inflating the one number the
 * bidding algorithm is chasing.
 */
const ONCE_KEY = "aer_ads_fired";

function alreadyFired(name: AdConversion): boolean {
  try {
    const raw = window.localStorage.getItem(ONCE_KEY);
    const fired = raw ? (JSON.parse(raw) as string[]) : [];
    if (fired.includes(name)) return true;
    window.localStorage.setItem(ONCE_KEY, JSON.stringify([...fired, name]));
    return false;
  } catch {
    // Private mode, storage disabled, corrupt JSON. Reporting the conversion twice is
    // strictly better than never reporting it, so fail open.
    return false;
  }
}

/**
 * Report one conversion to every configured ad platform.
 *
 * `value` is in whole currency units and only meaningful for `subscribed`, which is the
 * only action carrying a value in the Ads account. `email` feeds enhanced conversions. Everything here is best-effort and
 * must never throw into a click handler: a school losing its signup because an ad
 * blocker ate gtag would be a far worse bug than a missing conversion.
 */
export function trackAdConversion(
  name: AdConversion,
  opts?: { value?: number; currency?: string; transactionId?: string; email?: string }
): void {
  if (typeof window === "undefined" || isPublicGuestBookingPath() || isDemoTab()) return;
  // A hard reload straight onto the Stripe success redirect can land here before either
  // loader has run, so make sure the Google tag exists before firing at it.
  startConsentMode();
  startAds();
  if (alreadyFired(name)) return;

  try {
    // Fired whether or not the banner was accepted. Under denied consent this is a
    // cookieless ping: no cookie, no identifier, still a signal Google can model from.
    const label = GOOGLE_LABELS[name];
    if (window.gtag && GOOGLE_ADS_ID && label) {
      // Enhanced conversions: the tag SHA-256 hashes this in the browser before it is
      // sent, and Google matches it to the signed-in account that clicked the ad. This
      // recovers conversions whose `_gcl_*` cookie never existed or was lost. Google
      // only uses it when `ad_user_data` is granted, so a visitor who declined the
      // banner still sends nothing identifying. Disclosed in the privacy policy.
      const email = opts?.email?.trim().toLowerCase();
      if (email) window.gtag("set", "user_data", { email });
      window.gtag("event", "conversion", {
        send_to: `${GOOGLE_ADS_ID}/${label}`,
        ...(opts?.value !== undefined
          ? { value: opts.value, currency: opts.currency ?? "USD" }
          : {}),
        ...(opts?.transactionId ? { transaction_id: opts.transactionId } : {}),
      });
    }

    // Meta has no consent-mode equivalent, so it stays fully gated.
    if (hasConsent() && window.fbq && META_PIXEL_ID) {
      window.fbq(
        "track",
        META_EVENTS[name],
        opts?.value !== undefined
          ? { value: opts.value, currency: opts.currency ?? "USD" }
          : undefined
      );
    }
  } catch {
    // Blocked, offline, or a platform script that changed shape under us. None of them
    // are the console's problem.
  }
}
