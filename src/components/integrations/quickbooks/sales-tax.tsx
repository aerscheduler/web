import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  useCreateQuickBooksSalesTaxItem,
  useQuickBooksOverview,
  useQuickBooksSalesTaxItems,
  useUpdateQuickBooksSettings,
  type QuickBooksSettings,
} from "@/features/queries";

function errMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

/**
 * Where collected sales tax goes in QuickBooks. Tax is money owed to the state, so it
 * posts on its own line to an item that books to a liability account, never to income.
 * Not a setup step: a school that never charges tax never needs it. Until one is chosen,
 * taxed invoices wait under Needs attention, and choosing one sends them on their way.
 */
export function QuickBooksSalesTaxCard({ row }: { row: QuickBooksSettings }) {
  const items = useQuickBooksSalesTaxItems();
  const overview = useQuickBooksOverview();
  const update = useUpdateQuickBooksSettings();
  const create = useCreateQuickBooksSalesTaxItem();
  const options = items.data ?? [];
  const waiting = (overview.data?.blocked ?? []).filter((b) => b.reason === "has_tax").length;
  const busy = update.isPending || create.isPending;

  async function choose(itemId: string) {
    try {
      await update.mutateAsync({ salesTaxItemId: itemId });
      toast.success(waiting > 0 ? "Saved. Taxed invoices are posting now." : "Saved");
    } catch (err) {
      toast.error(errMessage(err, "Could not save"));
    }
  }

  async function createItem() {
    try {
      await create.mutateAsync();
      toast.success(waiting > 0 ? "Created in QuickBooks. Taxed invoices are posting now." : "Created in QuickBooks");
    } catch (err) {
      toast.error(errMessage(err, "Could not create it in QuickBooks"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sales tax</CardTitle>
        <CardDescription>
          Sales tax you collect is owed to the state, so it posts as its own line to an item that books to a liability
          account. Your income in QuickBooks stays the amount before tax.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {waiting > 0 && !row.salesTaxItemId ? (
          <p className="text-sm">
            {waiting === 1
              ? "1 paid invoice is waiting for this. It posts as soon as you choose where sales tax goes."
              : `${waiting} paid invoices are waiting for this. They post as soon as you choose where sales tax goes.`}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="qbo-sales-tax-item">Sales tax item</Label>
          <Select value={row.salesTaxItemId ?? undefined} onValueChange={(v) => void choose(v)} disabled={busy || items.isLoading}>
            <SelectTrigger id="qbo-sales-tax-item" className="w-full">
              <SelectValue
                placeholder={
                  items.isLoading
                    ? "Loading items from QuickBooks…"
                    : options.length === 0
                      ? "No item in QuickBooks books to a liability account yet"
                      : "Choose an item"
                }
              >
                {row.salesTaxItemName ?? undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {options.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                  {item.incomeAccountName ? ` · ${item.incomeAccountName}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Only items whose account is an Other Current Liability are listed, so tax is never counted as income.
          </p>
          {items.error ? (
            <p className="text-sm text-destructive">{errMessage(items.error, "Could not load items")}</p>
          ) : null}
        </div>

        {!row.salesTaxItemId ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => void createItem()} disabled={busy}>
              {create.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Create it in QuickBooks for me
            </Button>
            <span className="text-xs text-muted-foreground">
              Adds a "Sales Tax Collected" liability account and a "Sales tax collected" item, or reuses them if they
              are already there.
            </span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
