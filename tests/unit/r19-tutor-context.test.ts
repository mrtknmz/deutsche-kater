import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/validation/http";
const edition = "45c52e21-1a5e-5055-b1e5-2d3035261c68";
const mocks = vi.hoisted(() => ({
  catalog: vi.fn(),
  topic: vi.fn(),
  progress: vi.fn(),
  search: vi.fn(),
  tail: vi.fn(),
}));
vi.mock("@/lib/r19/source", () => ({
  getR19Catalog: mocks.catalog,
  getR19Topic: mocks.topic,
  getR19Progress: mocks.progress,
  searchR19: mocks.search,
  R19_EDITION_ID: "45c52e21-1a5e-5055-b1e5-2d3035261c68",
}));
vi.mock("@/lib/db/queries", () => ({ getTutorTail: mocks.tail }));
import {
  r19TutorContext,
  r19SearchTerms,
  R19_TUTOR_SYSTEM,
} from "@/lib/ai/r19-context";

const corpus = JSON.parse(readFileSync("content/r19/corpus.json", "utf8"));
const contract = JSON.parse(
  readFileSync("content/r19/r19_learning_objectives.json", "utf8"),
);
type Node = { id: string; markdown: string };
type Topic = {
  id: string;
  code: string;
  title: string;
  de_title: string;
  body_markdown: string;
  nodes: Node[];
};
const topics: Topic[] = corpus.topics.map((t: Topic, i: number) => ({
  ...t,
  code: contract.topics[i].code,
}));
const catalog = {
  edition_id: edition,
  topics: topics.map((t, i) => ({
    id: t.id,
    code: t.code,
    title: t.title,
    de_title: t.de_title,
    order: i + 1,
    read_at: null,
  })),
};
describe("R19 tutor retrieval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.catalog.mockResolvedValue(catalog);
    mocks.progress.mockResolvedValue({
      topics_read: 0,
      topics_total: 183,
      self_assessed_topics: 0,
      practice_objectives_measured: 0,
      objectives_total: 404,
      due_reviews: 0,
    });
    mocks.topic.mockImplementation(async (code: string) =>
      topics.find((t) => t.code === code),
    );
    mocks.search.mockResolvedValue([]);
    mocks.tail.mockResolvedValue({ thread: null, messages: [] });
  });
  it("keeps the selected rule and its examples in the original source order", async () => {
    const result = await r19TutorContext({
      message: "Bu konuyu açıklar mısın?",
      topicCode: topics[0]!.code,
    });
    expect(result.context.edition_id).toBe(edition);
    expect(result.context.source_passages.map((p) => p.markdown)).toEqual(
      topics[0]!.nodes.map((n) => n.markdown),
    );
    expect(result.context.reading.read).toBe(0);
    expect(result.context.practice.measured).toBe(0);
    expect(result.sources[0]!.href).toBe(`/learn/${topics[0]!.code}`);
  });
  it("retrieves a specific private-lesson word without substituting an old micro-lesson", async () => {
    const topic =
      topics.find((t) => t.body_markdown.includes("Cookie")) ??
      topics.find((t) => t.body_markdown.includes("Keks"));
    expect(topic).toBeTruthy();
    const word = topic!.body_markdown.includes("Cookie") ? "Cookie" : "Keks";
    const node = topic!.nodes.find((n) => n.markdown.includes(word))!;
    mocks.search.mockResolvedValue([
      { topic_code: topic!.code, source_node_id: node.id },
    ]);
    const result = await r19TutorContext({
      message: `${word} sözcüğünün kullanımı`,
    });
    expect(
      result.context.source_passages.some(
        (p) => p.node_id === node.id && p.markdown === node.markdown,
      ),
    ).toBe(true);
    expect(result.sources.some((s) => s.topic_code === topic!.code)).toBe(true);
  });
  it("bounds large topics using whole nodes and clearly marks partial context", async () => {
    const topic = [...topics].sort(
      (a, b) => b.body_markdown.length - a.body_markdown.length,
    )[0]!;
    const result = await r19TutorContext({
      message: "Bu konuyu açıklar mısın?",
      topicCode: topic.code,
    });
    expect(result.context.source_context_is_partial).toBe(true);
    expect(result.context.source_passages.length).toBeLessThanOrEqual(30);
    expect(
      result.context.source_passages.reduce(
        (sum, p) => sum + p.markdown.length,
        0,
      ),
    ).toBeLessThanOrEqual(16000);
    for (const passage of result.context.source_passages)
      expect(
        topics
          .find((t) => t.code === passage.topic_code)!
          .nodes.find((n) => n.id === passage.node_id)!.markdown,
      ).toBe(passage.markdown);
  });
  it("keeps a relevant late passage when earlier large blocks exceed the context budget", async () => {
    const original = topics[0]!;
    const nodes = [
      {
        ...original.nodes[0],
        id: "r19-t001-n001",
        kind: "paragraph",
        markdown: "Genel açıklama. ".repeat(600),
        tree: {
          type: "paragraph",
          children: [{ type: "text", value: "Genel açıklama." }],
        },
      },
      {
        ...original.nodes[0],
        id: "r19-t001-n002",
        kind: "paragraph",
        markdown: "Başka bir ayrıntı. ".repeat(600),
        tree: {
          type: "paragraph",
          children: [{ type: "text", value: "Başka bir ayrıntı." }],
        },
      },
      {
        ...original.nodes[0],
        id: "r19-t001-n003",
        kind: "paragraph",
        markdown: "Cookie için aranan tam açıklama.",
        tree: {
          type: "paragraph",
          children: [
            { type: "text", value: "Cookie için aranan tam açıklama." },
          ],
        },
      },
    ];
    const topic = {
      ...original,
      nodes,
      body_markdown: nodes.map((n) => n.markdown).join("\n\n"),
    };
    mocks.topic.mockResolvedValue(topic);
    mocks.search.mockResolvedValue([
      { topic_code: original.code, source_node_id: nodes[2]!.id },
    ]);
    const result = await r19TutorContext({
      message: "Cookie",
      topicCode: original.code,
    });
    expect(
      result.context.source_passages.some((p) => p.node_id === nodes[2]!.id),
    ).toBe(true);
    expect(result.context.source_context_is_partial).toBe(true);
    expect(result.context.source_passages.map((p) => p.node_id)).toEqual(
      [...result.context.source_passages.map((p) => p.node_id)].sort(),
    );
  });
  it("continues only a source-bound conversation and rejects stale legacy turns", async () => {
    const source = topics[27]!;
    mocks.tail.mockResolvedValue({
      thread: { id: "thread" },
      messages: [
        {
          role: "assistant",
          message_text: "Retired content",
          message_json: { mode: "chat" },
        },
        {
          role: "user",
          request_id: "completed",
          message_text: "Current question",
          message_json: { edition_id: edition },
        },
        {
          role: "assistant",
          request_id: "completed",
          message_text: "Current example",
          message_json: {
            edition_id: edition,
            focus_topic_code: source.code,
            source_refs: [
              { topic_code: source.code, node_id: source.nodes[0]!.id },
            ],
          },
        },
      ],
    });
    const result = await r19TutorContext({
      message: "Bunu farklı bir örnekle anlat.",
      threadId: "thread",
    });
    expect(mocks.tail).toHaveBeenCalledWith("thread", edition);
    expect(result.context.focus_topic_code).toBe(source.code);
    expect(result.tail.messages).toHaveLength(2);
    expect(result.tail.messages[1]!.message_text).toBe("Current example");
    mocks.tail.mockResolvedValue({
      thread: { id: "old-thread" },
      messages: [
        {
          role: "assistant",
          message_text: "Legacy",
          message_json: { mode: "chat" },
        },
      ],
    });
    await expect(
      r19TutorContext({ message: "Devam et.", threadId: "old-thread" }),
    ).rejects.toMatchObject({ code: "MATERIAL_CHANGED", status: 409 });
  });
  it("starts a new conversation without looking up any prior thread", async () => {
    mocks.tail.mockRejectedValue(
      new Error("No previous conversation should be read"),
    );
    const result = await r19TutorContext({
      message: "Artikel seçimini açıkla.",
      topicCode: topics[8]!.code,
    });
    expect(mocks.tail).not.toHaveBeenCalled();
    expect(result.tail).toEqual({ thread: null, messages: [] });
    expect(result.context.focus_topic_code).toBe(topics[8]!.code);
  });
  it("rejects a legacy topic and an inactive source instead of falling back", async () => {
    await expect(
      r19TutorContext({ message: "Devam", topicCode: "A1-GR-001" }),
    ).rejects.toMatchObject({ code: "MATERIAL_CHANGED" });
    expect(mocks.topic).not.toHaveBeenCalled();
    mocks.catalog.mockRejectedValue(
      new ApiError(409, "MATERIAL_CHANGED", "Yenile."),
    );
    await expect(r19TutorContext({ message: "Dativ" })).rejects.toMatchObject({
      code: "MATERIAL_CHANGED",
    });
    expect(mocks.topic).not.toHaveBeenCalled();
  });
  it("recognizes Turkish question wording without turning an apostrophe suffix into German in", () => {
    const terms = r19SearchTerms(
      "dass’ın ve zu’nun farkını örneklerle açıklar mısın?",
    );
    expect(terms).toContain("dass");
    expect(terms).toContain("zu");
    expect(terms).not.toContain("in");
    expect(terms).not.toContain("misin");
    expect(r19SearchTerms("Datif nedir?")).toContain("dativ");
    expect(R19_TUTOR_SYSTEM).toContain("before examples");
    expect(R19_TUTOR_SYSTEM).toContain("The learner chooses");
  });
});
