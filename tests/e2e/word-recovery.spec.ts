import { expect, test } from "@playwright/test";
import corpus from "../../content/r19/corpus.json";
import material from "../../content/r19/release.json";
import { signInWithSession } from "./helpers";

const R19_EDITION_ID = material.edition_id;

test("a learner can save a word with their own meaning when the automatic explanation is unavailable", async ({
  context,
  page,
}) => {
  const session = await signInWithSession(context);
  let created: { key: string; revision: number } | undefined;
  try {
    await page.goto("/learn/R19-T-001");
    const url = "/api/r19/words";
    const origin = new URL(page.url()).origin;
    const sourceId = "r19-t001-n005";
    const phrase = "Kurs";
    const identity = {
      editionId: R19_EDITION_ID,
      action: "prepare",
      manual: true,
      topicCode: "R19-T-001",
      sourceId,
      phrase,
    };
    const candidate = await context.request.post(url, {
      headers: { origin },
      data: identity,
    });
    expect(candidate.ok()).toBeTruthy();
    const blank = await candidate.json();
    expect(blank.existingRevision).toBe(0);
    expect(blank.profile.meaningTr).toBe("");
    await page.route("**/api/r19/words", (route) => {
      const r = route.request();
      if (
        r.method() === "POST" &&
        r.postDataJSON().action === "prepare" &&
        !r.postDataJSON().manual
      )
        return route.fulfill({
          status: 503,
          json: {
            code: "LEARNING_HELP_UNAVAILABLE",
            error: "Otomatik anlam açılamadı.",
          },
        });
      return route.continue();
    });
    await page
      .locator(`[data-r19-source="${sourceId}"]`)
      .evaluate((element, text) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const from = node.textContent?.indexOf(text) ?? -1;
          if (from < 0) continue;
          const range = document.createRange();
          range.setStart(node, from);
          range.setEnd(node, from + text.length);
          const selection = window.getSelection()!;
          selection.removeAllRanges();
          selection.addRange(range);
          return;
        }
        throw Error("The unchanged lesson fixture is missing its word");
      }, phrase);
    await page
      .getByRole("button", { name: "Kelime defterine ekle", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Kelime defterine ekle" });
    await expect(dialog.getByRole("alert")).toHaveText(
      "Otomatik anlam açılamadı.",
    );
    await dialog
      .getByRole("button", { name: "Anlamı kendim yazacağım" })
      .click();
    const meaning = dialog.getByRole("textbox", { name: "Türkçe anlamı" });
    await expect(meaning).toBeFocused();
    const save = dialog.getByRole("button", { name: "Kaydet", exact: true });
    await expect(save).toBeDisabled();
    await meaning.fill("Eğitim verilen kurs");
    const receipt = page.waitForResponse(
      (r) =>
        r.url().endsWith(url) && r.request().postDataJSON()?.action === "save",
    );
    await save.click();
    const response = await receipt;
    expect(response.ok()).toBeTruthy();
    created = await response.json();
    expect(created!.key).toBe(blank.key);
    await expect(dialog).toHaveCount(0);
    const read = await context.request.get(`${url}?key=${blank.key}`);
    expect(read.ok()).toBeTruthy();
    const { value } = await read.json();
    expect(value.profile.meaningTr).toBe("Eğitim verilen kurs");
    expect(value.source).toEqual(blank.source);
  } finally {
    try {
      if (created) {
        const { data, error } = await session.admin
          .from("r19_personal_learning")
          .delete()
          .eq("user_id", session.userId)
          .eq("material_edition_id", R19_EDITION_ID)
          .eq("kind", "word")
          .eq("record_key", created.key)
          .eq("revision", created.revision)
          .select("record_key");
        expect(error).toBeNull();
        expect(data?.length).toBe(1);
      }
    } finally {
      await session.signOut();
    }
  }
});

