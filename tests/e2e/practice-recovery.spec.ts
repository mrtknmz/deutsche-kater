import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

for (const kind of ["open", "closed"] as const) {
  test(`${kind} practice keeps the original submission after a lost acknowledgement and reload`, async ({
    page,
    context,
  }) => {
    const signOut = await signIn(context);
    // The Preview page and its lesson are real. This transport fixture models
    // a server commit followed by a lost response, without adding learner data.
    const bodies: Record<string, unknown>[] = [];
    const commits = new Map<string, number>();
    try {
      await page.route(`**/api/r19/practice/${kind}`, async (route) => {
        const body = route.request().postDataJSON();
        bodies.push(body);
        const id = String(body.requestId);
        if (!commits.has(id)) commits.set(id, 50000 + commits.size);
        if (bodies.length === 1) return route.abort("failed");
        return route.fulfill({
          status: 200,
          json:
            kind === "closed"
              ? {
                  saved: true,
                  attemptId: commits.get(id),
                  isCorrect: true,
                  explanationTr: "Çekimli fiil ikinci yerde.",
                  countsTowardPractice: true,
                }
              : {
                  saved: true,
                  attemptId: commits.get(id),
                  pending: false,
                  feedback: {
                    summaryTr: "Çekimli fiil ikinci yerde.",
                    strengthsTr: [],
                    suggestionsTr: [],
                    correctedText: null,
                    errors: [],
                    retryRequired: false,
                  },
                },
        });
      });
      await page.goto("/practice?goal=R19-O-001");
      const activity = page
        .locator(".r19-activity")
        .filter({
          has:
            kind === "closed"
              ? page.getByRole("radio")
              : page.getByRole("textbox", { name: "Yanıtın", exact: true }),
        })
        .first();
      const answer = "Heute lerne ich Deutsch.";
      const fill = async () => {
        if (kind === "closed")
          await activity.getByRole("radio").first().check();
        else
          await activity
            .getByRole("textbox", { name: "Yanıtın", exact: true })
            .fill(answer);
      };
      await fill();
      await activity
        .getByRole("button", { name: "Yanıtımı değerlendir", exact: true })
        .click();
      await expect(activity.getByRole("alert")).toContainText(
        "Bağlantı tamamlanamadı",
      );
      await page.reload();
      if (kind === "open")
        await expect(
          activity.getByRole("textbox", { name: "Yanıtın", exact: true }),
        ).toHaveValue(answer);
      await fill();
      await activity
        .getByRole("button", { name: "Yanıtımı değerlendir", exact: true })
        .click();
      await expect(activity.locator(".r19-activity-feedback")).toContainText(
        "Çekimli fiil ikinci yerde.",
      );
      expect(bodies).toHaveLength(2);
      expect(commits.size).toBe(1);
      expect(bodies[1]).toEqual(bodies[0]);
    } finally {
      await signOut();
    }
  });
}
