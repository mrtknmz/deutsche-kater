import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("focus changes immediately and survives a failed account save and reload", async ({
  page,
  context,
}) => {
  const signOut = await signIn(context);
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  let writes = 0;
  let unavailable = false;
  await page.route("**/api/r19/workspace**", async (route) => {
    const request = route.request();
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    const key = body?.key ?? new URL(request.url()).searchParams.get("key");
    if (key !== "reader") return route.continue();
    if (body) {
      writes++;
      expect(body.expectedRevision).toBe(1);
      expect(body.value.focus).toBe(true);
      await waiting;
    } else reads++;
    return route.fulfill(
      body || unavailable
        ? {
            status: 503,
            json: { error: "Hesap kaydı şu anda kullanılamıyor." },
          }
        : {
            status: 200,
            json: {
              kind: "workspace",
              key,
              revision: 1,
              updatedAt: new Date().toISOString(),
              value: {
                fontSize: 20,
                lineHeight: 1.8,
                width: "normal",
                focus: false,
              },
            },
          },
    );
  });
  try {
    await page.goto("/learn/R19-T-113");
    await expect.poll(() => reads).toBe(1);
    await page.getByRole("button", { name: "Odak", exact: true }).click();
    await expect.poll(() => writes).toBe(1);
    await expect(
      page.getByRole("button", { name: "Odaktan çık", exact: true }),
    ).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
    release();
    await expect(
      page.getByRole("status").filter({
        hasText: "Görünüm bu cihazda saklandı. Hesabına şu anda kaydedilemedi.",
      }),
    ).toBeVisible();
    unavailable = true;
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Odaktan çık", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({
      path: `artifacts/r19/P64/reader-focus-${process.env.R19_E2E_ENGINE === "webkit" ? "webkit" : "chrome"}.jpg`,
      type: "jpeg",
      quality: 80,
    });
  } finally {
    release();
    await signOut();
  }
});
