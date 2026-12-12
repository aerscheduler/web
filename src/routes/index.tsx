import { createFileRoute, redirect } from "@tanstack/react-router";
import { hasActiveOrg, isAuthenticated, isPersonalPilotMode, isStaffSync } from "@/lib/auth";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: "/login" });
    if (!hasActiveOrg()) {
      throw redirect({ to: isPersonalPilotMode() ? "/me/logbook" : "/onboarding" });
    }
    throw redirect({ to: isStaffSync() ? "/dashboard" : "/me" });
  },
});
