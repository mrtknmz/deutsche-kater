# External Facts To Reverify At Build/Deploy

Current R19 runtime,2026-11-09: active AI uses the fixed Gemini3.8Live model in `lib/ai/gemini-live.ts`; P30 Preview and both Production hosts passed real requests. Korev6/13ready recordings remain unchanged. See P30/RELEASE.md and TEACHER_REVIEW.md. The Groq/exam notes below are historical observations, not an active fallback or requirement. Do not change providers from them.

R19 addendum,2026-11-05: the authenticated Groq models endpoint lists `qwen/qwen3.8-27b` and `openai/gpt-oss-120b`; it does not list the former default `qwen/qwen3.6-27b`. The fallback/example now uses3.8; an explicitly configured Chat model is still honored. This does not change providers or establish the hidden hosted model value. Evidence:artifacts/r19/P6/groq_models_probe.json; official [supported models](https://console.groq.com/docs/models) and [deprecations](https://console.groq.com/docs/deprecations).

Frozen verification date: 2026-09-10. The Codex agent must re-check current official pages before production because APIs/exam pages change.

- Goethe B2: each module max 100 points and passes at 60%; current official result page: https://www.goethe.de/en/spr/prf/pes/pab2.html
- Goethe B2 official practice materials are structured like the exam: https://www.goethe.de/de/spr/prf/ueb/pb2.html
- Supabase Next.js SSR currently recommends cookie-based SSR with `@supabase/ssr` and browser/server clients: https://supabase.com/docs/guides/auth/server-side
- Supabase current Next.js tutorial uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: https://supabase.com/docs/guides/getting-started/tutorials/with-nextjs
- Vercel AI SDK is provider-agnostic and supports streaming/fallback-oriented architectures: https://vercel.com/ai-sdk
- NameThatUI is the UI visual dictionary. Relevant patterns include Steps, Tabs, Accordion, Bento Grid and Card: https://namethatui.com/
- Bundesärztekammer generic FSP guidance describes approximately 20-minute Arzt-Patient, Arzt-Arzt and written documentation parts and explicitly points to the relevant Landesärztekammer for details: https://www.bundesaerztekammer.de/fileadmin/user_upload/BAEK/Themen/Internationales/Orientierungshilfe_mit_Fachglossar_DE_220302.pdf
