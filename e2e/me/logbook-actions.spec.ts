import { expect, test } from "@playwright/test";
import { ACCOUNTS, TEST_PASSWORD, apiProxyTarget } from "../helpers/env";
import { dismissCookieBanner } from "../helpers/reservation-form";

for (const role of Object.keys(ACCOUNTS)) {
  test.describe(role, () => {
    test.use({ storageState: `.auth/${role}.json` });
    test("opens the logbook and previews a history import without saving", async ({
      page,
    }) => {
      const loaded = page.waitForResponse(
        (r) =>
          /\/me\/flight-log(\?|$)/.test(r.url()) &&
          r.request().method() === "GET",
      );
      await page.goto("/me/logbook");
      await dismissCookieBanner(page);
      const log = await loaded;
      expect(log.ok()).toBeTruthy();
      const imported = (await log.json()).data.entries.some(
        (e: { source: string }) =>
          !["manual", "reservation"].includes(e.source),
      );
      const promo = page.getByRole("button", { name: "Import history" });
      if (imported) {
        await expect(promo).toHaveCount(0);
        return;
      }
      await promo.click();
      const dialog = page.getByRole("dialog");
      await dialog
        .locator("textarea")
        .fill(
          [
            "Aircraft Table",
            "Text,Text,Text",
            "AircraftID,EquipmentType,Category/Class",
            "N91TS,aircraft,AMEL",
            "",
            "Flights Table",
            "Date,Text,Text,Text,Decimal,Decimal,Packed Detail",
            "Date,AircraftID,From,To,TotalTime,PIC,PilotComments",
            "2026-10-02,N91TS,KAPA,KBJC,1.3,1.3,E2E-History",
          ].join("\n"),
        );
      const preview = page.waitForResponse((r) =>
        r.url().includes("/me/flight-log/import"),
      );
      await dialog.getByRole("button", { name: "Preview rows" }).click();
      const response = await preview;
      expect(response.ok()).toBeTruthy();
      expect(response.request().postDataJSON().dryRun).toBe(true);
      const result = (await response.json()).data;
      expect(result.importedCount).toBe(1);
      expect(result.preview[0]).toMatchObject({ tailNumber: "N91TS", totalTenths: 13 });
      await expect(dialog.getByText("N91TS", { exact: true }).first()).toBeVisible();
    });
  });
}

test.describe("student", () => {
  test.use({ storageState: ".auth/student.json" });
  test("requests a signature from Home once and updates the entry state", async ({
    page,
    request,
  }) => {
    const base = apiProxyTarget().replace(/\/$/, "");
    const login = await request.post(base + "/auth/", {
      data: { email: ACCOUNTS.student, password: TEST_PASSWORD },
    });
    const headers = {
      Authorization: "Bearer " + (await login.json()).auth.accessToken,
    };
    const created = await request.post(base + "/me/flight-log/entries", {
      headers,
      data: {
        date: new Date().toISOString().slice(0, 10),
        flightType: "dual",
        tailNumber: "N81TS",
        totalTenths: 16,
        dualReceivedTenths: 16,
        remarks: "E2E-Signature shortcut",
      },
    });
    expect(created.status()).toBe(201);
    const id = (await created.json()).data.logEntryId;
    try {
      await page.goto("/me");
      await dismissCookieBanner(page);
      const action = page.getByRole("button", {
        name: "Request CFI signature",
      });
      await expect(action.locator("..")).toContainText("N81TS");
      const signed = page.waitForResponse((r) =>
        r.url().endsWith(`/flight-log/entries/${id}/request-signature`),
      );
      await action.click();
      expect((await signed).ok()).toBeTruthy();
      await expect(page.getByText(/Added to the school/).first()).toBeVisible();
      const log = await request.get(base + "/me/flight-log", { headers });
      expect(
        (await log.json()).data.entries.find(
          (e: { logEntryId: number }) => e.logEntryId === id,
        ).signature.requestedAt,
      ).toBeTruthy();
      await page.goto("/me/logbook");
      await expect(page.getByText("Signature pending").first()).toBeVisible();
    } finally {
      await request.delete(base + "/me/flight-log/entries/" + id, { headers });
    }
  });
});

