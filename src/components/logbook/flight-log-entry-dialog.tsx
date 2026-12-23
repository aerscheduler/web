import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Link2,
  Loader2,
  Lock,
  Navigation,
  Plus,
  Receipt,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  FLIGHT_CATEGORY_CLASSES,
  formatTenthsHours,
  parseHoursInputToTenths,
  useAirportDistance,
  useCreateExternalSignLink,
  useCreateFlightLogEntry,
  useDeleteFlightLogEntry,
  useRequestFlightLogSignature,
  useUpdateFlightLogEntry,
  useUpsertReservationLogEntry,
  type FlightCategoryClass,
  type FlightLogApproach,
  type FlightLogEntry,
  type FlightLogEntryMutationInput,
  type FlightLogRole,
} from "@/lib/flight-log";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLocations, useOrgUsers, usePlanes } from "@/features/queries";
import { formatMoney } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface FlightLogEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When null, creates a brand-new manual flight. When provided, edits or enriches that entry. */
  entry: FlightLogEntry | null;
  /** Recent career entries used to prefill aircraft, airports, instructor, and flight type. */
  recentEntries?: FlightLogEntry[];
}

interface AircraftSuggestion {
  tailNumber: string;
  makeModel: string;
  categoryClass: FlightCategoryClass;
}

function mapPlaneToCategoryClass(
  category?: string | null,
  aircraftClass?: string | null
): FlightCategoryClass {
  const cat = (category ?? "").toLowerCase();
  const cls = (aircraftClass ?? "").toLowerCase();
  if (cat.includes("helicopter") || cls.includes("helicopter")) return "RH";
  if (cat.includes("gyro") || cls.includes("gyro")) return "RG";
  if (cat.includes("glider")) return "GLIDER";
  if (cat && cat !== "airplane") return "OTHER";
  if (cls.includes("multi") && cls.includes("sea")) return "AMES";
  if (cls.includes("multi")) return "AMEL";
  if (cls.includes("sea")) return "ASES";
  return "ASEL";
}

const APPROACH_TYPES = [
  "ILS",
  "RNAV (GPS)",
  "LPV",
  "LOC",
  "VOR",
  "NDB",
  "BC",
  "ASR",
  "PAR",
  "LDA",
  "SDF",
  "Visual",
];

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function tenthsOrEmpty(t: number | null | undefined): string {
  return t && t > 0 ? formatTenthsHours(t) : "";
}

function intOrEmpty(n: number | null | undefined): string {
  return n && n > 0 ? String(n) : "";
}

function parseNonNegInt(raw: string): number {
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(999, n);
}

