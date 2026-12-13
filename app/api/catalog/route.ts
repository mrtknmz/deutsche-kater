import { getMember } from "@/lib/auth/member";
import { getR19Catalog, searchR19 } from "@/lib/r19/source";
import { apiJson, apiFailure } from "@/lib/validation/http";
export async function GET(request: Request) {
  try {
    await getMember();
    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    if (query.length >= 2)
      return apiJson(
        (await searchR19(query)).map((hit) => ({
          topic_code: hit.topic_code,
          title: hit.topic_title,
          fragment: hit.fragment,
          excerpt: hit.excerpt,
        })),
      );
    return apiJson(
      (await getR19Catalog()).topics.map(({ code, title }) => ({
        topic_code: code,
        title,
      })),
    );
  } catch (e) {
    return apiFailure(e);
  }
}
