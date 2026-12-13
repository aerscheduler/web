import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { addDays, format, startOfDay, startOfYear } from "date-fns";
import {
  DollarSign,
  Fuel,
  Gauge,
  Paperclip,
  Pencil,
  PlaneTakeoff,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AircraftExpense,
  AircraftExpenseCategory,
  AircraftExpenseCostType,
  AircraftExpenseSplitMode,
  Resource,
} from "@/types/api";
import {
  pageRows,
  useAircraftExpenses,
  useAircraftExpenseSummary,
  useCreateAircraftExpense,
  useDeleteAircraftExpense,
  useUpdateAircraftExpense,
} from "@/features/queries";
import { usePaging } from "@/lib/paging";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { useConfirm } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { DetailCard } from "@/components/detail/detail-page";
import { MetricRow, MetricTile } from "@/components/detail/metric-tile";
import { DocsHint } from "@/components/docs-hint";
import { AttachmentPreview } from "@/components/maintenance/squawk-attachments";
import { SquawkFileInput } from "@/components/maintenance/squawk-file-input";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export const EXPENSE_MAX_CENTS = 100_000_000;
export const EXPENSE_MAX_FILES = 5;

export const EXPENSE_CATEGORY_LABEL: Record<AircraftExpenseCategory, string> = {
  fuel: "Fuel",
  hangar: "Hangar",
  insurance: "Insurance",
  maintenance: "Maintenance",
  annual: "Annual inspection",
  tie_down: "Tie-down",
  avionics: "Avionics",
  oil_supplies: "Oil & supplies",
  financing: "Financing",
  taxes_registration: "Taxes & registration",
  other: "Other",
};

export const EXPENSE_CATEGORY_ORDER: AircraftExpenseCategory[] = [
  "fuel",
  "hangar",
  "insurance",
  "maintenance",
  "annual",
  "tie_down",
  "avionics",
  "oil_supplies",
  "financing",
  "taxes_registration",
  "other",
];

const FIXED_CATEGORIES = new Set<AircraftExpenseCategory>([
  "hangar",
  "insurance",
  "annual",
  "tie_down",
  "financing",
  "taxes_registration",
]);

export const EXPENSE_SPLIT_MODE_LABEL: Record<AircraftExpenseSplitMode, string> = {
  none: "None",
  equal_owners: "Equal owners",
  custom: "Custom",
};

export type ExpenseRangePreset = "30d" | "90d" | "ytd" | "12m" | "all";

const RANGE_PRESETS: Array<{ value: ExpenseRangePreset; label: string }> = [
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
  { value: "ytd", label: "YTD" },
  { value: "12m", label: "12m" },
  { value: "all", label: "All time" },
];

export function defaultCostTypeForCategory(
  category: AircraftExpenseCategory
): AircraftExpenseCostType {
  return FIXED_CATEGORIES.has(category) ? "fixed" : "variable";
}

export function expenseCategoryLabel(category: string): string {
  return (
    EXPENSE_CATEGORY_LABEL[category as AircraftExpenseCategory] ??
    category.replace(/_/g, " ")
  );
}

/** Parses a dollar string (e.g. "142.50" or "$1,250") into positive integer cents. */
export function parseDollarsToCents(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  if (cents <= 0 || cents > EXPENSE_MAX_CENTS) return null;
  return cents;
}

/** Parses a decimal meter/gallon string (e.g. "1234.5") into non-negative tenths. */
export function parseDecimalToTenths(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10);
}

/** Formats deci-units (tenths) as a 1-decimal string, or empty string when absent. */
export function formatTenthsValue(tenths: number | null | undefined, unit?: string): string {
  if (tenths == null || !Number.isFinite(tenths)) return "";
  const formatted = (tenths / 10).toFixed(1);
  return unit ? `${formatted} ${unit}` : formatted;
}

/** Formats an integer cents/hour figure, or en-dash when unavailable. */
export function formatPerHourMoney(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "–";
  return `${formatMoney(cents)}/hr`;
}

