import { createSupabaseServer } from "@/lib/supabase/server";
import { loginSchema } from "@/lib/validation/inputs";
import { NextResponse } from "next/server";
import {
  apiFailure,
  apiJson,
  ApiError,
  parseBody,
  verifyOrigin,
} from "@/lib/validation/http";
import { isAllowedMemberHandle } from "@/lib/auth/member";
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const input = await parseBody(request, loginSchema);
    const pendingCookies = new Map<
      string,
      { value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] }
    >();
    const pendingHeaders = new Map<string, string>();
    const db = await createSupabaseServer((values, headers) => {
      for (const { name, value, options } of values)
        pendingCookies.set(name, { value, options });
      for (const [name, value] of Object.entries(headers))
        pendingHeaders.set(name, value);
    });
    if (!db)
      throw new ApiError(
        503,
        "AUTH_UNAVAILABLE",
        "Oturum bağlantısı henüz hazır değil.",
      );
    const { data, error } = await db.auth.signInWithPassword(input);
    if (error || !data.user)
      throw new ApiError(
        401,
        "LOGIN_FAILED",
        "E-posta veya parola doğrulanamadı.",
      );
    const member = await db
      .from("private_app_members")
      .select("handle,is_active")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (
      member.error ||
      !member.data?.is_active ||
      !isAllowedMemberHandle(member.data?.handle)
    ) {
      await db.auth.signOut();
      throw new ApiError(
        403,
        "NOT_MEMBER",
        "Bu özel çalışma alanına erişiminiz yok.",
      );
    }
    const response = apiJson({ ok: true });
    if (response instanceof NextResponse) {
      for (const [name, { value, options }] of pendingCookies)
        response.cookies.set(name, value, options);
      for (const [name, value] of pendingHeaders)
        response.headers.set(name, value);
    }
    return response;
  } catch (error) {
    return apiFailure(error);
  }
}
