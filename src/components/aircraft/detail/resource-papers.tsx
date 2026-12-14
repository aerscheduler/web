import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ExternalLink,
  Eye,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  Resource,
  ResourceFile,
  ResourceFileCategory,
  ResourceFileExpiryStatus,
} from "@/types/api";
import {
  useCreateResourceFiles,
  useDeleteResourceFile,
  useResourceFiles,
  useUpdateResourceFile,
} from "@/features/queries";
import { asFacetStrings } from "@/lib/list-query-state";
import { useClientPage, usePaging } from "@/lib/paging";
import { formatDate } from "@/lib/utils";
import { useConfirm } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { DocsHint } from "@/components/docs-hint";
import {
  ListSearchBar,
  type FacetDef,
  type ListFilterValues,
} from "@/components/list-filters";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

export const PAPER_CATEGORY_LABEL: Record<ResourceFileCategory, string> = {
  airworthiness_certificate: "Airworthiness certificate",
  registration: "Registration certificate",
  poh: "POH",
  operating_limitations: "Operating limitations",
  weight_and_balance: "Weight and balance",
  insurance: "Insurance",
  form_337: "Form 337",
  logbook_scan: "Logbook",
  other: "Other",
};

function looksLikeMachineLabel(raw: string): boolean {
  let stem = raw.trim().replace(/\.[^.]+$/, "");
  if (!stem || stem.toLowerCase() === "file") return true;
  stem = stem.replace(/^(scaled[_\s-]+)+/i, "");
  if (!stem || stem.toLowerCase() === "file") return true;
  if (/^image[_\s-]?picker/i.test(stem)) return true;
  if (/^(IMG|DSC|PXL|MOV|VID|Screenshot)[-_\s]/i.test(stem)) return true;
  const compact = stem.replace(/[-_\s]/g, "");
  if (/^[0-9a-f]{32,}$/i.test(compact)) return true;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(stem);
}

function paperDisplayLabel(file: ResourceFile): string {
  const text = file.label?.trim() ?? "";
  if (text && !looksLikeMachineLabel(text)) return text;
  return PAPER_CATEGORY_LABEL[file.category];
}

/**
 * The two papers every US aircraft has to carry (14 CFR 91.203): an airworthiness certificate and
 * a registration certificate. The card tells staff which the organization has no copy of (Murray
 * spec 5). Operating limitations are not in it: on most aircraft they are in the POH.
 */
const REQUIRED_PAPERS: ResourceFileCategory[] = ["airworthiness_certificate", "registration"];

/** "No airworthiness certificate or registration on file.", or null when both are there. */
export function missingPapersSentence(files: Pick<ResourceFile, "category">[]): string | null {
  const have = new Set(files.map((f) => f.category));
  const missing = REQUIRED_PAPERS.filter((c) => !have.has(c));
  if (missing.length === 2) return "No airworthiness certificate or registration on file.";
  if (missing.length === 1) {
    return missing[0] === "airworthiness_certificate"
      ? "No airworthiness certificate on file."
      : "No registration certificate on file.";
  }
  return null;
}

const CATEGORY_ORDER: ResourceFileCategory[] = [
  "airworthiness_certificate",
  "registration",
  "poh",
  "operating_limitations",
  "weight_and_balance",
  "insurance",
  "form_337",
  "logbook_scan",
  "other",
];

export interface PaperExpiryPresentation {
  status: ResourceFileExpiryStatus;
  badgeVariant: "danger" | "warning" | null;
  label: string;
  dateText: string;
}

/**
 * Formats an ISO date string as a local calendar date (avoiding UTC-midnight
 * off-by-one shifts in western time zones).
 */
export function formatPaperExpiryDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const day = iso.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return formatDate(day, "MMM d, yyyy", "");
  }
  return formatDate(iso, "MMM d, yyyy", "");
}

/**
 * Derives the display badge/label for a paper's expiration date and status.
 */
