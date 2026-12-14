import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useTheme } from "next-themes";
import {
  Compass,
  Globe2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  Navigation,
  Route,
  Sun,
} from "lucide-react";
import type { FlightLogRouteMap, RouteMapAirport, RouteMapLeg } from "@/lib/flight-log";
import { useClientPage, usePaging } from "@/lib/paging";
import { DataTable } from "@/components/data-table";
import { DetailCard } from "@/components/detail/detail-page";
import { MetricRow, MetricTile, countValue } from "@/components/detail/metric-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface RouteMapPanelProps {
  routeMap: FlightLogRouteMap | undefined;
  onSelectAirport?: (ident: string) => void;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Compute true spherical great-circle (SLERP) points between two coordinates so
 * cross-country legs arc naturally across Mercator tiles.
 */
function greatCirclePoints(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  steps = 36
): [number, number][] {
  const phi1 = lat1 * DEG2RAD;
  const lam1 = lon1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const lam2 = lon2 * DEG2RAD;

  const x1 = Math.cos(phi1) * Math.cos(lam1);
  const y1 = Math.cos(phi1) * Math.sin(lam1);
  const z1 = Math.sin(phi1);

  const x2 = Math.cos(phi2) * Math.cos(lam2);
  const y2 = Math.cos(phi2) * Math.sin(lam2);
  const z2 = Math.sin(phi2);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  if (omega < 1e-5) {
    return [
      [lat1, lon1],
      [lat2, lon2],
    ];
  }
  const sinOmega = Math.sin(omega);
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = Math.sin((1 - t) * omega) / sinOmega;
    const b = Math.sin(t * omega) / sinOmega;
    const x = a * x1 + b * x2;
    const y = a * y1 + b * y2;
    const z = a * z1 + b * z2;
    const lat = Math.atan2(z, Math.hypot(x, y)) * RAD2DEG;
    const lon = Math.atan2(y, x) * RAD2DEG;
    pts.push([lat, lon]);
  }
  return pts;
}

