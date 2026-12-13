import { test, expect } from "@playwright/test";
import { previewTarget, signIn } from "./helpers";

test("guest navigation and private reads have the correct boundaries", async ({
  page,
  request,
}) => {
  await page.goto("/today");
  const login = new URL(page.url());
  expect(login.pathname).toBe("/login");
  expect(login.searchParams.get("next")).toBe("/today");
  await expect(
    page.getByRole("button", { name: "Giriş", exact: true }),
  ).toBeVisible();
  const reads = await Promise.all(
    [
      "/api/search?q=Dativ&kind=book",
      "/api/r19/annotations?topic=R19-T-001",
      "/api/r19/offline?topic=R19-T-030",
      "/api/r19/workspace?key=reader",
      "/api/wortliste/marks",
      "/api/r19/words",
    ].map((path) => request.get(path, { maxRedirects: 0 })),
  );
  for (const response of reads) {
    expect(response.status(), new URL(response.url()).pathname).toBe(401);
    expect(response.headers()["cache-control"]).toMatch(/private.*no-store/);
  }
});

test("the current study routes open with an authenticated member", async ({
  page,
  context,
}) => {
  const close = await signIn(context);
  try {
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.name));
    for (const [path, title] of [
      ["/", "Ana sayfa"],
      ["/today", "Bugün"],
      ["/curriculum", "Ders"],
      ["/masterbook/r19-c01", "Cümleyi kurmak ve soruyu sormak"],
      ["/learn/R19-T-108", "İşi ve ortaya çıkan durumu öne çıkarmak"],
      ["/practice", "Alıştırmalar"],
      [
        "/practice?goal=R19-O-001",
        "Cümlenin başındaki bilgi değişirken fiilin yerini korumak",
      ],
      ["/progress", "İlerleme"],
      ["/errors", "Yanıtlar"],
      ["/notes", "Notlarım"],
      ["/words", "Kelimeler"],
      ["/wortliste?q=der", "Wortliste"],
      ["/study", "Çalışma"],
      ["/compare?pair=werden-sein-passiv", "Karşılaştırmalar"],
      ["/tutor", "Öğretmen"],
      ["/settings", "Ayarlar"],
      ["/search?q=Dativ&kind=book", "Ara"],
    ] as const) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      await expect(page.locator("main h1").first(), path).toHaveText(title);
      expect(new URL(page.url()).origin).toBe(previewTarget().base);
    }
    for (const path of ["/goethe", "/fsp", "/resources"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/curriculum$/);
    }
    expect(failures).toEqual([]);
  } finally {
    await close();
  }
});

test("book search pages contain different lessons and correct anchors", async ({
  page,
  context,
}) => {
  const close = await signIn(context);
  try {
    await page.goto("/search?q=Dativ&kind=book");
    const group = page.locator(".search-lesson-result");
    await expect(group).toHaveCount(12);
    const topics = (await group.locator("h3 a").all()).map(async (e) =>
      e.getAttribute("href"),
    );
    const first = await Promise.all(topics);
    await page.getByRole("link", { name: "Sonraki sayfa" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(group).toHaveCount(12);
    const second = await Promise.all(
      (await group.locator("h3 a").all()).map((e) => e.getAttribute("href")),
    );
    expect(
      second.every(
        (href) => href?.startsWith("/learn/R19-T-") && !first.includes(href),
      ),
    ).toBe(true);
    await page.getByRole("link", { name: "Önceki sayfa" }).click();
    await expect(page).not.toHaveURL(/page=2/);
  } finally {
    await close();
  }
});

test("lesson controls keep their topic and disclose the optional download", async ({
  page,
  context,
}) => {
  const close = await signIn(context);
  try {
    await page.goto("/learn/R19-T-030");
    const download = page.getByRole("button", {
      name: "Çevrimdışı kaydet",
      exact: true,
    });
    await expect(download).toHaveAttribute("aria-expanded", "false");
    await download.click();
    await expect(download).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.getByRole("checkbox", { name: "Hazır sesi de kaydet" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Vazgeç", exact: true }).click();
    await expect(download).toHaveAttribute("aria-expanded", "false");
    await page.getByText("Öğrenme hedefleri", { exact: true }).click();
    await page.locator(".r19-goals a").first().click();
    await expect(page).toHaveURL(/topic=R19-T-030/);
    const link = page.locator(
      'nav[aria-label="Alıştırma yolu"] a[href="/practice?topic=R19-T-030"]',
    );
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/practice\?topic=R19-T-030$/);
  } finally {
    await close();
  }
});
