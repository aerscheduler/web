import crypto from "crypto";
import { test, expect } from "@playwright/test";
import { ACCOUNTS, TEST_PASSWORD, apiProxyTarget } from "../helpers/env";
import { dismissCookieBanner } from "../helpers/reservation-form";

async function loginApi(
  request: Parameters<Parameters<typeof test>[1]>[0]["request"],
  email: string,
  password = TEST_PASSWORD
) {
  const base = apiProxyTarget().replace(/\/$/, "");
  const auth = await request.post(`${base}/auth/`, { data: { email, password } });
  expect(auth.ok(), `Auth failed for ${email}: ${auth.status()}`).toBeTruthy();
  const body = await auth.json();
  return {
    base,
    token: body.auth.accessToken as string,
  };
}

test.describe("Flight Log Pro (Manual CRUD, CSV import/dedup, Currency, IACRA 8710, CFI signature lock)", () => {
  test.use({ storageState: ".auth/student.json" });

  const createdIds: number[] = [];

  test.afterAll(async ({ request }) => {
    const { base, token } = await loginApi(request, ACCOUNTS.student);
    const headers = { Authorization: `Bearer ${token}` };
    for (const id of createdIds) {
      await request.delete(`${base}/me/flight-log/entries/${id}`, { headers }).catch(() => {});
    }
  });

  test("logs a manual flight in UI, verifies FAA Currency and IACRA 8710-1, and imports ForeFlight CSV with dedup", async ({
    page,
    request,
  }) => {
    const { base, token } = await loginApi(request, ACCOUNTS.student);
    const headers = { Authorization: `Bearer ${token}` };

    await page.goto("/me/logbook");
    await dismissCookieBanner(page);
    await expect(page.getByRole("heading", { name: /^Flight log$/i })).toBeVisible({
      timeout: 20_000,
    });

    // 1. Create a manual flight via the UI dialog
    const createPromise = page.waitForResponse(
      (r) => r.url().includes("/me/flight-log/entries") && r.request().method() === "POST"
    );
    await page.getByRole("button", { name: /^Log flight$/i }).click();
    await expect(page.getByRole("heading", { name: /Log a flight/i })).toBeVisible();

    await page.getByLabel("Tail / Ident").fill("N918FL");
    await page.getByLabel("Make & model").fill("Cessna 172S");
    await page.getByLabel("From (ICAO)").fill("KAPA");
    await page.getByLabel("To (ICAO)").fill("KCOS");
    await page.getByLabel("Route").fill("KAPA KCOS KAPA");
    await page.getByLabel("Total", { exact: true }).fill("2.2");
    await page.getByLabel("PIC", { exact: true }).fill("2.2");
    await page.getByLabel("Night", { exact: true }).fill("1.1");
    await page.getByLabel("Cross-country", { exact: true }).fill("2.2");
    await page.getByLabel("Day FS Ldg", { exact: true }).fill("3");
    await page.getByLabel("Night FS Ldg", { exact: true }).fill("3");
    await page.getByLabel("IFR Holds", { exact: true }).fill("1");
    await page.getByLabel("Remarks", { exact: true }).fill("E2E-FlightLogPro manual flight");
    await page.getByRole("button", { name: /^Log flight$/i }).last().click();

    const createRes = await createPromise;
    expect(createRes.status()).toBe(201);
    const createBody = await createRes.json();
    const manualId = createBody.data.logEntryId as number;
    expect(manualId).toBeGreaterThan(0);
    createdIds.push(manualId);

    // Verify new flight appears in the list
    await expect(page.getByText("N918FL").first()).toBeVisible({ timeout: 15_000 });

    // 2. Check FAA Currency tab reflects the 3 day + 3 night landings
    await page.getByRole("button", { name: /FAA Currency/i }).click();
    const passengerClass = page.getByRole("region", { name: "Airplane Single-Engine Land" });
    await expect(passengerClass.getByText(/Day VFR Passenger/i)).toBeVisible();
    await expect(passengerClass.getByText(/Night VFR Passenger/i)).toBeVisible();
    await expect(passengerClass.getByText("Current", { exact: true }).first()).toBeVisible();

    // 3. Check IACRA 8710-1 tab displays ASEL totals + Print checkride binder works under print media
    await page.getByRole("button", { name: /IACRA 8710-1/i }).click();
    await expect(page.getByText(/IACRA Form 8710-1 Aeronautical Experience/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Print checkride binder/i })).toBeVisible();
    await expect(page.getByText("ASEL").first()).toBeVisible();

    await page.emulateMedia({ media: "print" });
    await expect(page.locator("[data-print-binder]")).toBeVisible();
    await expect(page.getByText(/Pilot Flight Logbook/i)).toBeVisible();
    await page.emulateMedia({ media: "screen" });

    // 4. Import ForeFlight CSV via API dryRun -> commit -> dedup check
    const uniqueTail = `N${Date.now().toString().slice(-4)}E`;
    const sampleCsv = [
      "ForeFlight Logbook Import",
      "Flights Table",
      "Date,AircraftID,From,To,Route,TotalTime,PIC,Night,CrossCountry,DayLandingsFullStop,Holds,Approach1,PilotComments",
      `2026-11-18,${uniqueTail},KAPA,KBJC,KAPA KBJC,1.5,1.5,0,1.5,2,1,2;ILS;35R;KAPA;,E2E-FlightLogPro CSV import`,
    ].join("\r\n");

    const dryRunRes = await request.post(`${base}/me/flight-log/import`, {
      headers,
      data: { csv: sampleCsv, dryRun: true },
    });
    expect(dryRunRes.ok()).toBeTruthy();
    const dryBody = await dryRunRes.json();
    expect(dryBody.data.detectedFormat).toBe("foreflight");
    expect(dryBody.data.importedCount).toBe(1);
    expect(dryBody.data.skippedDuplicates).toBe(0);

    const commitRes = await request.post(`${base}/me/flight-log/import`, {
      headers,
      data: { csv: sampleCsv, dryRun: false },
    });
    expect(commitRes.ok()).toBeTruthy();
    const commitBody = await commitRes.json();
    expect(commitBody.data.importedCount).toBe(1);

    // Re-importing the exact same CSV must skip as duplicate
    const dedupRes = await request.post(`${base}/me/flight-log/import`, {
      headers,
      data: { csv: sampleCsv, dryRun: false },
    });
    expect(dedupRes.ok()).toBeTruthy();
    const dedupBody = await dedupRes.json();
    expect(dedupBody.data.importedCount).toBe(0);
    expect(dedupBody.data.skippedDuplicates).toBe(1);

    // Clean up imported row
    const afterImport = await request.get(`${base}/me/flight-log`, { headers });
    const afterJson = await afterImport.json();
    const importedRow = (afterJson.data.entries as Array<{ tailNumber?: string; logEntryId?: number }>).find(
      (e) => e.tailNumber === uniqueTail
    );
    if (importedRow?.logEntryId) createdIds.push(importedRow.logEntryId);
  });

  test("enforces 14 CFR §61.51(h) CFI digital signature workflow and immutability lock", async ({
    request,
  }) => {
    const student = await loginApi(request, ACCOUNTS.student);
    const instructor = await loginApi(request, ACCOUNTS.instructor);
    const studentHeaders = { Authorization: `Bearer ${student.token}` };
    const cfiHeaders = { Authorization: `Bearer ${instructor.token}` };

    // Student logs a dual flight
    const created = await request.post(`${student.base}/me/flight-log/entries`, {
      headers: studentHeaders,
      data: {
        date: "2026-12-08",
        flightType: "dual",
        tailNumber: "N172TS",
        categoryClass: "ASEL",
        totalTenths: 14,
        dualReceivedTenths: 14,
        remarks: "E2E-SigTest dual maneuvers",
      },
    });
    expect(created.status()).toBe(201);
    const entryId = (await created.json()).data.logEntryId as number;

    // Student requests CFI signature
    const reqSig = await request.post(
      `${student.base}/me/flight-log/entries/${entryId}/request-signature`,
      { headers: studentHeaders }
    );
    expect(reqSig.ok()).toBeTruthy();

    // Student cannot self-sign (403)
    const selfSign = await request.post(`${student.base}/me/flight-log/entries/${entryId}/sign`, {
      headers: studentHeaders,
      data: { certificateNumber: "FAKE123" },
    });
    expect(selfSign.status()).toBe(403);

    // Instructor sees it in pending queue
    const pendingRes = await request.get(`${instructor.base}/me/flight-log/pending-signatures`, {
      headers: cfiHeaders,
    });
    expect(pendingRes.ok()).toBeTruthy();
    const pendingList = (await pendingRes.json()).data as Array<{ logEntryId: number }>;
    expect(pendingList.some((p) => p.logEntryId === entryId)).toBeTruthy();

    // Fetch instructor PIN (or set one for E2E if school requires PIN sign-off)
    const pinRes = await request.get(`${instructor.base}/users/pin`, { headers: cfiHeaders });
    let cfiPin = pinRes.ok() ? ((await pinRes.json()).data as string | null) : null;
    if (!cfiPin) {
      const setPinRes = await request.patch(`${instructor.base}/users/pin`, {
        headers: cfiHeaders,
        data: { pin: "2468" },
      });
      expect(setPinRes.ok(), `Failed to set instructor PIN: ${setPinRes.status()}`).toBeTruthy();
      cfiPin = "2468";
    }

    // Instructor signs the entry
    const signed = await request.post(`${instructor.base}/me/flight-log/entries/${entryId}/sign`, {
      headers: cfiHeaders,
      data: {
        certificateNumber: "3918274CFI",
        certificateExpiry: "2028-12-31",
        instructorRemarks: "Satisfactory maneuvers",
        pin: cfiPin,
      },
    });
    const signedText = await signed.text();
    expect(signed.ok(), `CFI sign failed: ${signed.status()} ${signedText}`).toBeTruthy();
    const signedBody = JSON.parse(signedText);
    expect(signedBody.data.signature.signerCertificateNumber).toBe("3918274CFI");

    // Signed entry refuses hour edits (409) and refuses deletion (409)
    const editHours = await request.patch(`${student.base}/me/flight-log/entries/${entryId}`, {
      headers: studentHeaders,
      data: { totalTenths: 99 },
    });
    expect(editHours.status()).toBe(409);

    const delSigned = await request.delete(`${student.base}/me/flight-log/entries/${entryId}`, {
      headers: studentHeaders,
    });
    expect(delSigned.status()).toBe(409);

    // Updating personal remarks still succeeds (200)
    const editRemarks = await request.patch(`${student.base}/me/flight-log/entries/${entryId}`, {
      headers: studentHeaders,
      data: { remarks: "E2E-SigTest updated personal note after signing" },
    });
    expect(editRemarks.ok()).toBeTruthy();
  });
});