/** Formats an ISO calendar date without UTC-midnight off-by-one shifts. */
export function formatExpenseDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  const day = iso.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return formatDate(day, "MMM d, yyyy", "–");
  }
  return formatDate(iso, "MMM d, yyyy", "–");
}

function utcStartOfCalendarDay(d: Date): string {
  return `${format(d, "yyyy-MM-dd")}T00:00:00.000Z`;
}

function utcEndOfCalendarDay(d: Date): string {
  return `${format(d, "yyyy-MM-dd")}T23:59:59.999Z`;
}

/** Computes `{ startDate, endDate }` UTC calendar-day ISO bounds for a range preset. */
export function expenseRangeWindow(
  preset: ExpenseRangePreset,
  now: Date = new Date()
): { startDate?: string; endDate?: string } {
  if (preset === "all") return {};
  const today = startOfDay(now);
  const endDate = utcEndOfCalendarDay(today);
  if (preset === "30d") {
    return { startDate: utcStartOfCalendarDay(addDays(today, -29)), endDate };
  }
  if (preset === "90d") {
    return { startDate: utcStartOfCalendarDay(addDays(today, -89)), endDate };
  }
  if (preset === "ytd") {
    return { startDate: utcStartOfCalendarDay(startOfYear(today)), endDate };
  }
  return { startDate: utcStartOfCalendarDay(addDays(today, -364)), endDate };
}

