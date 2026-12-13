import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("reads a saved lesson and keeps its text when the local audio is unavailable", async ({
  page,
  context,
  browserName,
}, testInfo) => {
  const signOut = await signIn(context);
  try {
    await page.goto("/learn/R19-T-001");
    const heading = "Ana cümlede çekimli fiilin yeri: V2";
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await page.getByRole("button", { name: "Çevrimdışı kaydet" }).click();
    await page.getByLabel("Hazır sesi de kaydet").check();
    await page.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(
      page.getByRole("status", { name: "" }).filter({
        hasText: "Ders ve sesi bu cihazda saklandı.",
      }),
    ).toBeVisible({ timeout: 40_000 });

    if (browserName === "webkit") {
      // Playwright's WebKit offline emulation rejects navigation before the
      // controlling service worker can respond (microsoft/playwright#42775).
      // Keep local lesson/audio recovery assertions here. Actual network-loss
      // fallback is separately verified with a stopped loopback server.
      testInfo.annotations.push({
        type: "coverage",
        description:
          "WebKit: local storage/audio recovery, not setOffline navigation proof; see P66/webkit-offline-capability.json",
      });
    } else await context.setOffline(true);
    const offline = await context.newPage();
    await offline.goto("/offline?topic=R19-T-001");
    const lesson = offline.locator(".r19-book");
    await expect(offline.getByRole("heading", { name: heading })).toBeVisible();
    await expect(lesson).toContainText("Çekimli fiil");
    const sound = offline.getByRole("button", {
      name: "Dersi dinle",
      exact: true,
    });
    await expect(sound).toBeEnabled();
    await sound.click();
    await expect
      .poll(
        () =>
          offline
            .locator("audio")
            .first()
            .evaluate((el: HTMLAudioElement) => el.currentTime),
        { timeout: 12_000 },
      )
      .toBeGreaterThan(0);
    await offline.close();

    const damaged = await context.newPage();
    const pageErrors: string[] = [];
    damaged.on("pageerror", (e) => pageErrors.push(e.name));
    // Simulate a missing recording in this isolated browser; leave the lesson
    // entry and all hosted/profile data alone.
    await damaged.addInitScript(() => {
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        return get.call(
          this,
          typeof key === "string" && key.startsWith("audio:")
            ? "test-missing-recording"
            : key,
        );
      };
    });
    await damaged.goto("/offline?topic=R19-T-001");
    await expect(damaged.getByRole("heading", { name: heading })).toBeVisible();
    await expect(damaged.locator(".r19-book")).toContainText("Çekimli fiil");
    await expect(
      damaged.getByRole("status").filter({
        hasText: "Bu dersin sesi cihazda açılamadı.",
      }),
    ).toBeVisible();
    await expect(
      damaged.getByRole("button", { name: "Dersi dinle", exact: true }),
    ).toBeDisabled();
    expect(pageErrors).toEqual([]);
    await damaged.close();
  } finally {
    await context.setOffline(false);
    await signOut();
  }
});

test("removing all downloads updates another tab and allows saving again without signing in", async ({
  page,
  context,
}) => {
  const signOut = await signIn(context);
  try {
    await page.goto("/learn/R19-T-001");
    const save = async () => {
      await page.getByRole("button", { name: "Çevrimdışı kaydet" }).click();
      await page.getByRole("button", { name: "Kaydet", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Cihazdaki kopya" }),
      ).toBeVisible();
    };
    await save();
    const library = await context.newPage();
    await library.goto("/offline");
    await library.getByText("Cihazdaki tüm kopyalar", { exact: true }).click();
    await library.getByRole("button", { name: "Tüm kopyaları kaldır" }).click();
    await expect(
      library.getByText(/Bu cihazda kayıtlı ders yok/u),
    ).toBeVisible();
    await save();
    await expect(library.getByText(/Bu cihazda kayıtlı ders yok/u)).toHaveCount(
      0,
    );
  } finally {
    await signOut();
  }
});