export function RouteMapPanel({ routeMap, onSelectAirport }: RouteMapPanelProps) {
  const { resolvedTheme } = useTheme();
  const [mapStyleOverride, setMapStyleOverride] = React.useState<"dark" | "light" | null>(null);
  const isDarkMap = mapStyleOverride ? mapStyleOverride === "dark" : resolvedTheme === "dark";
  const [isFullscreen, setIsFullscreen] = React.useState(false);

  const [hoveredLeg, setHoveredLeg] = React.useState<RouteMapLeg | null>(null);
  const [hoveredAirport, setHoveredAirport] = React.useState<RouteMapAirport | null>(null);

  const airports = React.useMemo(() => routeMap?.airports ?? [], [routeMap?.airports]);
  const legs = React.useMemo(() => routeMap?.legs ?? [], [routeMap?.legs]);
  const stats = routeMap?.stats;

  const airportPaging = usePaging({ pageSize: 10 });
  const pagedAirports = useClientPage(airports, airportPaging);
  const legPaging = usePaging({ pageSize: 10 });
  const pagedLegs = useClientPage(legs, legPaging);

  const airportColumns = React.useMemo<ColumnDef<RouteMapAirport, unknown>[]>(
    () => [
      {
        id: "ident",
        header: "Airport",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-foreground">
            {row.original.ident}
          </span>
        ),
      },
      {
        id: "name",
        header: "Name",
        cell: ({ row }) => (
          <span className="block max-w-[16rem] truncate text-xs text-muted-foreground">
            {row.original.name}
          </span>
        ),
      },
      {
        id: "visits",
        meta: { numeric: true },
        header: "Flights",
        cell: ({ row }) => (
          <span className="tnum text-xs text-muted-foreground">
            {row.original.visits} {row.original.visits === 1 ? "flight" : "flights"}
          </span>
        ),
      },
    ],
    []
  );

  const legColumns = React.useMemo<ColumnDef<RouteMapLeg, unknown>[]>(
    () => [
      {
        id: "route",
        header: "Route",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">
            {row.original.from} -&gt; {row.original.to}
          </span>
        ),
      },
      {
        id: "distance",
        meta: { numeric: true },
        header: "Distance",
        cell: ({ row }) => (
          <span className="tnum text-xs text-muted-foreground">
            {row.original.distanceNm.toFixed(1)} NM
          </span>
        ),
      },
      {
        id: "count",
        meta: { numeric: true },
        header: "Legs",
        cell: ({ row }) => (
          <span className="tnum text-xs text-muted-foreground">{row.original.count}x</span>
        ),
      },
    ],
    []
  );

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const tileBaseRef = React.useRef<L.TileLayer | null>(null);
  const tileRefLayerRef = React.useRef<L.TileLayer | null>(null);
  const overlayRef = React.useRef<L.LayerGroup | null>(null);
  const onSelectRef = React.useRef(onSelectAirport);
  onSelectRef.current = onSelectAirport;

  const fitToRoutes = React.useCallback(() => {
    const map = mapRef.current;
    if (!map || airports.length === 0) return;
    if (airports.length === 1) {
      map.setView([airports[0].lat, airports[0].lon], 8, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(airports.map((a) => [a.lat, a.lon] as [number, number]));
    map.fitBounds(bounds, { padding: [64, 64], maxZoom: 8, animate: true });
  }, [airports]);

  // Reflow Leaflet and handle Escape cleanly when toggling full-screen mode.
  React.useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const map = mapRef.current;
      if (!map) return;
      map.invalidateSize();
      if (airports.length > 1) {
        const bounds = L.latLngBounds(airports.map((a) => [a.lat, a.lon] as [number, number]));
        map.fitBounds(bounds, { padding: [64, 64], maxZoom: 8, animate: false });
      }
    });
    if (!isFullscreen) return () => window.cancelAnimationFrame(id);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen, airports]);

  // Initialize Leaflet map once when airports exist.
  React.useEffect(() => {
    if (!containerRef.current || airports.length === 0) return;
    if (mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: true,
      scrollWheelZoom: true,
      worldCopyJump: true,
      minZoom: 2,
      maxZoom: 13,
    });

    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    overlayRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileBaseRef.current = null;
      tileRefLayerRef.current = null;
      overlayRef.current = null;
    };
  }, [airports.length > 0]);

  // Swap Esri World Light/Dark Gray Canvas basemap + state/city reference labels when map mode changes.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileBaseRef.current) tileBaseRef.current.remove();
    if (tileRefLayerRef.current) tileRefLayerRef.current.remove();

    const baseService = isDarkMap ? "World_Dark_Gray_Base" : "World_Light_Gray_Base";
    const refService = isDarkMap ? "World_Dark_Gray_Reference" : "World_Light_Gray_Reference";

    tileBaseRef.current = L.tileLayer(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${baseService}/MapServer/tile/{z}/{y}/{x}`,
      {
        maxZoom: 16,
        attribution: "Tiles &copy; Esri",
      }
    ).addTo(map);

    tileRefLayerRef.current = L.tileLayer(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${refService}/MapServer/tile/{z}/{y}/{x}`,
      {
        maxZoom: 16,
        opacity: isDarkMap ? 0.85 : 0.9,
      }
    ).addTo(map);
  }, [isDarkMap, airports.length > 0]);

  // Draw great-circle arcs and interactive airport markers whenever data or theme changes.
  React.useEffect(() => {
    const map = mapRef.current;
    const group = overlayRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (airports.length === 0) return;

    const airportByIdent = new Map<string, RouteMapAirport>();
    for (const a of airports) airportByIdent.set(a.ident, a);

    const primaryStroke = isDarkMap ? "#38bdf8" : "#2563eb";
    const haloStroke = isDarkMap ? "rgba(56, 189, 248, 0.24)" : "rgba(37, 99, 235, 0.18)";
    const activeStroke = isDarkMap ? "#7dd3fc" : "#1d4ed8";

    // 1. Spherical great-circle flight arcs
    for (const leg of legs) {
      const a = airportByIdent.get(leg.from);
      const b = airportByIdent.get(leg.to);
      if (!a || !b) continue;
      const pts = greatCirclePoints(a.lat, a.lon, b.lat, b.lon, 36);

      // Soft outer halo
      L.polyline(pts, {
        color: haloStroke,
        weight: Math.min(8, 4.5 + leg.count * 0.7),
        lineCap: "round",
        interactive: false,
      }).addTo(group);

      // Core geodesic arc
      const baseWeight = Math.min(3.2, 1.8 + leg.count * 0.35);
      const core = L.polyline(pts, {
        color: primaryStroke,
        weight: baseWeight,
        opacity: 0.9,
        lineCap: "round",
      }).addTo(group);

      // Wider invisible hit target for easy hover
      const hit = L.polyline(pts, {
        color: "transparent",
        weight: 14,
      }).addTo(group);

      hit.on("mouseover", () => {
        core.setStyle({ color: activeStroke, weight: baseWeight + 1.4, opacity: 1 });
        setHoveredLeg(leg);
      });
      hit.on("mouseout", () => {
        core.setStyle({ color: primaryStroke, weight: baseWeight, opacity: 0.9 });
        setHoveredLeg(null);
      });
    }

    // 2. Airport pins + crisp ICAO labels
    const showLabelsThreshold = airports.length <= 24;
    for (let i = 0; i < airports.length; i++) {
      const ap = airports[i];
      const radius = Math.min(7.5, 4.5 + Math.sqrt(ap.visits) * 1.0);

      const dot = L.circleMarker([ap.lat, ap.lon], {
        radius,
        fillColor: primaryStroke,
        fillOpacity: 1,
        color: isDarkMap ? "#0f172a" : "#ffffff",
        weight: 2,
      }).addTo(group);

      dot.on("mouseover", () => {
        dot.setStyle({ radius: radius + 2, fillColor: activeStroke });
        setHoveredAirport(ap);
      });
      dot.on("mouseout", () => {
        dot.setStyle({ radius, fillColor: primaryStroke });
        setHoveredAirport(null);
      });
      dot.on("click", () => {
        onSelectRef.current?.(ap.ident);
      });

      if (showLabelsThreshold || i < 12) {
        const pillBg = isDarkMap
          ? "rgba(15, 23, 42, 0.88)"
          : "rgba(255, 255, 255, 0.92)";
        const pillColor = isDarkMap ? "#f8fafc" : "#0f172a";
        const pillBorder = isDarkMap
          ? "rgba(148, 163, 184, 0.3)"
          : "rgba(15, 23, 42, 0.14)";

        const labelMarker = L.marker([ap.lat, ap.lon], {
          interactive: true,
          keyboard: false,
          icon: L.divIcon({
            className: "aer-map-label",
            html: `<div style="transform:translate(-50%,-155%);display:inline-flex;align-items:center;padding:1px 6px;border-radius:9999px;background:${pillBg};color:${pillColor};border:1px solid ${pillBorder};font-size:11px;font-weight:600;line-height:1.4;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,0.18);cursor:pointer;">${ap.ident}</div>`,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          }),
        }).addTo(group);

        labelMarker.on("mouseover", () => setHoveredAirport(ap));
        labelMarker.on("mouseout", () => setHoveredAirport(null));
        labelMarker.on("click", () => onSelectRef.current?.(ap.ident));
      }
    }

    // Fit map bounds neatly around the pilot's flown airports.
    if (airports.length === 1) {
      map.setView([airports[0].lat, airports[0].lon], 8, { animate: false });
    } else {
      const bounds = L.latLngBounds(airports.map((a) => [a.lat, a.lon] as [number, number]));
      map.fitBounds(bounds, { padding: [64, 64], maxZoom: 8, animate: false });
    }
  }, [airports, legs, isDarkMap]);

  return (
    <div className="space-y-4">
      {/* Compact KPI row */}
      <MetricRow>
        <MetricTile
          label="Airports visited"
          icon={MapPin}
          value={countValue(stats?.uniqueAirports ?? 0)}
        />
        <MetricTile
          label="States / regions"
          icon={Globe2}
          value={countValue(stats?.uniqueRegions ?? 0)}
        />
        <MetricTile
          label="Total distance"
          icon={Navigation}
          value={`${(stats?.totalDistanceNm ?? 0).toLocaleString("en-US")} NM`}
        />
        <MetricTile
          label="Longest leg"
          icon={Route}
          value={stats?.longestLeg ? `${stats.longestLeg.distanceNm.toFixed(0)} NM` : "0 NM"}
          hint={
            stats?.longestLeg
              ? `${stats.longestLeg.from} to ${stats.longestLeg.to}`
              : undefined
          }
        />
      </MetricRow>

      {/* Interactive map card */}
      <Card
        className={
          isFullscreen
            ? "fixed inset-0 z-50 flex flex-col overflow-hidden rounded-none border-0 bg-background"
            : "overflow-hidden"
        }
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-foreground">Career flight route map</h2>
            <p className="text-xs text-muted-foreground">
              Pan, zoom, hover legs for distance, or click any airport to filter your logbook.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hoveredLeg ? (
              <Badge variant="secondary" className="tabular-nums">
                {hoveredLeg.from} -&gt; {hoveredLeg.to} · {hoveredLeg.distanceNm.toFixed(1)} NM ·{" "}
                {hoveredLeg.count} {hoveredLeg.count === 1 ? "leg" : "legs"}
              </Badge>
            ) : hoveredAirport ? (
              <Badge variant="secondary" className="tabular-nums">
                {hoveredAirport.ident} · {hoveredAirport.name} ({hoveredAirport.visits}{" "}
                {hoveredAirport.visits === 1 ? "flight" : "flights"})
              </Badge>
            ) : null}

            {airports.length > 0 ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setMapStyleOverride(isDarkMap ? "light" : "dark")}
                >
                  {isDarkMap ? (
                    <>
                      <Sun className="size-3.5" /> Light map
                    </>
                  ) : (
                    <>
                      <Moon className="size-3.5" /> Dark map
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={fitToRoutes}
                >
                  <LocateFixed className="size-3.5" /> Fit routes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setIsFullscreen((v) => !v)}
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="size-3.5" /> Exit full screen
                    </>
                  ) : (
                    <>
                      <Maximize2 className="size-3.5" /> Full screen
                    </>
                  )}
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {airports.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Compass className="size-7 text-muted-foreground/60" />
            <p className="mt-2.5 text-sm font-medium">No mapped airports yet</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              Add From and To ICAO codes (like KAPA and KCOS) on your flights to build your
              interactive route map and nautical-mile totals.
            </p>
          </div>
        ) : (
          <div
            ref={containerRef}
            className={
              isFullscreen
                ? "min-h-0 w-full flex-1 bg-slate-100 dark:bg-slate-950"
                : "h-[400px] w-full bg-slate-100 dark:bg-slate-950"
            }
            aria-label="Interactive career flight route map"
          />
        )}
      </Card>

      {/* Summary tables for Airports visited & Top routes */}
      {airports.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          <DetailCard title={`Airports visited (${airports.length})`}>
            <DataTable
              columns={airportColumns}
              data={pagedAirports.rows}
              paging={airportPaging}
              total={pagedAirports.total}
              emptyMessage="No airports recorded."
              onRowClick={onSelectAirport ? (ap) => onSelectAirport(ap.ident) : undefined}
              mobileCard={(ap) => (
                <Card
                  className="cursor-pointer p-3"
                  onClick={() => onSelectAirport?.(ap.ident)}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-semibold text-foreground">{ap.ident}</span>
                      <span className="ml-2 text-muted-foreground">{ap.name}</span>
                    </div>
                    <span className="tnum shrink-0 text-muted-foreground">
                      {ap.visits} {ap.visits === 1 ? "flight" : "flights"}
                    </span>
                  </div>
                </Card>
              )}
            />
          </DetailCard>

          <DetailCard title={`Top routes (${legs.length})`}>
            {legs.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Log flights between two distinct airports to track cross-country routes and
                nautical miles.
              </p>
            ) : (
              <DataTable
                columns={legColumns}
                data={pagedLegs.rows}
                paging={legPaging}
                total={pagedLegs.total}
                emptyMessage="No routes recorded."
                mobileCard={(leg) => (
                  <Card className="p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-medium text-foreground">
                        {leg.from} -&gt; {leg.to}
                      </span>
                      <span className="tnum text-muted-foreground">
                        {leg.distanceNm.toFixed(1)} NM · {leg.count}x
                      </span>
                    </div>
                  </Card>
                )}
              />
            )}
          </DetailCard>
        </div>
      ) : null}
    </div>
  );
}
