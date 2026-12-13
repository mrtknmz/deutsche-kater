import { describe, expect, it } from "vitest";
import { contradictsWhilePlural } from "@/lib/r19/feedback-scope";

describe("articelless plural feedback", () => {
  it("rejects the observed reversal of the adjective marking", () => {
    expect(
      contradictsWhilePlural(
        "Während langer Gespräche ifadesinde Genitiv gösteren bir artikel veya sıfat eki bulunmadığı durumlarda, sıfat eki bu durumu üstlenir.",
      ),
    ).toBe(true);
    expect(
      contradictsWhilePlural(
        "**Während langer Gespräche** ifadesinde *langer* Dativ çoğulu gösterir.",
      ),
    ).toBe(true);
  });

  it("allows an explanation of the two different forms in either order", () => {
    expect(
      contradictsWhilePlural(
        "Während langer Gespräche ifadesinde artikel yok, ama langer biçimindeki -er Genitiv çoğulu gösterir. Während Gesprächen grubunda ne artikel ne sıfat vardır.",
      ),
    ).toBe(false);
    expect(
      contradictsWhilePlural(
        "Während Gesprächen grubunda artikel ve sıfat yoktur; während langer Gespräche örneğinde artikel olmasa da sıfatın -er eki Genitiv çoğulu gösterir.",
      ),
    ).toBe(false);
  });
});
