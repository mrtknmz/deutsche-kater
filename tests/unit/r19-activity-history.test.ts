import { describe, it, expect } from "vitest";
import { historicalQuestionText } from "@/lib/r19/activity-history";
describe("historic question presentation", () => {
  it("preserves the original task while keeping the old internal scope note out of learner prose", () => {
    const invitation =
      "Günlük hayatından bir düşünceyi bu yapıyla Almanca ifade edebilirsin. Ne anlatmak istediğini Türkçe de eklersen, seçtiğin biçim ve anlam üzerine birlikte daha ayrıntılı konuşabiliriz.";
    const item = {
      kind: "open_feedback",
      prompt_markdown:
        "Kaynakta açıklanan sınırlara bağlı kalır.\n\n" + invitation,
    };
    const original = item.prompt_markdown;
    expect(historicalQuestionText(item)).toBe(invitation);
    expect(item.prompt_markdown).toBe(original);
  });
  it("never replaces a historic question with the newly authored question and retains normal teaching paragraphs", () => {
    const item = {
      kind: "open_feedback",
      prompt_markdown:
        "Bir zaman öbeği tek öge olabilir.\n\nYarın ne yapacağını nasıl söylersin?",
    };
    expect(historicalQuestionText(item)).toBe(item.prompt_markdown);
    const closed = {
      kind: "closed",
      prompt_markdown: "Hangi cümle anlamı koruyor?",
    };
    expect(historicalQuestionText(closed)).toBe(closed.prompt_markdown);
  });
});