test.describe("renter", () => {
  test.use({ storageState: ".auth/renter.json" });
  test("switching from solo to a simulator clears mirrored aircraft time", async ({
    page,
    request,
  }) => {
    const base = apiProxyTarget().replace(/\/$/, "");
    const login = await request.post(base + "/auth/", {
      data: { email: ACCOUNTS.renter, password: TEST_PASSWORD },
    });
    const headers = {
      Authorization: "Bearer " + (await login.json()).auth.accessToken,
    };
    await page.goto("/me/logbook");
    await dismissCookieBanner(page);
    await page.getByRole("button", { name: "Log flight", exact: true }).click();
    await page.locator("#fl-type").click();
    await page.getByRole("option", { name: "Solo / PIC" }).click();
    await page.locator("#fl-total").fill("1.2");
    await expect(page.locator("#fl-pic")).toHaveValue("1.2");
    await page.locator("#fl-type").click();
    await page.getByRole("option", { name: "Simulator / ATD" }).click();
    await expect(page.locator("#fl-total")).toBeDisabled();
    await expect(page.locator("#fl-sim")).toHaveValue("1.2");
    await page.locator("#fl-sim").fill("1.5");
    await page.getByLabel("Tail / Ident").fill("E2E-SIM");
    const created = page.waitForResponse(
      (r) =>
        r.url().endsWith("/flight-log/entries") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Log flight", exact: true })
      .click();
    const res = await created;
    expect(res.status()).toBe(201);
    const entry = (await res.json()).data;
    try {
      expect(res.request().postDataJSON()).toMatchObject({
        totalTenths: 0,
        picTenths: 0,
        soloTenths: 0,
        simTenths: 15,
      });
      expect(entry).toMatchObject({
        flightTenths: 0,
        simTenths: 15,
        soloTenths: 0,
        picTenths: 0,
      });
    } finally {
      await request.delete(
        base + "/me/flight-log/entries/" + entry.logEntryId,
        { headers },
      );
    }
  });
});

test.describe("session duration", () => {
  test.use({ storageState: ".auth/renter.json" });
  test("a briefing alone cannot replace an aircraft flight with a zero-hour simulator session", async ({
    page,
    request,
  }) => {
    const base = apiProxyTarget().replace(/\/$/, "");
    const login = await request.post(base + "/auth/", {
      data: { email: ACCOUNTS.renter, password: TEST_PASSWORD },
    });
    const headers = {
      Authorization: "Bearer " + (await login.json()).auth.accessToken,
    };
    const created = await request.post(base + "/me/flight-log/entries", {
      headers,
      data: {
        date: new Date().toISOString().slice(0, 10),
        flightType: "solo",
        tailNumber: "N74QA",
        totalTenths: 16,
        groundTenths: 3,
        picTenths: 16,
        soloTenths: 16,
        remarks: "E2E-session edit",
      },
    });
    expect(created.status()).toBe(201);
    const id = (await created.json()).data.logEntryId;
    try {
      await page.goto("/me/logbook");
      await dismissCookieBanner(page);
      await page.getByText("N74QA", { exact: true }).first().click();
      await page.locator("#fl-type").click();
      await page.getByRole("option", { name: "Simulator / ATD" }).click();
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText(/Enter the duration in Sim/)).toBeVisible();
      const log = await request.get(base + "/me/flight-log", { headers });
      expect(
        (await log.json()).data.entries.find(
          (e: { logEntryId: number }) => e.logEntryId === id,
        ),
      ).toMatchObject({ flightTenths: 16, groundTenths: 3, soloTenths: 16 });
    } finally {
      await request.delete(base + "/me/flight-log/entries/" + id, { headers });
    }
  });
});
