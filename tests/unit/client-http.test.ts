import { afterEach, describe, expect, it, vi } from "vitest";
import { post } from "@/lib/client-http";

afterEach(() => vi.unstubAllGlobals());

describe("messages during disconnected or interrupted saves", () => {
  it("does not show a browser parser error or mark an HTML gateway page as saved", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>gateway</html>", { status: 502 }),
      )
      .mockResolvedValueOnce(new Response("<html>unexpected page</html>"));
    vi.stubGlobal("fetch", fetch);
    await expect(post("/api/preferences", {})).rejects.toMatchObject({
      status: 502,
      message: "İşlem tamamlanamadı. Biraz sonra tekrar deneyebilirsin.",
    });
    await expect(post("/api/preferences", {})).rejects.toMatchObject({
      status: 200,
    });
  });
  it("distinguishes a missing connection and preserves structured conflict handling", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        Response.json(
          { error: "Ayar başka bir cihazda değişti.", code: "STATE_CHANGED" },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ saved: true }));
    vi.stubGlobal("fetch", fetch);
    await expect(post("/api/preferences", {})).rejects.toThrow(
      "Bağlantı kurulamadı.",
    );
    await expect(post("/api/preferences", {})).rejects.toMatchObject({
      status: 409,
      code: "STATE_CHANGED",
      message: "Ayar başka bir cihazda değişti.",
    });
    await expect(post("/api/preferences", {})).resolves.toEqual({
      saved: true,
    });
  });
});
