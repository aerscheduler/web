import * as React from "react";
import { Compass, Globe2, MapPin, Navigation, Route } from "lucide-react";
import type { FlightLogRouteMap } from "@/lib/flight-log";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface RouteMapPanelProps {
  routeMap: FlightLogRouteMap | undefined;
  onSelectAirport?: (ident: string) => void;
}

export function RouteMapPanel({ routeMap, onSelectAirport }: RouteMapPanelProps) {
  const [hoveredLeg, setHoveredLeg] = React.useState<string | null>(null);
  const [hoveredAirport, setHoveredAirport] = React.useState<string | null>(null);

  const airports = routeMap?.airports ?? [];
  const legs = routeMap?.legs ?? [];
  const stats = routeMap?.stats;

  // Compute responsive equirectangular projection padded nicely around the pilot's flown bounds.
  const projection = React.useMemo(() => {
    const W = 820;
    const H = 380;
    const PAD = 54;

    if (airports.length === 0) {
      return { W, H, project: () => ({ x: W / 2, y: H / 2 }) };
    }

    let minLat = Math.min(...airports.map((a) => a.lat));
    let maxLat = Math.max(...airports.map((a) => a.lat));
    let minLon = Math.min(...airports.map((a) => a.lon));
    let maxLon = Math.max(...airports.map((a) => a.lon));

    // Give single-airport or tight-local flyers a clean regional frame (~2 degrees).
    const latSpan = Math.max(maxLat - minLat, 1.8);
    const lonSpan = Math.max(maxLon - minLon, 2.8);
    const midLat = (minLat + maxLat) / 2;
    const midLon = (minLon + maxLon) / 2;
    const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));

    minLat = midLat - latSpan * 0.65;
    maxLat = midLat + latSpan * 0.65;
    minLon = midLon - (lonSpan * 0.65) / cosLat;
    maxLon = midLon + (lonSpan * 0.65) / cosLat;

    const effLonSpan = (maxLon - minLon) * cosLat;
    const effLatSpan = maxLat - minLat;
    const scale = Math.min((W - PAD * 2) / effLonSpan, (H - PAD * 2) / effLatSpan);
    const offsetX = (W - effLonSpan * scale) / 2;
    const offsetY = (H - effLatSpan * scale) / 2;

    return {
      W,
      H,
      project: (lat: number, lon: number) => ({
        x: offsetX + (lon - minLon) * cosLat * scale,
        y: offsetY + (maxLat - lat) * scale,
      }),
    };
  }, [airports]);

  const airportByIdent = React.useMemo(() => {
    const m = new Map<string, (typeof airports)[number]>();
    for (const a of airports) m.set(a.ident, a);
    return m;
  }, [airports]);

  const activeLeg = legs.find((l) => `${l.from}-${l.to}` === hoveredLeg) ?? null;
  const activeAp = hoveredAirport ? airportByIdent.get(hoveredAirport) ?? null : null;

  return (
    <div className="space-y-4">
      {/* Stats row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Airports visited</span>
              <MapPin className="size-3.5 text-primary" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {stats?.uniqueAirports ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>States / regions</span>
              <Globe2 className="size-3.5 text-primary" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {stats?.uniqueRegions ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Total distance</span>
              <Navigation className="size-3.5 text-primary" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {(stats?.totalDistanceNm ?? 0).toLocaleString("en-US")} NM
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Longest leg</span>
              <Route className="size-3.5 text-primary" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {stats?.longestLeg ? `${stats.longestLeg.distanceNm.toFixed(0)} NM` : "0 NM"}
            </div>
            {stats?.longestLeg ? (
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                {stats.longestLeg.from} to {stats.longestLeg.to}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Geodesic route canvas */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Compass className="size-4 text-primary" />
                Career flight route map
              </CardTitle>
              <CardDescription>
                Every airport and cross-country leg resolved from your logged ICAO identifiers.
                Click any airport to filter your logbook.
              </CardDescription>
            </div>
            {activeLeg ? (
              <Badge variant="secondary" className="tabular-nums">
                {activeLeg.from} to {activeLeg.to} · {activeLeg.distanceNm.toFixed(1)} NM ·{" "}
                {activeLeg.count} {activeLeg.count === 1 ? "leg" : "legs"}
              </Badge>
            ) : activeAp ? (
              <Badge variant="secondary" className="tabular-nums">
                {activeAp.ident} · {activeAp.name} ({activeAp.visits}{" "}
                {activeAp.visits === 1 ? "flight" : "flights"})
              </Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {airports.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 py-14 text-center">
              <Compass className="size-8 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium">No mapped airports yet</p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Add From and To ICAO codes (like KAPA and KCOS) on your flights to build your
                interactive route map and nautical-mile totals.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border bg-slate-950 text-slate-100">
              <svg
                viewBox={`0 0 ${projection.W} ${projection.H}`}
                className="block h-auto w-full select-none"
                role="img"
                aria-label="Career flight route map"
              >
                <defs>
                  <pattern
                    id="fl-map-grid"
                    width="40"
                    height="40"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 40 0 L 0 0 0 40"
                      fill="none"
                      stroke="rgba(148,163,184,0.12)"
                      strokeWidth="1"
                    />
                  </pattern>
                  <radialGradient id="fl-map-glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="rgba(56,189,248,0.18)" />
                    <stop offset="100%" stopColor="rgba(15,23,42,0)" />
                  </radialGradient>
                </defs>
                <rect width={projection.W} height={projection.H} fill="#0b1220" />
                <rect width={projection.W} height={projection.H} fill="url(#fl-map-grid)" />
                <rect width={projection.W} height={projection.H} fill="url(#fl-map-glow)" />

                {/* Curved geodesic legs */}
                {legs.map((leg) => {
                  const a = airportByIdent.get(leg.from);
                  const b = airportByIdent.get(leg.to);
                  if (!a || !b) return null;
                  const p1 = projection.project(a.lat, a.lon);
                  const p2 = projection.project(b.lat, b.lon);
                  const dx = p2.x - p1.x;
                  const dy = p2.y - p1.y;
                  const distPx = Math.hypot(dx, dy) || 1;
                  const curve = Math.min(48, distPx * 0.16);
                  const cx = (p1.x + p2.x) / 2 - (dy / distPx) * curve;
                  const cy = (p1.y + p2.y) / 2 + (dx / distPx) * curve;
                  const key = `${leg.from}-${leg.to}`;
                  const isActive = hoveredLeg === key;
                  return (
                    <g key={key}>
                      <path
                        d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                        fill="none"
                        stroke={isActive ? "#38bdf8" : "rgba(56,189,248,0.6)"}
                        strokeWidth={isActive ? 3 : Math.min(2.6, 1.3 + leg.count * 0.35)}
                        strokeLinecap="round"
                      />
                      <path
                        d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                        fill="none"
                        stroke="transparent"
                        strokeWidth="12"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredLeg(key)}
                        onMouseLeave={() => setHoveredLeg(null)}
                      />
                    </g>
                  );
                })}

                {/* Airport markers & labels */}
                {airports.map((ap) => {
                  const pt = projection.project(ap.lat, ap.lon);
                  const r = Math.min(7.5, 4 + Math.sqrt(ap.visits) * 1.1);
                  const isActive = hoveredAirport === ap.ident;
                  return (
                    <g
                      key={ap.ident}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredAirport(ap.ident)}
                      onMouseLeave={() => setHoveredAirport(null)}
                      onClick={() => onSelectAirport?.(ap.ident)}
                    >
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={r + 4}
                        fill={isActive ? "rgba(56,189,248,0.35)" : "rgba(56,189,248,0.16)"}
                      />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={r}
                        fill={isActive ? "#f8fafc" : "#38bdf8"}
                        stroke="#0b1220"
                        strokeWidth="1.5"
                      />
                      <text
                        x={pt.x}
                        y={pt.y - r - 6}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill="#e2e8f0"
                        style={{ pointerEvents: "none" }}
                      >
                        {ap.ident}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Top airports & legs */}
      {airports.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Airports visited ({airports.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {airports.slice(0, 8).map((ap) => (
                <button
                  key={ap.ident}
                  type="button"
                  onClick={() => onSelectAirport?.(ap.ident)}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/60"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">{ap.ident}</span>
                    <span className="ml-2 truncate text-muted-foreground">{ap.name}</span>
                  </div>
                  <Badge variant="outline" className="shrink-0 tabular-nums text-[11px]">
                    {ap.visits} {ap.visits === 1 ? "flight" : "flights"}
                  </Badge>
                </button>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Top routes ({legs.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {legs.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Log flights between two distinct airports to track cross-country routes and
                  nautical miles.
                </p>
              ) : (
                legs.slice(0, 8).map((leg) => (
                  <div
                    key={`${leg.from}-${leg.to}`}
                    className="flex items-center justify-between rounded-md px-2 py-1.5 text-xs"
                  >
                    <span className="font-medium">
                      {leg.from} to {leg.to}
                    </span>
                    <div className="flex items-center gap-2 tabular-nums text-muted-foreground">
                      <span>{leg.distanceNm.toFixed(1)} NM</span>
                      <Badge variant="secondary" className="text-[11px]">
                        {leg.count}x
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