test.describe("Org-less Personal Pilot onboarding and standalone flight log", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("brand-new user can choose Personal Flight Log with no organization, log flights, view Part 61 goals, stay zero-400, and connect Personal Pilot MCP", async ({
    page,
    request,
  }) => {
    const failedApiRequests: string[] = [];
    page.on("response", (res) => {
      if (res.url().includes("/api/") && res.status() >= 400) {
        failedApiRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`);
      }
    });

    const uniqueEmail = `e2e-pilot-${Date.now()}@example.com`;
    await page.goto("/signup");
    await dismissCookieBanner(page);

    await page.getByLabel(/Full name|Name/i).first().fill("E2E Personal Pilot");
    await page.getByLabel(/Email/i).first().fill(uniqueEmail);
    await page.getByLabel(/^Password$/i).first().fill("PilotTest123!");
    await page.getByRole("button", { name: /Create account|Sign up/i }).click();

    await page.waitForURL(/\/onboarding/, { timeout: 20_000 });
    await expect(page.getByText(/I'm tracking my personal flight log/i)).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: /I'm tracking my personal flight log/i }).click();
    await page.waitForURL(/\/me\/logbook/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /^Flight log$/i })).toBeVisible({
      timeout: 15_000,
    });

    // Log a personal flight with zero organizations
    await page.getByRole("button", { name: /Log first flight|Log flight/i }).first().click();
    await page.getByLabel("Tail / Ident").fill("N442PP");
    await page.getByLabel("Total", { exact: true }).fill("3.0");
    await page.getByLabel("PIC", { exact: true }).fill("3.0");
    await page.getByLabel("Solo", { exact: true }).fill("3.0");
    await page.getByLabel("Cross-country", { exact: true }).fill("3.0");
    await page.getByRole("button", { name: /^Log flight$/i }).last().click();

    await expect(page.getByText("N442PP").first()).toBeVisible({ timeout: 15_000 });

    // Verify Part 61 goals AND Endorsements tab render cleanly without infinite skeleton or 400s
    await page.goto("/me/training");
    await expect(page.getByText(/Part 61|Private Pilot/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("3.0").first()).toBeVisible({ timeout: 15_000 });

    await page.goto("/me/training?tab=endorsements");
    await expect(page.getByText(/No school endorsements yet/i)).toBeVisible({ timeout: 15_000 });

    // Verify BOTH Profile and Security tabs render cleanly with zero 400s and Connected AI apps
    await page.goto("/me/profile");
    await expect(page.getByRole("heading", { name: /Profile & account/i })).toBeVisible({ timeout: 15_000 });
    await page.goto("/me/profile?tab=security");
    await expect(page.getByText("Connected AI apps", { exact: true })).toBeVisible({ timeout: 15_000 });

    // Verify zero 4xx/5xx API requests leaked from AppShell/Topbar/MessagesDock/Profile
    expect(failedApiRequests, `Unexpected 4xx/5xx API calls for org-less pilot`).toEqual([]);

    // Verify navigating back to "/" lands on /me/logbook (persisted Personal Pilot mode)
    await page.goto("/");
    await page.waitForURL(/\/me\/logbook/, { timeout: 15_000 });

    // Verify smart prefill populates last-flown tail when opening Log a flight again
    await page.getByRole("button", { name: /^Log flight$/i }).click();
    await expect(page.getByLabel("Tail / Ident")).toHaveValue("N442PP");
    await page.keyboard.press("Escape");

    // End-to-end Personal Pilot Global Search + OAuth 2.1 + MCP flow!
    const { base, token } = await loginApi(request, uniqueEmail, "PilotTest123!");
    const searchRes = await request.get(`${base}/search`, {
      headers: { Authorization: `Bearer ${token}` },
      params: { q: "N442PP" },
    });
    expect(searchRes.ok()).toBeTruthy();
    const searchJson = await searchRes.json();
    expect(
      (searchJson.data.results as Array<{ type: string; title: string }>).some(
        (r) => r.type === "flight_log" && r.title.includes("N442PP")
      )
    ).toBe(true);
    const goalRes = await request.get(`${base}/me/faa-goal`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(goalRes.ok()).toBeTruthy();
    const goalJson = await goalRes.json();
    expect(goalJson.data.logged.totalTenths).toBe(30);

    // Register an MCP client, start PKCE OAuth, render consent UI, approve, exchange token, call /mcp
    const regRes = await request.post(`${base}/oauth/register`, {
      data: {
        client_name: "E2E Pilot Assistant",
        redirect_uris: ["http://127.0.0.1:49876/callback"],
        token_endpoint_auth_method: "none",
      },
    });
    expect(regRes.status()).toBe(201);
    const client = await regRes.json();

    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const authzRes = await request.get(`${base}/oauth/authorize`, {
      maxRedirects: 0,
      params: {
        client_id: client.client_id,
        redirect_uri: "http://127.0.0.1:49876/callback",
        response_type: "code",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "e2e-state",
      },
    });
    expect(authzRes.status()).toBe(302);
    const location = authzRes.headers()["location"];
    const signedRequest = new URL(location).searchParams.get("request")!;
    expect(signedRequest).toBeTruthy();

    // Open real consent screen in browser and verify Personal Pilot copy + enabled Allow button
    await page.goto(`/oauth/authorize?request=${encodeURIComponent(signedRequest)}`);
    await expect(page.getByRole("heading", { name: /Connect E2E Pilot Assistant/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/personal flight log/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Allow$/i })).toBeEnabled();

    // Approve via API (organizationId: null) so browser doesn't navigate to unreachable loopback callback
    const decideRes = await request.post(`${base}/oauth/authorize/decision`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { request: signedRequest, organizationId: null, approve: true },
    });
    expect(decideRes.ok()).toBeTruthy();
    const redirectTo = (await decideRes.json()).data.redirectTo as string;
    const authCode = new URL(redirectTo).searchParams.get("code")!;
    expect(authCode).toMatch(/^aoa_/);

    // Exchange code for MCP access token
    const tokenRes = await request.post(`${base}/oauth/token`, {
      form: {
        grant_type: "authorization_code",
        client_id: client.client_id,
        code: authCode,
        code_verifier: verifier,
        redirect_uri: "http://127.0.0.1:49876/callback",
      },
    });
    expect(tokenRes.ok()).toBeTruthy();
    const mcpAccessToken = (await tokenRes.json()).access_token as string;

    // List MCP tools: personal logbook + FAA goal tools present, school dispatch tools absent
    const toolsRes = await request.post(`${base}/mcp`, {
      headers: { Authorization: `Bearer ${mcpAccessToken}` },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    });
    expect(toolsRes.ok()).toBeTruthy();
    const toolsJson = await toolsRes.json();
    const toolNames = (toolsJson.result.tools as Array<{ name: string }>).map((t) => t.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        "getMyFlightLog",
        "createMyFlightLogEntry",
        "updateMyFlightLogEntry",
        "getMyFaaGoal",
      ])
    );
    expect(toolNames).not.toContain("listReservations");
    expect(toolNames).not.toContain("createReservation");

    // Call getMyFlightLog over MCP and verify N442PP is returned!
    const callRes = await request.post(`${base}/mcp`, {
      headers: { Authorization: `Bearer ${mcpAccessToken}` },
      data: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "getMyFlightLog", arguments: {} },
      },
    });
    expect(callRes.ok()).toBeTruthy();
    const callJson = await callRes.json();
    expect(callJson.result.isError).not.toBe(true);
    expect(JSON.stringify(callJson.result)).toContain("N442PP");
  });
});

test.describe("Flight Log Wave 2 (DPE Audit, Route Map, LogTen/Garmin import, External CFI Sign Link)", () => {
  test.use({ storageState: ".auth/student.json" });

  const createdIds: number[] = [];

  test.afterAll(async ({ request }) => {
    const { base, token } = await loginApi(request, ACCOUNTS.student);
    const headers = { Authorization: `Bearer ${token}` };
    for (const id of createdIds) {
      await request.delete(`${base}/me/flight-log/entries/${id}`, { headers }).catch(() => {});
    }
  });

  test("runs DPE Audit, renders Route Map, imports LogTen TSV & Garmin CSV, and completes external CFI sign-off end-to-end", async ({
    page,
    browser,
    request,
  }) => {
    const { base, token } = await loginApi(request, ACCOUNTS.student);
    const headers = { Authorization: `Bearer ${token}` };

    // 1. Create an unsigned dual flight (KAPA -> KBOI) + second XC leg (KAPA -> KCUH) so DPE Audit & Route Map shine
    const dualRes = await request.post(`${base}/me/flight-log/entries`, {
      headers,
      data: {
        date: "2026-12-09",
        flightType: "dual",
        tailNumber: "N882W2",
        makeModel: "Cessna 172S",
        categoryClass: "ASEL",
        departureIcao: "KAPA",
        destinationIcao: "KBOI",
        route: "KAPA KBOI",
        totalTenths: 18,
        dualReceivedTenths: 18,
        crossCountryTenths: 0,
        dayTakeoffs: 1,
        dayLandingsFullStop: 1,
      },
    });
    expect(dualRes.status()).toBe(201);
    const dualId = (await dualRes.json()).data.logEntryId as number;
    createdIds.push(dualId);

    const leg2Res = await request.post(`${base}/me/flight-log/entries`, {
      headers,
      data: {
        date: "2026-12-06",
        flightType: "solo",
        tailNumber: "N882W2",
        makeModel: "Cessna 172S",
        categoryClass: "ASEL",
        departureIcao: "KAPA",
        destinationIcao: "KCUH",
        route: "KAPA KCUH",
        totalTenths: 32,
        picTenths: 32,
        soloTenths: 32,
        crossCountryTenths: 32,
        dayTakeoffs: 1,
        dayLandingsFullStop: 1,
        remarks: "Solo cross-country to Cushing",
      },
    });
    expect(leg2Res.status()).toBe(201);
    createdIds.push((await leg2Res.json()).data.logEntryId as number);

    // 2. Open /me/logbook and check DPE Audit tab + click Review entry
    await page.goto("/me/logbook");
    await dismissCookieBanner(page);
    await expect(page.getByRole("heading", { name: /^Flight log$/i })).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("button", { name: /DPE Audit/i }).click();
    await expect(page.getByText(/DPE Pre-Checkride Audit/i)).toBeVisible();
    await expect(page.getByText(/Dual training missing CFI signature/i).first()).toBeVisible();
    if (process.env.WAVE2_SHOT_DIR) {
      await page.waitForTimeout(450);
      await page.screenshot({
        path: `${process.env.WAVE2_SHOT_DIR}/web-11-dpe-audit-desktop.png`,
        animations: "disabled",
      });
    }
    await page.getByRole("button", { name: /Review entry/i }).first().click();
    await expect(page.getByRole("heading", { name: /Edit flight/i })).toBeVisible();
    await expect(page.getByText(/Qualifies for 50 NM XC/i)).toBeVisible({ timeout: 10_000 });
    if (process.env.WAVE2_SHOT_DIR) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: `${process.env.WAVE2_SHOT_DIR}/web-13-entry-distance-xc-desktop.png`,
        animations: "disabled",
      });
    }
    await page.keyboard.press("Escape");

    // 3. Open Route Map tab and verify interactive Leaflet geodesic route between KAPA, KBOI, and KCUH renders cleanly
    await page.getByRole("button", { name: /Route Map/i }).click();
    await expect(page.getByText(/Career flight route map/i).first()).toBeVisible();
    await expect(page.locator(".leaflet-container")).toBeVisible({ timeout: 10_000 });
    if (process.env.WAVE2_SHOT_DIR) {
      await page.waitForTimeout(1500);
      await page.screenshot({
        path: `${process.env.WAVE2_SHOT_DIR}/web-12-route-map-desktop.png`,
        animations: "disabled",
      });
    }

    // 4. Verify Distance endpoint calculates exact NM + 50 NM XC eligibility for KAPA -> KBOI
    const distRes = await request.get(`${base}/me/flight-log/distance`, {
      headers,
      params: { from: "KAPA", to: "KBOI" },
    });
    expect(distRes.ok()).toBeTruthy();
    const distJson = await distRes.json();
    expect(distJson.data.distanceNm).toBeGreaterThan(500);
    expect(distJson.data.qualifiesFor50NmXc).toBe(true);

    // 5. Verify LogTen Pro TSV & Garmin Pilot CSV auto-detection via import dryRun
    const logTenTsv = [
      "flight_flightDate\taircraft_aircraftID\taircraftType_model\tflight_from\tflight_to\tflight_totalTime\tflight_pic\tflight_remarks",
      "2026-11-10\tN771LT\tC172\tKAPA\tKCOS\t1.3\t1.3\tE2E-LogTen import",
    ].join("\n");
    const ltDry = await request.post(`${base}/me/flight-log/import`, {
      headers,
      data: { csv: logTenTsv, dryRun: true },
    });
    expect(ltDry.ok()).toBeTruthy();
    expect((await ltDry.json()).data.detectedFormat).toBe("logten");

    const garminCsv = [
      "Date,Aircraft Ident,Aircraft Type,Departure,Destination,Total Time,PIC,Cross Country,Remarks",
      "2026-11-12,N772GP,SR22,KAPA,KPUB,1.6,1.6,1.6,E2E-Garmin import",
    ].join("\n");
    const gpDry = await request.post(`${base}/me/flight-log/import`, {
      headers,
      data: { csv: garminCsv, dryRun: true },
    });
    expect(gpDry.ok()).toBeTruthy();
    expect((await gpDry.json()).data.detectedFormat).toBe("garmin");

    // 6. Bait-and-switch protection: create link, edit hours, verify token is invalidated
    const baitRes = await request.post(`${base}/me/flight-log/entries`, {
      headers,
      data: {
        date: "2026-12-07",
        flightType: "dual",
        tailNumber: "N883W2",
        categoryClass: "ASEL",
        totalTenths: 10,
        dualReceivedTenths: 10,
      },
    });
    expect(baitRes.status()).toBe(201);
    const baitId = (await baitRes.json()).data.logEntryId as number;
    createdIds.push(baitId);

    const baitLinkRes = await request.post(
      `${base}/me/flight-log/entries/${baitId}/external-sign-link`,
      { headers, data: {} }
    );
    expect(baitLinkRes.ok()).toBeTruthy();
    const baitUrl = (await baitLinkRes.json()).data.url as string;
    const baitToken = baitUrl.split("/sign-flight/")[1]!;

    // Edit hours -> must revoke token
    const tamperRes = await request.patch(`${base}/me/flight-log/entries/${baitId}`, {
      headers,
      data: { totalTenths: 25 },
    });
    expect(tamperRes.ok()).toBeTruthy();
    const stalePreview = await request.get(`${base}/public/flight-log/sign/${baitToken}`);
    expect(stalePreview.status()).toBe(404);

    // 7. Full end-to-end External CFI Sign-Off in an unauthenticated browser context!
    const linkRes = await request.post(
      `${base}/me/flight-log/entries/${dualId}/external-sign-link`,
      { headers, data: {} }
    );
    expect(linkRes.ok()).toBeTruthy();
    const externalUrl = (await linkRes.json()).data.url as string;
    const extToken = externalUrl.split("/sign-flight/")[1]!;
    expect(extToken.length).toBeGreaterThan(20);

    const cfiContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const cfiPage = await cfiContext.newPage();
    await cfiPage.goto(`/sign-flight/${extToken}`);
    await dismissCookieBanner(cfiPage);

    await expect(cfiPage.getByRole("heading", { name: /Sign flight log entry/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(cfiPage.getByText("N882W2")).toBeVisible();

    await cfiPage.getByLabel(/Instructor full name/i).fill("Capt. Morgan CFI");
    await cfiPage.getByLabel(/CFI certificate/i).fill("9944123CFI");
    await cfiPage.getByLabel(/Training description/i).fill("Excellent cross-country navigation");
    if (process.env.WAVE2_SHOT_DIR) {
      await cfiPage.screenshot({
        path: `${process.env.WAVE2_SHOT_DIR}/web-14-external-cfi-sign-desktop.png`,
        fullPage: true,
        animations: "disabled",
      });
    }
    await cfiPage.getByRole("button", { name: /Sign & lock entry/i }).click();

    await expect(
      cfiPage.getByRole("heading", { name: /Flight log entry signed and locked/i })
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      cfiPage.getByRole("link", { name: /Create a free AerScheduler account/i })
    ).toBeVisible();
    if (process.env.WAVE2_SHOT_DIR) {
      await cfiPage.screenshot({
        path: `${process.env.WAVE2_SHOT_DIR}/web-15-external-cfi-signed-desktop.png`,
        fullPage: true,
        animations: "disabled",
      });
    }

    // Token cannot be reused (must return 404)
    const reuseRes = await request.get(`${base}/public/flight-log/sign/${extToken}`);
    expect(reuseRes.status()).toBe(404);

    await cfiContext.close();

    // Student's entry is now signed and locked against hour edits (409)
    const lockRes = await request.patch(`${base}/me/flight-log/entries/${dualId}`, {
      headers,
      data: { totalTenths: 50 },
    });
    expect(lockRes.status()).toBe(409);
  });
});

test.describe("Free pilot logbook signup", () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

  test("a pilot from search opens a free logbook without creating a school", async ({ page }) => {
    await page.goto("/signup?src=logbook&utm_source=organic");
    await dismissCookieBanner(page);
    await expect(page.getByRole("heading", { name: "Start your free pilot logbook" })).toBeVisible();
    await expect(page.getByText(/90 days free|Work email/i)).toHaveCount(0);
    await page.getByLabel("Your name").fill("E2E Personal Pilot");
    await page.getByLabel("Email", { exact: true }).fill(`e2e-logbook-${Date.now()}@example.com`);
    await page.getByLabel("Password", { exact: true }).fill("PilotTest123!");
    const registration = page.waitForResponse(r => r.url().endsWith("/users") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Create free logbook" }).click();
    expect((await registration).ok()).toBeTruthy();
    // In local development the API verifies new accounts immediately.
    await page.waitForURL(/\/me\/logbook/);
    await expect(page.getByRole("heading", { name: /^Flight log$/i })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: /^Flight log$/i })).toBeVisible();
  });
});
