import { test, expect } from "@playwright/test";
import { ACCOUNTS, TEST_PASSWORD, apiProxyTarget } from "../helpers/env";
import { cleanupE2eReservations } from "../helpers/api";
import { dismissCookieBanner } from "../helpers/reservation-form";

async function studentToken(request: Parameters<Parameters<typeof test>[1]>[0]["request"]) {
  const base = apiProxyTarget().replace(/\/$/, "");
  const auth = await request.post(`${base}/auth/`, {
    data: { email: ACCOUNTS.student, password: TEST_PASSWORD },
  });
  expect(auth.ok(), `Student auth failed: ${auth.status()}`).toBeTruthy();
  const body = await auth.json();
  return {
    base,
    token: body.auth.accessToken as string,
  };
}

test.describe("Student experience suite (Features 1 to 4)", () => {
  test.use({ storageState: ".auth/student.json" });

  test.afterAll(async ({ request }) => {
    await cleanupE2eReservations(request);
  });

  test("Feature 1: /me/flight-log API, CSV exports, Home card, and /me/logbook UI", async ({
    page,
    request,
  }) => {
    const { base, token } = await studentToken(request);
    const headers = { Authorization: `Bearer ${token}` };

    const logRes = await request.get(`${base}/me/flight-log`, { headers });
    expect(logRes.ok(), `GET /me/flight-log failed: ${logRes.status()}`).toBeTruthy();
    const logJson = await logRes.json();
    expect(logJson.data.summary).toBeDefined();
    expect(typeof logJson.data.summary.totalTenths).toBe("number");
    expect(Array.isArray(logJson.data.entries)).toBeTruthy();
    expect(Array.isArray(logJson.data.byAircraft)).toBeTruthy();

    const ffRes = await request.get(`${base}/me/flight-log/export?format=foreflight`, { headers });
    expect(ffRes.ok()).toBeTruthy();
    expect(ffRes.headers()["content-type"]).toContain("text/csv");
    const ffText = await ffRes.text();
    expect(ffText).toContain("ForeFlight Logbook Import");
    expect(ffText).toContain("Flights Table");

    const mfbRes = await request.get(`${base}/me/flight-log/export?format=myflightbook`, { headers });
    expect(mfbRes.ok()).toBeTruthy();
    const mfbText = await mfbRes.text();
    expect(mfbText).toContain("Total Flight Time");

    await page.goto("/me");
    await dismissCookieBanner(page);
    await expect(page.getByText(/My hours/i).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/me/logbook");
    await dismissCookieBanner(page);
    await expect(page.getByRole("heading", { name: /^Flight log$/i })).toBeVisible({
      timeout: 20_000,
    });
    if ((logJson.data.entries as unknown[]).length > 0) {
      await expect(page.getByRole("textbox", { name: /Search flight log/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /Filters/i })).toBeVisible();
    }
  });

  test("Feature 2: /me/open-slots API and Find next open flight card on /me/book", async ({
    page,
    request,
  }) => {
    const { base, token } = await studentToken(request);
    const headers = { Authorization: `Bearer ${token}` };

    const slotsRes = await request.get(`${base}/me/open-slots?type=solo&durationMinutes=60&days=7`, {
      headers,
    });
    expect(slotsRes.ok(), `GET /me/open-slots failed: ${slotsRes.status()}`).toBeTruthy();
    const slotsJson = await slotsRes.json();
    expect(Array.isArray(slotsJson.data.slots)).toBeTruthy();
    expect(slotsJson.data.meta.type).toBe("solo");
    expect(slotsJson.data.meta.durationMinutes).toBe(60);

    await page.goto("/me/book");
    await dismissCookieBanner(page);
    const finder = page.getByTestId("find-open-slot-card");
    await expect(finder).toBeVisible({ timeout: 20_000 });
    await expect(finder.getByRole("button", { name: /^Refresh$/i })).toHaveCount(0);
    await expect(finder.getByRole("textbox", { name: /Search open flight slots/i })).toBeVisible();
    await finder.getByRole("button", { name: /Filters/i }).click();
    await expect(page.getByRole("menuitem", { name: /Flight type/i })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("Feature 3: /reservations/:id/companion API and Pre-flight companion card on booking page", async ({
    page,
    request,
  }) => {
    const { base, token } = await studentToken(request);
    const headers = { Authorization: `Bearer ${token}` };

    // Use open-slots to grab a valid solo slot and create a real reservation
    const slotsRes = await request.get(`${base}/me/open-slots?type=solo&durationMinutes=60&days=14`, {
      headers,
    });
    expect(slotsRes.ok()).toBeTruthy();
    const slotsJson = await slotsRes.json();
    const firstSlot = slotsJson.data.slots[0] as
      | { start: string; end: string; resourceId: number | null; locationId: number | null }
      | undefined;

    if (firstSlot && firstSlot.resourceId) {
      const marker = `E2E-companion-${Date.now()}`;
      const createRes = await request.post(`${base}/reservations`, {
        headers,
        data: {
          title: marker,
          type: "solo",
          start: firstSlot.start,
          end: firstSlot.end,
          resource: { id: firstSlot.resourceId },
          location: firstSlot.locationId ? { id: firstSlot.locationId } : undefined,
          notes: marker,
          timeZoneName: "America/Denver",
        },
      });

      if (createRes.ok()) {
        const created = await createRes.json();
        const reservationId = (created.data?.id ?? created.id) as number;
        expect(reservationId).toBeGreaterThan(0);

        const compRes = await request.get(`${base}/reservations/${reservationId}/companion`, {
          headers,
        });
        expect(compRes.ok(), `GET /reservations/:id/companion failed: ${compRes.status()}`).toBeTruthy();
        const compJson = await compRes.json();
        expect(compJson.data.phase).toBe("preflight");
        expect(compJson.data.aircraftReadiness).toBeTruthy();

        await page.goto(`/schedule/reservations/${reservationId}`);
        await dismissCookieBanner(page);
        await expect(page.getByText(/Aircraft readiness/i)).toBeVisible({ timeout: 20_000 });
      }
    }

    const badRes = await request.get(`${base}/reservations/99999999/companion`, { headers });
    expect([403, 404]).toContain(badRes.status());
  });

  test("Feature 4: /me/faa-goal API and Part 61 FAA Goal Tracker on /me/training", async ({
    page,
    request,
  }) => {
    const { base, token } = await studentToken(request);
    const headers = { Authorization: `Bearer ${token}` };

    const goalRes = await request.get(
      `${base}/me/faa-goal?certificate=private_pilot&priorTotalTenths=125&priorDualTenths=80&priorSoloTenths=20`,
      { headers },
    );
    expect(goalRes.ok(), `GET /me/faa-goal failed: ${goalRes.status()}`).toBeTruthy();
    const goalJson = await goalRes.json();
    expect(goalJson.data.certificate).toBe("private_pilot");
    expect(goalJson.data.citation).toContain("61.109");
    const totalReq = (goalJson.data.requirements as Array<{ key: string; targetTenths: number; priorTenths: number }>).find(
      (r) => r.key === "total",
    );
    expect(totalReq?.targetTenths).toBe(400);
    expect(totalReq?.priorTenths).toBe(125);

    await page.goto("/me/training");
    await dismissCookieBanner(page);
    await expect(page.getByRole("heading", { name: /^My training$/i })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/14 CFR §61\.109|Part 61/i).first()).toBeVisible({
      timeout: 20_000,
    });
  });
});
