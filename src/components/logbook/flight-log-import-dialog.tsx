import * as React from "react";
import { CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  formatTenthsHours,
  useImportFlightLogCsv,
  type FlightLogImportSummary,
} from "@/lib/flight-log";
import { ApiError } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

interface FlightLogImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const FORMAT_LABELS: Record<FlightLogImportSummary["detectedFormat"], string> = {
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
  const [preview, setPreview] = React.useState<FlightLogImportSummary | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setCsvText("");
      setFileName(null);
      setPreview(null);
      setErrorMsg(null);
    }
  }, [open]);

  async function runPreview(text: string) {
    setErrorMsg(null);
    if (!text.trim()) {
      setPreview(null);
      return;
    }
    try {
      const res = await importMut.mutateAsync({ csv: text, dryRun: true });
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Could not read that CSV file. Check that it includes a Date column."
      );
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset input value so re-selecting the same file after fixing an error still triggers onChange.
    e.target.value = "";
    if (!file) return;
    if (file.size > 5_000_000) {
      setErrorMsg("That file is larger than the 5 MB limit.");
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    setCsvText(text);
    await runPreview(text);
  }

  async function handleImport() {
    if (!csvText.trim()) return;
    setErrorMsg(null);
    try {
      const res = await importMut.mutateAsync({ csv: csvText, dryRun: false });
      toast.success(
        res.importedCount > 0
          ? `Imported ${res.importedCount} ${res.importedCount === 1 ? "flight" : "flights"}${
              res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicates skipped)` : ""
            }.`
          : "All rows in this file were already in your logbook."
      );
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Could not import this flight log CSV."
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto overflow-x-hidden sm:max-w-xl">
        <DialogHeader className="min-w-0">
          <DialogTitle>Import flight log (CSV / TSV)</DialogTitle>
          <DialogDescription>
            Bring your history from ForeFlight, LogTen Pro, Garmin Pilot, MyFlightbook, or any
            spreadsheet export. Duplicates are detected automatically so re-importing the same file
            is always safe.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          {/* Drop / file picker */}
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 p-5 text-center">
            <FileSpreadsheet className="size-7 text-muted-foreground" />
            <div className="text-sm font-medium">
              {fileName ?? "Choose a ForeFlight, LogTen Pro, Garmin Pilot, or MyFlightbook export"}
            </div>
            <p className="text-xs text-muted-foreground">
              Supports CSV and tab-delimited TSV, decimal hours (1.4) and HH:MM (1:24), aircraft tables, landings, and approaches.
            </p>
            <input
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
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" />
              Select CSV / TSV file
            </Button>
          </div>

          {/* Paste fallback */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="fl-csv-paste" className="text-xs font-medium text-muted-foreground">
                Or paste CSV rows directly
              </label>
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
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setPreview(null);
              }}
            />
          </div>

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
            <div className="min-w-0 space-y-3 rounded-xl border bg-card p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-sm font-medium">
                    {FORMAT_LABELS[preview.detectedFormat]}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="secondary">{preview.importedCount} new</Badge>
                  {preview.skippedDuplicates > 0 ? (
                    <Badge variant="outline">{preview.skippedDuplicates} already imported</Badge>
                  ) : null}
                  {preview.errorCount > 0 ? (
                    <Badge variant="outline">{preview.errorCount} skipped rows</Badge>
                  ) : null}
                </div>
              </div>

              {preview.preview.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">Date</th>
                        <th className="px-2.5 py-1.5 font-medium">Tail</th>
                        <th className="px-2.5 py-1.5 font-medium">Route</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Total</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {preview.preview.slice(0, 8).map((r, i) => (
                        <tr key={i}>
                          <td className="px-2.5 py-1.5 tabular-nums">{r.date}</td>
                          <td className="px-2.5 py-1.5 font-medium">{r.tailNumber ?? "-"}</td>
                          <td className="px-2.5 py-1.5 text-muted-foreground">{r.route ?? "-"}</td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums">
                            {formatTenthsHours(r.totalTenths)} hr
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            {r.isDuplicate ? (
                              <span className="text-muted-foreground">Duplicate</span>
                            ) : (
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                Ready
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {preview.errors.length > 0 ? (
                <div className="text-xs text-muted-foreground">
                  Skipped {preview.errors.length} unreadable{" "}
                  {preview.errors.length === 1 ? "row" : "rows"} (for example, row{" "}
                  {preview.errors[0].rowNumber}: {preview.errors[0].message}).
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {!preview ? (
            <Button
              type="button"
              disabled={!csvText.trim() || importMut.isPending}
              onClick={() => void runPreview(csvText)}
            >
              {importMut.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Analyze CSV
            </Button>
          ) : (
            <Button
              type="button"
              disabled={preview.importedCount === 0 || importMut.isPending}
              onClick={() => void handleImport()}
            >
              {importMut.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Import {preview.importedCount}{" "}
              {preview.importedCount === 1 ? "flight" : "flights"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
