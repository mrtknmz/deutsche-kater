import { createSupabaseServer } from "@/lib/supabase/server";
import { apiFailure, apiJson, verifyOrigin } from "@/lib/validation/http";
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const db = await createSupabaseServer();
    await db?.auth.signOut();
    return apiJson({ ok: true });
  } catch (error) {
    return apiFailure(error);
  }
}