export function FlightLogEntryDialog({
  open,
  onOpenChange,
  entry,
  recentEntries = [],
}: FlightLogEntryDialogProps) {
  const { organization } = useAuth();
  const orgEnabled = open && organization != null;
  const planesQ = usePlanes(undefined, { enabled: orgEnabled });
  const orgUsersQ = useOrgUsers({ enabled: orgEnabled });
  const locationsQ = useLocations({ enabled: orgEnabled });
  const createMut = useCreateFlightLogEntry();
  const updateMut = useUpdateFlightLogEntry();
  const upsertResMut = useUpsertReservationLogEntry();
  const deleteMut = useDeleteFlightLogEntry();
  const reqSigMut = useRequestFlightLogSignature();
  const externalSignMut = useCreateExternalSignLink();

  const isSigned = Boolean(entry?.signature?.signedAt);
  const isSignaturePending = Boolean(entry?.signature?.requestedAt && !isSigned);
  const isReservation = entry?.reservationId != null;

  const [date, setDate] = React.useState(todayYmd());
  const [flightType, setFlightType] = React.useState("solo");
  const [roleOnFlight, setRoleOnFlight] = React.useState<FlightLogRole>("student");
  const [tailNumber, setTailNumber] = React.useState("");
  const [makeModel, setMakeModel] = React.useState("");
  const [categoryClass, setCategoryClass] = React.useState<FlightCategoryClass>("ASEL");
  const device = ["ATD", "FTD", "FFS"].includes(categoryClass);
  const nonFlight = device || flightType === "sim" || flightType === "ground";
  const [departureIcao, setDepartureIcao] = React.useState("");
  const [destinationIcao, setDestinationIcao] = React.useState("");
  const [route, setRoute] = React.useState("");

  const [totalStr, setTotalStr] = React.useState("");
  const [picStr, setPicStr] = React.useState("");
  const [sicStr, setSicStr] = React.useState("");
  const [dualRecvStr, setDualRecvStr] = React.useState("");
  const [dualGivenStr, setDualGivenStr] = React.useState("");
  const [soloStr, setSoloStr] = React.useState("");
  const [nightStr, setNightStr] = React.useState("");
  const [xcStr, setXcStr] = React.useState("");
  const [actualInstStr, setActualInstStr] = React.useState("");
  const [simInstStr, setSimInstStr] = React.useState("");
  const [simStr, setSimStr] = React.useState("");
  const [groundStr, setGroundStr] = React.useState("");

  const [dayTakeoffsStr, setDayTakeoffsStr] = React.useState("");
  const [dayLandingsStr, setDayLandingsStr] = React.useState("");
  const [nightTakeoffsStr, setNightTakeoffsStr] = React.useState("");
  const [nightLandingsStr, setNightLandingsStr] = React.useState("");
  const [holdsStr, setHoldsStr] = React.useState("");
  const [approaches, setApproaches] = React.useState<FlightLogApproach[]>([]);

  const [isFlightReview, setIsFlightReview] = React.useState(false);
  const [isIpc, setIsIpc] = React.useState(false);
  const [isCheckride, setIsCheckride] = React.useState(false);

  const [instructorName, setInstructorName] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [externalSignUrl, setExternalSignUrl] = React.useState<string | null>(null);
  const [copiedExternalLink, setCopiedExternalLink] = React.useState(false);

  const distanceQ = useAirportDistance(departureIcao, destinationIcao, open && !isSigned);

  // Track fields the pilot manually edited on a new entry so smart auto-mirroring never fights them.
  const touchedRef = React.useRef({
    pic: false,
    solo: false,
    dualRecv: false,
    dualGiven: false,
    sim: false,
    ground: false,
    dayTo: false,
    nightTo: false,
    route: false,
    instructor: false,
  });

  // Merge pilot's recent flown tails (newest first) with active org fleet tails.
  const aircraftSuggestions = React.useMemo<AircraftSuggestion[]>(() => {
    const map = new Map<string, AircraftSuggestion>();
    for (const e of recentEntries) {
      const tail = e.tailNumber?.trim().toUpperCase();
      if (!tail || map.has(tail)) continue;
      map.set(tail, {
        tailNumber: tail,
        makeModel: e.makeModel?.trim() ?? "",
        categoryClass: e.categoryClass ?? "ASEL",
      });
    }
    for (const r of planesQ.data ?? []) {
      const p = r.type?.plane;
      const tail = p?.tailNumber?.trim().toUpperCase();
      if (!tail || map.has(tail)) continue;
      const mm = [p?.make, p?.model].filter(Boolean).join(" ").trim();
      map.set(tail, {
        tailNumber: tail,
        makeModel: mm,
        categoryClass: mapPlaneToCategoryClass(p?.category, p?.aircraftClass),
      });
    }
    return Array.from(map.values()).slice(0, 5);
  }, [recentEntries, planesQ.data]);

  // Merge recent instructors (most recently flown first) with school CFIs when in an org.
  const instructorSuggestions = React.useMemo<string[]>(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const e of recentEntries) {
      const name = e.instructorName?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(name);
    }
    for (const ou of orgUsersQ.data ?? []) {
      if (!ou.instructorRole || ou.archivedAt) continue;
      const name = ou.user?.name?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(name);
    }
    return list.slice(0, 6);
  }, [recentEntries, orgUsersQ.data]);

  // Merge recent airports (last landing first, then frequency/recency) with school location ICAO idents.
  const airportSuggestions = React.useMemo<string[]>(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushCode = (raw?: string | null) => {
      const code = raw?.trim().toUpperCase();
      if (!code || code.length < 3 || code.length > 6 || seen.has(code)) return;
      seen.add(code);
      list.push(code);
    };
    for (const e of recentEntries) {
      pushCode(e.destinationIcao);
      pushCode(e.departureIcao);
      pushCode(e.locationIcao);
    }
    for (const loc of locationsQ.data ?? []) {
      pushCode(loc.ident);
    }
    return list.slice(0, 6);
  }, [recentEntries, locationsQ.data]);

  React.useEffect(() => {
    if (!open) return;
    setFormError(null);
    setConfirmDelete(false);
    setExternalSignUrl(null);
    setCopiedExternalLink(false);
    touchedRef.current = {
      pic: false,
      solo: false,
      dualRecv: false,
      dualGiven: false,
      sim: false,
      ground: false,
      dayTo: false,
      nightTo: false,
      route: false,
      instructor: false,
    };
    if (!entry) {
      const latest = recentEntries[0] ?? null;
      const defaultAircraft =
        latest?.tailNumber
          ? {
              tailNumber: latest.tailNumber.trim().toUpperCase(),
              makeModel: latest.makeModel ?? "",
              categoryClass: latest.categoryClass ?? ("ASEL" as FlightCategoryClass),
            }
          : aircraftSuggestions.length === 1
            ? aircraftSuggestions[0]
            : null;
      const defaultDep =
        latest?.destinationIcao?.trim().toUpperCase() ||
        latest?.departureIcao?.trim().toUpperCase() ||
        latest?.locationIcao?.trim().toUpperCase() ||
        airportSuggestions[0] ||
        "";
      const latestType = latest?.type;
      const defaultType =
        latestType && ["solo", "dual", "instructor", "rental", "shared", "sim", "ground"].includes(latestType)
          ? latestType
          : "solo";
      const defaultCfi =
        defaultType === "dual"
          ? latest?.instructorName?.trim() || instructorSuggestions[0] || ""
          : "";

      setDate(todayYmd());
      setFlightType(defaultType);
      setRoleOnFlight(defaultType === "instructor" ? "instructor" : "student");
      setTailNumber(defaultAircraft?.tailNumber ?? "");
      setMakeModel(defaultAircraft?.makeModel ?? "");
      setCategoryClass(defaultAircraft?.categoryClass ?? "ASEL");
      setDepartureIcao(defaultDep);
      setDestinationIcao("");
      setRoute("");
      setTotalStr("");
      setPicStr("");
      setSicStr("");
      setDualRecvStr("");
      setDualGivenStr("");
      setSoloStr("");
      setNightStr("");
      setXcStr("");
      setActualInstStr("");
      setSimInstStr("");
      setSimStr("");
      setGroundStr("");
      setDayTakeoffsStr("");
      setDayLandingsStr("");
      setNightTakeoffsStr("");
      setNightLandingsStr("");
      setHoldsStr("");
      setApproaches([]);
      setIsFlightReview(false);
      setIsIpc(false);
      setIsCheckride(false);
      setInstructorName(defaultCfi);
      setRemarks("");
      return;
    }

    setDate(entry.date);
    setFlightType(entry.type || "solo");
    setRoleOnFlight(entry.roleOnFlight);
    setTailNumber(entry.tailNumber ?? "");
    setMakeModel(entry.makeModel ?? "");
    setCategoryClass(entry.categoryClass ?? "ASEL");
    setDepartureIcao(entry.departureIcao ?? entry.locationIcao ?? "");
    setDestinationIcao(entry.destinationIcao ?? entry.locationIcao ?? "");
    setRoute(entry.route ?? "");
    setTotalStr(tenthsOrEmpty(entry.flightTenths));
    setPicStr(tenthsOrEmpty(entry.picTenths));
    setSicStr(tenthsOrEmpty(entry.sicTenths));
    setDualRecvStr(tenthsOrEmpty(entry.dualReceivedTenths));
    setDualGivenStr(tenthsOrEmpty(entry.dualGivenTenths));
    setSoloStr(tenthsOrEmpty(entry.soloTenths));
    setNightStr(tenthsOrEmpty(entry.nightTenths));
    setXcStr(tenthsOrEmpty(entry.crossCountryTenths));
    setActualInstStr(tenthsOrEmpty(entry.actualInstrumentTenths));
    setSimInstStr(tenthsOrEmpty(entry.simulatedInstrumentTenths));
    setSimStr(tenthsOrEmpty(entry.simTenths));
    setGroundStr(tenthsOrEmpty(entry.groundTenths));
    setDayTakeoffsStr(intOrEmpty(entry.dayTakeoffs));
    setDayLandingsStr(intOrEmpty(entry.dayLandingsFullStop));
    setNightTakeoffsStr(intOrEmpty(entry.nightTakeoffs));
    setNightLandingsStr(intOrEmpty(entry.nightLandingsFullStop));
    setHoldsStr(intOrEmpty(entry.holds));
    setApproaches(entry.approaches ? entry.approaches.map((a) => ({ ...a })) : []);
    setIsFlightReview(Boolean(entry.isFlightReview));
    setIsIpc(Boolean(entry.isIpc));
    setIsCheckride(Boolean(entry.isCheckride));
    setInstructorName(entry.instructorName ?? "");
    setRemarks(entry.notes ?? "");
  }, [open, entry]);

  const saving =
    createMut.isPending ||
    updateMut.isPending ||
    upsertResMut.isPending ||
    deleteMut.isPending ||
    reqSigMut.isPending ||
    externalSignMut.isPending;

  function buildPayload(): FlightLogEntryMutationInput {
    if (isSigned) {
      return { remarks: remarks.trim() || null };
    }
    const rawTotal = parseHoursInputToTenths(totalStr);
    const picTenths = parseHoursInputToTenths(picStr);
    const sicTenths = parseHoursInputToTenths(sicStr);
    const dualReceivedTenths = parseHoursInputToTenths(dualRecvStr);
    const dualGivenTenths = parseHoursInputToTenths(dualGivenStr);
    const soloTenths = parseHoursInputToTenths(soloStr);
    const nightTenths = parseHoursInputToTenths(nightStr);
    const crossCountryTenths = parseHoursInputToTenths(xcStr);
    const actualInstrumentTenths = parseHoursInputToTenths(actualInstStr);
    const simulatedInstrumentTenths = parseHoursInputToTenths(simInstStr);
    const simTenths = parseHoursInputToTenths(simStr);
    const groundTenths = parseHoursInputToTenths(groundStr);
    // If pilot enters PIC/Dual/Solo/Night/XC on an aircraft flight without typing Total, infer Total.
    const inferredTotal =
      rawTotal > 0 || simTenths > 0 || groundTenths > 0
        ? rawTotal
        : Math.max(picTenths, sicTenths, dualReceivedTenths, dualGivenTenths, soloTenths, nightTenths, crossCountryTenths);

    return {
      date,
      flightType,
      roleOnFlight,
      tailNumber: tailNumber.trim().toUpperCase() || null,
      makeModel: makeModel.trim() || null,
      categoryClass,
      departureIcao: departureIcao.trim().toUpperCase() || null,
      destinationIcao: destinationIcao.trim().toUpperCase() || null,
      route: route.trim() || null,
      hobbsOut: entry?.hobbsOut ?? null,
      hobbsIn: entry?.hobbsIn ?? null,
      tachOut: entry?.tachOut ?? null,
      tachIn: entry?.tachIn ?? null,
      totalTenths: nonFlight ? 0 : inferredTotal,
      picTenths: nonFlight ? 0 : picTenths,
      sicTenths: nonFlight ? 0 : sicTenths,
      dualReceivedTenths,
      dualGivenTenths,
      soloTenths: nonFlight ? 0 : soloTenths,
      nightTenths,
      crossCountryTenths,
      actualInstrumentTenths,
      simulatedInstrumentTenths,
      simTenths,
      groundTenths,
      dayTakeoffs: parseNonNegInt(dayTakeoffsStr),
      dayLandingsFullStop: parseNonNegInt(dayLandingsStr),
      nightTakeoffs: parseNonNegInt(nightTakeoffsStr),
      nightLandingsFullStop: parseNonNegInt(nightLandingsStr),
      holds: parseNonNegInt(holdsStr),
      approaches: approaches
        .filter((a) => a.type.trim().length > 0 && a.count > 0)
        .map((a) => ({
          count: Math.max(1, Math.min(20, Math.round(a.count))),
          type: a.type.trim(),
          runway: a.runway?.trim() || null,
          airport: a.airport?.trim().toUpperCase() || null,
          notes: a.notes?.trim() || null,
        })),
      isFlightReview,
      isIpc,
      isCheckride,
      instructorName: instructorName.trim() || null,
      studentName: entry?.studentName ?? null,
      remarks: remarks.trim() || null,
    };
  }

  async function saveEntry(): Promise<FlightLogEntry | null> {
    setFormError(null);
    if (!isSigned && !date) {
      setFormError("Please enter a flight date.");
      return null;
    }
    if (!isSigned && device && flightType !== "sim" && flightType !== "ground") {
      setFormError("Select Simulator / ATD or choose an aircraft category.");
      return null;
    }
    const payload = buildPayload();
    if (!isSigned && flightType === "sim" && !payload.simTenths) {
      setFormError("Enter the duration in Sim / ATD before saving a simulator session.");
      return null;
    }
    if (!isSigned && flightType === "ground" && !payload.groundTenths) {
      setFormError("Enter the duration in Ground before saving a ground lesson.");
      return null;
    }
    if (
      !isSigned &&
      (payload.totalTenths ?? 0) + (payload.simTenths ?? 0) + (payload.groundTenths ?? 0) <= 0
    ) {
      setFormError("Enter at least 0.1 hr of flight, simulator, or ground time.");
      return null;
    }
    try {
      if (!entry) {
        return await createMut.mutateAsync(payload);
      }
      if (entry.logEntryId != null) {
        return await updateMut.mutateAsync({ id: entry.logEntryId, input: payload });
      }
      if (entry.reservationId != null) {
        return await upsertResMut.mutateAsync({
          reservationId: entry.reservationId,
          input: payload,
        });
      }
      return await createMut.mutateAsync(payload);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not save this flight log entry.";
      setFormError(msg);
      return null;
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const saved = await saveEntry();
    if (!saved) return;
    toast.success(entry ? "Flight log entry saved." : "Flight logged.");
    onOpenChange(false);
  }

  async function handleRequestSignature() {
    setFormError(null);
    try {
      const saved = await saveEntry();
      if (!saved) {
        // saveEntry already populated formError; abort so we never request a signature on stale data.
        return;
      }
      const targetId = saved.logEntryId ?? entry?.logEntryId ?? null;
      if (!targetId) {
        setFormError("Save this flight first before requesting an instructor signature.");
        return;
      }
      await reqSigMut.mutateAsync(targetId);
      toast.success("Signature requested from your instructor.");
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not request CFI signature.";
      setFormError(msg);
    }
  }

  async function handleCreateExternalSignLink() {
    setFormError(null);
    try {
      const saved = await saveEntry();
      if (!saved) return;
      const targetId = saved.logEntryId ?? entry?.logEntryId ?? null;
      if (!targetId) {
        setFormError("Save this flight first before generating an external CFI sign link.");
        return;
      }
      const res = await externalSignMut.mutateAsync(targetId);
      const parsed = new URL(res.url, window.location.origin);
      const url = `${window.location.origin}${parsed.pathname}`;
      setExternalSignUrl(url);
      setCopiedExternalLink(false);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url).catch(() => undefined);
        setCopiedExternalLink(true);
        toast.success("External CFI sign link copied to clipboard (valid 7 days).");
      } else {
        toast.success("External CFI sign link ready to share (valid 7 days).");
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not create external CFI sign link.";
      setFormError(msg);
    }
  }

  async function handleDelete() {
    if (!entry?.logEntryId) return;
    try {
      await deleteMut.mutateAsync(entry.logEntryId);
      toast.success(
        isReservation ? "Custom logbook overrides cleared." : "Flight log entry deleted."
      );
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not delete this flight log entry.";
      setFormError(msg);
    }
  }

  function applyAutoRoute(nextDep: string, nextDest: string) {
    if (entry || touchedRef.current.route) return;
    const d1 = nextDep.trim().toUpperCase();
    const d2 = nextDest.trim().toUpperCase();
    if (d1 && d2) {
      setRoute(d1 === d2 ? d1 : `${d1} ${d2}`);
    } else if (d1 || d2) {
      setRoute(d1 || d2);
    } else {
      setRoute("");
    }
  }

  function handleFlightTypeChange(nextType: string) {
    setFlightType(nextType);
    if (!isReservation) {
      setRoleOnFlight(nextType === entry?.type ? entry.roleOnFlight : nextType === "instructor" ? "instructor" : "student");
      if (nextType === "sim" && !device) setCategoryClass("ATD");
      if (nextType !== "sim" && nextType !== "ground" && device) setCategoryClass("ASEL");
    }
    if (!entry && nextType === "dual" && !instructorName.trim() && !touchedRef.current.instructor) {
      if (instructorSuggestions[0]) setInstructorName(instructorSuggestions[0]);
    }
    if (!entry && totalStr.trim()) {
      mirrorTotalForType(totalStr, nextType);
    }
  }

  function mirrorTotalForType(val: string, type: string) {
    if (entry) return;
    // Clear only auto-filled fields when a pilot changes the session type.
    if (!touchedRef.current.pic) setPicStr("");
    if (!touchedRef.current.solo) setSoloStr("");
    if (!touchedRef.current.dualRecv) setDualRecvStr("");
    if (!touchedRef.current.dualGiven) setDualGivenStr("");
    if (!touchedRef.current.sim) setSimStr("");
    if (!touchedRef.current.ground) setGroundStr("");
    if (type === "dual") {
      if (!touchedRef.current.dualRecv) setDualRecvStr(val);
    } else if (type === "solo") {
      if (!touchedRef.current.pic) setPicStr(val);
      if (!touchedRef.current.solo) setSoloStr(val);
    } else if (type === "instructor") {
      if (!touchedRef.current.dualGiven) setDualGivenStr(val);
      if (!touchedRef.current.pic) setPicStr(val);
    } else if (type === "sim") {
      if (!touchedRef.current.sim) setSimStr(val);
    } else if (type === "ground") {
      if (!touchedRef.current.ground) setGroundStr(val);
    } else {
      if (!touchedRef.current.pic) setPicStr(val);
    }
  }

  function handleTotalChange(val: string) {
    setTotalStr(val);
    mirrorTotalForType(val, flightType);
  }

  function handleDayLandingsChange(val: string) {
    setDayLandingsStr(val);
    if (!entry && !touchedRef.current.dayTo) {
      setDayTakeoffsStr(val);
    }
  }

  function handleNightLandingsChange(val: string) {
    setNightLandingsStr(val);
    if (!entry && !touchedRef.current.nightTo) {
      setNightTakeoffsStr(val);
    }
  }

  function pickAircraftSuggestion(s: AircraftSuggestion) {
    setTailNumber(s.tailNumber);
    if (s.makeModel) setMakeModel(s.makeModel);
    setCategoryClass(s.categoryClass);
  }

  function pickAirportChip(code: string) {
    if (!departureIcao.trim()) {
      setDepartureIcao(code);
      applyAutoRoute(code, destinationIcao);
    } else {
      setDestinationIcao(code);
      applyAutoRoute(departureIcao, code);
    }
  }

  function addApproach() {
    setApproaches((prev) => [
      ...prev,
      {
        count: 1,
        type: "ILS",
        runway: "",
        airport: destinationIcao.trim().toUpperCase() || departureIcao.trim().toUpperCase() || "",
        notes: "",
      },
    ]);
  }

  function updateApproach(idx: number, patch: Partial<FlightLogApproach>) {
    setApproaches((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  }

  function removeApproach(idx: number) {
    setApproaches((prev) => prev.filter((_, i) => i !== idx));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>
              {!entry
                ? "Log a flight"
                : isReservation
                  ? `Flight details (${entry.tailNumber ?? entry.date})`
                  : `Edit flight (${entry.tailNumber ?? entry.date})`}
            </DialogTitle>
            {isReservation ? (
              <Badge variant="secondary" className="text-[11px]">
                Synced from AerScheduler
              </Badge>
            ) : null}
            {isSigned ? (
              <Badge className="gap-1 bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-400">
                <ShieldCheck className="size-3" /> CFI signed
              </Badge>
            ) : isSignaturePending ? (
              <Badge variant="outline" className="gap-1">
                <Clock className="size-3" /> Signature requested
              </Badge>
            ) : entry && entry.dualReceivedTenths > 0 && entry.roleOnFlight !== "instructor" ? (
              <Badge variant="outline">Needs CFI signature</Badge>
            ) : null}
          </div>
          <DialogDescription>
            {isSigned
              ? "Logged hours and training fields are locked per 14 CFR §61.51(h). You can still update your personal remarks."
              : "Record FAA 14 CFR §61.51 hours, route, landings, approaches, and remarks. Hours are entered in tenths (for example, 1.4)."}
          </DialogDescription>
        </DialogHeader>

        {entry?.signature?.signedAt ? (
          <div className="flex items-start gap-2.5 rounded-lg border bg-muted/40 p-3 text-xs">
            <Lock className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="space-y-0.5">
              <div className="font-medium text-foreground">
                Signed by {entry.signature.signerName ?? "Instructor"} · CFI #
                {entry.signature.signerCertificateNumber}
                {entry.signature.signerCertificateExpiry
                  ? ` · Exp ${entry.signature.signerCertificateExpiry}`
                  : ""}
              </div>
              {entry.signature.instructorRemarks ? (
                <p className="text-muted-foreground">{entry.signature.instructorRemarks}</p>
              ) : null}
            </div>
          </div>
        ) : null}

        {formError ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {formError}
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {/* Core flight & aircraft details */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="fl-date">Date</Label>
              <Input
                id="fl-date"
                type="date"
                value={date}
                disabled={isSigned}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="fl-tail">Tail / Ident</Label>
              <Input
                id="fl-tail"
                placeholder="N172TS"
                value={tailNumber}
                disabled={isSigned}
                onChange={(e) => setTailNumber(e.target.value.toUpperCase())}
              />
            </div>
            <div className="col-span-2 space-y-1 sm:col-span-1">
              <Label htmlFor="fl-model">Make & model</Label>
              <Input
                id="fl-model"
                placeholder="Cessna 172S"
                value={makeModel}
                disabled={isSigned}
                onChange={(e) => setMakeModel(e.target.value)}
              />
            </div>

            <div className="min-w-0 space-y-1">
              <Label>Category / Class</Label>
              <Select
                value={categoryClass}
                disabled={isSigned}
                onValueChange={(v) => {
                  if (!isReservation && ["ATD", "FTD", "FFS"].includes(v) && flightType !== "ground") handleFlightTypeChange("sim");
                  setCategoryClass(v as FlightCategoryClass);
                }}
              >
                <SelectTrigger id="fl-cat" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FLIGHT_CATEGORY_CLASSES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="min-w-0 space-y-1">
              <Label>Flight type</Label>
              <Select value={flightType} disabled={isSigned || isReservation} onValueChange={handleFlightTypeChange}>
                <SelectTrigger id="fl-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="solo">Solo / PIC</SelectItem>
                  <SelectItem value="dual">Dual instruction</SelectItem>
                  <SelectItem value="instructor">Instruction given</SelectItem>
                  <SelectItem value="rental">Rental</SelectItem>
                  <SelectItem value="shared">Shared flight</SelectItem>
                  <SelectItem value="sim">Simulator / ATD</SelectItem>
                  <SelectItem value="ground">Ground training</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="fl-cfi">Instructor name</Label>
              <Input
                id="fl-cfi"
                placeholder={organization ? "Select below or type CFI" : "Optional"}
                value={instructorName}
                disabled={isSigned}
                onChange={(e) => {
                  touchedRef.current.instructor = true;
                  setInstructorName(e.target.value);
                }}
              />
            </div>
          </div>

          {/* Quick-pick recent / fleet aircraft and instructor pills */}
          {!isSigned && (aircraftSuggestions.length > 0 || instructorSuggestions.length > 0) ? (
            <div className="space-y-2">
              {aircraftSuggestions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    {organization ? "Fleet & recent:" : "Recent aircraft:"}
                  </span>
                  {aircraftSuggestions.map((a) => {
                    const active = tailNumber.trim().toUpperCase() === a.tailNumber;
                    return (
                      <button
                        key={a.tailNumber}
                        type="button"
                        onClick={() => pickAircraftSuggestion(a)}
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        {a.tailNumber}
                        {a.makeModel ? ` · ${a.makeModel}` : ""}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {instructorSuggestions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    {organization ? "School & recent CFIs:" : "Recent CFIs:"}
                  </span>
                  {instructorSuggestions.map((name) => {
                    const active = instructorName.trim().toLowerCase() === name.toLowerCase();
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => {
                          touchedRef.current.instructor = true;
                          setInstructorName(name);
                        }}
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Route */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="fl-dep">From (ICAO)</Label>
                <Input
                  id="fl-dep"
                  placeholder="KAPA"
                  value={departureIcao}
                  disabled={isSigned}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase();
                    setDepartureIcao(next);
                    applyAutoRoute(next, destinationIcao);
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="fl-dest">To (ICAO)</Label>
                <Input
                  id="fl-dest"
                  placeholder="KCOS"
                  value={destinationIcao}
                  disabled={isSigned}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase();
                    setDestinationIcao(next);
                    applyAutoRoute(departureIcao, next);
                  }}
                />
              </div>
              <div className="col-span-2 space-y-1">
                <Label htmlFor="fl-route">Route</Label>
                <Input
                  id="fl-route"
                  placeholder="KAPA KCOS KAPA"
                  value={route}
                  disabled={isSigned}
                  onChange={(e) => {
                    touchedRef.current.route = true;
                    setRoute(e.target.value);
                  }}
                />
              </div>
            </div>

            {!isSigned && (airportSuggestions.length > 0 || departureIcao.trim()) ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">Quick airports:</span>
                {departureIcao.trim() ? (
                  <button
                    type="button"
                    onClick={() => {
                      const code = departureIcao.trim().toUpperCase();
                      setDestinationIcao(code);
                      applyAutoRoute(code, code);
                    }}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      destinationIcao.trim().toUpperCase() === departureIcao.trim().toUpperCase()
                        ? "border-primary bg-primary/10 text-primary"
                        : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Local ({departureIcao.trim().toUpperCase()})
                  </button>
                ) : null}
                {airportSuggestions.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => pickAirportChip(code)}
                    className="rounded-full border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {code}
                  </button>
                ))}
              </div>
            ) : null}

            {!isSigned && distanceQ.data?.distanceNm != null ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Navigation className="size-3.5 text-primary" aria-hidden />
                  <span className="font-medium tabular-nums text-foreground">
                    {distanceQ.data.from?.ident} -&gt; {distanceQ.data.to?.ident}:{" "}
                    {distanceQ.data.distanceNm} NM straight-line
                  </span>
                  {distanceQ.data.qualifiesFor50NmXc ? (
                    <Badge className="bg-emerald-600/15 text-[11px] text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-400">
                      Qualifies for 50 NM XC (§61.1)
                    </Badge>
                  ) : distanceQ.data.distanceNm > 0 ? (
                    <span className="text-muted-foreground">Under 50 NM rating XC threshold</span>
                  ) : null}
                </div>
                {distanceQ.data.qualifiesFor50NmXc &&
                totalStr.trim() &&
                xcStr.trim() !== totalStr.trim() ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setXcStr(totalStr)}
                  >
                    Set XC to {totalStr} hr
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Flight hours (decimal tenths) */}
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Flight & training time (hours)
            </div>
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              <HourField id="fl-total" label="Total" value={nonFlight ? "" : totalStr} onChange={handleTotalChange} disabled={isSigned || nonFlight} />
              <HourField
                id="fl-pic"
                label="PIC"
                value={nonFlight ? "" : picStr}
                onChange={(v) => {
                  touchedRef.current.pic = true;
                  setPicStr(v);
                }}
                disabled={isSigned || nonFlight}
              />
              <HourField
                id="fl-dual-r"
                label="Dual recv"
                value={dualRecvStr}
                onChange={(v) => {
                  touchedRef.current.dualRecv = true;
                  setDualRecvStr(v);
                }}
                disabled={isSigned}
              />
              <HourField
                id="fl-solo"
                label="Solo"
                value={nonFlight ? "" : soloStr}
                onChange={(v) => {
                  touchedRef.current.solo = true;
                  setSoloStr(v);
                }}
                disabled={isSigned || nonFlight}
              />
              <HourField id="fl-night" label="Night" value={nightStr} onChange={setNightStr} disabled={isSigned} />
              <HourField id="fl-xc" label="Cross-country" value={xcStr} onChange={setXcStr} disabled={isSigned} />
              <HourField id="fl-act-inst" label="Actual inst" value={actualInstStr} onChange={setActualInstStr} disabled={isSigned} />
              <HourField id="fl-sim-inst" label="Sim inst (hood)" value={simInstStr} onChange={setSimInstStr} disabled={isSigned} />
              <HourField
                id="fl-sim"
                label="Sim / ATD"
                value={simStr}
                onChange={(v) => {
                  touchedRef.current.sim = true;
                  setSimStr(v);
                }}
                disabled={isSigned}
              />
              <HourField
                id="fl-ground"
                label="Ground"
                value={groundStr}
                onChange={(v) => {
                  touchedRef.current.ground = true;
                  setGroundStr(v);
                }}
                disabled={isSigned}
              />
              <HourField
                id="fl-dual-g"
                label="Dual given"
                value={dualGivenStr}
                onChange={(v) => {
                  touchedRef.current.dualGiven = true;
                  setDualGivenStr(v);
                }}
                disabled={isSigned}
              />
              <HourField id="fl-sic" label="SIC" value={nonFlight ? "" : sicStr} onChange={setSicStr} disabled={isSigned || nonFlight} />
            </div>
          </div>

          {/* Takeoffs, landings, holds */}
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Takeoffs, full-stop landings, and holds (for 14 CFR §61.57 currency)
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <CountField
                id="fl-dto"
                label="Day T/O"
                value={dayTakeoffsStr}
                onChange={(v) => {
                  touchedRef.current.dayTo = true;
                  setDayTakeoffsStr(v);
                }}
                disabled={isSigned}
              />
              <CountField id="fl-dldg" label="Day FS Ldg" value={dayLandingsStr} onChange={handleDayLandingsChange} disabled={isSigned} />
              <CountField
                id="fl-nto"
                label="Night T/O"
                value={nightTakeoffsStr}
                onChange={(v) => {
                  touchedRef.current.nightTo = true;
                  setNightTakeoffsStr(v);
                }}
                disabled={isSigned}
              />
              <CountField id="fl-nldg" label="Night FS Ldg" value={nightLandingsStr} onChange={handleNightLandingsChange} disabled={isSigned} />
              <CountField id="fl-holds" label="IFR Holds" value={holdsStr} onChange={setHoldsStr} disabled={isSigned} />
            </div>
          </div>

          {/* Structured instrument approaches */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Instrument approaches
              </div>
              {!isSigned ? (
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={addApproach}>
                  <Plus className="size-3.5" /> Add approach
                </Button>
              ) : null}
            </div>
            {approaches.length > 0 ? (
              <div className="space-y-2">
                {approaches.map((a, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-6 items-center gap-2 rounded-lg border bg-muted/20 p-2 sm:grid-cols-12"
                  >
                    <div className="col-span-2 min-w-0 sm:col-span-2">
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        aria-label="Approach count"
                        value={a.count === 0 ? "" : a.count}
                        disabled={isSigned}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          updateApproach(idx, {
                            count: raw === "" ? 0 : Math.min(20, Math.max(0, Number.parseInt(raw, 10) || 0)),
                          });
                        }}
                        onBlur={() => {
                          if (a.count < 1) updateApproach(idx, { count: 1 });
                        }}
                      />
                    </div>
                    <div className="col-span-4 min-w-0 sm:col-span-4">
                      <Select
                        value={a.type || "ILS"}
                        disabled={isSigned}
                        onValueChange={(v) => updateApproach(idx, { type: v })}
                      >
                        <SelectTrigger aria-label="Approach type" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {a.type && !APPROACH_TYPES.includes(a.type) ? (
                            <SelectItem value={a.type}>{a.type}</SelectItem>
                          ) : null}
                          {APPROACH_TYPES.map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-2 sm:col-span-2">
                      <Input
                        placeholder="Rwy"
                        aria-label="Runway"
                        value={a.runway ?? ""}
                        disabled={isSigned}
                        onChange={(e) => updateApproach(idx, { runway: e.target.value })}
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-3">
                      <Input
                        placeholder="Airport"
                        aria-label="Airport ICAO"
                        value={a.airport ?? ""}
                        disabled={isSigned}
                        onChange={(e) => updateApproach(idx, { airport: e.target.value.toUpperCase() })}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      {!isSigned ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground"
                          onClick={() => removeApproach(idx)}
                          aria-label="Remove approach"
                        >
                          <X className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No approaches logged on this flight.</p>
            )}
          </div>

          {/* Proficiency flags */}
          <div className="flex flex-wrap items-center gap-5 rounded-lg border bg-muted/20 px-3 py-2.5">
            <label className="flex items-center gap-2 text-xs font-medium">
              <Checkbox
                checked={isFlightReview}
                disabled={isSigned}
                onCheckedChange={(v) => setIsFlightReview(Boolean(v))}
              />
              Flight Review (BFR · §61.56)
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <Checkbox
                checked={isIpc}
                disabled={isSigned}
                onCheckedChange={(v) => setIsIpc(Boolean(v))}
              />
              IPC (§61.57(d))
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <Checkbox
                checked={isCheckride}
                disabled={isSigned}
                onCheckedChange={(v) => setIsCheckride(Boolean(v))}
              />
              Practical test / Checkride
            </label>
          </div>

          {/* Remarks */}
          <div className="space-y-1">
            <Label htmlFor="fl-remarks">Remarks</Label>
            <Textarea
              id="fl-remarks"
              rows={3}
              placeholder="Maneuvers, weather notes, airports visited, or checkride prep notes..."
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>

          {/* Linked invoice / lesson info */}
          {entry && (entry.invoiceId != null || entry.lessonName) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
              {entry.lessonName ? (
                <span className="text-muted-foreground">
                  Lesson: <strong className="text-foreground">{entry.lessonName}</strong>
                  {entry.lessonGrade ? ` (${entry.lessonGrade})` : ""}
                </span>
              ) : (
                <span />
              )}
              {entry.invoiceId != null &&
              organization != null &&
              entry.organizationId === organization.id ? (
                <Link
                  to="/me/invoices"
                  search={{ tab: "invoices", invoice: entry.invoiceId }}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  <Receipt className="size-3.5" />
                  Invoice{" "}
                  {entry.invoiceTotalCents != null ? formatMoney(entry.invoiceTotalCents) : ""}
                </Link>
              ) : null}
            </div>
          ) : null}

          {externalSignUrl ? (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  Single-use external CFI sign-off link (valid 7 days)
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => {
                    void navigator.clipboard?.writeText(externalSignUrl).then(() => {
                      setCopiedExternalLink(true);
                      toast.success("Sign-off link copied.");
                    });
                  }}
                >
                  {copiedExternalLink ? (
                    <>
                      <Check className="size-3" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" /> Copy link
                    </>
                  )}
                </Button>
              </div>
              <p className="break-all rounded border bg-background px-2 py-1.5 font-mono text-[11px] text-muted-foreground">
                {externalSignUrl}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Text or email this link to any independent CFI. No AerScheduler account is required
                to sign per 14 CFR §61.51(h). Editing flight hours invalidates the link.
              </p>
            </div>
          ) : null}

          <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {entry?.logEntryId != null && !isSigned ? (
                confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => void handleDelete()}
                    >
                      Confirm {isReservation ? "reset" : "delete"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="size-3.5" />
                    {isReservation ? "Reset overrides" : "Delete"}
                  </Button>
                )
              ) : null}

              {entry &&
              !isSigned &&
              !isSignaturePending &&
              entry.roleOnFlight !== "instructor" &&
              (entry.organizationId != null || entry.reservationId != null) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleRequestSignature()}
                >
                  <CheckCircle2 className="size-3.5" />
                  Request CFI signature
                </Button>
              ) : null}

              {!isSigned && roleOnFlight !== "instructor" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleCreateExternalSignLink()}
                >
                  <Link2 className="size-3.5" />
                  Share external CFI link
                </Button>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                {isSigned ? "Save remarks" : entry ? "Save changes" : "Log flight"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HourField({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        step="0.1"
        min="0"
        placeholder="0.0"
        inputMode="decimal"
        className="tabular-nums"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function CountField({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        step="1"
        min="0"
        placeholder="0"
        inputMode="numeric"
        className="tabular-nums"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
