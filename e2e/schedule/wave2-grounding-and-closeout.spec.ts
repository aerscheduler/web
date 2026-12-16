import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { ACCOUNTS, apiProxyTarget } from "../helpers/env";
import { apiLogin, cleanupE2eReservations } from "../helpers/api";

const SHOT_DIR = process.env.WAVE2_SHOT_DIR || "";
const INCOMPLETE_REASON = "You have an incomplete flight awaiting close-out.";

async function dismissCookieBanner(page: Page) {
  const cookieDialog = page.getByRole("dialog", { name: "Cookie preferences" });
  const acceptBtn = cookieDialog.getByRole("button", { name: /^Accept$/i });
  try {
    await acceptBtn.waitFor({ state: "visible", timeout: 1500 });
    await acceptBtn.click();
    await cookieDialog.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
  } catch {
    // Banner not present or already dismissed
  }
}

async function maybeShot(page: Page, filename: string, fullPage = false) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await dismissCookieBanner(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOT_DIR, filename), fullPage });
}

test.describe("Wave 2: Incomplete-flight auto-grounding, zero-balance close-out, and billing statuses", () => {
  test.afterAll(async ({ request }) => {
    const base = apiProxyTarget().replace(/\/$/, "");
    const auth = await apiLogin(request, ACCOUNTS.owner);
    const token = auth.auth?.accessToken as string;
    const headers = { Authorization: `Bearer ${token}` };
    await request.patch(`${base}/organizations/`, {
      headers,
      data: { preferences: { groundMembersForIncompleteFlights: false } },
    });
    await cleanupE2eReservations(request);
  });

  test("full end-to-end flow across owner and student roles", async ({ browser, request }) => {
    test.setTimeout(120_000);
    const base = apiProxyTarget().replace(/\/$/, "");
    const ownerAuth = await apiLogin(request, ACCOUNTS.owner);
    const ownerToken = ownerAuth.auth.accessToken as string;
    const ownerHeaders = { Authorization: `Bearer ${ownerToken}` };

    const studentAuth = await apiLogin(request, ACCOUNTS.student);
    const studentToken = studentAuth.auth.accessToken as string;
    const studentHeaders = { Authorization: `Bearer ${studentToken}` };

    // Find plane and student orgUser
    const resList = await request.get(`${base}/resources`, { headers: ownerHeaders });
    expect(resList.ok()).toBeTruthy();
    const resBody = await resList.json();
    const resources = Array.isArray(resBody) ? resBody : (resBody.data ?? []);
    const plane =
      resources.find((r: any) => r?.type?.plane && !r.type.plane.grounded && r.type.plane.tailNumber === "N172TS") ??
      resources.find((r: any) => r?.type?.plane && !r.type.plane.grounded);
    expect(plane, "need an ungrounded test plane").toBeTruthy();

    const usersList = await request.get(`${base}/orgUsers`, { headers: ownerHeaders });
    expect(usersList.ok()).toBeTruthy();
    const usersBody = await usersList.json();
    const users = Array.isArray(usersBody) ? usersBody : (usersBody.data ?? []);
    const student = users.find((u: any) => u?.user?.email === ACCOUNTS.student);
    expect(student, "need test student").toBeTruthy();

    // Ensure student starts ungrounded
    if (student.grounded) {
      await request.post(`${base}/orgUsers/${student.id}/unground`, { headers: ownerHeaders });
    }

    // 1. Owner enables auto-grounding toggle in Settings -> Booking preferences
    const ownerCtx = await browser.newContext({
      storageState: ".auth/owner.json",
      viewport: { width: 1440, height: 900 },
    });
    const ownerPage = await ownerCtx.newPage();
    const initAuth = ownerPage
      .waitForResponse((r) => r.url().endsWith("/auth/") && r.request().method() === "GET", { timeout: 10_000 })
      .catch(() => null);
    await ownerPage.goto("/settings?tab=booking-preferences");
    await initAuth;
    await dismissCookieBanner(ownerPage);

    const switchBtn = ownerPage.getByRole("switch", {
      name: "Ground students and renters for incomplete flights",
    });
    await expect(switchBtn).toBeVisible({ timeout: 20_000 });
    await switchBtn.scrollIntoViewIfNeeded();

    const checked = await switchBtn.getAttribute("aria-checked");
    if (checked !== "true") {
      const saveRespPromise = ownerPage.waitForResponse(
        (r) => r.url().includes("/organizations") && r.request().method() === "PATCH",
      );
      await switchBtn.click();
      const saveResp = await saveRespPromise;
      const saveJson = await saveResp.json().catch(() => ({}));
      expect(saveResp.status(), JSON.stringify(saveJson)).toBeLessThan(300);
      expect(saveJson?.data?.preferences?.groundMembersForIncompleteFlights).toBe(true);
    }
    await expect(switchBtn).toHaveAttribute("aria-checked", "true", { timeout: 10_000 });
    await maybeShot(ownerPage, "01-settings-auto-grounding.png");

    // 2. Create a solo reservation for Test Student, ramp out and ramp in with identical Hobbs/Tach (0.0 hrs)
    const start = new Date(Date.now() - 2 * 3600_000);
    const end = new Date(Date.now() - 3600_000);
    const createResp = await request.post(`${base}/reservations/`, {
      headers: ownerHeaders,
      data: {
        title: "E2E Wave2 Scrubbed Solo",
        type: "solo",
        start: start.toISOString(),
        end: end.toISOString(),
        timeZoneName: "America/Denver",
        notes: `E2E-UI-wave2-${Date.now()}`,
        resource: { id: plane.id },
        personnel: { students: [{ id: student.id }] },
      },
    });
    expect(createResp.status(), await createResp.text()).toBeLessThan(300);
    const createdBody = await createResp.json();
    const reservationId = (createdBody.data ?? createdBody).id as number;
    expect(reservationId).toBeTruthy();

    const hobbs = plane.type.plane.hobbsTime ?? 10000;
    const tach = plane.type.plane.tachTime ?? 9000;

    const rampOutResp = await request.post(`${base}/reservations/${reservationId}/rampOut`, {
      headers: ownerHeaders,
      data: { hobbsTimeOut: hobbs, tachTimeOut: tach },
    });
    expect(rampOutResp.status(), await rampOutResp.text()).toBeLessThan(300);

    const rampInResp = await request.post(`${base}/reservations/${reservationId}/rampIn`, {
      headers: ownerHeaders,
      data: { hobbsTimeIn: hobbs, tachTimeIn: tach },
    });
    expect(rampInResp.status(), await rampInResp.text()).toBeLessThan(300);

    // 3. Verify student is automatically grounded via API and blocked from booking a new plane
    const studentAfterRampIn = await request.get(`${base}/orgUsers/${student.id}`, { headers: ownerHeaders });
    expect(studentAfterRampIn.ok()).toBeTruthy();
    const studentData1 = (await studentAfterRampIn.json()).data;
    expect(studentData1.grounded).toBe(true);
    expect(studentData1.groundedReason).toBe(INCOMPLETE_REASON);

    // Attempt to self-book as grounded student at 10:00 AM Denver time 2 days out -> must be refused with incomplete flight reason
    const futureDay = new Date(Date.now() + 48 * 3600_000);
    const futureYmd = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Denver",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(futureDay);
    const futureStart = new Date(`${futureYmd}T10:00:00-07:00`);
    const futureEnd = new Date(futureStart.getTime() + 3600_000);
    const blockedBook = await request.post(`${base}/reservations/`, {
      headers: studentHeaders,
      data: {
        title: "E2E Wave2 Blocked Self Book",
        type: "solo",
        start: futureStart.toISOString(),
        end: futureEnd.toISOString(),
        timeZoneName: "America/Denver",
        notes: "E2E-UI-wave2-blocked",
        resource: { id: plane.id },
        personnel: { students: [{ id: student.id }] },
      },
    });
    expect(blockedBook.status()).toBe(400);
    expect(await blockedBook.text()).toContain(INCOMPLETE_REASON);

    // 4. Student opens /me and sees the grounded banner + Finish close-out CTA
    const studentCtx = await browser.newContext({
      storageState: ".auth/student.json",
      viewport: { width: 1440, height: 900 },
    });
    const studentPage = await studentCtx.newPage();
    await studentPage.goto("/me");
    await dismissCookieBanner(studentPage);
    await expect(studentPage.getByText(/incomplete flight/i).first()).toBeVisible({ timeout: 20_000 });
    await maybeShot(studentPage, "02-student-grounded-banner.png");

    // 5. Owner opens /compliance and sees 3rd-person grounded label
    await ownerPage.goto("/compliance");
    await dismissCookieBanner(ownerPage);
    await expect(ownerPage.getByText("Incomplete flight awaiting close-out").first()).toBeVisible({ timeout: 20_000 });
    await maybeShot(ownerPage, "03-compliance-grounded-label.png");

    // 6. Owner opens the scrubbed reservation page and clicks Complete (no charge)
    await ownerPage.goto(`/schedule/reservations/${reservationId}`);
    await dismissCookieBanner(ownerPage);
    const completeBtn = ownerPage.getByRole("button", { name: /Complete \(no charge\)/i }).first();
    await expect(completeBtn).toBeVisible({ timeout: 20_000 });
    await completeBtn.click();

    const dialog = ownerPage.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    const noteInput = dialog.locator("textarea").first();
    await noteInput.fill("Weather scrub at run-up");
    await maybeShot(ownerPage, "04-zero-charge-closeout-dialog.png");

    const completeResp = ownerPage.waitForResponse(
      (r) => r.url().includes(`/reservations/${reservationId}/completeZeroBalance`) && r.status() < 300,
    );
    await dialog.getByRole("button", { name: /Complete \(no charge\)/i }).click();
    await completeResp;

    await expect(ownerPage.getByText(/Completed \(no charge\)/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(ownerPage.getByText("Weather scrub at run-up").first()).toBeVisible();
    await expect(ownerPage.getByRole("button", { name: /Reopen to make a correction/i }).first()).toBeVisible();
    await maybeShot(ownerPage, "05-completed-no-charge-state.png");

    // 7. Verify student is automatically ungrounded via API and /me banner clears
    const studentAfterComplete = await request.get(`${base}/orgUsers/${student.id}`, { headers: ownerHeaders });
    expect(studentAfterComplete.ok()).toBeTruthy();
    const studentData2 = (await studentAfterComplete.json()).data;
    expect(studentData2.grounded).toBe(false);
    expect(studentData2.groundedReason).toBeNull();

    // 8. Seed a second scrubbed-unsigned flight & a billable-unsigned flight so Flight Log shows rich billingStatus badges
    // Create both BEFORE ramping them in (ramping in r2 auto-grounds the student again!).
    const s2Start = new Date(Date.now() - 5 * 3600_000);
    const s2End = new Date(Date.now() - 4 * 3600_000);
    const r2 = await request.post(`${base}/reservations/`, {
      headers: ownerHeaders,
      data: {
        title: "E2E Wave2 Zero Incomplete",
        type: "solo",
        start: s2Start.toISOString(),
        end: s2End.toISOString(),
        timeZoneName: "America/Denver",
        notes: `E2E-UI-wave2-r2-${Date.now()}`,
        resource: { id: plane.id },
        personnel: { students: [{ id: student.id }] },
      },
    });
    const s3Start = new Date(Date.now() - 8 * 3600_000);
    const s3End = new Date(Date.now() - 7 * 3600_000);
    const r3 = await request.post(`${base}/reservations/`, {
      headers: ownerHeaders,
      data: {
        title: "E2E Wave2 Awaiting Sign-Off",
        type: "solo",
        start: s3Start.toISOString(),
        end: s3End.toISOString(),
        timeZoneName: "America/Denver",
        notes: `E2E-UI-wave2-r3-${Date.now()}`,
        resource: { id: plane.id },
        personnel: { students: [{ id: student.id }] },
      },
    });
    if (r2.status() < 300) {
      const r2Id = ((await r2.json()).data ?? {}).id;
      if (r2Id) {
        await request.post(`${base}/reservations/${r2Id}/rampOut`, {
          headers: ownerHeaders,
          data: { hobbsTimeOut: hobbs, tachTimeOut: tach },
        });
        await request.post(`${base}/reservations/${r2Id}/rampIn`, {
          headers: ownerHeaders,
          data: { hobbsTimeIn: hobbs, tachTimeIn: tach },
        });
      }
    }
    if (r3.status() < 300) {
      const r3Id = ((await r3.json()).data ?? {}).id;
      if (r3Id) {
        await request.post(`${base}/reservations/${r3Id}/rampOut`, {
          headers: ownerHeaders,
          data: { hobbsTimeOut: hobbs, tachTimeOut: tach },
        });
        await request.post(`${base}/reservations/${r3Id}/rampIn`, {
          headers: ownerHeaders,
          data: { hobbsTimeIn: hobbs + 12, tachTimeIn: tach + 10 },
        });
      }
    }

    await ownerPage.goto("/reports?report=flights");
    await dismissCookieBanner(ownerPage);
    await expect(ownerPage.getByText("Billing status").first()).toBeVisible({ timeout: 20_000 });
    await expect(ownerPage.getByText("No Charge").first()).toBeVisible({ timeout: 20_000 });
    await expect(ownerPage.getByText("Zero-Charge / Incomplete").first()).toBeVisible({ timeout: 20_000 });
    await expect(ownerPage.getByText("Awaiting Sign-Off").first()).toBeVisible({ timeout: 20_000 });
    await maybeShot(ownerPage, "06-flight-log-billing-statuses.png");

    await studentCtx.close();
    await ownerCtx.close();
  });
});
