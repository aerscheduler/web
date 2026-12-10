// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import * as React from "react";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const tracked: Array<{ event: string; props?: Record<string, unknown> }> = [];
let mintCalls = 0;

vi.mock("./api", () => ({
  getToken: () => `x.${btoa(JSON.stringify({ orgId: 1 }))}.y`,
  isTokenExpired: () => false,
  tokenExpiresAt: () => Date.now() + 60 * 60 * 1000,
  api: () => {
    mintCalls += 1;
    return Promise.reject(new Error("network offline"));
  },
}));
vi.mock("./analytics", () => ({
  track: (event: string, props?: Record<string, unknown>) => {
    tracked.push({ event, props });
  },
}));
vi.mock("./env", () => ({ API_URL: "https://api.example.test" }));

import { useRealtime } from "./realtime";

describe("useRealtime offline and wake stability", () => {
  const origOnLine = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine");

  beforeEach(() => {
    vi.useFakeTimers();
    tracked.length = 0;
    mintCalls = 0;
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origOnLine) {
      Object.defineProperty(Navigator.prototype, "onLine", origOnLine);
    }
  });

  it("does not spin reconnect attempts or emit realtime_unstable while navigator.onLine is false", async () => {
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { unmount } = renderHook(() => useRealtime({ enabled: true, orgId: 1, channels: ["schedule"] }), {
      wrapper,
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });

    // Only the initial attempt fired; offline guard stopped backoff retries and telemetry noise.
    expect(mintCalls).toBe(1);
    expect(tracked.filter((t) => t.event === "realtime_unstable")).toHaveLength(0);
    unmount();
  });
});
