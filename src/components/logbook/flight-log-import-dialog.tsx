import * as React from "react";
import { CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  formatTenthsHours,
  useImportFlightLogCsv,
  type FlightLogImportSummary,
  type ImportDecisions,
} from "@/lib/flight-log";
import { DocsHint } from "@/components/docs-hint";
import { ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListTable } from "@/components/list-table";
import { ResponsiveModal } from "@/components/responsive-modal";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TBody, TD, TR } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

interface FlightLogImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const FORMAT_LABELS: Record<FlightLogImportSummary["detectedFormat"], string> =
  {
    foreflight: "ForeFlight Logbook CSV",
    myflightbook: "MyFlightbook CSV",
    logten: "LogTen Pro Export",
    garmin: "Garmin Pilot CSV",
    generic: "Generic Logbook CSV",
  };

export function FlightLogImportDialog({
  open,
  onOpenChange,
}: FlightLogImportDialogProps) {
  const importMut = useImportFlightLogCsv();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [csvText, setCsvText] = React.useState("");
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<FlightLogImportSummary | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [decisions, setDecisions] = React.useState<ImportDecisions>({});
  const [position, setPosition] = React.useState(0);
  const generation = React.useRef(0);
  const committing = !!preview && importMut.isPending;
  const matches = preview?.matches ?? [];
  const match = matches[position];
  const kept = Object.values(decisions).filter((v) => v === "import").length;
  const total = (preview?.importedCount ?? 0) + kept;

  function choose(choice: "skip" | "import") {
    setDecisions({ ...decisions, [match.rowNumber]: choice });
    setPosition(position + 1);
  }

  React.useEffect(() => {
    if (!open) {
      generation.current++;
      setCsvText("");
      setFileName(null);
      setPreview(null);
      setErrorMsg(null);
    }
  }, [open]);

  async function runPreview(text: string) {
    const request = ++generation.current;
    setPosition(0);
    setDecisions({});
    setPreview(null);
    setErrorMsg(null);
    if (!text.trim()) {
      setPreview(null);
      return;
    }
    try {
      const res = await importMut.mutateAsync({ csv: text, dryRun: true });
      if (request !== generation.current) return;
      if (res.totalRowsParsed && !res.reviewId) {
        setErrorMsg(
          "Match review is unavailable. Try again after the server update.",
        );
        return;
      }
      setPreview(res);
    } catch (err) {
      if (request !== generation.current) return;
      setPreview(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Could not read that CSV file. Check that it includes a Date column.",
      );
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset input value so re-selecting the same file after fixing an error still triggers onChange.
    e.target.value = "";
    if (!file) return;
    const request = ++generation.current;
    setPreview(null);
    setFileName(null);
    setCsvText("");
    if (file.size > 5_000_000) {
      setErrorMsg("That file is larger than the 5 MB limit.");
      return;
    }
    const text = await file.text();
    if (request !== generation.current) return;
    setFileName(file.name);
    setCsvText(text);
    await runPreview(text);
  }

  async function handleImport() {
    if (!csvText.trim() || !preview?.reviewId || match || importMut.isPending)
      return;
    if (!total) {
      onOpenChange(false);
      return;
    }
    setErrorMsg(null);
    try {
      const res = await importMut.mutateAsync({
        csv: csvText,
        dryRun: false,
        decisions,
        reviewId: preview.reviewId,
      });
      toast.success(
        res.importedCount > 0
          ? `Imported ${res.importedCount} ${res.importedCount === 1 ? "flight" : "flights"}${
              res.skippedDuplicates > 0
                ? ` (${res.skippedDuplicates} duplicates skipped)`
                : ""
            }.`
          : "All rows in this file were already in your logbook.",
      );
      onOpenChange(false);
    } catch (err) {
      setPreview(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Could not import this flight log CSV.",
      );
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!committing}
      size="lg"
      title="Import flight log (CSV / TSV)"
      description={
        preview
          ? undefined
          : "Preview new rows and check for flights already logged by your school before importing."
      }
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={committing}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {!preview ? (
            <Button
              type="button"
              disabled={!csvText.trim() || importMut.isPending}
              onClick={() => void runPreview(csvText)}
            >
              {importMut.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : null}
              Analyze CSV
            </Button>
          ) : match ? null : (
            <Button
              type="button"
              disabled={(!total && !matches.length) || importMut.isPending}
              onClick={() => void handleImport()}
            >
              {importMut.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : null}
              {total === 0 && matches.length
                ? "Finish without importing"
                : `Import ${total} ${total === 1 ? "flight" : "flights"}`}
            </Button>
          )}
        </>
      }
    >
      <div className="min-w-0 space-y-4">
        {!preview && (
          <>
            <Card className="flex flex-col items-center gap-2 border-dashed bg-muted/20 p-5 text-center">
              <FileSpreadsheet className="size-7 text-muted-foreground" />
              <div className="text-sm font-medium">
                {fileName ??
                  "Choose a ForeFlight, LogTen Pro, Garmin Pilot, or MyFlightbook export"}
              </div>
              <p className="text-xs text-muted-foreground">
                Supports CSV and tab-delimited TSV, decimal hours (1.4) and
                HH:MM (1:24), aircraft tables, landings, and approaches.
              </p>
              <Input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-1"
                disabled={importMut.isPending}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-3.5" />
                Select CSV / TSV file
              </Button>
            </Card>

            {/* Paste fallback */}
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="fl-csv-paste"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Or paste CSV rows directly
                </Label>
                {csvText.trim() && !preview && !importMut.isPending ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 text-xs"
                    onClick={() => void runPreview(csvText)}
                  >
                    Preview rows
                  </Button>
                ) : null}
              </div>
              <Textarea
                id="fl-csv-paste"
                rows={3}
                placeholder="Date,AircraftID,From,To,TotalTime,PIC,Night,CrossCountry,..."
                className="w-full min-w-0 font-mono text-xs"
                disabled={importMut.isPending}
                value={csvText}
                onChange={(e) => {
                  generation.current++;
                  setFileName(null);
                  setErrorMsg(null);
                  setCsvText(e.target.value);
                  setPreview(null);
                }}
              />
            </div>
          </>
        )}
        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* Dry-run preview summary */}
        {preview ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                  <CardTitle>{FORMAT_LABELS[preview.detectedFormat]}</CardTitle>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="secondary">{preview.importedCount} new</Badge>
                  {preview.skippedDuplicates > 0 ? (
                    <Badge variant="outline">
                      {preview.skippedDuplicates} already imported
                    </Badge>
                  ) : null}
                  {preview.errorCount > 0 ? (
                    <Badge variant="outline">
                      {preview.errorCount} skipped rows
                    </Badge>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {match ? (
                <div className="space-y-3">
                  <CardTitle className="flex items-center gap-2">
                    Possible match {position + 1} of {matches.length}
                    <DocsHint topic="logbook-matches" />
                  </CardTitle>
                  <CardDescription>
                    {match.date} · Row {match.rowNumber}
                  </CardDescription>
                  <Table containerClassName="rounded-lg border">
                    <TBody>
                      {[{ ...match, source: "file" }, ...match.existing].map(
                        (flight, i) => (
                          <TR key={i}>
                            <TD className="[overflow-wrap:anywhere]">
                              <div className="text-xs text-muted-foreground">
                                {flight.source === "file"
                                  ? "From file"
                                  : flight.source === "reservation"
                                    ? "School flight"
                                    : flight.source === "manual"
                                      ? "Manual entry"
                                      : "Previously imported"}
                              </div>
                              <div className="font-medium break-words">
                                {flight.tailNumber ?? "No tail number"} ·{" "}
                                {flight.route ?? "No route"}
                              </div>
                            </TD>
                            <TD className="text-right whitespace-nowrap tabular-nums">
                              {formatTenthsHours(flight.totalTenths)} hr
                            </TD>
                          </TR>
                        ),
                      )}
                    </TBody>
                  </Table>
                  {match.existingCount > match.existing.length && (
                    <p className="text-xs">
                      And {match.existingCount - match.existing.length} more in
                      your logbook
                    </p>
                  )}
                  <p className="text-sm">
                    Is this the same flight? Skipping leaves your existing entry
                    unchanged.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      aria-pressed={decisions[match.rowNumber] === "skip"}
                      variant={
                        decisions[match.rowNumber] === "skip"
                          ? "default"
                          : "outline"
                      }
                      onClick={() => choose("skip")}
                    >
                      Same flight · Skip row
                    </Button>
                    <Button
                      aria-pressed={decisions[match.rowNumber] === "import"}
                      variant={
                        decisions[match.rowNumber] === "import"
                          ? "default"
                          : "outline"
                      }
                      onClick={() => choose("import")}
                    >
                      Different flight · Import both
                    </Button>
                  </div>
                </div>
              ) : matches.length > 0 ? (
                <p className="text-sm">
                  {kept} kept after review · {matches.length - kept} skipped by
                  you
                </p>
              ) : null}
              {!match && preview.preview.length > 0 ? (
                <ListTable
                  label="Flight preview"
                  narrowAt={480}
                  columns={[
                    { id: "flight", width: "minmax(0, 1.5fr)" },
                    {
                      id: "hours",
                      width: "4rem",
                      align: "end",
                    },
                    {
                      id: "status",
                      width: "5rem",
                      narrow: "keep",
                      align: "end",
                    },
                  ]}
                  groups={[
                    {
                      id: "preview",
                      label:
                        Math.min(preview.preview.length, 8) <
                        preview.totalRowsParsed
                          ? "First rows"
                          : "Flight preview",
                      rows: preview.preview.slice(0, 8).map((r) => {
                        const skipped = decisions[r.rowNumber] === "skip";
                        return {
                          id: String(r.rowNumber),
                          title: r.tailNumber ?? "No tail number",
                          dim: skipped || r.isDuplicate,
                          cells: {
                            flight: (
                              <span className="whitespace-normal [overflow-wrap:anywhere]">
                                {[r.date, r.route].filter(Boolean).join(" · ")}
                              </span>
                            ),
                            hours: `${formatTenthsHours(r.totalTenths)} hr`,
                            status: skipped
                              ? "Skipped"
                              : r.isDuplicate
                                ? "Duplicate"
                                : "Ready",
                          },
                        };
                      }),
                    },
                  ]}
                />
              ) : null}

              {preview.errors.length > 0 ? (
                <div className="text-xs text-muted-foreground">
                  Skipped {preview.errorCount} unreadable{" "}
                  {preview.errorCount === 1 ? "row" : "rows"} (for example, row{" "}
                  {preview.errors[0].rowNumber}: {preview.errors[0].message}).
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
        {preview && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="ghost"
              disabled={importMut.isPending}
              onClick={() => setPreview(null)}
            >
              Change file
            </Button>
            {position > 0 && (
              <Button
                variant="outline"
                disabled={importMut.isPending}
                onClick={() => setPosition(position - 1)}
              >
                Previous match
              </Button>
            )}
          </div>
        )}
      </div>
    </ResponsiveModal>
  );
}
