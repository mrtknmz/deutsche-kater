import { describe, expect, it } from "vitest";
import { studyReturnPath } from "@/lib/auth/return-path";

describe("study links after sign in", () => {
  it("keeps a study route, its filters and a lesson fragment", () => {
    expect(studyReturnPath("/practice?goal=R19-O-001&topic=R19-T-001")).toBe(
      "/practice?goal=R19-O-001&topic=R19-T-001",
    );
    expect(studyReturnPath("/learn/R19-T-001#r19-t001-n001")).toBe(
      "/learn/R19-T-001#r19-t001-n001",
    );
    expect(studyReturnPath("/errors/34")).toBe("/errors/34");
    expect(studyReturnPath("/search?q=Stra%C3%9Fe&kind=note&page=2")).toBe(
      "/search?q=Stra%C3%9Fe&kind=note&page=2",
    );
    expect(studyReturnPath("/compare?pair=dass-zu")).toBe(
      "/compare?pair=dass-zu",
    );
    expect(studyReturnPath("/notes?kind=bookmarks&q=edat&page=2")).toBe(
      "/notes?kind=bookmarks&q=edat&page=2",
    );
  });

  it("rejects cross-origin, action, login and normalized traversal paths", () => {
    for (const value of [
      "//example.test/practice",
      "/\\example.test/practice",
      "https://example.test/practice",
      "/%2f%2fexample.test",
      "/api/auth/logout",
      "/login",
      "/learn/../practice",
      "/%2e%2e/practice",
      "/learn/R19-T-001\n",
      ["/practice"],
      undefined,
    ])
      expect(studyReturnPath(value)).toBeNull();
  });
});
