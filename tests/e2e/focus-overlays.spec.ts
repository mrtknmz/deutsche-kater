import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("selected text stays centered in the reading workspace with and without focus", async ({
  page,
  context,
}) => {
  const signOut = await signIn(context);
  let preferences = {
    fontSize: 20,
    lineHeight: 1.8,
    width: "normal",
    focus: false,
  };
  let revision = 1;
  let reads = 0;
  await page.route("**/api/r19/workspace**", async (route) => {
    const request = route.request();
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    const key = body?.key ?? new URL(request.url()).searchParams.get("key");
    if (key !== "reader") return route.continue();
    if (body) {
      preferences = body.value;
      revision++;
    } else reads++;
    return route.fulfill({
      status: 200,
      json: {
        kind: "workspace",
        key,
        revision,
        updatedAt: new Date().toISOString(),
        value: preferences,
      },
    });
  });
  try {
    await page.goto("/learn/R19-T-113");
    await expect.poll(() => reads).toBe(1);
    const panel = page.getByRole("complementary", {
      name: "Seçili metin",
      exact: true,
    });
    const paragraph = page.locator(".r19-book p").first();
    for (const width of [1440, 900, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const focus of [false, true]) {
        if (preferences.focus !== focus) {
          await page
            .getByRole("button", { name: focus ? "Odak" : "Odaktan çık", exact: true })
            .click();
          await expect(page.locator("html")).toHaveAttribute(
            "data-r19-reader-focus",
            String(focus),
          );
        }
        await paragraph.scrollIntoViewIfNeeded();
        const box = await paragraph.boundingBox();
        expect(box).not.toBeNull();
        await page.mouse.move(box!.x + 4, box!.y + 16);
        await page.mouse.down();
        await page.mouse.move(box!.x + Math.min(145, box!.width - 8), box!.y + 16, {
          steps: 8,
        });
        await page.mouse.up();
        await expect(panel).toBeVisible();
        const bounds = await panel.boundingBox();
        expect(bounds).not.toBeNull();
        const sidebar = focus || width <= 760 ? 0 : width <= 1050 ? 200 : 208;
        expect(
          Math.abs(bounds!.x + bounds!.width / 2 - (width + sidebar) / 2),
          `selection center at ${width}px, focus=${focus}`,
        ).toBeLessThan(1);
        if (focus && [1440, 390].includes(width)) {
          await page.screenshot({
            path: `artifacts/r19/P65/focus-selection-${width}-${process.env.R19_E2E_ENGINE === "webkit" ? "webkit" : "chrome"}.jpg`,
            type: "jpeg",
            quality: 80,
          });
        }
        await panel
          .getByRole("button", { name: "Metin seçimini temizle", exact: true })
          .click();
        await expect(panel).toBeHidden();
      }
    }
  } finally {
    await signOut();
  }
});
