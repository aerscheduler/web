/**
 * Sample preview data for the Home / Overview Dashboard when a school has not
 * flown or billed yet.
 *
 * Rendered through the SAME VizMetric / VizLine / VizBar / VizList components
 * as live data, preserving each tile's real columns, currency, and time window.
 * Operational widgets (`Up next`, `Needs attention`) are never faked.
 */

import type { Visualization, VisualizationResult } from "@/types/dashboard";

function hasPositiveValue(totals: Record<string, unknown> | undefined | null): boolean {
  if (!totals) return false;
  return Object.values(totals).some((v) => typeof v === "number" && v > 0);
}

/**
 * True when all loaded non-widget report tiles on the board are empty (zeros/nulls
 * and no rows). That is the exact signal for a brand-new school or empty window.
 */
export function isDashboardReportDataEmpty(
  visualizations: Visualization[],
  results: Map<string, VisualizationResult>
): boolean {
  const reportVizzes = visualizations.filter((v) => v.viz !== "widget");
  if (reportVizzes.length === 0) return false;

  let loadedCount = 0;
  for (const viz of reportVizzes) {
    const res = results.get(viz.id);
    if (!res || res.error) continue;
    loadedCount += 1;
    if (hasPositiveValue(res.totals)) return false;
    if (res.rows.length > 0) return false;
  }
  return loadedCount > 0;
}

/** Build evenly spaced ISO date strings inside the real window so VizLine aligns cleanly. */
function windowDates(startIso: string, endIso: string, count = 6): string[] {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return ["2026-11-12", "2026-11-18", "2026-11-24", "2026-11-30", "2026-12-04", "2026-12-09"];
  }
  const span = end - start;
  return Array.from({ length: count }, (_, i) => {
    const t = start + Math.round((span * i) / (count - 1));
    return new Date(t).toISOString().slice(0, 10);
  });
}

const SAMPLE_METRIC_TOTALS: Record<string, { cur: number; prev: number }> = {
  // Operations / utilization (hours are in deci-hours or hours depending on column type;
  // server reports use deci-hours for `hours` columns, handled below)
  flights: { cur: 84, prev: 72 },
  flownHours: { cur: 126.4, prev: 110.8 },
  bookedHours: { cur: 146.0, prev: 131.5 },
  billedHours: { cur: 126.4, prev: 110.8 },
  efficiency: { cur: 0.85, prev: 0.82 },
  cancellations: { cur: 6, prev: 9 },
  // Revenue (money columns are integer cents)
  billed: { cur: 2_845_000, prev: 2_492_000 },
  collected: { cur: 2_610_000, prev: 2_215_000 },
  outstanding: { cur: 235_000, prev: 277_000 },
  collectionRate: { cur: 0.917, prev: 0.889 },
  revenue: { cur: 2_845_000, prev: 2_492_000 },
};

function sampleNumberFor(metric: string, colType?: string): { cur: number; prev: number } {
  const known = SAMPLE_METRIC_TOTALS[metric];
  if (known) {
    // `hours` columns in report-format expect deci-hours (10 = 1.0 h)
    if (colType === "hours" && known.cur < 500) {
      return { cur: Math.round(known.cur * 10), prev: Math.round(known.prev * 10) };
    }
    return known;
  }
  if (colType === "money") return { cur: 1_420_000, prev: 1_240_000 };
  if (colType === "percent") return { cur: 0.84, prev: 0.79 };
  if (colType === "hours") return { cur: 1_240, prev: 1_080 };
  return { cur: 42, prev: 36 };
}

/**
 * Overlay realistic sample figures onto an empty `VisualizationResult`, preserving
 * the real tile's column definitions, currency formatting, and date window.
 */
export function sampleResultFor(
  viz: Visualization,
  real: VisualizationResult | undefined
): VisualizationResult | undefined {
  if (!real || real.error || viz.viz === "widget") return real;

  const colTypeByKey = new Map(real.columns.map((c) => [c.key, c.type]));
  const totals: Record<string, number | null> = {};
  const previousTotals: Record<string, number | null> = {};

  for (const m of viz.metrics) {
    const pair = sampleNumberFor(m, colTypeByKey.get(m));
    totals[m] = pair.cur;
    previousTotals[m] = pair.prev;
  }

  if (viz.viz === "metric") {
    return {
      ...real,
      totals,
      previousTotals: real.comparison ? previousTotals : null,
    };
  }

  if (viz.viz === "line" && viz.dimension) {
    const dates = windowDates(real.window.startDate, real.window.endDate, 6);
    const prevDates = real.comparison
      ? windowDates(real.comparison.startDate, real.comparison.endDate, 6)
      : [];
    const weights = [0.13, 0.17, 0.15, 0.19, 0.16, 0.2];
    const prevWeights = [0.14, 0.15, 0.18, 0.16, 0.19, 0.18];

    const rows = dates.map((d, idx) => {
      const row: Record<string, unknown> = { [viz.dimension!]: d };
      for (const m of viz.metrics) {
        const pair = sampleNumberFor(m, colTypeByKey.get(m));
        row[m] = Math.round(pair.cur * weights[idx]);
      }
      return row;
    });

    const previousRows: Record<string, unknown>[] | null = real.comparison
      ? prevDates.map((d, idx) => {
          const row: Record<string, unknown> = { [viz.dimension!]: d };
          for (const m of viz.metrics) {
            const pair = sampleNumberFor(m, colTypeByKey.get(m));
            row[m] = Math.round(pair.prev * prevWeights[idx]);
          }
          return row;
        })
      : null;

    return {
      ...real,
      totals,
      previousTotals: real.comparison ? previousTotals : null,
      rows,
      previousRows,
    };
  }

  if ((viz.viz === "list" || viz.viz === "bar" || viz.viz === "table") && viz.dimension) {
    const isSim = viz.filters.some(
      (f) => f.key === "resourceKind" && String(f.value).toLowerCase() === "simulator"
    );
    const labels = isSim
      ? ["Redbird TD2", "Frasca AATD"]
      : ["N172SP · Cessna 172S", "N5218G · Cessna 172N", "N442PA · Piper PA-44", "N91XA · Cirrus SR20"];
    const shares = isSim ? [0.62, 0.38] : [0.34, 0.28, 0.22, 0.16];
    const scale = isSim ? 0.28 : 1;

    const rows = labels.map((label, idx) => {
      const row: Record<string, unknown> = { [viz.dimension!]: label };
      for (const m of viz.metrics) {
        const pair = sampleNumberFor(m, colTypeByKey.get(m));
        const val = pair.cur * scale * shares[idx];
        row[m] = colTypeByKey.get(m) === "percent" ? Number(val.toFixed(2)) : Math.round(val);
      }
      return row;
    });

    const listTotals: Record<string, number | null> = {};
    for (const m of viz.metrics) {
      listTotals[m] = rows.reduce((sum, r) => sum + (typeof r[m] === "number" ? (r[m] as number) : 0), 0);
    }

    return {
      ...real,
      totals: listTotals,
      previousTotals: real.comparison ? previousTotals : null,
      rows,
    };
  }

  return {
    ...real,
    totals,
    previousTotals: real.comparison ? previousTotals : null,
  };
}
