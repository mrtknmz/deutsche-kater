import { createAdminClient } from "@/lib/supabase/admin";
import release from "@/content/r19/release.json";
import { isServedR19Revision } from "@/lib/r19/release-revision";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }

  try {
    const supabase = createAdminClient();
    const [edition, topics, nodes, goals] = await Promise.all([
      supabase
        .from("material_editions")
        .select("id,curriculum_id,corpus_sha256,objectives_sha256,is_active")
        .eq("id", release.edition_id)
        .maybeSingle(),
      supabase
        .from("material_topics")
        .select("id", { count: "exact", head: true })
        .eq("edition_id", release.edition_id),
      supabase
        .from("material_nodes")
        .select("id", { count: "exact", head: true })
        .eq("edition_id", release.edition_id),
      supabase
        .from("learning_objectives")
        .select("id", { count: "exact", head: true })
        .eq("material_edition_id", release.edition_id)
        .eq("is_active", true),
    ]);

    if ([edition, topics, nodes, goals].some(({ error }) => error)) {
      return Response.json(
        { error: "database_unavailable" },
        { status: 503, headers: NO_STORE },
      );
    }
    if (
      !edition.data?.is_active ||
      edition.data.id !== release.edition_id ||
      edition.data.curriculum_id !== release.curriculum_id ||
      !isServedR19Revision(
        edition.data.corpus_sha256,
        edition.data.objectives_sha256,
      ) ||
      topics.count !== release.counts.topics ||
      nodes.count !== release.counts.all_nodes ||
      goals.count !== release.counts.objectives
    ) {
      return Response.json(
        { error: "material_unavailable" },
        { status: 503, headers: NO_STORE },
      );
    }

    return Response.json(
      { ok: true, edition: release.edition },
      { headers: NO_STORE },
    );
  } catch {
    return Response.json(
      { error: "database_unavailable" },
      { status: 503, headers: NO_STORE },
    );
  }
}
