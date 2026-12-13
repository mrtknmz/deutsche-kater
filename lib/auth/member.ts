import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import { ApiError } from "@/lib/validation/http";
import { z } from "zod";

export type MemberHandle = "mert" | "kardelen" | "preview";

/**
 * The preview test member is an explicit environment-scoped exception. It is
 * disabled by default and requires a separate flag in each hosted environment.
 */
export function isAllowedMemberHandle(handle: unknown): handle is MemberHandle {
  if (handle === "mert" || handle === "kardelen") return true;
  if (handle !== "preview") return false;
  const previewEnabled =
    process.env.VERCEL_ENV === "preview" &&
    process.env.PREVIEW_TEST_MEMBER_ENABLED === "true";
  const productionEnabled =
    process.env.VERCEL_ENV === "production" &&
    process.env.PRODUCTION_TEST_MEMBER_ENABLED === "true";
  return previewEnabled || productionEnabled;
}

export const getMember = cache(async () => {
  const db = await createSupabaseServer();
  if (!db)
    throw new ApiError(
      503,
      "AUTH_UNAVAILABLE",
      "Oturum bağlantısı henüz hazır değil.",
    );
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user)
    throw new ApiError(
      401,
      "LOGIN_REQUIRED",
      "Devam etmek için oturum açabilirsin.",
    );
  const membership = await db
    .from("private_app_members")
    .select("handle,is_active")
    .eq("user_id", user.id)
    .maybeSingle();
  const parsed = z
    .object({ handle: z.string(), is_active: z.literal(true) })
    .safeParse(membership.data);
  if (
    membership.error ||
    !parsed.success ||
    !isAllowedMemberHandle(parsed.data.handle)
  )
    throw new ApiError(
      403,
      "NOT_MEMBER",
      "Bu hesaba çalışma alanı için erişim verilmemiş.",
    );
  return { db, userId: user.id, handle: parsed.data.handle };
});
export type AuthenticatedMember = Awaited<ReturnType<typeof getMember>>;
export async function requirePageMember() {
  try {
    return await getMember();
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 403) redirect("/login?denied=1");
      redirect("/login");
    }
    throw error;
  }
}