export function paperExpiryPresentation(
  file: Pick<ResourceFile, "expiresAt" | "expiryStatus">
): PaperExpiryPresentation | null {
  if (!file.expiresAt) return null;
  const dateText = formatPaperExpiryDate(file.expiresAt);
  const status = file.expiryStatus ?? "current";
  if (status === "expired") {
    return {
      status,
      badgeVariant: "danger",
      label: dateText ? `Expired ${dateText}` : "Expired",
      dateText,
    };
  }
  if (status === "expiring_soon") {
    return {
      status,
      badgeVariant: "warning",
      label: dateText ? `Expiring soon (${dateText})` : "Expiring soon",
      dateText,
    };
  }
  return {
    status: "current",
    badgeVariant: null,
    label: dateText ? `Expires ${dateText}` : "Current",
    dateText,
  };
}

function PaperExpiryCell({ file }: { file: ResourceFile }) {
  const expiry = paperExpiryPresentation(file);
  if (!expiry) return <span className="text-xs text-muted-foreground">–</span>;
  if (expiry.badgeVariant) {
    return (
      <Badge variant={expiry.badgeVariant} className="tnum">
        {expiry.label}
      </Badge>
    );
  }
  return <span className="tnum whitespace-nowrap text-xs text-muted-foreground">{expiry.label}</span>;
}

