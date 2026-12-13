import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the saved-lessons icon shares the link text's line on phone and desktop", async ({
  page,
  context,
}) => {
  const signOut = await signIn(context);
  try {
    await page.goto("/learn/R19-T-113");
    const link = page.getByRole("link", {
      name: "Kayıtlı dersler",
      exact: true,
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(link).toBeVisible();
      const bounds = await link.boundingBox();
      const icon = await link.locator("svg").boundingBox();
      expect(bounds).not.toBeNull();
      expect(icon).not.toBeNull();
      expect(
        Math.abs(bounds!.y + bounds!.height / 2 - icon!.y - icon!.height / 2),
        `icon/text alignment at ${width}px`,
      ).toBeLessThan(1);
    }
  } finally {
    await signOut();
  }
});
