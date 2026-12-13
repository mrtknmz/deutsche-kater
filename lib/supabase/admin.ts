import "server-only";
import { createClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/validation/http";

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new ApiError(
      503,
      "TRUSTED_WRITES_UNAVAILABLE",
      "İlerleme kaydı şu anda hazır değil. Yanıtınız korunur; tekrar deneyebilirsiniz.",
    );
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
export function trustedWritesConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}
