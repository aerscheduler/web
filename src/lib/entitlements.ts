import type { Organization } from "@/types/api";

/**
 * Plans, and what they grant. Mirrors `server/src/services/entitlements.ts`.
 *
 * Everything here is COSMETIC. It decides what to render, never what is allowed: the
 * server refuses the endpoints outright and stops honouring an existing API key the
 * moment its school leaves the plan. Hiding a settings tab has never been what keeps
 * anyone out, and drifting from the server's copy only ever costs somebody a hidden
 * menu item, never access. (Same arrangement as DEVELOPER_EMAILS in `lib/developer.ts`,
 * and for the same reason.)
 *
 * Ask `orgCan(org, "api")`, not `plan === "enterprise"`. The two are the same thing
 * today; they stop being the same thing the first time one account is granted the API
 * off-plan, and at that point every call site phrased the first way is already right.
 */
export const PLANS = ["standard", "enterprise"] as const;
export type Plan = (typeof PLANS)[number];

/** One entry per thing the UI gates. Short on purpose, see the server's note. */
export type Capability = "api";

/** Every plan grants the API since 2026-12-05, when the MCP server shipped. */
const CAPABILITIES: Record<Plan, readonly Capability[]> = {
  standard: ["api"],
  enterprise: ["api"],
};

/** Unknown or missing reads as `standard`: an unrecognised plan must grant nothing. */
export function planOf(organization?: Organization | null): Plan {
  const plan = organization?.plan;
  return (PLANS as readonly string[]).includes(plan ?? "") ? (plan as Plan) : "standard";
}

export function orgCan(organization: Organization | null | undefined, capability: Capability): boolean {
  return CAPABILITIES[planOf(organization)].includes(capability);
}
