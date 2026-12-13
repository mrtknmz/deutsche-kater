import "server-only";
import type { SetAllCookies } from "@supabase/ssr";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicSupabaseConfig } from "./env";

export async function createSupabaseServer(onCookies?: SetAllCookies) {
  const config = publicSupabaseConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values, headers) {
        onCookies?.(values, headers);
        try {
          for (const { name, value, options } of values)
            jar.set(name, value, options);
        } catch {
          /* Server Components cannot write cookies; Proxy refreshes them. */
        }
      },
    },
  });
}
export type MemberClient = NonNullable<
  Awaited<ReturnType<typeof createSupabaseServer>>
>;
