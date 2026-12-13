import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("keeps an edit after a gateway error and saves it on a fresh attempt", async ({
  page,
  context,
}) => {
  const signOut = await signIn(context);
  const input = page.getByRole("spinbutton", {
    name: "Günlük çalışma hedefi (dakika)",
    exact: true,
  });
  const save = page.getByRole("button", { name: "Tercihleri kaydet" });
  const route = "**/api/preferences";
  let original: string | undefined;
  let saved = false;
  try {
    await page.goto("/settings");
    await expect(input).toBeVisible();
    original = await input.inputValue();
    const draft = String(+original < 720 ? +original + 1 : +original - 1);
    await page.route(route, (r) =>
      r.fulfill({
        status: 502,
        contentType: "text/html",
        body: "<html>Temporary gateway error</html>",
      }),
    );
    await input.fill(draft);
    await save.click();
    await expect(
      page.getByRole("alert").filter({
        hasText: "İşlem tamamlanamadı. Biraz sonra tekrar deneyebilirsin.",
      }),
    ).toBeVisible();
    await expect(input).toHaveValue(draft);
    await page.unroute(route);
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/preferences" && r.ok(),
    );
    await save.click();
    await response;
    saved = true;
    await expect(
      page.getByRole("status").filter({ hasText: "Tercihlerin kaydedildi." }),
    ).toBeVisible();
    await page.reload();
    await expect(input).toHaveValue(draft);
  } finally {
    await page.unroute(route);
    try {
      if (saved && original) {
        await input.fill(original);
        const response = page.waitForResponse(
          (r) => new URL(r.url()).pathname === "/api/preferences" && r.ok(),
        );
        await save.click();
        await response;
        await expect(
          page
            .getByRole("status")
            .filter({ hasText: "Tercihlerin kaydedildi." }),
        ).toBeVisible();
      }
    } finally {
      await signOut();
    }
  }
});
