import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn } from "./helpers";

test("reading, practice, tutor, search and lists fit phone and tablet screens", async ({
  page,
  context,
}) => {
  const close = await signIn(context);
  const contrast: { path: string; id: string; targets: string[] }[] = [];
  try {
    for (const path of [
      "/today",
      "/learn/R19-T-108",
      "/practice?goal=R19-O-001",
      "/progress",
      "/tutor",
      "/words",
      "/wortliste?q=der",
      "/search?q=Perfekt&kind=book",
      "/settings",
    ]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeAttached();
      await expect(page.locator("main h1").first()).not.toHaveText("Sayfa yüklenemedi");
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const metrics = await page.evaluate(() => ({
          inside: document.documentElement.scrollWidth <= innerWidth + 1,
          theme: getComputedStyle(document.body).backgroundColor,
        }));
        expect(metrics.inside, path + " at " + width + "px").toBe(true);
      }
      if (
        [
          "/learn/R19-T-108",
          "/tutor",
          "/wortliste?q=der",
          "/search?q=Perfekt&kind=book",
        ].includes(path)
      ) {
        await page.setViewportSize({ width: 390, height: 844 });
        for (const theme of ["light", "dark"]) {
          await page
            .getByRole("combobox", { name: "Görünüm teması", exact: true })
            .selectOption(theme);
          await expect(page.locator("html")).toHaveClass(
            new RegExp("(?:^| )" + theme + "(?: |$)"),
          );
          const scan = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa"])
            .analyze();
          for (const finding of scan.violations)
            if (finding.impact === "critical" || finding.impact === "serious")
              contrast.push({
                path: path.split("?")[0] + " " + theme,
                id: finding.id,
                targets: finding.nodes.map((n) => n.target.join(" > ")),
              });
        }
      }
    }
    expect(contrast).toEqual([]);
  } finally {
    await close();
  }
});

test("a narrow screen keeps translation, search and their keyboard focus usable", async ({
  page,
  context,
}) => {
  const close = await signIn(context);
  try {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/today");
    const search = page.getByRole("button", { name: "Aramayı aç" });
    await search.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(search).toBeFocused();
    const translate = page.getByRole("button", { name: "Çeviriyi aç" });
    await translate.click();
    const panel = page.getByRole("dialog", { name: "Çeviri" });
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel("Türkçe metin")).toBeVisible();
    await panel.getByRole("button", { name: "Dilleri değiştir" }).click();
    await expect(panel.getByLabel("Almanca metin")).toBeVisible();
    const box = await panel.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 361) + (box?.width ?? 1)).toBeLessThanOrEqual(361);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(translate).toBeFocused();
  } finally {
    await close();
  }
});
