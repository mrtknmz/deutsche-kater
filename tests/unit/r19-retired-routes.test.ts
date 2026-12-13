import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
const member = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/member", () => ({ getMember: member }));
const routes = [
  () => import("@/app/api/learn/mcq/route"),
  () => import("@/app/api/learn/open/route"),
  () => import("@/app/api/learn/production/route"),
  () => import("@/app/api/masterbook/progress/route"),
  () => import("@/app/api/audio/tts/route"),
  () => import("@/app/api/simulations/start/route"),
  () => import("@/app/api/simulations/submit/route"),
  () => import("@/app/api/simulations/grade/route"),
  () => import("@/app/api/simulations/finish/route"),
  () => import("@/app/api/simulations/review/route"),
  () => import("@/app/api/simulations/audio/route"),
];
function request(origin = "https://app.test") {
  return new Request("https://app.test/api/legacy", {
    method: "POST",
    headers: { host: "app.test", origin },
  });
}
describe("retired education entry points", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    member.mockResolvedValue({ userId: "member" });
  });
  it("returns410 for every legacy writer without invoking any source/attempt/provider method", async () => {
    for (const load of routes) {
      const { POST } = await load();
      const response = await POST(request());
      expect(response.status).toBe(410);
      expect(await response.json()).toMatchObject({ code: "ACTIVITY_RETIRED" });
    }
    const { GET } = await import("@/app/api/resources/[id]/route");
    expect((await GET()).status).toBe(410);
  });
  it("still checks origin and membership", async () => {
    const { POST } = await routes[0]!();
    expect((await POST(request("https://attacker.test"))).status).toBe(403);
    expect(member).not.toHaveBeenCalled();
    member.mockRejectedValue(new ApiError(403, "ACCESS_DENIED", "Erişim yok."));
    expect((await POST(request())).status).toBe(403);
  });
});
