import { describe, expect, it } from "vitest";
import { isDashboardReportDataEmpty, sampleResultFor } from "./dashboard-sample";
import type { Visualization, VisualizationResult } from "@/types/dashboard";

const metricViz: Visualization = {
  id: "d-flights",
  title: "Flights",
  viz: "metric",
  reportId: "utilization",
  metrics: ["flights"],
  filters: [],
  range: "inherit",
  compare: "inherit",
  layout: { x: 0, y: 3, w: 3, h: 2 },
};

const lineViz: Visualization = {
  id: "d-hours-trend",
  title: "Booked and flown hours",
  viz: "line",
  reportId: "utilization",
  metrics: ["bookedHours", "flownHours"],
  dimension: "date",
  filters: [],
  range: "inherit",
  compare: "inherit",
  layout: { x: 0, y: 5, w: 6, h: 4 },
};

const widgetViz: Visualization = {
  id: "d-upcoming",
  title: "Up next",
  viz: "widget",
  widget: "upcoming",
  reportId: "",
  metrics: [],
  filters: [],
  range: "inherit",
  compare: "inherit",
  layout: { x: 0, y: 0, w: 6, h: 3 },
};

const emptyMetricResult: VisualizationResult = {
  id: "d-flights",
  viz: "metric",
  reportId: "utilization",
  window: { startDate: "2026-11-10T00:00:00.000Z", endDate: "2026-12-09T23:59:59.000Z" },
  comparison: { startDate: "2026-10-11T00:00:00.000Z", endDate: "2026-11-09T23:59:59.000Z" },
  columns: [{ key: "flights", label: "Flights", type: "number" }],
  rows: [],
  totals: { flights: 0 },
  previousRows: [],
  previousTotals: { flights: 0 },
};

const emptyLineResult: VisualizationResult = {
  id: "d-hours-trend",
  viz: "line",
  reportId: "utilization",
  window: { startDate: "2026-11-10T00:00:00.000Z", endDate: "2026-12-09T23:59:59.000Z" },
  comparison: { startDate: "2026-10-11T00:00:00.000Z", endDate: "2026-11-09T23:59:59.000Z" },
  columns: [
    { key: "date", label: "Date", type: "date" },
    { key: "bookedHours", label: "Booked", type: "hours" },
    { key: "flownHours", label: "Flown", type: "hours" },
  ],
  rows: [],
  totals: { bookedHours: 0, flownHours: 0 },
  previousRows: [],
  previousTotals: { bookedHours: 0, flownHours: 0 },
};

describe("dashboard sample preview", () => {
  it("treats all-zero report tiles as empty while ignoring widget tiles", () => {
    const results = new Map<string, VisualizationResult>([
      ["d-flights", emptyMetricResult],
      ["d-hours-trend", emptyLineResult],
    ]);
    expect(isDashboardReportDataEmpty([widgetViz, metricViz, lineViz], results)).toBe(true);
  });

  it("retires sample preview as soon as any real report metric is positive", () => {
    const results = new Map<string, VisualizationResult>([
      ["d-flights", { ...emptyMetricResult, totals: { flights: 1 } }],
      ["d-hours-trend", emptyLineResult],
    ]);
    expect(isDashboardReportDataEmpty([widgetViz, metricViz, lineViz], results)).toBe(false);
  });

  it("populates sample metric and line results using deci-hours for hours columns", () => {
    const sampleMetric = sampleResultFor(metricViz, emptyMetricResult);
    expect(sampleMetric?.totals.flights).toBeGreaterThan(0);
    expect(sampleMetric?.previousTotals?.flights).toBeGreaterThan(0);

    const sampleLine = sampleResultFor(lineViz, emptyLineResult);
    expect(sampleLine?.rows).toHaveLength(6);
    expect(sampleLine?.previousRows).toHaveLength(6);
    // Hours columns are deci-hours (126.4 h -> 1264)
    expect(sampleLine?.totals.flownHours).toBe(1264);
  });
});
