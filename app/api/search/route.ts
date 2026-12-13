import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { apiFailure, apiJson } from "@/lib/validation/http";
import { unifiedSearch } from "@/lib/r19/unified-search";
import { searchKind } from "@/lib/r19/unified-search-types";
export async function GET(request: Request) {
  try {
    const member = await getMember();
    const p = new URL(request.url).searchParams;
    const q = z
      .string()
      .trim()
      .max(100)
      .parse(p.get("q") ?? "");
    const kind = searchKind.parse(p.get("kind") ?? "all"),
      page = z.coerce
        .number()
        .int()
        .min(1)
        .max(2000)
        .parse(p.get("page") ?? 1);
    return apiJson(
      q.length < 2
        ? { hits: [], hasMore: false, query: q, kind, page }
        : await unifiedSearch(q, kind, page, p.get("quick") === "1", member),
    );
  } catch (e) {
    return apiFailure(e);
  }
}