function todayDateInputValue(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function ExpenseFormSheet({
  resource,
  expense,
  open,
  onOpenChange,
}: {
  resource: Resource;
  expense: AircraftExpense | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const create = useCreateAircraftExpense();
  const update = useUpdateAircraftExpense();
  const plane = resource.type?.plane ?? null;
  const isEdit = expense != null;

  const [category, setCategory] = useState<AircraftExpenseCategory>("fuel");
  const [costType, setCostType] = useState<AircraftExpenseCostType>("variable");
  const [amount, setAmount] = useState("");
  const [incurredAt, setIncurredAt] = useState(todayDateInputValue);
  const [vendor, setVendor] = useState("");
  const [description, setDescription] = useState("");
  const [hobbs, setHobbs] = useState("");
  const [tach, setTach] = useState("");
  const [gallons, setGallons] = useState("");
  const [splitMode, setSplitMode] = useState<AircraftExpenseSplitMode>("none");
  const [files, setFiles] = useState<File[]>([]);
  const [fileBusy, setFileBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (expense) {
      setCategory(expense.category);
      setCostType(expense.costType);
      setAmount((expense.amountCents / 100).toFixed(2));
      setIncurredAt(expense.incurredAt.slice(0, 10));
      setVendor(expense.vendor ?? "");
      setDescription(expense.description ?? "");
      setHobbs(expense.hobbsAtExpense != null ? (expense.hobbsAtExpense / 10).toFixed(1) : "");
      setTach(expense.tachAtExpense != null ? (expense.tachAtExpense / 10).toFixed(1) : "");
      setGallons(expense.gallons != null ? (expense.gallons / 10).toFixed(1) : "");
      setSplitMode(expense.splitMode ?? "none");
      setFiles([]);
    } else {
      setCategory("fuel");
      setCostType(defaultCostTypeForCategory("fuel"));
      setAmount("");
      setIncurredAt(todayDateInputValue());
      setVendor("");
      setDescription("");
      setHobbs("");
      setTach("");
      setGallons("");
      setSplitMode("none");
      setFiles([]);
    }
  }, [open, expense]);

  const existingReceipts = expense?.receiptFileUrls ?? [];
  const remainingReceipts = Math.max(0, EXPENSE_MAX_FILES - existingReceipts.length);
  const saving = create.isPending || update.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseDollarsToCents(amount);
    if (amountCents == null) {
      toast.error("Enter a valid dollar amount greater than $0.00.");
      return;
    }
    if (!incurredAt.trim()) {
      toast.error("Pick the date this expense was incurred.");
      return;
    }
    const hobbsTenths = hobbs.trim() ? parseDecimalToTenths(hobbs) : null;
    if (hobbs.trim() && hobbsTenths == null) {
      toast.error("Enter a valid Hobbs reading (for example 1234.5).");
      return;
    }
    const tachTenths = tach.trim() ? parseDecimalToTenths(tach) : null;
    if (tach.trim() && tachTenths == null) {
      toast.error("Enter a valid Tach reading (for example 987.2).");
      return;
    }
    const gallonsTenths = gallons.trim() ? parseDecimalToTenths(gallons) : null;
    if (gallons.trim() && gallonsTenths == null) {
      toast.error("Enter valid fuel gallons (for example 32.5).");
      return;
    }

    const payload = {
      category,
      costType,
      amountCents,
      incurredAt: incurredAt.trim(),
      vendor: vendor.trim() || null,
      description: description.trim() || null,
      hobbsAtExpense: hobbsTenths,
      tachAtExpense: tachTenths,
      gallons: gallonsTenths,
      splitMode,
      files,
    };

    try {
      const result = isEdit
        ? await update.mutateAsync({
            resourceId: resource.id,
            expenseId: expense.id,
            ...payload,
          })
        : await create.mutateAsync({
            resourceId: resource.id,
            ...payload,
          });
      if (result.uploadError) {
        toast.error(`Expense saved, but ${result.uploadError}`);
      } else {
        toast.success(isEdit ? "Expense updated." : "Expense added.");
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that expense.");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg">
        <form onSubmit={(e) => void handleSubmit(e)} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{isEdit ? "Edit expense" : "Add expense"}</SheetTitle>
            <SheetDescription>
              Record operating or fixed costs for {plane?.tailNumber ?? "this aircraft"}.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="expense-category">Category</Label>
                <select
                  id="expense-category"
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={category}
                  onChange={(e) => {
                    const next = e.target.value as AircraftExpenseCategory;
                    setCategory(next);
                    setCostType(defaultCostTypeForCategory(next));
                  }}
                >
                  {EXPENSE_CATEGORY_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {EXPENSE_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label>Cost type</Label>
                <div className="grid h-9 grid-cols-2 rounded-md border border-input bg-muted/40 p-0.5">
                  <button
                    type="button"
                    onClick={() => setCostType("variable")}
                    className={cn(
                      "rounded-sm text-xs font-medium transition-colors",
                      costType === "variable"
                        ? "bg-background text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Variable
                  </button>
                  <button
                    type="button"
                    onClick={() => setCostType("fixed")}
                    className={cn(
                      "rounded-sm text-xs font-medium transition-colors",
                      costType === "fixed"
                        ? "bg-background text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Fixed
                  </button>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="expense-amount">Amount ($)</Label>
                <Input
                  id="expense-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  className="tnum"
                  placeholder="245.50"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="expense-date">Date</Label>
                <Input
                  id="expense-date"
                  type="date"
                  required
                  value={incurredAt}
                  onChange={(e) => setIncurredAt(e.target.value)}
                />
              </div>
            </div>

            {category === "fuel" && (
              <div className="rounded-lg border border-primary/25 bg-primary/5 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
                  <Fuel className="size-3.5" />
                  Fuel details
                </div>
                <div className="mt-2 space-y-1.5">
                  <Label htmlFor="expense-gallons">Gallons purchased (optional)</Label>
                  <Input
                    id="expense-gallons"
                    type="text"
                    inputMode="decimal"
                    className="tnum bg-background"
                    placeholder="34.2"
                    value={gallons}
                    onChange={(e) => setGallons(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Used to calculate average fuel price per gallon over the selected period.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="expense-vendor">Vendor (optional)</Label>
              <Input
                id="expense-vendor"
                maxLength={120}
                placeholder="Signature Aviation, Avemco, local FBO"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expense-description">Description (optional)</Label>
              <Input
                id="expense-description"
                maxLength={500}
                placeholder="100LL self-serve fill, monthly T-hangar rent, oil change"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="expense-hobbs">Hobbs (optional)</Label>
                <Input
                  id="expense-hobbs"
                  type="text"
                  inputMode="decimal"
                  className="tnum"
                  placeholder={plane ? (plane.hobbsTime / 10).toFixed(1) : "1234.5"}
                  value={hobbs}
                  onChange={(e) => setHobbs(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-tach">Tach (optional)</Label>
                <Input
                  id="expense-tach"
                  type="text"
                  inputMode="decimal"
                  className="tnum"
                  placeholder={plane ? (plane.tachTime / 10).toFixed(1) : "987.2"}
                  value={tach}
                  onChange={(e) => setTach(e.target.value)}
                />
              </div>
              {category !== "fuel" && (
                <div className="space-y-1.5">
                  <Label htmlFor="expense-gallons-other">Gallons (optional)</Label>
                  <Input
                    id="expense-gallons-other"
                    type="text"
                    inputMode="decimal"
                    className="tnum"
                    placeholder="0.0"
                    value={gallons}
                    onChange={(e) => setGallons(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expense-split">Partner split mode</Label>
              <select
                id="expense-split"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={splitMode}
                onChange={(e) => setSplitMode(e.target.value as AircraftExpenseSplitMode)}
              >
                <option value="none">None</option>
                <option value="equal_owners">Equal owners</option>
                <option value="custom">Custom</option>
              </select>
            </div>

            {existingReceipts.length > 0 && (
              <div className="space-y-2">
                <Label>Attached receipts</Label>
                <div className="space-y-2">
                  {existingReceipts.map((url) => (
                    <AttachmentPreview key={url} url={url} compact />
                  ))}
                </div>
              </div>
            )}

            {remainingReceipts > 0 && (
              <SquawkFileInput
                files={files}
                onChange={setFiles}
                hint={false}
                max={remainingReceipts}
                disabled={saving}
                onBusyChange={setFileBusy}
                helpText={`Attach up to ${remainingReceipts} receipt photo${remainingReceipts === 1 ? "" : "s"} or PDF${remainingReceipts === 1 ? "" : "s"} (jpg, png, pdf).`}
              />
            )}
          </div>

          <SheetFooter className="flex-row justify-end gap-2 border-t">
            <Button
              type="button"
              variant="ghost"
              disabled={saving || fileBusy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || fileBusy}>
              {saving ? "Saving..." : isEdit ? "Save changes" : "Add expense"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Per-aircraft operating expenses, fixed/variable cost per hour, partner share,
 * and net profitability. Visible to owner, admin, dispatcher, and technician.
 */
export function ResourceExpenses({ resource }: { resource: Resource }) {
  const confirm = useConfirm();
  const del = useDeleteAircraftExpense();

  const [preset, setPreset] = useState<ExpenseRangePreset>("12m");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<AircraftExpenseCategory | "">("");
  const [costTypeFilter, setCostTypeFilter] = useState<AircraftExpenseCostType | "">("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AircraftExpense | null>(null);
  const [viewingReceipts, setViewingReceipts] = useState<AircraftExpense | null>(null);

  const windowRange = useMemo(() => expenseRangeWindow(preset), [preset]);
  const filter = useMemo(
    () => ({
      category: categoryFilter,
      costType: costTypeFilter,
      startDate: windowRange.startDate,
      endDate: windowRange.endDate,
      q: search,
    }),
    [categoryFilter, costTypeFilter, windowRange.startDate, windowRange.endDate, search]
  );

  const paging = usePaging({
    resetKey: filter,
    defaultSort: { key: "incurredAt", dir: "desc" },
  });

  const summaryQ = useAircraftExpenseSummary(resource.id, windowRange);
  const listQ = useAircraftExpenses(resource.id, paging, filter);
  const { rows, total } = pageRows(listQ);
  const summary = summaryQ.data;
  const hasFilters = !!search.trim() || !!categoryFilter || !!costTypeFilter;

  function openAdd() {
    setEditing(null);
    setSheetOpen(true);
  }

  function openEdit(expense: AircraftExpense) {
    setEditing(expense);
    setSheetOpen(true);
  }

  async function handleDelete(expense: AircraftExpense) {
    const ok = await confirm({
      title: "Delete this expense?",
      description: `${expenseCategoryLabel(expense.category)} (${formatMoney(expense.amountCents, { currency: expense.currency })}) on ${formatExpenseDate(expense.incurredAt)} will be removed from cost-per-hour totals.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await del.mutateAsync({ resourceId: resource.id, expenseId: expense.id });
      toast.success("Expense deleted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete that expense.");
    }
  }

  const columns = useMemo<ColumnDef<AircraftExpense, unknown>[]>(
    () => [
      {
        id: "incurredAt",
        header: "Date",
        cell: ({ row }) => (
          <span className="tnum whitespace-nowrap text-[13px] text-muted-foreground">
            {formatExpenseDate(row.original.incurredAt)}
          </span>
        ),
      },
      {
        id: "category",
        header: "Category",
        cell: ({ row }) => {
          const exp = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] font-medium">
                {expenseCategoryLabel(exp.category)}
              </span>
              <Badge variant={exp.costType === "fixed" ? "secondary" : "outline"}>
                {exp.costType === "fixed" ? "Fixed" : "Variable"}
              </Badge>
              {exp.splitMode !== "none" && (
                <Badge variant="outline" className="font-normal">
                  {EXPENSE_SPLIT_MODE_LABEL[exp.splitMode] ?? exp.splitMode}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "details",
        header: "Vendor & notes",
        cell: ({ row }) => {
          const exp = row.original;
          const meta: string[] = [];
          if (exp.gallons != null) meta.push(formatTenthsValue(exp.gallons, "gal"));
          if (exp.hobbsAtExpense != null) meta.push(`Hobbs ${formatTenthsValue(exp.hobbsAtExpense)}`);
          if (exp.tachAtExpense != null) meta.push(`Tach ${formatTenthsValue(exp.tachAtExpense)}`);
          return (
            <div className="min-w-0 max-w-[24rem]">
              {exp.vendor ? (
                <div className="truncate text-[13px] font-medium text-foreground">{exp.vendor}</div>
              ) : null}
              {exp.description ? (
                <div className="truncate text-xs text-muted-foreground">{exp.description}</div>
              ) : !exp.vendor ? (
                <span className="text-xs text-muted-foreground">–</span>
              ) : null}
              {meta.length > 0 && (
                <div className="tnum mt-0.5 text-[11px] text-muted-foreground">
                  {meta.join(" · ")}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: "amount",
        meta: { numeric: true },
        header: "Amount",
        cell: ({ row }) => (
          <div className="tnum text-right text-[13px] font-medium">
            {formatMoney(row.original.amountCents, { currency: row.original.currency })}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const exp = row.original;
          return (
            <div className="flex items-center justify-end gap-0.5">
              {exp.receiptFileUrls.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="View receipt"
                  onClick={() => setViewingReceipts(exp)}
                >
                  <Paperclip className="size-4" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Edit expense"
                onClick={() => openEdit(exp)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Delete expense"
                onClick={() => void handleDelete(exp)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- confirm/delete handlers are stable for this resource
    [resource.id]
  );

  const showOwnerShareCard =
    summary != null &&
    summary.revenueBilledCents === 0 &&
    summary.ownerCount > 1 &&
    summary.equalOwnerShareCents != null;

  const profitTone =
    summary == null
      ? "default"
      : summary.netProfitCents > 0
        ? "success"
        : summary.netProfitCents < 0
          ? "danger"
          : "default";

  return (
    <div className="space-y-4 pb-6" data-doc-shot="aircraft-expenses-tab">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
          Track fuel, hangar, insurance, and maintenance costs for this tail.
          <DocsHint topic="aircraft-expenses" />
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-input bg-muted/40 p-0.5"
            role="group"
            aria-label="Expense date range"
          >
            {RANGE_PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPreset(p.value)}
                className={cn(
                  "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
                  preset === p.value
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          <Button type="button" size="sm" onClick={openAdd}>
            <Plus className="size-4" />
            Add expense
          </Button>
        </div>
      </div>

      {/* 4 KPI cards */}
      <MetricRow>
        <MetricTile
          label="Total expenses"
          icon={DollarSign}
          value={summary ? formatMoney(summary.totalExpensesCents) : "–"}
          hint={
            summary
              ? `Fixed ${formatMoney(summary.fixedExpensesCents, { cents: false })} · Variable ${formatMoney(summary.variableExpensesCents, { cents: false })}`
              : undefined
          }
          loading={summaryQ.isLoading}
          error={summaryQ.isError}
        />

        <MetricTile
          label="Cost / flight hour"
          icon={Gauge}
          value={summary ? formatPerHourMoney(summary.costPerHourCents) : "–"}
          hint={
            summary
              ? summary.hoursFlown > 0
                ? `Fixed ${formatPerHourMoney(summary.fixedPerHourCents)} · Var ${formatPerHourMoney(summary.variablePerHourCents)}`
                : "No hours logged in range"
              : undefined
          }
          loading={summaryQ.isLoading}
          error={summaryQ.isError}
        />

        <MetricTile
          label="Hours flown"
          icon={PlaneTakeoff}
          value={summary ? `${summary.hoursFlown.toFixed(1)} h` : "–"}
          hint={
            summary
              ? summary.avgFuelPricePerGallonCents != null && summary.totalGallons > 0
                ? `Avg fuel ${formatMoney(summary.avgFuelPricePerGallonCents)}/gal (${summary.totalGallons.toFixed(1)} gal)`
                : `${summary.expenseCount} ${summary.expenseCount === 1 ? "expense" : "expenses"} logged`
              : undefined
          }
          loading={summaryQ.isLoading}
          error={summaryQ.isError}
        />

        {showOwnerShareCard ? (
          <MetricTile
            label="Equal owner share"
            icon={Users}
            value={formatMoney(summary.equalOwnerShareCents)}
            hint={`Per partner across ${summary.ownerCount} owners`}
            loading={summaryQ.isLoading}
            error={summaryQ.isError}
          />
        ) : (
          <MetricTile
            label="Net profit"
            icon={TrendingUp}
            value={summary ? formatMoney(summary.netProfitCents) : "–"}
            tone={profitTone}
            hint={
              summary
                ? `Revenue ${formatMoney(summary.revenueBilledCents, { cents: false })}${
                    summary.profitPerHourCents != null
                      ? ` · ${formatPerHourMoney(summary.profitPerHourCents)}`
                      : ""
                  }`
                : undefined
            }
            loading={summaryQ.isLoading}
            error={summaryQ.isError}
          />
        )}
      </MetricRow>

      {/* Category breakdown strip */}
      {summary && summary.byCategory.length > 0 && (
        <DetailCard
          title="Breakdown by category"
          description="Share of spend across expense categories in the selected window."
        >
          <ul className="space-y-2.5">
            {summary.byCategory.map((item) => {
              const pct =
                summary.totalExpensesCents > 0
                  ? Math.round((item.totalCents / summary.totalExpensesCents) * 100)
                  : 0;
              return (
                <li key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">
                        {expenseCategoryLabel(item.category)}
                      </span>
                      <Badge variant={item.costType === "fixed" ? "secondary" : "outline"}>
                        {item.costType === "fixed" ? "Fixed" : "Variable"}
                      </Badge>
                      <span className="tnum text-muted-foreground">
                        ({item.count})
                      </span>
                    </div>
                    <div className="tnum shrink-0 font-medium text-foreground">
                      {formatMoney(item.totalCents)}{" "}
                      <span className="font-normal text-muted-foreground">({pct}%)</span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all",
                        item.costType === "fixed" ? "bg-[var(--chart-2)]" : "bg-primary"
                      )}
                      style={{ width: `${Math.max(pct, 2)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </DetailCard>
      )}

      {/* Filter bar + Expenses table */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor or description..."
              className="h-9 pl-8 pr-8"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by category"
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AircraftExpenseCategory | "")}
          >
            <option value="">All categories</option>
            {EXPENSE_CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by cost type"
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
            value={costTypeFilter}
            onChange={(e) => setCostTypeFilter(e.target.value as AircraftExpenseCostType | "")}
          >
            <option value="">All types</option>
            <option value="variable">Variable</option>
            <option value="fixed">Fixed</option>
          </select>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setCategoryFilter("");
                setCostTypeFilter("");
              }}
            >
              Reset
            </Button>
          )}
        </div>

        {listQ.isLoading ? (
          <Card className="overflow-hidden">
            <TableSkeleton rows={6} cols={5} />
          </Card>
        ) : listQ.isError ? (
          <Card>
            <ErrorState error={listQ.error} onRetry={() => listQ.refetch()} />
          </Card>
        ) : total === 0 && !hasFilters ? (
          <Card>
            <EmptyState
              icon={DollarSign}
              title="No expenses recorded in this window"
              body="Log fuel, hangar rent, insurance, and annual inspections to track cost per flight hour and per-tail profitability."
              docs="aircraft-expenses"
              action={
                <Button type="button" size="sm" onClick={openAdd}>
                  <Plus className="size-4" />
                  Add expense
                </Button>
              }
            />
          </Card>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            paging={paging}
            total={total}
            loading={listQ.isFetching}
            emptyMessage="No expenses match those filters."
            docShot="aircraft-expenses-table"
            mobileCard={(exp) => (
              <Card className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium">
                        {expenseCategoryLabel(exp.category)}
                      </span>
                      <Badge variant={exp.costType === "fixed" ? "secondary" : "outline"}>
                        {exp.costType === "fixed" ? "Fixed" : "Variable"}
                      </Badge>
                    </div>
                    <div className="tnum mt-0.5 text-xs text-muted-foreground">
                      {formatExpenseDate(exp.incurredAt)}
                      {exp.vendor ? ` · ${exp.vendor}` : ""}
                    </div>
                  </div>
                  <div className="tnum text-sm font-semibold">
                    {formatMoney(exp.amountCents, { currency: exp.currency })}
                  </div>
                </div>
                {exp.description && (
                  <p className="mt-1.5 text-xs text-muted-foreground">{exp.description}</p>
                )}
                <div className="mt-2 flex items-center justify-end gap-1 border-t pt-2">
                  {exp.receiptFileUrls.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewingReceipts(exp)}
                    >
                      <Paperclip className="size-3.5" />
                      Receipt
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => openEdit(exp)}
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDelete(exp)}
                  >
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                </div>
              </Card>
            )}
          />
        )}
      </div>

      <ExpenseFormSheet
        resource={resource}
        expense={editing}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />

      <Dialog
        open={viewingReceipts != null}
        onOpenChange={(o) => !o && setViewingReceipts(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Expense receipts</DialogTitle>
            <DialogDescription>
              {viewingReceipts
                ? `${expenseCategoryLabel(viewingReceipts.category)} on ${formatExpenseDate(viewingReceipts.incurredAt)} (${formatMoney(viewingReceipts.amountCents, { currency: viewingReceipts.currency })})`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-3 overflow-y-auto">
            {viewingReceipts?.receiptFileUrls.map((url) => (
              <AttachmentPreview key={url} url={url} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