function EditPaperSheet({
  file,
  resourceId,
  open,
  onOpenChange,
}: {
  file: ResourceFile | null;
  resourceId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const patch = useUpdateResourceFile();
  const [label, setLabel] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open || !file) return;
    setLabel(file.label ?? "");
    setExpiresOn(file.expiresAt ? file.expiresAt.slice(0, 10) : "");
    setNotes(file.notes ?? "");
  }, [open, file]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    try {
      await patch.mutateAsync({
        resourceId,
        fileId: file.id,
        label: label.trim(),
        expiresAt: expiresOn.trim() || null,
        notes: notes.trim() || null,
      });
      toast.success("Paper updated.");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update that paper.");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-md">
        {file && (
          <form onSubmit={(e) => void save(e)} className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle>Edit paper</SheetTitle>
              <SheetDescription>
                Update the label, expiration date, or notes for this{" "}
                {PAPER_CATEGORY_LABEL[file.category].toLowerCase()}.
              </SheetDescription>
            </SheetHeader>
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor={`edit-paper-label-${file.id}`}>Label</Label>
                <Input
                  id={`edit-paper-label-${file.id}`}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={120}
                  placeholder={PAPER_CATEGORY_LABEL[file.category]}
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Label htmlFor={`edit-paper-expires-${file.id}`}>Expires on (optional)</Label>
                    <DocsHint topic="paper-expiry" />
                  </span>
                  {expiresOn && (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                      onClick={() => setExpiresOn("")}
                    >
                      Clear date
                    </button>
                  )}
                </div>
                <Input
                  id={`edit-paper-expires-${file.id}`}
                  type="date"
                  value={expiresOn}
                  onChange={(e) => setExpiresOn(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`edit-paper-notes-${file.id}`}>Notes (optional)</Label>
                <Input
                  id={`edit-paper-notes-${file.id}`}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={300}
                  placeholder="Policy number, FAA registration renewal, or filing note"
                />
              </div>
            </div>
            <SheetFooter className="flex-row justify-end gap-2 border-t">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={patch.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={patch.isPending}>
                {patch.isPending ? "Saving..." : "Save"}
              </Button>
            </SheetFooter>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}

function AddPapersSheet({
  resourceId,
  existing,
  open,
  onOpenChange,
  isShop = false,
}: {
  resourceId: number;
  existing: ResourceFile[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isShop?: boolean;
}) {
  const create = useCreateResourceFiles();
  const [category, setCategory] = useState<ResourceFileCategory>(
    () => REQUIRED_PAPERS.find((c) => !existing.some((f) => f.category === c)) ?? "poh"
  );
  const [visibility, setVisibility] = useState<"bookers" | "staff">(() =>
    category === "poh" || category === "weight_and_balance" ? "bookers" : "staff"
  );
  const [ownerVisible, setOwnerVisible] = useState(false);
  const [label, setLabel] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileBusy, setFileBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const defaultCat =
      REQUIRED_PAPERS.find((c) => !existing.some((f) => f.category === c)) ?? "poh";
    setCategory(defaultCat);
    setVisibility(
      defaultCat === "poh" || defaultCat === "weight_and_balance" ? "bookers" : "staff"
    );
    setOwnerVisible(false);
    setLabel("");
    setExpiresOn("");
    setNotes("");
    setFiles([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset defaults when opening sheet
  }, [open]);

  const remaining = Math.max(0, 5 - existing.filter((f) => f.category === category).length);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (files.length === 0) {
      toast.error("Attach a photo or PDF.");
      return;
    }
    if (remaining === 0) {
      toast.error("This category already has 5 files. Remove one to add another.");
      return;
    }
    if (files.length > remaining) {
      toast.error(`You can attach up to ${remaining} files.`);
      return;
    }
    try {
      const result = await create.mutateAsync({
        resourceId,
        category,
        visibility: isShop ? "staff" : visibility,
        ...(isShop ? { ownerVisible } : {}),
        label: label.trim() || undefined,
        expiresAt: expiresOn.trim() || undefined,
        notes: notes.trim() || undefined,
        files,
      });
      if (result.uploadError) {
        toast.error(`Saved, but ${result.uploadError} Remove it and try again.`);
      } else {
        toast.success("Paper added.");
      }
      setFiles([]);
      setLabel("");
      setExpiresOn("");
      setNotes("");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add that paper.");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg" data-doc-shot="aircraft-papers-add">
        <form onSubmit={(e) => void submit(e)} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Add paper</SheetTitle>
            <SheetDescription>
              Upload the airworthiness certificate, registration, POH, weight and balance, or
              insurance paperwork for this aircraft.
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="paper-category">Category</Label>
                <select
                  id="paper-category"
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={category}
                  onChange={(e) => {
                    const next = e.target.value as ResourceFileCategory;
                    setCategory(next);
                    if (next === "poh" || next === "weight_and_balance") setVisibility("bookers");
                    else setVisibility("staff");
                    const nextRemaining = Math.max(
                      0,
                      5 - existing.filter((f) => f.category === next).length
                    );
                    setFiles((prev) => prev.slice(0, nextRemaining));
                  }}
                >
                  {CATEGORY_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {PAPER_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="paper-visibility">Who can open it</Label>
                {isShop ? (
                  <select
                    id="paper-visibility"
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    value={ownerVisible ? "owner" : "shop"}
                    onChange={(e) => setOwnerVisible(e.target.value === "owner")}
                  >
                    <option value="shop">Keep to the shop</option>
                    <option value="owner">Show to the owner</option>
                  </select>
                ) : (
                  <select
                    id="paper-visibility"
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as "bookers" | "staff")}
                  >
                    <option value="bookers">Bookers</option>
                    <option value="staff">Staff only</option>
                  </select>
                )}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="paper-label">Label (optional)</Label>
                <Input
                  id="paper-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={120}
                  placeholder="Current W&B"
                />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <Label htmlFor="paper-expires">Expires on (optional)</Label>
                  <DocsHint topic="paper-expiry" />
                </span>
                <Input
                  id="paper-expires"
                  type="date"
                  value={expiresOn}
                  onChange={(e) => setExpiresOn(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="paper-notes">Notes (optional)</Label>
              <Input
                id="paper-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={300}
                placeholder="Policy number, FAA registration renewal, or filing note"
              />
            </div>
            <SquawkFileInput
              files={files}
              onChange={setFiles}
              hint={false}
              max={remaining}
              onBusyChange={setFileBusy}
              helpText={
                remaining === 0
                  ? "This category already has 5 files. Remove one to add another."
                  : `Up to ${remaining} more photo${remaining === 1 ? "" : "s"} (jpg or png) or PDFs in this category. iPhone Camera and Photos work. You can replace a stale file later.`
              }
            />
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t">
            <Button
              type="button"
              variant="ghost"
              disabled={create.isPending || fileBusy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || fileBusy}>
              {create.isPending ? "Saving..." : "Save"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function PaperPreviewDialog({
  file,
  open,
  onOpenChange,
}: {
  file: ResourceFile | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const title = file ? paperDisplayLabel(file) : "Paper";
  const href = file?.fileUrls[0];
  const expiry = file ? paperExpiryPresentation(file) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {PAPER_CATEGORY_LABEL[file.category]}
                {expiry ? ` · ${expiry.label}` : ""}
              </DialogDescription>
            </DialogHeader>
            {file.notes?.trim() ? (
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">{file.notes}</p>
            ) : null}
            <div className="max-h-[65vh] space-y-3 overflow-y-auto">
              {href ? (
                <AttachmentPreview url={href} name={title} />
              ) : (
                <p className="py-4 text-sm text-muted-foreground">No file attached to this entry.</p>
              )}
            </div>
            {href && (
              <div className="flex justify-end">
                <Button asChild variant="outline" size="sm">
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" />
                    Open in new tab
                  </a>
                </Button>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Papers locker on the aircraft page, rendered as a standard DataTable with ListSearchBar.
 */
export function ResourcePapers({
  resource,
  canManage,
}: {
  resource: Resource;
  canManage: boolean;
}) {
  const q = useResourceFiles(resource.id);
  const confirm = useConfirm();
  const del = useDeleteResourceFile();
  const patch = useUpdateResourceFile();

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ResourceFile | null>(null);
  const [previewing, setPreviewing] = useState<ResourceFile | null>(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ListFilterValues>({});

  const files = useMemo(() => q.data ?? [], [q.data]);
  const isShop = resource.use === "shop";
  const missing = missingPapersSentence(files);

  const selectedCategories = useMemo(() => asFacetStrings(filters.category), [filters.category]);
  const selectedAccess = useMemo(() => asFacetStrings(filters.access), [filters.access]);

  const facetDefs = useMemo<FacetDef[]>(
    () => [
      {
        kind: "select",
        key: "category",
        label: "Category",
        allLabel: "All categories",
        multiple: true,
        options: CATEGORY_ORDER.map((c) => ({ value: c, label: PAPER_CATEGORY_LABEL[c] })),
      },
      {
        kind: "select",
        key: "access",
        label: "Access",
        allLabel: "Any access",
        multiple: true,
        options: isShop
          ? [
              { value: "owner", label: "Owner can see" },
              { value: "shop", label: "Shop only" },
            ]
          : [
              { value: "bookers", label: "Bookers" },
              { value: "staff", label: "Staff" },
            ],
      },
    ],
    [isShop]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const orderIdx = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));
    return files
      .filter((f) => {
        if (selectedCategories.length > 0 && !selectedCategories.includes(f.category)) {
          return false;
        }
        if (selectedAccess.length > 0) {
          const accessVal = isShop
            ? f.ownerVisible
              ? "owner"
              : "shop"
            : f.visibility === "bookers"
              ? "bookers"
              : "staff";
          if (!selectedAccess.includes(accessVal)) return false;
        }
        if (query) {
          const hay = [
            paperDisplayLabel(f),
            PAPER_CATEGORY_LABEL[f.category],
            f.notes ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (orderIdx.get(a.category) ?? 99) - (orderIdx.get(b.category) ?? 99) ||
          paperDisplayLabel(a).localeCompare(paperDisplayLabel(b))
      );
  }, [files, selectedCategories, selectedAccess, search, isShop]);

  const hasFilters = !!search.trim() || selectedCategories.length > 0 || selectedAccess.length > 0;
  const paging = usePaging({ resetKey: { search, selectedCategories, selectedAccess } });
  const paged = useClientPage(filtered, paging);

  async function toggleAccess(file: ResourceFile) {
    if (isShop) {
      const next = !file.ownerVisible;
      if (next) {
        const ok = await confirm({
          title: "Show this to the owner?",
          description:
            "The aircraft's owners will be able to open it from their aircraft's page when they sign in.",
          confirmLabel: "Show to the owner",
        });
        if (!ok) return;
      }
      try {
        await patch.mutateAsync({ resourceId: resource.id, fileId: file.id, ownerVisible: next });
        toast.success(next ? "The owner can see it" : "Kept to the shop");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not update that file.");
      }
      return;
    }

    const next = file.visibility === "bookers" ? "staff" : "bookers";
    if (next === "bookers") {
      const ok = await confirm({
        title: "Show this to bookers?",
        description: "Anyone who can book this aircraft will be able to open the file.",
        confirmLabel: "Make bookers",
      });
      if (!ok) return;
    }
    try {
      await patch.mutateAsync({ resourceId: resource.id, fileId: file.id, visibility: next });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update that file.");
    }
  }

  async function removeFile(file: ResourceFile) {
    const ok = await confirm({
      title: "Remove this paper?",
      description:
        "Pilots will not see it on this aircraft afterwards. You can upload a replacement.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    try {
      await del.mutateAsync({ resourceId: resource.id, fileId: file.id });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove that file.");
    }
  }

  const columns = useMemo<ColumnDef<ResourceFile, unknown>[]>(() => {
    const base: ColumnDef<ResourceFile, unknown>[] = [
      {
        id: "document",
        header: "Document",
        cell: ({ row }) => {
          const f = row.original;
          const title = paperDisplayLabel(f);
          return (
            <div className="min-w-0 max-w-[24rem]">
              <div className="flex items-center gap-1.5">
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate text-[13px] font-medium text-foreground">{title}</span>
              </div>
              {f.notes?.trim() ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{f.notes}</p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "category",
        header: "Category",
        cell: ({ row }) => (
          <Badge variant="outline" className="font-normal">
            {PAPER_CATEGORY_LABEL[row.original.category]}
          </Badge>
        ),
      },
      {
        id: "access",
        header: "Access",
        cell: ({ row }) => {
          const f = row.original;
          return (
            <Badge variant="outline" className="font-normal">
              {isShop
                ? f.ownerVisible
                  ? "Owner can see"
                  : "Shop only"
                : f.visibility === "bookers"
                  ? "Bookers"
                  : "Staff"}
            </Badge>
          );
        },
      },
      {
        id: "expires",
        header: "Expires",
        cell: ({ row }) => <PaperExpiryCell file={row.original} />,
      },
    ];

    if (canManage) {
      base.push({
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const f = row.original;
          return (
            <div
              className="flex justify-end"
              onClick={(e) => e.stopPropagation()}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Actions for ${paperDisplayLabel(f)}`}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {f.fileUrls[0] && (
                    <DropdownMenuItem onSelect={() => setPreviewing(f)}>
                      <Eye className="size-4" /> Open file
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => void toggleAccess(f)}>
                    {isShop
                      ? f.ownerVisible
                        ? "Keep to shop"
                        : "Show to owner"
                      : f.visibility === "bookers"
                        ? "Make staff"
                        : "Make bookers"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setEditing(f)}>
                    <Pencil className="size-4" /> Edit details
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => void removeFile(f)}
                  >
                    <Trash2 className="size-4" /> Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      });
    }

    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers are scoped to resource.id/isShop
  }, [canManage, isShop, resource.id]);

  return (
    <div className="space-y-3 pb-6" data-doc-shot="aircraft-papers">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {isShop
            ? "The owner's papers for this aircraft. Show one to the owner and they can open it when they sign in."
            : "Airworthiness certificate, registration, POH, weight and balance, and insurance for this aircraft."}
          <DocsHint topic="aircraft-papers" />
        </p>
      </div>

      {canManage && q.isSuccess && missing ? (
        <p
          data-testid="papers-missing"
          className="rounded-lg border border-[color-mix(in_oklch,var(--warning)_35%,transparent)] bg-[color-mix(in_oklch,var(--warning)_10%,transparent)] px-3 py-2 text-[13px] text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]"
        >
          {missing} Every aircraft has to carry both.
        </p>
      ) : null}

      <ListSearchBar
        value={search}
        onChange={setSearch}
        placeholder="Search papers..."
        aria-label="Search aircraft papers"
        facets={facetDefs}
        filterValues={filters}
        onFilterChange={setFilters}
        trailing={
          canManage ? (
            <Button
              type="button"
              size="sm"
              className="ml-auto"
              onClick={() => setAdding(true)}
            >
              <Plus className="size-4" /> Add paper
            </Button>
          ) : undefined
        }
      />

      {q.isLoading ? (
        <Card className="overflow-hidden">
          <TableSkeleton rows={5} cols={canManage ? 5 : 4} />
        </Card>
      ) : q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : files.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileText}
            title="No papers uploaded yet"
            body={
              canManage
                ? "Add the airworthiness certificate, registration, POH, and current weight and balance."
                : "The organization has not added papers for this aircraft yet."
            }
            docs="aircraft-papers"
            action={
              canManage ? (
                <Button type="button" size="sm" onClick={() => setAdding(true)}>
                  <Plus className="size-4" /> Add paper
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <DataTable
          columns={columns}
          data={paged.rows}
          paging={paging}
          total={paged.total}
          emptyMessage={
            hasFilters ? "No papers match those filters." : "No papers on file."
          }
          onRowClick={(f) => setPreviewing(f)}
          mobileCard={(f) => (
            <Card className="cursor-pointer p-3" onClick={() => setPreviewing(f)}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{paperDisplayLabel(f)}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="font-normal">
                      {PAPER_CATEGORY_LABEL[f.category]}
                    </Badge>
                    <Badge variant="outline" className="font-normal">
                      {isShop
                        ? f.ownerVisible
                          ? "Owner can see"
                          : "Shop only"
                        : f.visibility === "bookers"
                          ? "Bookers"
                          : "Staff"}
                    </Badge>
                    <PaperExpiryCell file={f} />
                  </div>
                  {f.notes?.trim() ? (
                    <p className="mt-1 text-xs text-muted-foreground">{f.notes}</p>
                  ) : null}
                </div>
                {canManage && (
                  <div onClick={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Actions for ${paperDisplayLabel(f)}`}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {f.fileUrls[0] && (
                          <DropdownMenuItem onSelect={() => setPreviewing(f)}>
                            <Eye className="size-4" /> Open file
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={() => void toggleAccess(f)}>
                          {isShop
                            ? f.ownerVisible
                              ? "Keep to shop"
                              : "Show to owner"
                            : f.visibility === "bookers"
                              ? "Make staff"
                              : "Make bookers"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setEditing(f)}>
                          <Pencil className="size-4" /> Edit details
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => void removeFile(f)}
                        >
                          <Trash2 className="size-4" /> Remove
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </div>
            </Card>
          )}
        />
      )}

      {canManage && (
        <>
          <AddPapersSheet
            resourceId={resource.id}
            existing={files}
            open={adding}
            onOpenChange={setAdding}
            isShop={isShop}
          />
          <EditPaperSheet
            file={editing}
            resourceId={resource.id}
            open={editing != null}
            onOpenChange={(o) => !o && setEditing(null)}
          />
        </>
      )}

      <PaperPreviewDialog
        file={previewing}
        open={previewing != null}
        onOpenChange={(o) => !o && setPreviewing(null)}
      />
    </div>
  );
}

/**
 * Non-blocking Papers control on the book form once an aircraft is chosen.
 */
export function ResourcePapersButton({ resourceId }: { resourceId: number | null }) {
  const q = useResourceFiles(resourceId);
  const [open, setOpen] = useState(false);
  const files = (q.data ?? []).filter((f) => f.visibility === "bookers");

  if (!resourceId) return null;
  if (q.isError && files.length === 0) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}>
        Papers unavailable. Retry
      </Button>
    );
  }
  if (files.length === 0) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          void q.refetch();
        }}
      >
        <FileText className="size-4" />
        Papers ({files.length})
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Aircraft papers</SheetTitle>
            <SheetDescription>
              POH and weight and balance for this tail. They do not block the booking.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-3 overflow-y-auto px-4 pb-4">
            {files.map((file) => {
              const title = paperDisplayLabel(file);
              const href = file.fileUrls[0];
              return (
                <div key={file.id} className="space-y-1.5 border-b border-border pb-3 last:border-0">
                  {href ? <AttachmentPreview url={href} name={title} showCaption={false} /> : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">{title}</span>
                    <PaperExpiryCell file={file} />
                  </div>
                  {file.notes?.trim() ? (
                    <p className="text-xs text-muted-foreground">{file.notes}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
