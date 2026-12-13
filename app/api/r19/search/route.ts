import { getMember } from "@/lib/auth/member";
import { searchR19 } from "@/lib/r19/source";
import { apiFailure, apiJson } from "@/lib/validation/http";
export async function GET(request: Request) {
  try {
    const member = await getMember();
    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    return apiJson(query.length < 2 ? [] : await searchR19(query, member));
  } catch (error) {
    return apiFailure(error);
  }
}
