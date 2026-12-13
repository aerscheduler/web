import { useEffect, useMemo, useState } from "react";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type {
  Resource,
  ResourceFile,
  ResourceFileCategory,
  ResourceFileExpiryStatus,
} from "@/types/api";
import { formatDate } from "@/lib/utils";
import {
  useCreateResourceFiles,
  useDeleteResourceFile,
  useResourceFiles,
  useUpdateResourceFile,
} from "@/features/queries";
import { useConfirm } from "@/components/confirm-dialog";
import { DetailCard, CardEmpty, CardSkeleton } from "@/components/detail/detail-page";
import { DocsHint } from "@/components/docs-hint";
import { AttachmentPreview } from "@/components/maintenance/squawk-attachments";
import { SquawkFileInput } from "@/components/maintenance/squawk-file-input";
import { ErrorState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  if (missing.length === 1) return missing[0] === "airworthiness_certificate" ? "No airworthiness certificate on file." : "No registration certificate on file.";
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

function EditPaperSheet({
  file,
  resourceId,
  open,
  onOpenChange,
}: {
  file: ResourceFile;
  resourceId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const patch = useUpdateResourceFile();
  const [label, setLabel] = useState(file.label ?? "");
  const [expiresOn, setExpiresOn] = useState(file.expiresAt ? file.expiresAt.slice(0, 10) : "");
  const [notes, setNotes] = useState(file.notes ?? "");

  useEffect(() => {
    if (!open) return;
    setLabel(file.label ?? "");
    setExpiresOn(file.expiresAt ? file.expiresAt.slice(0, 10) : "");
    setNotes(file.notes ?? "");
  }, [open, file.id, file.label, file.expiresAt, file.notes]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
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
        <form onSubmit={(e) => void save(e)} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Edit paper</SheetTitle>
            <SheetDescription>
              Update the label, expiration date, or notes for this {PAPER_CATEGORY_LABEL[file.category].toLowerCase()}.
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
      </SheetContent>
    </Sheet>
  );
}

function PaperRow({
  file,
  canManage,
  resourceId,
  isShop = false,
}: {
  file: ResourceFile;
  canManage: boolean;
  resourceId: number;
  /** A customer's aircraft: nobody books it, so the choice is whether its owners see the paper. */
  isShop?: boolean;
}) {
  const confirm = useConfirm();
  const del = useDeleteResourceFile();
  const patch = useUpdateResourceFile();
  const [editing, setEditing] = useState(false);
  const href = file.fileUrls[0];
  const title = paperDisplayLabel(file);
  const category = PAPER_CATEGORY_LABEL[file.category];
  const expiry = paperExpiryPresentation(file);

  return (
    <li className="border-b border-border py-3 last:border-0">
      {href ? (
        <AttachmentPreview url={href} name={title} showCaption={false} />
      ) : null}
      <div className={`${href ? "mt-2 " : ""}flex items-start gap-3`}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {title !== category ? <span>{category}</span> : null}
            {isShop ? (
              <Badge variant="outline" className="font-normal">
                {file.ownerVisible ? "Owner can see" : "Shop only"}
              </Badge>
            ) : (
              <Badge variant="outline" className="font-normal">
                {file.visibility === "bookers" ? "Bookers" : "Staff"}
              </Badge>
            )}
            {expiry &&
              (expiry.badgeVariant ? (
                <Badge variant={expiry.badgeVariant} className="tnum">
                  {expiry.label}
                </Badge>
              ) : (
                <span className="tnum text-xs text-muted-foreground">{expiry.label}</span>
              ))}
          </div>
          {file.notes?.trim() ? (
            <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{file.notes}</p>
          ) : null}
        </div>
      {canManage && (
        <div className="flex shrink-0 items-center gap-1">
          {isShop ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={async () => {
                const next = !file.ownerVisible;
                if (next) {
                  const ok = await confirm({
                    title: "Show this to the owner?",
                    description: "The aircraft's owners will be able to open it from their aircraft's page when they sign in.",
                    confirmLabel: "Show to the owner",
                  });
                  if (!ok) return;
                }
                try {
                  await patch.mutateAsync({ resourceId, fileId: file.id, ownerVisible: next });
                  toast.success(next ? "The owner can see it" : "Kept to the shop");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Could not update that file.");
                }
              }}
            >
              {file.ownerVisible ? "Keep to the shop" : "Show to the owner"}
            </Button>
          ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={async () => {
              const next = file.visibility === "bookers" ? "staff" : "bookers";
              if (next === "bookers") {
                const ok = await confirm({
                  title: "Show this to bookers?",
                  description:
                    "Anyone who can book this aircraft will be able to open the file.",
                  confirmLabel: "Make bookers",
                });
                if (!ok) return;
              }
              try {
                await patch.mutateAsync({
                  resourceId,
                  fileId: file.id,
                  visibility: next,
                });
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Could not update that file.");
              }
            }}
          >
            {file.visibility === "bookers" ? "Make staff" : "Make bookers"}
          </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Edit paper"
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove paper"
            onClick={async () => {
              const ok = await confirm({
                title: "Remove this paper?",
                description: "Pilots will not see it on this aircraft afterwards. You can upload a replacement.",
                confirmLabel: "Remove",
                destructive: true,
              });
              if (!ok) return;
              try {
                await del.mutateAsync({ resourceId, fileId: file.id });
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Could not remove that file.");
              }
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      )}
      </div>
      {canManage && (
        <EditPaperSheet
          file={file}
          resourceId={resourceId}
          open={editing}
          onOpenChange={setEditing}
        />
      )}
    </li>
  );
}

function AddPapersForm({
  resourceId,
  existing,
  onDone,
  isShop = false,
}: {
  resourceId: number;
  existing: ResourceFile[];
  onDone: () => void;
  isShop?: boolean;
}) {
  const create = useCreateResourceFiles();
  //Opens on the first required paper there is no copy of, else the POH.
  const [category, setCategory] = useState<ResourceFileCategory>(
    () => REQUIRED_PAPERS.find((c) => !existing.some((f) => f.category === c)) ?? "poh"
  );
  const [visibility, setVisibility] = useState<"bookers" | "staff">(() =>
    category === "poh" || category === "weight_and_balance" ? "bookers" : "staff"
  );
  //A customer's aircraft: whether its owners see it. Nobody books it, so bookers means nothing.
  const [ownerVisible, setOwnerVisible] = useState(false);
  const [label, setLabel] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileBusy, setFileBusy] = useState(false);
  const remaining = Math.max(0, 5 - existing.filter((f) => f.category === category).length);

  async function submit() {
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
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add that paper.");
    }
  }

  return (
    <div className="mb-4 space-y-3 rounded-lg border border-border p-3" data-doc-shot="aircraft-papers-add">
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
              const nextRemaining = Math.max(0, 5 - existing.filter((f) => f.category === next).length);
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
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void submit()} disabled={create.isPending || fileBusy}>
          Save
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={fileBusy}
          onClick={() => {
            setFiles([]);
            onDone();
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * Papers locker on the aircraft page.
 */
export function ResourcePapers({
  resource,
  canManage,
}: {
  resource: Resource;
  canManage: boolean;
}) {
  const q = useResourceFiles(resource.id);
  const files = q.data ?? [];
  const [adding, setAdding] = useState(false);
  const isShop = resource.use === "shop";
  const missing = missingPapersSentence(files);

  const grouped = useMemo(() => {
    const map = new Map<ResourceFileCategory, ResourceFile[]>();
    for (const cat of CATEGORY_ORDER) map.set(cat, []);
    for (const file of files) {
      const list = map.get(file.category) ?? [];
      list.push(file);
      map.set(file.category, list);
    }
    return CATEGORY_ORDER.filter((c) => (map.get(c)?.length ?? 0) > 0).map((c) => ({
      category: c,
      files: map.get(c)!,
    }));
  }, [files]);

  return (
    <DetailCard
      title={
        <span className="inline-flex items-center gap-1.5">
          Papers
          <DocsHint topic="aircraft-papers" />
        </span>
      }
      description={
        isShop
          ? "The owner's papers for this aircraft. Show one to the owner and they can open it when they sign in."
          : "The airworthiness certificate, registration, POH and weight and balance for this aircraft. Staff can replace a stale file."
      }
      action={
        canManage && !adding ? (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Add
          </Button>
        ) : undefined
      }
      docShot="aircraft-papers"
    >
      {canManage && adding ? (
        <AddPapersForm resourceId={resource.id} existing={files} onDone={() => setAdding(false)} isShop={isShop} />
      ) : null}
      {canManage && q.isSuccess && missing ? (
        <p
          data-testid="papers-missing"
          className="mb-3 rounded-lg border border-[color-mix(in_oklch,var(--warning)_35%,transparent)] bg-[color-mix(in_oklch,var(--warning)_10%,transparent)] px-3 py-2 text-[13px] text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]"
        >
          {missing} Every aircraft has to carry both.
        </p>
      ) : null}
      {q.isLoading ? (
        <CardSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : files.length === 0 && !adding ? (
        <CardEmpty>
          {canManage
            ? "Add the airworthiness certificate, the registration, the POH and the current weight and balance."
            : "The organization has not added papers for this aircraft yet."}
        </CardEmpty>
      ) : (
        <ul className="divide-y-0">
          {grouped.map((group) => (
            <li key={group.category} className="mb-4 last:mb-0">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {PAPER_CATEGORY_LABEL[group.category]}
              </p>
              <ul>
                {group.files.map((file) => (
                  <PaperRow key={file.id} file={file} canManage={canManage} resourceId={resource.id} isShop={isShop} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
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
            <SheetDescription>POH and weight and balance for this tail. They do not block the booking.</SheetDescription>
          </SheetHeader>
          <ul className="mt-4">
            {files.map((file) => (
              <PaperRow key={file.id} file={file} canManage={false} resourceId={resourceId} />
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
