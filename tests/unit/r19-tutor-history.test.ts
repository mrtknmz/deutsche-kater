import { describe, expect, it } from "vitest";
import { tutorEvent, tutorHistory, tutorSourceLinks } from "@/lib/r19/tutor";
import type { R19Catalog } from "@/lib/r19/types";

const edition = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const catalog = {
  edition_id: edition,
  chapters: [],
  topics: [{ id: "r19-t001", code: "R19-T-001", title: "Ana cümle" }],
} as unknown as R19Catalog;
describe("R19 tutor history and citations", () => {
  it("keeps only current source-bound messages and restores their book links", () => {
    const metadata = {
      edition_id: edition,
      source_refs: [{ topic_code: "R19-T-001", node_id: "r19-t001-n002" }],
    };
    const base = {
      role: "assistant" as const,
      message_text: "Bir açıklama",
      message_json: metadata,
    };
    const messages = tutorHistory(
      [
        { ...base, message_text: "Legacy", message_json: { mode: "chat" } },
        {
          ...base,
          message_text: "Other edition",
          message_json: {
            ...metadata,
            edition_id: "11111111-1111-4111-8111-111111111111",
          },
        },
        {
          ...base,
          message_text: "<think>Hidden reasoning</think>Bir açıklama",
        },
        { ...base, role: "user", message_text: "Neden?" },
      ],
      catalog,
    );
    expect(messages.map((m) => m.text)).toEqual(["Bir açıklama", "Neden?"]);
    expect(messages[0]?.sources).toEqual([
      { title: "Ana cümle", href: "/learn/R19-T-001#r19-t001-n002" },
    ]);
    expect(messages[1]?.sources).toEqual([]);
  });
  it("rejects missing topics and cross-topic node links and deduplicates topics", () => {
    expect(
      tutorSourceLinks(
        [
          { topic_code: "R19-T-001", node_id: "r19-t002-n001" },
          { topic_code: "R19-T-002", node_id: "r19-t002-n001" },
          { topic_code: "R19-T-001", node_id: "r19-t001-n002" },
          { topic_code: "R19-T-001", node_id: "r19-t001-n003" },
        ],
        catalog,
      ),
    ).toEqual([{ title: "Ana cümle", href: "/learn/R19-T-001#r19-t001-n002" }]);
  });
  it("does not accept external links or arbitrary paths as source events", () => {
    for (const href of [
      "https://attacker.test",
      "javascript:alert(1)",
      "/settings",
      "/learn/A1-GR-001",
    ])
      expect(
        tutorEvent.safeParse({
          type: "sources",
          sources: [{ title: "Link", href }],
        }).success,
      ).toBe(false);
    expect(
      tutorEvent.safeParse({
        type: "sources",
        sources: [
          { title: "Ana cümle", href: "/learn/R19-T-001#r19-t001-n001" },
        ],
      }).success,
    ).toBe(true);
  });
});