test("a saved written word review survives a lost response, a reload and a failed card refresh", async ({
  page,
  context,
}) => {
  const session = await signInWithSession(context);
  let fixture: { key: string; revision: number } | undefined;
  let fixturePhrase = "";
  const reviewIds = new Set<string>();
  let submitted = 0;
  let lostResponses = 0;
  let brokenRefreshes = 0;
  let realRefreshes = 0;
  try {
    // Only create a fixture in the separately verified Preview environment.
    // If another test or a learner has this word, leave it in place.
    await page.goto("/learn/R19-T-001");
    const lesson = corpus.topics.find(({ code }) => code === "R19-T-001")!;
    const prepare = async (
      phrase: string,
      sourceId: string,
      meaningTr: string,
      plural: string | null,
      exampleDe: string,
    ) => {
      const node = lesson.nodes.find(({ id }) => id === sourceId)!;
      // This is a save/retry test; a known card avoids an unrelated model call.
      const saved = await context.request.post("/api/r19/words", {
        headers: { origin: new URL(page.url()).origin },
        data: {
          editionId: R19_EDITION_ID,
          action: "save",
          topicCode: lesson.code,
          sourceId,
          phrase,
          sourceHash: node.source_sha256,
          profile: {
            lemma: phrase,
            meaningTr,
            type: "noun",
            article: "der",
            plural,
            past: null,
            valency: null,
            explanationTr: "",
            exampleDe,
          },
          favorite: false,
          expectedRevision: 0,
        },
      });
      if (saved.status() === 409) return null;
      expect(saved.status()).toBe(200);
      return (await saved.json()) as { key: string; revision: number };
    };
    for (const [phrase, node, meaning, plural, example] of [
      [
        "Kurs",
        "r19-t001-n005",
        "kurs",
        "die Kurse",
        "Der Kurs beginnt um neun.",
      ],
      [
        "Unterricht",
        "r19-t001-n007",
        "ders",
        null,
        "Der Unterricht beginnt bald.",
      ],
      ["Tee", "r19-t001-n002", "çay", "die Tees", "Der Tee ist noch warm."],
    ] as const) {
      const row = await prepare(phrase, node, meaning, plural, example);
      if (row) {
        fixture = row;
        fixturePhrase = phrase;
        break;
      }
    }
    expect(fixture).toBeDefined();
    if (!fixture) throw Error("No disposable Preview word found");
    const key = fixture.key;
    await page.route("**/api/r19/words", async (route) => {
      const r = route.request();
      if (r.method() === "POST" && r.postDataJSON().action === "review") {
        const body = r.postDataJSON();
        expect(body.key).toBe(key);
        reviewIds.add(body.requestId);
        submitted++;
        if (submitted === 1) {
          const committed = await route.fetch();
          expect(committed.status()).toBe(200);
          expect((await committed.json()).key).toBe(body.requestId);
          lostResponses++;
          return route.abort("failed");
        }
      }
      return route.continue();
    });
    await page.route("**/api/r19/words?key=" + key, (route) => {
      if (!brokenRefreshes) {
        brokenRefreshes++;
        return route.fulfill({
          status: 503,
          contentType: "text/plain",
          body: "Temporary refresh failure",
        });
      }
      realRefreshes++;
      return route.continue();
    });
    await page.goto("/words?key=" + key);
    await page.getByRole("button", { name: "Yazma", exact: true }).click();
    await page.getByRole("textbox", { name: "Yanıtın" }).fill(fixturePhrase);
    await page.getByRole("button", { name: "Hatırladım" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Bağlantı kurulamadı" }),
    ).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Yazma", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Yanıtın" })).toHaveValue(
      fixturePhrase,
    );
    await page.getByRole("button", { name: "Hatırladım" }).click();
    const notice = page
      .getByRole("status")
      .filter({ hasText: "Bu tekrar kaydedildi." });
    await expect(notice).toBeVisible();
    expect(reviewIds.size).toBe(1);
    await expect(notice).toBeFocused();
    await expect(
      page.getByRole("alert").filter({ hasText: "Tekrarın kaydedildi" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Hatırladım" })).toHaveCount(
      0,
    );
    await page.getByRole("button", { name: "Kartı yenile" }).click();
    await expect(
      page.getByRole("button", { name: "Yeni deneme" }),
    ).toBeVisible();
    expect({
      submitted,
      lostResponses,
      realRefreshes,
      brokenRefreshes,
      distinctIds: reviewIds.size,
    }).toEqual({
      submitted: 2,
      lostResponses: 1,
      realRefreshes: 1,
      brokenRefreshes: 1,
      distinctIds: 1,
    });
    const card = await context.request.get("/api/r19/words?key=" + key);
    expect(card.ok()).toBeTruthy();
    expect((await card.json()).value.states.writing.reviews).toBe(1);
  } finally {
    try {
      if (fixture) {
        const onlyOwnFixture = () =>
          session.admin
            .from("r19_personal_learning")
            .delete()
            .eq("user_id", session.userId)
            .eq("material_edition_id", R19_EDITION_ID);
        for (const id of reviewIds) {
          const removed = await onlyOwnFixture()
            .eq("kind", "word_review")
            .eq("record_key", id)
            .eq("value->>cardKey", fixture.key);
          expect(removed.error).toBeNull();
        }
        const found = await context.request.get(
          "/api/r19/words?key=" + fixture.key,
        );
        expect(found.ok()).toBeTruthy();
        const { revision } = await found.json();
        const removed = await onlyOwnFixture()
          .eq("kind", "word")
          .eq("record_key", fixture.key)
          .eq("revision", revision)
          .select("record_key");
        expect(removed.error).toBeNull();
        expect(removed.data?.length).toBe(1);
      }
    } finally {
      await session.signOut();
    }
  }
});
