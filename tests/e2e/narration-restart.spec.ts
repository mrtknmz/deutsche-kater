import { expect, test, type Page } from "@playwright/test";
import { previewTarget, signIn } from "./helpers";

async function positionFixture(page: Page) {
  let clears = 0;
  let revision = 1;
  let position: { position: number; duration: number; speed: number } | null = {
    position: 12,
    duration: 60,
    speed: 1,
  };
  let updatedAt = new Date().toISOString();
  // Model the private position store without changing real learning records.
  await page.route("**/api/r19/workspace**", async (route) => {
    const request = route.request();
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    const key = body?.key ?? new URL(request.url()).searchParams.get("key");
    if (!key?.startsWith("playback:R19-T-113:")) return route.continue();
    if (body) {
      expect(body.expectedRevision).toBe(revision);
      position = body.value;
      revision++;
      updatedAt = new Date().toISOString();
      if (position === null) clears++;
    }
    return route.fulfill({
      status: 200,
      json: {
        kind: "workspace",
        key,
        revision,
        updatedAt,
        value: position,
      },
    });
  });
  const pcm = Buffer.alloc(60 * 24000 * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  const audio = new URL("/r19-playback-fixture.wav", previewTarget().base);
  await page.route("**/r19-playback-fixture.wav", (route) =>
    route.fulfill({
      status: 200,
      contentType: "audio/wav",
      body: Buffer.concat([header, pcm]),
    }),
  );
  await page.route("**/api/r19/narration", (route) =>
    route.fulfill({
      status: 200,
      json: { audioUrl: audio.href, mimeType: "audio/wav", cues: [] },
    }),
  );
  return {
    clears: () => clears,
    position: () => position?.position ?? null,
    remoteRestart(at = Date.now() + 1000) {
      position = null;
      revision++;
      updatedAt = new Date(at).toISOString();
    },
  };
}

test("restarting a resumed lesson clears its shared position before the player closes", async ({
  page,
  context,
}) => {
  const signOut = await signIn(context);
  const saved = await positionFixture(page);
  try {
    await page.goto("/learn/R19-T-113");
    await page
      .getByRole("button", { name: "Dersi dinle", exact: true })
      .click();
    const restart = page.getByRole("button", {
      name: "Baştan dinle",
      exact: true,
    });
    await expect(restart).toBeVisible();
    await restart.click();
    await expect.poll(saved.clears, { timeout: 3000 }).toBe(1);
    await page
      .getByRole("button", { name: "Sesli dersi kapat", exact: true })
      .click();
  } finally {
    await signOut();
  }
});

for (const newer of [true, false]) {
  test(`${newer ? "a newer" : "an older"} restart from another device ${newer ? "replaces an older" : "preserves a newer"} local resume position`, async ({
    page,
    context,
  }) => {
    const signOut = await signIn(context);
    const saved = await positionFixture(page);
    try {
      await page.goto("/learn/R19-T-113");
      await page
        .getByRole("button", { name: "Dersi dinle", exact: true })
        .click();
      const audio = page
        .getByRole("region", { name: "Sesli ders", exact: true })
        .locator('audio[aria-label="Sesli ders oynatıcısı"]');
      await expect
        .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime))
        .toBeGreaterThan(12.5);
      await page
        .getByRole("button", { name: "Sesli dersi kapat", exact: true })
        .click();
      await expect.poll(saved.position).toBeGreaterThan(12);
      // The local resume above came from the actual player. A second device now
      // restarts; only the remote fixture changes, never the browser's storage.
      saved.remoteRestart(Date.now() + (newer ? 1000 : -1000));
      await page.reload();
      await page
        .getByRole("button", { name: "Dersi dinle", exact: true })
        .click();
      await expect(audio).toBeVisible();
      await expect
        .poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState))
        .toBeGreaterThanOrEqual(1);
      const restart = page.getByRole("button", {
        name: "Baştan dinle",
        exact: true,
      });
      if (newer) {
        await expect
          .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime), {
            timeout: 1000,
          })
          .toBeLessThan(3);
        await expect(restart).toHaveCount(0);
      } else {
        await expect(restart).toBeVisible();
        await expect(page.getByText(/Kaldığın yer · 0:1[2-9]/u)).toBeVisible();
      }
      await page
        .getByRole("button", { name: "Sesli dersi kapat", exact: true })
        .click();
    } finally {
      await signOut();
    }
  });
}
