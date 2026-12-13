import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedMemberHandle } from "@/lib/auth/member";

describe("member allowlist", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("keeps the two canonical members available in every environment", () => {
    expect(isAllowedMemberHandle("mert")).toBe(true);
    expect(isAllowedMemberHandle("kardelen")).toBe(true);
  });

  it("allows the preview test member in an explicitly enabled Vercel Preview", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("PREVIEW_TEST_MEMBER_ENABLED", "true");
    expect(isAllowedMemberHandle("preview")).toBe(true);
  });

  it("allows the production test member only with the separate Production flag", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("PREVIEW_TEST_MEMBER_ENABLED", "true");
    expect(isAllowedMemberHandle("preview")).toBe(false);
    vi.stubEnv("PRODUCTION_TEST_MEMBER_ENABLED", "true");
    expect(isAllowedMemberHandle("preview")).toBe(true);
  });

  it("does not allow the preview test member by default", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("PREVIEW_TEST_MEMBER_ENABLED", "false");
    vi.stubEnv("PRODUCTION_TEST_MEMBER_ENABLED", "false");
    expect(isAllowedMemberHandle("preview")).toBe(false);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("PREVIEW_TEST_MEMBER_ENABLED", "false");
    expect(isAllowedMemberHandle("preview")).toBe(false);
  });
});
