"use client";
import { createBrowserClient } from "@supabase/ssr";
import { publicSupabaseConfig } from "./env";
export function createSupabaseBrowser() {
  const config = publicSupabaseConfig();
  if (!config) throw new Error("Oturum bağlantısı henüz hazır değil.");
  return createBrowserClient(config.url, config.key);
}
