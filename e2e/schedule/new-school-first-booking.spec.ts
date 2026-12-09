import { test, expect, type Page } from "@playwright/test";
import { TEST_PASSWORD, apiProxyTarget } from "../helpers/env";
import {
  dismissCookieBanner,
  pickNextBookableSlot,
  submitBookReservation,
} from "../helpers/reservation-form";

async function signupAndAddOneAircraft(
  page: Page,
  opts: { name: string; tail: string; orgName: string }
) {
  const email = `e2e-first-book-${Date.now()}-${Math.floor(Math.random() * 1000)}@example.com`;
  await page.goto("/signup?src=scheduling");
  await dismissCookieBanner(page);
  await page.getByLabel("Your name").fill(opts.name);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 30_000 });

  await page.getByRole("button", { name: /I run a flight school/i }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Operation name").fill(opts.orgName);
  await page.getByLabel("Home airport").fill("KAPA");
  const kapaOpt = page.getByRole("option", { name: /KAPA Centennial Airport/i });
  if (await kapaOpt.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await kapaOpt.click();
  }
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create operation" }).click();

  await expect(page.getByRole("heading", { name: /Add your first aircraft/i })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByLabel("Tail number").fill(opts.tail);
  await page.getByLabel("Make").fill("Cessna");
  await page.getByLabel("Model").fill("172");
  await page.getByRole("button", { name: "Add aircraft" }).click();

  await expect(page.getByTestId("onboarding-first-booking")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("onboarding-billing")).toHaveCount(0);
}

test.describe("New school, one aircraft, book first flight", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("books first flight directly from wizard with aircraft and owner preselected, then offers Stripe", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const tail = `N${String(stamp).slice(-5)}`;
    const marker = `E2E-FIRST-WIZ-${stamp}`;
    await signupAndAddOneAircraft(page, {
      name: "First Book Owner",
      tail,
      orgName: `E2E First Book ${stamp}`,
    });

    await page.getByRole("button", { name: "Book your first flight" }).click();
    await expect(page.locator("#modal-reservation-form")).toBeVisible({ timeout: 15_000 });

    // Only aircraft and sole owner are preselected, and the required side is labelled required.
    await expect(page.locator("#res-resource")).toContainText(tail, { timeout: 15_000 });
    await expect(page.locator("#res-primary-instructors")).toContainText("First Book Owner", {
      timeout: 15_000,
    });
    await expect(page.locator('label[for="res-primary-instructors"]')).toContainText("(required)");
    await expect(page.locator('label[for="res-primary-instructors"]')).not.toContainText(
      "(optional)"
    );

    await pickNextBookableSlot(page);
    await page.locator("#res-notes").fill(marker);
    await submitBookReservation(page);

    // Stripe Connect is offered only after the first booking exists.
    await expect(page.getByTestId("onboarding-billing")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.getByRole("button", { name: "Open the schedule" }).click();
    await expect(page).toHaveURL(/\/schedule/, { timeout: 30_000 });

    // Confirm the booking persisted via API.
    const token = await page.evaluate(() => localStorage.getItem("aer.token"));
    expect(token).toBeTruthy();
    const base = apiProxyTarget().replace(/\/$/, "");
    const start = new Date(Date.now() - 2 * 864e5).toISOString();
    const end = new Date(Date.now() + 45 * 864e5).toISOString();
    const res = await request.get(`${base}/reservations?startDate=${start}&endDate=${end}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    const rows = Array.isArray(body) ? body : (body.data ?? []);
    expect(rows.some((r: { notes?: string }) => String(r.notes ?? "").includes(marker))).toBe(true);
  });

  test("skipping wizard booking shows next-step dashboard, renders empty-day aircraft lane, validates inline, and scrolls new booking into view", async ({
    page,
  }) => {
    const stamp = Date.now();
    const tail = `N${String(stamp).slice(-5)}`;
    const marker = `E2E-FIRST-BOARD-${stamp}`;

    await page.setViewportSize({ width: 1024, height: 768 });
    await signupAndAddOneAircraft(page, {
      name: "Board Check Owner",
      tail,
      orgName: `E2E Board Check ${stamp}`,
    });

    // Skip booking in wizard -> Stripe is NOT shown before a booking exists.
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page.getByTestId("onboarding-billing")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /tips while you get going/i })).toBeVisible();
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });

    // Dashboard replaces "6% configured" with "Next: book your first flight", and keeps Stripe reachable.
    const checklist = page.getByTestId("setup-checklist");
    await expect(checklist).toBeVisible({ timeout: 20_000 });
    await expect(checklist.getByRole("heading", { name: "Next: book your first flight" })).toBeVisible();
    await expect(checklist.getByText(/% configured/i)).toHaveCount(0);
    await checklist.getByTestId("setup-checklist-expand").click();
    await expect(checklist.getByTestId("setup-checklist-item-billing")).toBeVisible();

    // Go to /schedule: with 1 aircraft and 0 bookings, the aircraft row renders instead of the clear empty state.
    await page.goto("/schedule");
    await dismissCookieBanner(page);
    const board = page.locator('[data-doc-shot="schedule-day-board"]');
    await expect(board).toBeVisible({ timeout: 25_000 });
    await expect(board.getByText(tail)).toBeVisible();
    await expect(page.getByText("Your dispatch board is clear")).toHaveCount(0);

    // Open New reservation: aircraft and owner preselected.
    await page.getByRole("button", { name: /\+?\s*New reservation/i }).first().click();
    await expect(page.locator("#modal-reservation-form")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#res-resource")).toContainText(tail, { timeout: 15_000 });
    await expect(page.locator("#res-primary-instructors")).toContainText("Board Check Owner", {
      timeout: 15_000,
    });

    // Switch to Dual (student is missing and required) -> submit -> inline error appears next to Student
    // and clears as soon as we switch back to Solo (where the rule is satisfied).
    await page.locator("#res-type").click();
    await page.getByRole("option", { name: /^Dual$/i }).click();
    await expect(page.locator('label[for="res-primary-students"]')).toContainText("(required)");

    // Pick a time first so validation reaches the personnel check.
    await pickNextBookableSlot(page);
    await page.getByRole("button", { name: /^Book reservation$/i }).click();
    const studentField = page.locator("#res-primary-students");
    await expect(studentField).toHaveAttribute("aria-invalid", "true");
    const inlineAlert = page.locator('#modal-reservation-form [role="alert"]').first();
    await expect(inlineAlert).toBeVisible();
    await expect(inlineAlert).toContainText(/student/i);

    // Switch back to Solo: error clears immediately, sole owner is preselected.
    await page.locator("#res-type").click();
    await page.getByRole("option", { name: /^Solo$/i }).click();
    await expect(page.locator('#modal-reservation-form [role="alert"]')).toHaveCount(0);
    await expect(page.locator("#res-primary-instructors")).toContainText("Board Check Owner");

    // Pick an afternoon slot (e.g. 2:00 PM or latest available slot) so it would be off-screen at 4 AM scroll=0.
    const startTrigger = page.locator("#smart-start");
    await expect(startTrigger).toBeEnabled({ timeout: 15_000 });
    await startTrigger.click();
    const afternoon = page
      .locator('[role="listbox"] [role="option"]')
      .filter({ hasText: /2:00 PM|2:30 PM|3:00 PM|4:00 PM|5:00 PM|6:00 PM/i })
      .first();
    if (await afternoon.isVisible().catch(() => false)) {
      await afternoon.click();
    } else {
      await page.locator('[role="listbox"] [role="option"]').last().click();
    }

    await page.locator("#res-notes").fill(marker);
    await submitBookReservation(page);
    await expect(page.locator("#modal-reservation-form")).toBeHidden({ timeout: 15_000 });

    // Confirm the newly created booking block is visible inside the board's horizontal viewport.
    const block = board.getByRole("button", { name: new RegExp(`${tail} · Solo`, "i") }).first();
    await expect(block).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(
        async () => {
          const boardBox = await board.boundingBox();
          const blockBox = await block.boundingBox();
          if (!boardBox || !blockBox) return false;
          const timelineLeft = boardBox.x + 176;
          const timelineRight = boardBox.x + boardBox.width;
          return blockBox.x >= timelineLeft - 4 && blockBox.x + 20 <= timelineRight;
        },
        { timeout: 10_000 }
      )
      .toBe(true);

    // Dashboard now derives that a booking exists and switches back to percentage framing.
    await page.goto("/dashboard");
    await expect(page.getByTestId("setup-checklist")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("setup-checklist").getByText(/% configured/i)).toBeVisible();
    await expect(
      page.getByTestId("setup-checklist").getByRole("heading", { name: "Next: book your first flight" })
    ).toHaveCount(0);
  });
});
