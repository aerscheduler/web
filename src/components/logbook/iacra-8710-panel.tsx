import { Printer, ShieldCheck } from "lucide-react";
import {
  formatTenthsHours,
  type FlightLogEndorsementSummary,
  type FlightLogEntry,
  type Iacra8710Matrix,
} from "@/lib/flight-log";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Iacra8710PanelProps {
  pilotName: string;
  matrix: Iacra8710Matrix;
  entries: FlightLogEntry[];
  endorsements: FlightLogEndorsementSummary[];
}

export function Iacra8710Panel({
  pilotName,
  matrix,
  entries,
  endorsements,
}: Iacra8710PanelProps) {
  function handlePrintBinder() {
    window.print();
  }

  return (
    <div className="space-y-5" data-print-binder>
      {/* Screen header + Print Checkride Binder CTA */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              IACRA Form 8710-1 Aeronautical Experience
            </CardTitle>
            <CardDescription>
              Grouped by FAA category and class directly from your career logbook. Print or save as
              PDF to bring to your DPE checkride.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="print:hidden"
            onClick={handlePrintBinder}
          >
            <Printer className="size-4" />
            Print checkride binder
          </Button>
        </CardHeader>

        <CardContent>
          {matrix.rows.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              Log or import flights to populate your FAA Form 8710-1 experience totals.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border print:overflow-visible">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Category / Class</th>
                    <th className="px-2.5 py-2 text-right font-medium">Total</th>
                    <th className="px-2.5 py-2 text-right font-medium">Inst. Recv</th>
                    <th className="px-2.5 py-2 text-right font-medium">Solo</th>
                    <th className="px-2.5 py-2 text-right font-medium">PIC</th>
                    <th className="px-2.5 py-2 text-right font-medium">XC Inst</th>
                    <th className="px-2.5 py-2 text-right font-medium">XC Solo</th>
                    <th className="px-2.5 py-2 text-right font-medium">XC PIC</th>
                    <th className="px-2.5 py-2 text-right font-medium">Instrument</th>
                    <th className="px-2.5 py-2 text-right font-medium">Night Inst</th>
                    <th className="px-2.5 py-2 text-right font-medium">Night T&amp;L</th>
                    <th className="px-2.5 py-2 text-right font-medium">Night PIC</th>
                    <th className="px-2.5 py-2 text-right font-medium">PIC T&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {matrix.rows.map((r) => (
                    <tr key={r.categoryClass}>
                      <td className="px-3 py-2 font-medium text-foreground">
                        <span>{r.categoryClass}</span>
                        <span className="ml-1.5 hidden text-muted-foreground sm:inline">
                          {r.label}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-right font-medium">
                        {formatTenthsHours(r.totalTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.instructionReceivedTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.soloTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.picTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.xcInstructionReceivedTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.xcSoloTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.xcPicTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.instrumentTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.nightInstructionReceivedTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">{r.nightTakeoffsLandings}</td>
                      <td className="px-2.5 py-2 text-right">
                        {formatTenthsHours(r.nightPicTenths)}
                      </td>
                      <td className="px-2.5 py-2 text-right">{r.picTakeoffsLandings}</td>
                    </tr>
                  ))}
                  <tr className="bg-muted/30 font-semibold">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.totalTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.instructionReceivedTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.soloTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.picTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.xcInstructionReceivedTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.xcSoloTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.xcPicTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.instrumentTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.nightInstructionReceivedTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {matrix.totals.nightTakeoffsLandings}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {formatTenthsHours(matrix.totals.nightPicTenths)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {matrix.totals.picTakeoffsLandings}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Signed AC 61-65K Endorsements */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Signed Endorsements (AC 61-65K)</CardTitle>
          <CardDescription>
            Active instructor endorsements synced from your AerScheduler schools, included
            automatically when you print your checkride binder.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {endorsements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No signed school endorsements on file yet.
            </p>
          ) : (
            <div className="space-y-3">
              {endorsements.map((end) => (
                <div key={end.id} className="space-y-1.5 rounded-lg border p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium text-sm">
                      <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
                      {end.title}
                      {end.templateCode ? (
                        <Badge variant="outline" className="text-[11px]">
                          {end.templateCode}
                        </Badge>
                      ) : null}
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Signed {end.signedAt}
                      {end.expiresAt ? ` · Expires ${end.expiresAt}` : ""}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
                    {end.renderedText}
                  </p>
                  {end.signerName || end.signerCertificateNumber ? (
                    <div className="text-[11px] text-muted-foreground">
                      {end.signerName ?? "Instructor"}
                      {end.signerCertificateNumber
                        ? ` · CFI #${end.signerCertificateNumber}`
                        : ""}
                      {end.signerCertificateExpiry
                        ? ` · Exp ${end.signerCertificateExpiry}`
                        : ""}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Print-only Checkride Logbook Ledger */}
      <div className="hidden print:block print:space-y-4">
        <div className="border-b pb-2">
          <h2 className="text-lg font-semibold">Pilot Flight Logbook · {pilotName}</h2>
          <p className="text-xs text-muted-foreground">
            Generated by AerScheduler · {entries.length} flights
          </p>
        </div>
        <table className="w-full text-left text-[10px] tabular-nums">
          <thead>
            <tr className="border-b">
              <th className="py-1 pr-2">Date</th>
              <th className="py-1 pr-2">Aircraft</th>
              <th className="py-1 pr-2">Route</th>
              <th className="py-1 pr-2 text-right">Total</th>
              <th className="py-1 pr-2 text-right">PIC</th>
              <th className="py-1 pr-2 text-right">Dual</th>
              <th className="py-1 pr-2 text-right">Sim</th>
              <th className="py-1 pr-2 text-right">Gnd</th>
              <th className="py-1 pr-2 text-right">Night</th>
              <th className="py-1 pr-2 text-right">XC</th>
              <th className="py-1 pr-2 text-right">Inst</th>
              <th className="py-1 pr-2 text-right">Ldg D/N</th>
              <th className="py-1">Remarks / CFI Signature</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entries
              .slice()
              .reverse()
              .map((e) => (
                <tr key={e.entryKey}>
                  <td className="py-1 pr-2">{e.date}</td>
                  <td className="py-1 pr-2">{e.tailNumber ?? e.type}</td>
                  <td className="py-1 pr-2">{e.route ?? e.locationIcao ?? "-"}</td>
                  <td className="py-1 pr-2 text-right">{formatTenthsHours(e.flightTenths)}</td>
                  <td className="py-1 pr-2 text-right">{formatTenthsHours(e.picTenths)}</td>
                  <td className="py-1 pr-2 text-right">
                    {formatTenthsHours(e.dualReceivedTenths)}
                  </td>
                  <td className="py-1 pr-2 text-right">{formatTenthsHours(e.simTenths)}</td>
                  <td className="py-1 pr-2 text-right">{formatTenthsHours(e.groundTenths)}</td>
                  <td className="py-1 pr-2 text-right">{formatTenthsHours(e.nightTenths)}</td>
                  <td className="py-1 pr-2 text-right">
                    {formatTenthsHours(e.crossCountryTenths)}
                  </td>
                  <td className="py-1 pr-2 text-right">
                    {formatTenthsHours(e.actualInstrumentTenths + e.simulatedInstrumentTenths)}
                  </td>
                  <td className="py-1 pr-2 text-right">
                    {e.dayLandingsFullStop}/{e.nightLandingsFullStop}
                  </td>
                  <td className="py-1">
                    {e.notes ?? ""}
                    {e.signature?.signedAt ? (
                      <div className="font-medium">
                        Signed {e.signature.signerName} · CFI #
                        {e.signature.signerCertificateNumber}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
