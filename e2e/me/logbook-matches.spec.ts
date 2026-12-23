import { expect, test } from "@playwright/test";
import { ACCOUNTS, TEST_PASSWORD, apiProxyTarget } from "../helpers/env";
import { dismissCookieBanner } from "../helpers/reservation-form";

test.use({ storageState: ".auth/renter.json" });
test("separates aircraft classes and saves only the flight the pilot keeps", async ({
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
  const url = base + "/me/flight-log";
  const read = async () =>
    (await (await request.get(url, { headers })).json()).data;
  const before = (await read()).summary.totalTenths;
  const date = new Date().toISOString().slice(0, 10);
  const tag = "E2E-Matches-" + Date.now();
  const tail = "N" + tag.slice(-4) + "T";
  try {
    for (const [categoryClass, tailNumber, count] of [
      ["ASEL", tail, 3],
      ["AMEL", tail + "M", 1],
    ] as const) {
      const saved = await request.post(url + "/entries", {
        headers,
        data: {
          date,
          flightType: "rental",
          totalTenths: 16,
          picTenths: 16,
          route: "KAPA KBJC",
          categoryClass,
          tailNumber,
          dayTakeoffs: count,
          dayLandingsFullStop: count,
          remarks: tag,
        },
      });
      expect(saved.ok()).toBeTruthy();
    }
    await page.goto("/me/logbook");
    await dismissCookieBanner(page);
    await page.getByRole("button", { name: /FAA Currency/i }).click();
    const single = page.getByRole("region", {
      name: "Airplane Single-Engine Land",
    });
    const multi = page.getByRole("region", {
      name: "Airplane Multi-Engine Land",
    });
    await expect(
      single.getByText("Current", { exact: true }).first(),
    ).toBeVisible();
    await expect(multi.getByText("1 / 3 takeoffs & full stops")).toBeVisible();
    await page.getByRole("button", { name: "Import CSV" }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .locator("textarea")
      .fill(
        [
          "Date,AircraftID,From,To,TotalTime,PIC,PilotComments",
          `${date},${tail},KAPA,KBJC,1.6,1.6,${tag}`,
          `${date},${tail},KBJC,KAPA,1.1,1.1,${tag}`,
        ].join("\n"),
      );
    await dialog.getByRole("button", { name: "Preview rows" }).click();
    await expect(dialog.getByText(/Possible match 1 of 2/)).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /^Import \d/ }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: /Same flight/ }).click();
    await expect(dialog.getByText(/Possible match 2 of 2/)).toBeVisible();
    await dialog.getByRole("button", { name: /Same flight/ }).click();
    await expect(dialog.getByText("Finish without importing")).toBeVisible();
    // The mobile drawer must retain every decision from the desktop dialog.
    await page.setViewportSize({ width: 390, height: 844 });
    await dialog.getByRole("button", { name: "Previous match" }).click();
    await expect(
      dialog.getByRole("button", { name: /Same flight/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await dialog.getByRole("button", { name: /Different flight/ }).click();
    await expect(dialog.getByText("Import 1 flight")).toBeVisible();
    await expect(dialog.getByText(/KBJC.*KAPA/)).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route("**/me/flight-log/import", async (route) => {
      await gate;
      await route.continue();
    });
    const done = page.waitForResponse((r) =>
      r.url().includes("/me/flight-log/import"),
    );
    try {
      await dialog.getByRole("button", { name: "Import 1 flight" }).click();
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
    } finally {
      resume();
    }
    const response = await done;
    expect(response.ok()).toBeTruthy();
    expect((await response.json()).data).toMatchObject({
      importedCount: 1,
      skippedMatches: 1,
    });
    expect((await read()).summary.totalTenths).toBe(before + 32 + 11);
  } finally {
    for (const entry of (await read()).entries) {
      if (entry.notes === tag && entry.logEntryId) {
        await request.delete(url + "/entries/" + entry.logEntryId, { headers });
      }
    }
  }
});
