import type { FlightLogEntry, MyFlightLogResponse } from "./flight-log";

export function needsSignature(e: FlightLogEntry) {
  return (
    e.dualReceivedTenths > 0 &&
    e.roleOnFlight !== "instructor" &&
    !e.signature?.requestedAt &&
    !e.signature?.signedAt
  );
}

// Entries arrive newest first. A saved reservation already has a pilot-entered record.
export function logbookActions(
  log: MyFlightLogResponse,
  orgId: number | null,
  now = Date.now(),
) {
  const review = log.entries.find((e) => {
    const age = now - Date.parse(e.start);
    return (
      orgId != null &&
      e.organizationId === orgId &&
      e.source === "reservation" &&
      e.reservationId != null &&
      e.logEntryId == null &&
      e.flightTenths > 0 &&
      age >= 0 &&
      age <= 14 * 86400000
    );
  });
  const unsigned = log.entries.find(
    (e) =>
      needsSignature(e) &&
      e.logEntryId != null &&
      orgId != null &&
      e.organizationId === orgId &&
      (e.source === "reservation" || e.source === "manual"),
  );
  const c = log.currency;
  const upcoming = [
    ...(c.passengerClasses ?? [{ ...c, categoryClass: "" }]).flatMap((item) => {
      const prefix = item.categoryClass ? item.categoryClass + " · " : "";
      return [
        { label: prefix + "Day passenger", ...item.dayVfr },
        { label: prefix + "Night passenger", ...item.nightVfr },
      ];
    }),
    { label: "Instrument", ...c.ifr },
    { label: "Flight review", ...c.flightReview },
  ]
    .flatMap(({ label, status, expiresAt }) =>
      status === "expiring_soon" && expiresAt
        ? [{ label, date: expiresAt }]
        : [],
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const showImport = !log.entries.some(
    (e) => e.source !== "reservation" && e.source !== "manual",
  );
  return { review, unsigned, upcoming, showImport };
}
