import EmbeddedPostgres from "embedded-postgres";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { performance } from "node:perf_hooks";
import { loadR19Package, stageR19Pg } from "./r19-db-rows.mjs";
import { previewStageChunks } from "./r19-preview-sql.mjs";
import { sha256 } from "./r19-contract.mjs";
import { tsImport } from "tsx/esm/api";
import { loadR19Activities } from "./r19-activities.mjs";
import { activityStageChunks } from "./r19-activity-sql.mjs";
import { buildR19Cutover } from "./r19-cutover.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const reportDirectory = join(
  root,
  process.env.R19_DB_TEST_REPORT_DIR ?? "artifacts/r19/P3",
);
const cutoverReportDirectory = join(
  root,
  process.env.R19_DB_TEST_REPORT_DIR ?? "artifacts/r19/P6",
);
const results = [];
let phase = "initialize";
const memberA = "11111111-1111-4111-8111-111111111111";
const memberB = "22222222-2222-4222-8222-222222222222";
const nonmember = "33333333-3333-4333-8333-333333333333";
const listener = createServer();
await new Promise((done) => listener.listen(0, "127.0.0.1", done));
const port = listener.address().port;
await new Promise((done) => listener.close(done));
const directory = await mkdtemp(join(tmpdir(), "r19-material-db-"));
const postgres = new EmbeddedPostgres({
  databaseDir: directory,
  user: "postgres",
  password: randomBytes(32).toString("hex"),
  port,
  persistent: true,
  postgresFlags: ["-h", "127.0.0.1", "-c", "log_statement=none"],
  onLog: () => {},
  onError: () => {},
});
let client;
let started = false;
let initialized = false;
const startedAt = performance.now();
async function check(name, action) {
  phase = name;
  await action();
  results.push({ name, status: "PASS" });
}
async function actor(role, user, action, commit = false) {
  assert(["anon", "authenticated", "service_role"].includes(role));
  await client.query("begin");
  try {
    await client.query(`set local role ${role}`);
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [
      user ?? "",
    ]);
    const value = await action();
    await client.query(commit ? "commit" : "rollback");
    return value;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}
async function fails(code, action) {
  await assert.rejects(action, (error) => error.code === code);
}

try {
  await postgres.initialise();
  initialized = true;
  await postgres.start();
  started = true;
  await postgres.createDatabase("r19_material_test");
  client = postgres.getPgClient("r19_material_test");
  await client.connect();
  await client.query(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users(id uuid primary key,email text,created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
    grant usage on schema auth to anon,authenticated,service_role;
    grant execute on function auth.uid(),auth.role() to anon,authenticated,service_role;`);
  for (const [id, email] of [
    [memberA, "mert@example.test"],
    [memberB, "kardelen@example.test"],
    [nonmember, "outsider@example.test"],
  ])
    await client.query("insert into auth.users(id,email) values($1,$2)", [
      id,
      email,
    ]);
  // Existing schema/security only. No hosted data, publisher books or old question bank is copied.
  for (const file of [
    "00_schema.sql",
    "15_source_conflict_compat.sql",
    "20_content_foundation.sql",
    "25_source_alias_compat.sql",
    "50_security_hardening.sql",
    "55_pedagogy_runtime_seed.sql",
    "56_error_taxonomy_compat.sql",
    "58_authoritative_state_hardening.sql",
    "65_simulation_runtime.sql",
    "70_tutor_engine_rpc.sql",
    "71_tutor_rpc_compat.sql",
    "75_secure_submission_rpc.sql",
    "76_simulation_run_security.sql",
    "77_application_runtime.sql",
    "77_content_security_overlay.sql",
    "78_application_workflows.sql",
    "99_chat_mode.sql",
    "79_grading_leases.sql",
    "80_grading_claim_fencing.sql",
    "81_audio_runtime.sql",
    "82_audio_piper_runtime.sql",
    "83_audio_edge_runtime.sql",
  ]) {
    phase = file;
    const sql = await readFile(join(root, "database", file), "utf8");
    await client.query(sql);
  }
  const helperNames = [
    "set_updated_at",
    "dm_clear_grading_lease",
    "dm_learner_visible_jsonb",
    "dm_protected_jsonb",
  ];
  async function helperMetadata() {
    return (
      await client.query(
        `select p.proname, p.prosrc, p.prosecdef, p.proowner, p.proacl::text as acl, p.provolatile, p.proparallel from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[]) order by p.proname`,
        [helperNames],
      )
    ).rows;
  }
  const helpersBefore = await helperMetadata();
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261108225041_r19_internal_function_search_paths.sql",
      ),
      "utf8",
    ),
  );
  await check(
    "Pinned helper paths preserve recursive projections under a conflicting caller schema",
    async () => {
      assert.deepEqual(await helperMetadata(), helpersBefore);
      await client.query(`create schema r19_shadow;
      create function r19_shadow.jsonb_typeof(jsonb) returns text language sql immutable as $$select 'scalar'::text$$;
      create function r19_shadow.jsonb_each(jsonb) returns table(key text,value jsonb) language sql immutable as $$select 'tampered'::text,'true'::jsonb$$;
      create function r19_shadow.now() returns timestamptz language sql stable as $$select '2001-01-01'::timestamptz$$;
      grant usage on schema r19_shadow to authenticated;`);
      const value = {
        prompt: "öffentlich",
        answer: "private",
        nested: [
          { hint: "sichtbar", answer_key: "hidden" },
          ["x", { normal: 7, solution: "closed" }],
        ],
      };
      await actor("authenticated", memberA, async () => {
        await client.query(
          "set local search_path=r19_shadow,pg_catalog,public",
        );
        assert.equal(
          (
            await client.query("select jsonb_typeof($1::jsonb) as value", [
              JSON.stringify(value),
            ])
          ).rows[0].value,
          "scalar",
        );
        const result = (
          await client.query(
            "select public.dm_learner_visible_jsonb($1::jsonb) as visible, public.dm_protected_jsonb($1::jsonb) as protected",
            [JSON.stringify(value)],
          )
        ).rows[0];
        assert.deepEqual(result.visible, {
          prompt: "öffentlich",
          nested: [{ hint: "sichtbar" }, ["x", { normal: 7 }]],
        });
        assert.deepEqual(result.protected, { answer: "private" });
      });
    },
  );
  await check(
    "Pinned update and grading triggers keep timestamps and clear only finished claims; rollback is reversible",
    async () => {
      await client.query("begin");
      try {
        await client.query(`set local search_path=r19_shadow,pg_catalog,public;
        create temporary table r19_helper_probe(id integer, updated_at timestamptz, grading_status text, grading_claimed_at timestamptz, grading_claim_token uuid);
        create trigger stamp before update on pg_temp.r19_helper_probe for each row execute function public.set_updated_at();
        create trigger claim before update on pg_temp.r19_helper_probe for each row execute function public.dm_clear_grading_lease();
        insert into pg_temp.r19_helper_probe values(1,'2000-01-01','grading','2026-01-01','11111111-1111-4111-8111-111111111111');`);
        const retained = (
          await client.query(
            "update pg_temp.r19_helper_probe set grading_status='grading' returning updated_at,grading_claim_token",
          )
        ).rows[0];
        assert.ok(retained.updated_at.getUTCFullYear() > 2020);
        assert.equal(
          retained.grading_claim_token,
          "11111111-1111-4111-8111-111111111111",
        );
        const cleared = (
          await client.query(
            "update pg_temp.r19_helper_probe set grading_status='graded' returning grading_claimed_at,grading_claim_token",
          )
        ).rows[0];
        assert.deepEqual(cleared, {
          grading_claimed_at: null,
          grading_claim_token: null,
        });
      } finally {
        await client.query("rollback");
      }
      await client.query("begin");
      try {
        await client.query(
          await readFile(
            join(root, "artifacts/r19/P32/rollback-helper-search-paths.sql"),
            "utf8",
          ),
        );
        assert.equal(
          (
            await client.query(
              "select count(*)::int as count from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[]) and p.proconfig is null",
              [helperNames],
            )
          ).rows[0].count,
          4,
        );
      } finally {
        await client.query("rollback");
      }
      assert.deepEqual(await helperMetadata(), helpersBefore);
      assert.equal(
        (
          await client.query(
            "select count(*)::int as count from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[]) and p.proconfig is not null",
            [helperNames],
          )
        ).rows[0].count,
        4,
      );
      await client.query("drop schema r19_shadow cascade");
    },
  );
  await client.query(
    "insert into public.profiles(user_id,display_name) values($1,'Mert'),($2,'Kardelen')",
    [memberA, memberB],
  );
  await client.query(
    "insert into public.private_app_members(user_id,handle) values($1,'mert'),($2,'kardelen')",
    [memberA, memberB],
  );
  await check(
    "Forward material migration applies to the existing schema",
    async () => {
      await client.query(
        await readFile(
          join(root, "supabase/migrations/20261104175703_r19_materials.sql"),
          "utf8",
        ),
      );
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261104182150_r19_active_source_scope.sql",
          ),
          "utf8",
        ),
      );
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261104182641_r19_practice_runtime.sql",
          ),
          "utf8",
        ),
      );
    },
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261104192916_r19_tutor_source_ledger.sql",
      ),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261107051039_r19_personal_annotations.sql",
      ),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261107053253_r19_annotation_conflicts.sql",
      ),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261107054105_r19_annotation_topic_index.sql",
      ),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261107100519_r19_personal_learning.sql",
      ),
      "utf8",
    ),
  );
  const bundle = await loadR19Package(root);
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261104232236_r19_plan_preference_refresh.sql",
      ),
      "utf8",
    ),
  );
  const transport = await tsImport("../../lib/r19/types.ts", import.meta.url);
  const editionId = bundle.release.edition_id;
  await check(
    "Live audio metadata accepts only the reviewed providers and remains private",
    async () => {
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261105115854_r19_gemini_live_audio.sql",
          ),
          "utf8",
        ),
      );
      const q = await client.query(
        `select pg_get_constraintdef(oid) as rule from pg_constraint where conrelid='public.audio_assets'::regclass and conname='audio_assets_provider_check'`,
      );
      for (const provider of [
        "azure-speech",
        "piper-local",
        "edge-tts",
        "gemini-live",
      ])
        assert.ok(q.rows[0].rule.includes("'" + provider + "'"));
      const access = await client.query(
        `select has_table_privilege('service_role','public.audio_assets','INSERT') as service_write,has_table_privilege('authenticated','public.audio_assets','SELECT') as member_read,has_table_privilege('anon','public.audio_assets','SELECT') as anon_read`,
      );
      assert.deepEqual(access.rows[0], {
        service_write: true,
        member_read: false,
        anon_read: false,
      });
    },
  );
  await check("Staged import and repeated import are idempotent", async () => {
    await stageR19Pg(client, bundle);
    await stageR19Pg(client, bundle);
  });
  await check(
    "Credential-free Preview staging verifies every persisted field",
    async () => {
      for (const chunk of previewStageChunks(bundle))
        await client.query(chunk.sql);
    },
  );
  await check(
    "Staged text is not exposed to authenticated members",
    async () => {
      await actor("authenticated", memberA, async () => {
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.material_nodes",
            )
          ).rows[0].n,
          0,
        );
        for (const table of [
          "curricula",
          "curriculum_phases",
          "modules",
          "learning_objectives",
          "objective_catalog",
        ])
          assert.equal(
            (
              await client.query(
                `select count(*)::integer as n from public.${table}`,
              )
            ).rows[0].n,
            0,
            `${table} must not expose inactive R19`,
          );
      });
      await fails("55000", () =>
        actor("authenticated", memberA, () =>
          client.query("select public.r19_get_catalog()"),
        ),
      );
    },
  );
  await check(
    "All topic bodies, nodes, ASTs, diagrams and links survive the database round trip",
    async () => {
      for (const table of [
        "material_chapters",
        "material_topics",
        "learning_objectives",
        "material_nodes",
        "material_diagrams",
        "material_node_objectives",
      ]) {
        const expected = bundle.rows[table];
        const columns = Object.keys(expected[0]);
        const editionColumn =
          table === "learning_objectives"
            ? "material_edition_id"
            : "edition_id";
        const actual = (
          await client.query(
            `select ${columns.map((column) => `"${column}"`).join(",")} from public."${table}" where ${editionColumn}=$1`,
            [editionId],
          )
        ).rows;
        const key = (row) =>
          table === "material_node_objectives"
            ? `${row.node_id}/${row.objective_id}`
            : row.id;
        const byId = new Map(actual.map((row) => [key(row), row]));
        assert.equal(byId.size, expected.length, table);
        for (const row of expected)
          assert.deepEqual(byId.get(key(row)), row, `${table}/${key(row)}`);
      }
    },
  );
  await check(
    "Body and node mutations without new hashes are rejected",
    async () => {
      await client.query("begin");
      await fails("23514", () =>
        client.query(
          "update public.material_topics set body_markdown=body_markdown||' ' where source_id='r19-t001'",
        ),
      );
      await client.query("rollback");
      await client.query("begin");
      await fails("23514", () =>
        client.query(
          "update public.material_nodes set markdown=markdown||' ' where source_id='r19-t001-n001'",
        ),
      );
      await client.query("rollback");
    },
  );
  await check(
    "A diagram cannot attach to a node in a different topic",
    async () => {
      const diagram = bundle.rows.material_diagrams[0];
      const other = bundle.rows.material_nodes.find(
        (node) => node.topic_id !== diagram.topic_id,
      );
      await client.query("begin");
      await fails("23503", () =>
        client.query(
          "update public.material_diagrams set after_node_id=$1 where id=$2",
          [other.id, diagram.id],
        ),
      );
      await client.query("rollback");
    },
  );
  // Activation is confined to this throwaway database; it is not a Production cutover.
  await client.query("update public.curricula set is_active=true where id=$1", [
    bundle.release.curriculum_id,
  ]);
  await client.query(
    "update public.learning_objectives set is_active=true where material_edition_id=$1",
    [editionId],
  );
  await client.query(
    "update public.material_editions set is_active=true,activated_at=now() where id=$1",
    [editionId],
  );
  await check(
    "Member catalog has all topics and complete goal coverage",
    async () => {
      await actor("authenticated", memberA, async () => {
        const catalog = (
          await client.query("select public.r19_get_catalog() as data")
        ).rows[0].data;
        transport.r19CatalogSchema.parse(catalog);
        assert.equal(catalog.chapters.length, 16);
        assert.equal(catalog.topics.length, 183);
        assert.equal(
          new Set(
            catalog.topics.flatMap((topic) =>
              topic.objectives.map((goal) => goal.id),
            ),
          ).size,
          404,
        );
        assert(catalog.topics.every((topic) => topic.read_at === null));
        const view = (
          await client.query(
            "select count(*)::integer as n,count(cefr_target)::integer as levels from public.objective_catalog",
          )
        ).rows[0];
        assert.deepEqual(
          view,
          { n: 404, levels: 0 },
          "Unknown CEFR must not remove R19 goals from navigation",
        );
      });
    },
  );
  await check(
    "Large lesson and all six diagrams are available through the member RPC",
    async () => {
      await actor("authenticated", memberA, async () => {
        const topic = (
          await client.query("select public.r19_get_topic('R19-T-142') as data")
        ).rows[0].data;
        transport.r19TopicSchema.parse(topic);
        assert.equal(
          topic.body_markdown,
          bundle.corpus.topics[141].body_markdown,
        );
        assert.equal(
          topic.nodes.length,
          bundle.corpus.topics[141].nodes.length,
        );
        for (const id of new Set(
          bundle.corpus.diagrams.map((diagram) => diagram.topic_id),
        )) {
          const code = bundle.corpus.topics.find(
            (source) => source.id === id,
          ).code;
          const data = (
            await client.query("select public.r19_get_topic($1) as data", [
              code,
            ])
          ).rows[0].data;
          assert.deepEqual(
            data.diagrams,
            bundle.corpus.diagrams
              .filter((diagram) => diagram.topic_id === id)
              .sort(
                (left, right) =>
                  left.pdf_page - right.pdf_page ||
                  left.anchor.localeCompare(right.anchor),
              ),
          );
        }
      });
    },
  );
  await check(
    "Anonymous and nonmember source reads and RPCs are denied",
    async () => {
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.material_topics"),
        ),
      );
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select public.r19_get_catalog()"),
        ),
      );
      await actor("authenticated", nonmember, async () => {
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.material_nodes",
            )
          ).rows[0].n,
          0,
        );
      });
      await fails("42501", () =>
        actor("authenticated", nonmember, () =>
          client.query("select public.r19_get_topic('R19-T-001')"),
        ),
      );
    },
  );
  await check(
    "Reading and self-assessment cannot forge mastery or another learner's state",
    async () => {
      await actor(
        "authenticated",
        memberA,
        async () => {
          await client.query(
            "select public.r19_record_reading($1,'R19-T-001','read')",
            [editionId],
          );
          await client.query(
            "select public.r19_record_reading($1,'R19-T-001','self_assessed','comfortable')",
            [editionId],
          );
        },
        true,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.user_objective_state",
          )
        ).rows[0].n,
        0,
      );
      await actor("authenticated", memberA, async () => {
        const data = (
          await client.query("select public.r19_get_progress() as data")
        ).rows[0].data;
        assert.equal(data.topics_read, 1);
        assert.equal(data.self_assessed_topics, 1);
        assert.equal(data.practice_objectives_measured, 0);
      });
      await actor("authenticated", memberB, async () => {
        assert.equal(
          (await client.query("select public.r19_get_progress() as data"))
            .rows[0].data.topics_read,
          0,
        );
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.user_material_reading where user_id=$1",
              [memberA],
            )
          ).rows[0].n,
          0,
        );
      });
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "insert into public.user_material_reading(user_id,edition_id,topic_id,read_at) values($1,$2,$3,now())",
            [memberB, editionId, bundle.rows.material_topics[1].id],
          ),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("update public.user_material_reading set read_at=null"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("delete from public.user_material_reading"),
        ),
      );
    },
  );
  await check(
    "Stale editions, invalid reading events and legacy topic codes fail closed",
    async () => {
      await fails("55000", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "select public.r19_record_reading($1,'R19-T-001','read')",
            ["00000000-0000-4000-8000-000000000000"],
          ),
        ),
      );
      await fails("22023", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "select public.r19_record_reading($1,'R19-T-001','mastered')",
            [editionId],
          ),
        ),
      );
      await fails("22023", () =>
        actor("authenticated", memberA, () =>
          client.query("select public.r19_get_topic('A1-GR-001')"),
        ),
      );
      await fails("22023", () =>
        actor("authenticated", memberA, () =>
          client.query("select public.r19_get_topic('R19-O-001')"),
        ),
      );
      await fails("22023", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "select public.r19_record_reading(null,'R19-T-001','read')",
          ),
        ),
      );
    },
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261106181005_r19_folded_material_search.sql",
      ),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261107161017_r19_unified_personal_search.sql",
      ),
      "utf8",
    ),
  );
  await check(
    "Folded Turkish and German search stays inside the active member corpus",
    async () => {
      await actor("authenticated", memberA, async () => {
        const pair = await client.query(
          `select r19_private.search_fold('ÇEKİMLİ ı ÄÖÜ ß ẞ') as folded,
          (select count(*)::int from public.r19_search('çekimli',20)) as native,
          (select count(*)::int from public.r19_search('cekimli',20)) as plain,
          websearch_to_tsquery('simple',r19_private.search_fold('Dativ OR Akkusativ'))::text as operator`,
        );
        assert.equal(pair.rows[0].folded, "cekimli i aou ss ss");
        assert.equal(pair.rows[0].native, pair.rows[0].plain);
        assert.ok(pair.rows[0].plain > 2);
        assert.match(pair.rows[0].operator, /\|/u);
        assert.equal(
          (await client.query("select * from public.r19_search('??')"))
            .rowCount,
          0,
        );
      });
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.r19_search('cekimli')"),
        ),
      );
    },
  );
  await check(
    "Search finds active source text and bounds results",
    async () => {
      await actor("authenticated", memberA, async () => {
        const rows = (
          await client.query("select * from public.r19_search('Dativ',1000)")
        ).rows;
        assert(rows.length > 0 && rows.length <= 20);
        assert(rows.every((row) => /^R19-T-\d{3}$/.test(row.topic_code)));
      });
      await fails("22023", () =>
        actor("authenticated", memberA, () =>
          client.query("select * from public.r19_search('')"),
        ),
      );
    },
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261115144151_r19_book_search_pages.sql",
      ),
      "utf8",
    ),
  );
  await client.query(await readFile(join(root,
    "supabase/migrations/20261115150214_r19_book_search_slash_terms.sql"), "utf8"));
  await check(
    "Book search reaches every matching lesson, with no repeats or lost anchors across result pages",
    async () => {
      const find = (q, offset = 0, index = []) =>
        client.query(
          "select * from public.r19_search_book_page(null,$1,$2::jsonb,13,$3)",
          [q, JSON.stringify(index), offset],
        );
      await actor("authenticated", memberA, async () => {
        const known = (
          await client.query(`select t.topic_code as code,t.anchor,true as heading from public.material_topics t
          union all select t.topic_code,n.source_id,false from public.material_topics t join public.material_nodes n on n.topic_id=t.id
          union all select t.topic_code,d.anchor,false from public.material_topics t join public.material_diagrams d on d.topic_id=t.id`)
        ).rows;
        const anchors = new Set(known.map((r) => r.code + ":" + r.anchor));
        for (const q of ["Dativ", "Perfekt", "weil"]) {
          const seen = new Set();
          let reachedEnd = false;
          for (let offset = 0; offset < 183; offset += 12) {
            const { rows } = await find(q, offset);
            const groups = [...new Set(rows.map((r) => r.topic_code))];
            assert.ok(groups.length <= 13);
            const visible = groups.slice(0, 12);
            for (const code of visible) {
              assert.ok(!seen.has(code), `duplicate ${q} ${code}`);
              seen.add(code);
              const snippets = rows.filter((r) => r.topic_code === code);
              assert.ok(snippets.length <= 4);
              assert.equal(
                new Set(snippets.map((r) => r.fragment)).size,
                snippets.length,
              );
              assert.ok(
                snippets.every((r) => anchors.has(code + ":" + r.fragment)),
                `${q} ${code} returned a fragment outside the lesson`,
              );
            }
            if (groups.length < 13) {
              reachedEnd = true;
              break;
            }
            const next = await find(q, offset + 12);
            assert.equal(next.rows[0]?.topic_code, groups[12]);
          }
          assert.ok(reachedEnd && seen.size > 12, q);
          if (q === "Perfekt") assert.ok(seen.has("R19-T-093"), "Präsens/Perfekt is split into both terms");
          const matched = (
            await client.query(
              `select distinct t.topic_code
          from public.material_nodes n join public.material_topics t on t.id=n.topic_id
          where to_tsvector('simple',r19_private.search_fold(replace(n.markdown,'/',' ')))
          @@ websearch_to_tsquery('simple',r19_private.search_fold($1))`,
              [q],
            )
          ).rows;
          assert.ok(
            matched.every((r) => seen.has(r.topic_code)),
            q,
          );
        }
        const entry = {
          source_id: "r19-t001",
          excerpt: "Dizin karşılığı",
          score: 5,
        };
        const only = await find("zzzzbeleg", 0, [entry]);
        assert.deepEqual(
          only.rows.map((r) => [r.topic_code, r.fragment, r.excerpt]),
          [
            [
              "R19-T-001",
              known.find((row) => row.code === "R19-T-001" && row.heading)
                .anchor,
              "Dizin karşılığı",
            ],
          ],
        );
        assert.equal((await find("??")).rowCount, 0);
        assert.equal((await find("///")).rowCount, 0);
        await fails("22023", () => find("Dativ", -1));
      });
      const b = await actor("authenticated", memberB, () => find("Dativ"));
      assert.ok(b.rowCount > 12);
      await fails("42501", () => actor("anon", null, () => find("Dativ")));
      await fails("42501", () =>
        actor("authenticated", nonmember, () => find("Dativ")),
      );
    },
  );
  await client.query(
    await readFile(
      join(
        root,
        "supabase/migrations/20261106181800_r19_complete_review_queue.sql",
      ),
      "utf8",
    ),
  );
  await check(
    "The full review queue keeps more than 100 due goals and stays private",
    async () => {
      await client.query("begin");
      try {
        await client.query(
          `insert into public.user_objective_state(user_id,objective_id,status,next_review_at)
         select $1,id,'learning',now()-interval '1 day'
         from public.learning_objectives
         where material_edition_id=$2 and is_active
           and activity_eligibility->>'closed_counts_toward_practice_state'='true'
         order by objective_order limit 121
         on conflict (user_id,objective_id)
         do update set status=excluded.status,next_review_at=excluded.next_review_at`,
          [memberA, editionId],
        );
        await client.query("set local role authenticated");
        await client.query(
          "select set_config('request.jwt.claim.sub',$1,true)",
          [memberA],
        );
        const own = await client.query(
          "select * from public.get_due_reviews(500)",
        );
        assert.ok(own.rowCount >= 121);
        await client.query(
          "select set_config('request.jwt.claim.sub',$1,true)",
          [memberB],
        );
        const other = await client.query(
          "select * from public.get_due_reviews(500)",
        );
        assert.equal(other.rowCount, 0);
      } finally {
        await client.query("rollback");
      }
    },
  );
  await check(
    "Ordinary clients cannot read private answer tables",
    async () => {
      for (const table of ["exercise_solutions", "exercise_option_keys"])
        await fails("42501", () =>
          actor("authenticated", memberA, () =>
            client.query(`select * from public.${table}`),
          ),
        );
    },
  );
  phase = "Synthetic R19 practice fixtures";
  const formGoal = bundle.rows.learning_objectives.find(
    (g) => g.activity_eligibility.closed_counts_toward_practice_state,
  );
  const communicationGoal = bundle.rows.learning_objectives.find(
    (g) => !g.activity_eligibility.closed_counts_toward_practice_state,
  );
  const exerciseType = (
    await client.query(
      "insert into public.exercise_types(code,label) values('R19_TEST','Synthetic fixture') returning id",
    )
  ).rows[0].id;
  async function fixture(goal, kind, code) {
    const binding = bundle.rows.material_node_objectives.find(
      (l) => l.objective_id === goal.id,
    );
    const node = bundle.rows.material_nodes.find(
      (n) => n.id === binding.node_id,
    );
    const refs = [
      {
        node_id: node.id,
        source_sha256: node.source_sha256,
        quote: node.markdown.slice(0, 40),
      },
    ];
    const hash = sha256(code);
    const item = (
      await client.query(
        `insert into public.exercises(code,exercise_type_id,prompt_markdown,is_published,
      material_edition_id,material_content_sha256,material_source_refs,material_activity_kind)
      values($1,$2,'Synthetic database fixture',true,$3,$4,$5::jsonb,$6) returning id,code`,
        [code, exerciseType, editionId, hash, JSON.stringify(refs), kind],
      )
    ).rows[0];
    await client.query(
      "insert into public.exercise_objectives(exercise_id,objective_id) values($1,$2)",
      [item.id, goal.id],
    );
    if (kind === "closed") {
      const options = (
        await client.query(
          "insert into public.exercise_options(exercise_id,option_order,option_text) values($1,1,'A'),($1,2,'B') returning id,option_order",
          [item.id],
        )
      ).rows;
      for (const option of options)
        await client.query(
          "insert into public.exercise_option_keys(option_id,is_correct) values($1,$2)",
          [option.id, option.option_order === 1],
        );
      await client.query(
        "insert into public.exercise_solutions(exercise_id,solution_markdown,explanation_tr) values($1,'A','Synthetic feedback')",
        [item.id],
      );
    }
    return { ...item, hash, goal, refs };
  }
  const closed = await fixture(formGoal, "closed", "R19-TEST-CLOSED");
  const open = await fixture(formGoal, "open_feedback", "R19-TEST-OPEN");
  const support = await fixture(
    communicationGoal,
    "closed",
    "R19-TEST-SUPPORT",
  );
  const legacy = (
    await client.query(`with c as (
    insert into public.curricula(code,name,version,is_active) values('LEGACY_TEST','Legacy fixture','0',true) returning id
  ), p as (
    insert into public.curriculum_phases(curriculum_id,code,name,phase_order) select id,'OLD','Old',1 from c returning id,curriculum_id
  ), m as (
    insert into public.modules(phase_id,code,name,module_order) select id,'OLD','Old',1 from p returning id
  ) insert into public.learning_objectives(topic_code,module_id,objective_order,title,is_active)
    select 'LEGACY-O-001',id,1,'Legacy fixture',true from m returning id,module_id`)
  ).rows[0];
  const closedQuery =
    "select public.r19_submit_closed($1,$2,$3,$4::smallint,$5::smallint,$6::integer,$7) as data";
  const openQuery =
    "select public.r19_submit_open($1,$2,$3,$4,$5::smallint,$6,$7::bigint) as data";
  const submitClosed = (
    item,
    requestId,
    user = memberA,
    option = 1,
    confidence = 3,
    hash = item.hash,
    edition = editionId,
  ) =>
    actor(
      "authenticated",
      user,
      async () =>
        (
          await client.query(closedQuery, [
            edition,
            item.code,
            hash,
            option,
            confidence,
            1000,
            requestId,
          ])
        ).rows[0].data,
      true,
    );
  const submitOpen = (
    item,
    requestId,
    user = memberA,
    response = "Ich lerne Deutsch.",
    retry = null,
  ) =>
    actor(
      "authenticated",
      user,
      async () =>
        (
          await client.query(openQuery, [
            editionId,
            item.code,
            item.hash,
            response,
            3,
            requestId,
            retry,
          ])
        ).rows[0].data,
      true,
    );
  const feedback = {
    summaryTr: "Cümlenin yapısı doğru.",
    strengthsTr: ["Fiil doğru yerde."],
    suggestionsTr: [],
    correctedText: null,
    errors: [],
    retryRequired: false,
  };
  const finish = (attempt, user = memberA, payload = feedback, token = null) =>
    actor(
      "service_role",
      null,
      async () =>
        (
          await client.query(
            "select public.r19_finish_feedback($1,$2,$3,$4,$5::jsonb,'test','fixture') as data",
            [user, editionId, attempt, token, JSON.stringify(payload)],
          )
        ).rows[0].data,
      true,
    );
  let closedResult, openAttempt, supportResult;
  await check(
    "Closed capture is replay-safe, payload-bound and isolated per member",
    async () => {
      const request = randomUUID();
      closedResult = await submitClosed(closed, request);
      assert.equal(closedResult.is_correct, true);
      assert.deepEqual(await submitClosed(closed, request), closedResult);
      await fails("22023", () => submitClosed(closed, request, memberA, 2));
      await fails("22023", () => submitClosed(closed, request, memberA, 1, 4));
      const other = await submitClosed(closed, request, memberB);
      assert.notEqual(other.attempt_id, closedResult.attempt_id);
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.user_objective_state",
          )
        ).rows[0].n,
        0,
      );
    },
  );
  await check(
    "Stale edition/content and nonmember captures fail before any attempt",
    async () => {
      await fails("55000", () =>
        submitClosed(closed, randomUUID(), memberA, 1, 3, "0".repeat(64)),
      );
      await fails("55000", () =>
        submitClosed(
          closed,
          randomUUID(),
          memberA,
          1,
          3,
          closed.hash,
          randomUUID(),
        ),
      );
      await fails("42501", () => submitClosed(closed, randomUUID(), nonmember));
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query(closedQuery, [
            editionId,
            closed.code,
            closed.hash,
            1,
            3,
            1000,
            randomUUID(),
          ]),
        ),
      );
      for (const sql of [
        "select public.submit_mcq_answer('R19-TEST-CLOSED',1::smallint,3::smallint,1000)",
        "select public.submit_mcq_once('R19-TEST-CLOSED',1::smallint,3::smallint,1000,gen_random_uuid())",
        "select public.mark_objective_opened('R19-O-001')",
      ])
        await fails("42501", () =>
          actor("authenticated", memberA, () => client.query(sql)),
        );
    },
  );
  await check(
    "Open capture is replay-safe and cannot read or retry another member response",
    async () => {
      const request = randomUUID();
      openAttempt = await submitOpen(open, request);
      assert.equal(await submitOpen(open, request), openAttempt);
      await fails("22023", () =>
        submitOpen(open, request, memberA, "Ich arbeite heute."),
      );
      await fails("42501", () =>
        submitOpen(
          open,
          randomUUID(),
          memberB,
          "Ich lerne Deutsch.",
          openAttempt,
        ),
      );
      await actor("authenticated", memberB, async () =>
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.exercise_attempts where id=$1",
              [openAttempt],
            )
          ).rows[0].n,
          0,
        ),
      );
    },
  );
  await check(
    "Feedback cannot write scores, state fields or another member attempt",
    async () => {
      await fails("22023", () =>
        finish(openAttempt, memberA, { ...feedback, mastery: 1 }),
      );
      await fails("22023", () =>
        finish(openAttempt, memberA, { ...feedback, score: 100 }),
      );
      await fails("55000", () => finish(openAttempt, memberB));
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "select public.r19_finish_feedback($1,$2,$3,null,$4::jsonb,'test','fixture')",
            [memberA, editionId, openAttempt, JSON.stringify(feedback)],
          ),
        ),
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.user_objective_state",
          )
        ).rows[0].n,
        0,
      );
    },
  );
  await check(
    "Open and communication-support feedback never creates mastery or SRS",
    async () => {
      assert.equal((await finish(openAttempt)).applied, true);
      assert.equal((await finish(openAttempt)).duplicate, true);
      supportResult = await submitClosed(support, randomUUID());
      assert.equal((await finish(supportResult.attempt_id)).applied, true);
      const rows = (
        await client.query(
          "select score,is_correct,grading_status,material_edition_id,material_content_sha256,grading_feedback from public.exercise_attempts where id=any($1::bigint[])",
          [[openAttempt, supportResult.attempt_id]],
        )
      ).rows;
      assert(
        rows.every(
          (a) =>
            a.score === null &&
            a.grading_status === "graded" &&
            a.material_edition_id === editionId &&
            a.material_content_sha256,
        ),
      );
      assert.equal(
        rows.find(
          (a) =>
            a.grading_feedback.assessmentDimension === "formative_response",
        ).is_correct,
        null,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.user_objective_state",
          )
        ).rows[0].n,
        0,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.review_events",
          )
        ).rows[0].n,
        0,
      );
      await client.query("begin");
      await fails("42501", () =>
        client.query(
          "insert into public.user_objective_state(user_id,objective_id,status,mastery_score,attempts_count,correct_count) values($1,$2,'mastered',1,1,1)",
          [memberA, communicationGoal.id],
        ),
      );
      await client.query("rollback");
    },
  );
  await check(
    "Feedback commits are fenced against a lost grading lease",
    async () => {
      const attempt = await submitOpen(open, randomUUID());
      const token = randomUUID();
      await client.query(
        "update public.exercise_attempts set grading_status='grading',grading_claim_token=$1,grading_claimed_at=now() where id=$2",
        [token, attempt],
      );
      await fails("40001", () =>
        finish(attempt, memberA, feedback, randomUUID()),
      );
      assert.equal(
        (await finish(attempt, memberA, feedback, token)).applied,
        true,
      );
      assert.equal(
        (
          await client.query(
            "select grading_claim_token from public.exercise_attempts where id=$1",
            [attempt],
          )
        ).rows[0].grading_claim_token,
        null,
      );
    },
  );
  await check(
    "Only the existing deterministic engine applies a closed practice state once",
    async () => {
      const imported = await tsImport(
        "../../lib/learning-engine/mastery.ts",
        import.meta.url,
      );
      const updateMastery =
        imported.updateMastery ?? imported.default?.updateMastery;
      assert.equal(typeof updateMastery, "function");
      const initial = {
        status: "learning",
        mastery_score: 0,
        attempts_count: 0,
        correct_count: 0,
        streak_correct: 0,
        first_seen_at: null,
        first_unlocked_at: null,
        first_mastered_at: null,
        last_attempt_at: null,
        last_review_at: null,
        next_review_at: null,
        current_review_step: 0,
        updated_at: "",
      };
      const next = updateMastery({
        state: initial,
        performance: 1,
        kind: "recognition",
        confidence: 3,
        offsets: [1, 3, 7, 14, 30],
        now: new Date(),
      });
      const state = { ...next.state, objective_id: formGoal.id };
      const sql =
        "select public.apply_learning_result($1,$2,null,$3::jsonb,false,$4::jsonb,$5::jsonb,$6,$7,null::uuid) as data";
      const args = [
        memberA,
        closedResult.attempt_id,
        JSON.stringify(state),
        "[]",
        JSON.stringify({
          explanationTr: "Synthetic feedback",
          retryRequired: false,
          deterministicPerformance: 1,
        }),
        "deterministic",
        "closed-key-r19",
      ];
      await fails("22023", () =>
        actor("service_role", null, () =>
          client.query(sql, [...args.slice(0, 5), "model", "fixture"]),
        ),
      );
      const applied = await actor(
        "service_role",
        null,
        async () => (await client.query(sql, args)).rows[0].data,
        true,
      );
      assert.equal(applied.applied, true);
      const replay = await actor(
        "service_role",
        null,
        async () => (await client.query(sql, args)).rows[0].data,
        true,
      );
      assert.equal(replay.duplicate, true);
      const saved = (
        await client.query(
          "select * from public.user_objective_state where user_id=$1 and objective_id=$2",
          [memberA, formGoal.id],
        )
      ).rows[0];
      assert.equal(saved.attempts_count, 1);
      assert.equal(Number(saved.mastery_score), next.state.mastery_score);
      assert.equal(saved.status, next.state.status);
      assert(saved.next_review_at);
      assert.notEqual(saved.status, "mastered");
      await fails("42501", () =>
        actor("service_role", null, () =>
          client.query(sql, [
            memberA,
            supportResult.attempt_id,
            JSON.stringify({ ...state, objective_id: communicationGoal.id }),
            "[]",
            args[4],
            "deterministic",
            "closed-key-r19",
          ]),
        ),
      );
      await fails("42501", () =>
        actor("service_role", null, () =>
          client.query(sql, [
            memberA,
            openAttempt,
            JSON.stringify(state),
            "[]",
            args[4],
            "deterministic",
            "closed-key-r19",
          ]),
        ),
      );
    },
  );
  await check(
    "Published source quotes and legacy attempt writes cannot bypass source checks",
    async () => {
      await client.query("begin");
      await fails("22023", () =>
        client.query(
          "update public.exercises set material_source_refs=$1::jsonb where id=$2",
          [
            JSON.stringify([
              {
                ...closed.refs[0],
                quote: "This is absent from the locked source",
              },
            ]),
            closed.id,
          ],
        ),
      );
      await client.query("rollback");
      const legacy = (
        await client.query(
          "insert into public.exercises(code,exercise_type_id,prompt_markdown,is_published) values('LEGACY-TEST',$1,'Legacy fixture',true) returning id",
          [exerciseType],
        )
      ).rows[0].id;
      await client.query("begin");
      await fails("55000", () =>
        client.query(
          "insert into public.exercise_attempts(user_id,exercise_id) values($1,$2)",
          [memberA, legacy],
        ),
      );
      await client.query("rollback");
      await client.query("begin");
      await fails("55000", () =>
        client.query(
          "update public.exercises set material_content_sha256=$1 where id=$2",
          ["a".repeat(64), closed.id],
        ),
      );
      await client.query("rollback");
    },
  );
  await check(
    "Practice reads, recommendations and due reviews use only active R19",
    async () => {
      await actor("authenticated", memberA, async () => {
        const overview = (
          await client.query("select public.get_curriculum_overview() as data")
        ).rows[0].data;
        assert.equal(overview.length, 404);
        assert(overview.every((g) => /^R19-O-\d{3}$/.test(g.topic_code)));
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.curricula where code='LEGACY_TEST'",
            )
          ).rows[0].n,
          0,
        );
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.learning_objectives where id=$1",
              [legacy.id],
            )
          ).rows[0].n,
          0,
        );
        const practice = (
          await client.query("select public.r19_get_practice($1) as data", [
            formGoal.topic_code,
          ])
        ).rows[0].data;
        transport.r19PracticeSchema.parse(practice);
        assert.equal(practice.edition_id, editionId);
        assert.equal(practice.exercises.length, 2);
        assert(
          practice.exercises.every(
            (e) =>
              e.content_sha256 &&
              !("is_correct" in e) &&
              e.options.every((o) => !("is_correct" in o)),
          ),
        );
        assert(practice.topics.length > 0);
        assert.equal(practice.eligibility.unlock_state, "OPEN");
        const recommended = (
          await client.query(
            "select * from public.get_recommended_next_objectives(1000)",
          )
        ).rows;
        assert.equal(recommended.length, 30);
        assert(recommended.every((g) => /^R19-O-\d{3}$/.test(g.topic_code)));
      });
      await client.query(
        "update public.user_objective_state set next_review_at=now()-interval '1 day' where user_id=$1 and objective_id=$2",
        [memberA, formGoal.id],
      );
      await actor("authenticated", memberA, async () =>
        assert.equal(
          (await client.query("select * from public.get_due_reviews()")).rows
            .length,
          1,
        ),
      );
      await actor("authenticated", memberB, async () =>
        assert.equal(
          (await client.query("select * from public.get_due_reviews()")).rows
            .length,
          0,
        ),
      );
      await client.query(
        "update public.learning_objectives set is_active=false where id=$1",
        [formGoal.id],
      );
      await actor("authenticated", memberA, async () =>
        assert.equal(
          (await client.query("select * from public.get_due_reviews()")).rows
            .length,
          0,
        ),
      );
      await client.query(
        "update public.learning_objectives set is_active=true where id=$1",
        [formGoal.id],
      );
      await actor("authenticated", memberA, async () =>
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.exercises where code='LEGACY-TEST'",
            )
          ).rows[0].n,
          0,
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "select public.start_simulation_section('old','old',false)",
          ),
        ),
      );
      await fails("42501", () =>
        actor("service_role", null, () =>
          client.query(
            "select public.start_simulation_section('old','old',false)",
          ),
        ),
      );
    },
  );
  await check(
    "Daily plans require the current curriculum and a real R19 goal",
    async () => {
      const plan = (
        await client.query(
          "insert into public.daily_study_plans(user_id,plan_date,curriculum_id,target_minutes,generated_by) values($1,current_date,$2,180,'algorithm') returning id",
          [memberA, bundle.release.curriculum_id],
        )
      ).rows[0].id;
      await client.query(
        "insert into public.daily_study_plan_items(plan_id,item_order,activity_type,objective_id,planned_minutes) values($1,1,'grammar_production',$2,15)",
        [plan, formGoal.id],
      );
      await client.query("begin");
      await fails("22023", () =>
        client.query(
          "insert into public.daily_study_plan_items(plan_id,item_order,activity_type,planned_minutes) values($1,2,'grammar_production',15)",
          [plan],
        ),
      );
      await client.query("rollback");
      await actor("authenticated", memberB, async () =>
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.daily_study_plans where id=$1",
              [plan],
            )
          ).rows[0].n,
          0,
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "update public.daily_study_plan_items set status='completed' where plan_id=$1",
            [plan],
          ),
        ),
      );
    },
  );
  await check(
    "Source-bound tutor turns are replay-safe, member-isolated and cannot use the legacy writer",
    async () => {
      const request = randomUUID();
      const refs = [{ topic_code: "R19-T-001", node_id: "r19-t001-n001" }];
      const sql =
        "select public.r19_begin_tutor_turn($1,$2,$3,$4,$5,$6,$7::jsonb) as id";
      const args = [
        memberA,
        editionId,
        null,
        request,
        "Bu konuyu açıklar mısın?",
        "R19-T-001",
        JSON.stringify(refs),
      ];
      const begin = (values = args) =>
        actor(
          "service_role",
          null,
          async () => (await client.query(sql, values)).rows[0].id,
          true,
        );
      const thread = await begin();
      assert.equal(await begin(), thread);
      await fails("22023", () =>
        begin([...args.slice(0, 4), "Different request", ...args.slice(5)]),
      );
      await fails("42501", () =>
        begin([
          memberB,
          editionId,
          thread,
          randomUUID(),
          args[4],
          args[5],
          args[6],
        ]),
      );
      await fails("55000", () =>
        begin([
          memberA,
          randomUUID(),
          null,
          randomUUID(),
          args[4],
          args[5],
          args[6],
        ]),
      );
      await fails("22023", () =>
        begin([
          memberA,
          editionId,
          null,
          randomUUID(),
          args[4],
          args[5],
          JSON.stringify([
            { topic_code: "R19-T-002", node_id: "r19-t001-n001" },
          ]),
        ]),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () => client.query(sql, args)),
      );
      await fails("42501", () =>
        actor("service_role", null, () =>
          client.query(
            "select public.begin_tutor_turn($1,null,$2,'Legacy','chat')",
            [memberA, randomUUID()],
          ),
        ),
      );
      const finishSql =
        "select public.r19_finish_tutor_turn($1,$2,$3,$4,$5,$6::jsonb,'fixture','synthetic') as data";
      const finish = (text) =>
        actor(
          "service_role",
          null,
          async () =>
            (
              await client.query(finishSql, [
                memberA,
                editionId,
                thread,
                request,
                text,
                JSON.stringify(refs),
              ])
            ).rows[0].data,
          true,
        );
      assert.equal(
        (await finish("Çekimli fiil ikinci konumdadır.")).text,
        "Çekimli fiil ikinci konumdadır.",
      );
      assert.equal(
        (await finish("Another concurrent answer")).text,
        "Çekimli fiil ikinci konumdadır.",
      );
      await actor("authenticated", memberB, async () =>
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.tutor_messages where thread_id=$1",
              [thread],
            )
          ).rows[0].n,
          0,
        ),
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.user_objective_state",
          )
        ).rows[0].n,
        1,
        "Chat cannot create practice state",
      );
    },
  );
  await check(
    "Personal learning is private, source-bound, atomic and revision fenced",
    async () => {
      const source = (
        await client.query(
          "select n.source_id,n.source_sha256 from public.material_nodes n join public.material_topics t on t.id=n.topic_id where t.topic_code='R19-T-001' and n.edition_id=$1 order by n.sort_order limit 1",
          [editionId],
        )
      ).rows[0];
      const bound = {
        topicCode: "R19-T-001",
        sourceId: source.source_id,
        sourceHash: source.source_sha256,
        quote: "Synthetic reference",
      };
      const sql =
        "select public.r19_commit_personal_learning($1,$2,$3::jsonb) as data";
      const call = (uid, changes, commit = true) =>
        actor(
          "service_role",
          null,
          async () =>
            (await client.query(sql, [uid, editionId, JSON.stringify(changes)]))
              .rows[0].data,
          commit,
        );
      const change = (kind, key, expectedRevision, value) => ({
        kind,
        key,
        expectedRevision,
        value,
      });
      const a = (
        await call(memberA, [
          change("word", "test-word", 0, { source: bound, phrase: "lernen" }),
        ])
      )[0];
      assert.ok(a.revision > 0);
      await actor("authenticated", memberB, async () =>
        assert.equal(
          (
            await client.query(
              "select count(*)::int as n from public.r19_personal_learning",
            )
          ).rows[0].n,
          0,
        ),
      );
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.r19_personal_learning"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(sql, [
            memberA,
            editionId,
            JSON.stringify([change("workspace", "fake", 0, {})]),
          ]),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "update public.r19_personal_learning set value='{}'::jsonb",
          ),
        ),
      );
      await fails("42501", () =>
        call(nonmember, [change("workspace", "test", 0, {})]),
      );
      await fails("PT409", () =>
        call(memberA, [change("word", "test-word", 0, { source: bound })]),
      );
      await fails("22023", () =>
        call(memberA, [
          change("word", "bad-source", 0, {
            source: { ...bound, sourceHash: "0".repeat(64) },
          }),
        ]),
      );
      await fails("22023", () =>
        call(memberA, [
          change("workspace", "atomic-first", 0, { text: "must roll back" }),
          change("word_review", "invalid-parent", 0, { cardKey: "missing" }),
        ]),
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.r19_personal_learning where record_key='atomic-first'",
          )
        ).rows[0].n,
        0,
      );
      const cleared = (
        await call(memberA, [change("word", "test-word", a.revision, null)])
      )[0];
      assert.ok(cleared.revision > a.revision);
      assert.equal(cleared.value, null);
      const restored = (
        await call(memberA, [
          change("word", "test-word", cleared.revision, {
            source: bound,
            phrase: "lernen",
          }),
        ])
      )[0];
      assert.ok(restored.revision > cleared.revision);
      await fails("PT409", () =>
        call(memberA, [
          change("word", "test-word", a.revision, { source: bound }),
        ]),
      );
      const exercise = (
        await client.query(
          "select code,material_content_sha256 from public.exercises where material_edition_id=$1 and is_published order by code limit 1",
          [editionId],
        )
      ).rows[0];
      const session = {
        status: "active",
        createdAt: new Date().toISOString(),
        items: [
          {
            id: "q1",
            kind: "exercise",
            exerciseCode: exercise.code,
            contentHash: exercise.material_content_sha256,
          },
        ],
        completed: [],
      };
      const run = (
        await call(memberA, [change("session", "test-session", 0, session)])
      )[0];
      await fails("22023", () =>
        call(memberA, [
          change("session", "test-session", run.revision, {
            ...session,
            completed: [{ itemId: "q1", evidenceKey: "999999999" }],
          }),
        ]),
      );
      await fails("22023", () =>
        call(memberA, [
          change("session", "test-session", run.revision, {
            ...session,
            items: [],
          }),
        ]),
      );
      await fails("23505", () =>
        call(memberA, [change("session", "duplicate-active", 0, session)]),
      );
      await call(memberA, [
        change("session", "test-session", run.revision, {
          ...session,
          status: "completed",
          completed: [{ itemId: "q1", evidenceKey: "skipped", skipped: true }],
        }),
      ]);
      await client.query(
        "delete from public.r19_personal_learning where user_id=$1",
        [memberA],
      );
    },
  );
  await check(
    "Unified private search folds languages, reaches old turns, paginates and excludes other members and tombstones",
    async () => {
      const thread = (
        await client.query(
          "select id from public.tutor_threads where user_id=$1 and material_edition_id=$2 order by updated_at desc limit 1",
          [memberA, editionId],
        )
      ).rows[0].id;
      const metadata = {
        edition_id: editionId,
        mode: "chat",
        focus_topic_code: "R19-T-001",
        source_refs: [],
      };
      for (let i = 0; i < 30; i++)
        await client.query(
          "insert into public.tutor_messages(thread_id,user_id,role,message_text,message_json,material_edition_id) values($1,$2,'user',$3,$4::jsonb,$5)",
          [
            thread,
            memberA,
            "Daha yeni soru " + i,
            JSON.stringify(metadata),
            editionId,
          ],
        );
      const source = (
        await client.query(
          "select n.source_id,n.source_sha256 from public.material_nodes n join public.material_topics t on t.id=n.topic_id where t.topic_code='R19-T-001' and n.edition_id=$1 order by n.sort_order limit 1",
          [editionId],
        )
      ).rows[0];
      const bound = {
        topicCode: "R19-T-001",
        sourceId: source.source_id,
        sourceHash: source.source_sha256,
        quote: "Synthetic",
      };
      const word = {
        source: bound,
        phrase: "Straße",
        profile: { meaningTr: "sokak" },
        searchText: "Straße FİİL",
      };
      const saved = (
        await actor(
          "service_role",
          null,
          async () =>
            (
              await client.query(
                "select public.r19_commit_personal_learning($1,$2,$3::jsonb) as data",
                [
                  memberA,
                  editionId,
                  JSON.stringify([
                    {
                      kind: "word",
                      key: "p27-word",
                      expectedRevision: 0,
                      value: word,
                    },
                  ]),
                ],
              )
            ).rows[0].data,
          true,
        )
      )[0];
      await actor(
        "authenticated",
        memberA,
        () =>
          client.query(
            "select public.r19_save_personal_annotation($1,'R19-T-001','',0,'FİİL Straße %_ notu',true)",
            [editionId],
          ),
        true,
      );
      const search = (user, q, kind = "all", offset = 0) =>
        actor(
          "authenticated",
          user,
          async () =>
            (
              await client.query(
                "select * from public.r19_search_personal($1,$2,$3,21,$4)",
                [editionId, q, kind, offset],
              )
            ).rows,
        );
      const all = await search(memberA, "FIIL");
      assert.deepEqual(
        new Set(all.map((r) => r.kind)),
        new Set(["note", "word", "conversation"]),
      );
      assert.equal((await search(memberB, "FIIL")).length, 0);
      assert.equal((await search(memberB, "STRASSE")).length, 0);
      assert.deepEqual(
        new Set((await search(memberA, "STRASSE")).map((r) => r.kind)),
        new Set(["note", "word"]),
      );
      const literal = await search(memberA, "%_");
      assert.equal(literal.length, 1);
      assert.equal(literal[0].kind, "note");
      const old = (await search(memberA, "CEKIMLI FIIL", "conversation"))[0];
      assert.ok(old.excerpt.includes("fiil"));
      assert.ok(old.message_id);
      assert.ok(
        Number(old.message_id) <
          Number(
            (
              await client.query(
                "select max(id) as id from public.tutor_messages where thread_id=$1",
                [thread],
              )
            ).rows[0].id,
          ) -
            24,
      );
      await client.query(
        "update public.tutor_threads set archived_at=now() where id=$1",
        [thread],
      );
      assert.equal(
        (await search(memberA, "CEKIMLI FIIL", "conversation")).length,
        0,
      );
      await client.query(
        "update public.tutor_threads set archived_at=null where id=$1",
        [thread],
      );
      await actor(
        "service_role",
        null,
        () =>
          client.query(
            "select public.r19_commit_personal_learning($1,$2,$3::jsonb)",
            [
              memberA,
              editionId,
              JSON.stringify([
                {
                  kind: "word",
                  key: "p27-word",
                  expectedRevision: saved.revision,
                  value: null,
                },
              ]),
            ],
          ),
        true,
      );
      assert.equal((await search(memberA, "STRASSE", "word")).length, 0);
      for (let i = 0; i < 25; i++)
        await client.query(
          "insert into public.r19_personal_learning(user_id,material_edition_id,kind,record_key,value) values($1,$2,'word',$3,$4::jsonb)",
          [
            memberA,
            editionId,
            "p27-page-" + i,
            JSON.stringify({ ...word, searchText: "sayfalama" }),
          ],
        );
      const first = await search(memberA, "sayfalama", "word"),
        next = await search(memberA, "sayfalama", "word", 20);
      assert.equal(first.length, 21);
      assert.equal(next.length, 5);
      assert.equal(first[20].record_key, next[0].record_key);
      assert.equal(
        new Set([...first.slice(0, 20), ...next].map((r) => r.record_key)).size,
        25,
      );
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.r19_search_personal($1,'FIIL')", [
            editionId,
          ]),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", nonmember, () =>
          client.query("select * from public.r19_search_personal($1,'FIIL')", [
            editionId,
          ]),
        ),
      );
      await fails("55000", () =>
        actor("authenticated", memberA, () =>
          client.query("select * from public.r19_search_personal($1,'FIIL')", [
            randomUUID(),
          ]),
        ),
      );
      await fails("22023", () => search(memberA, "FIIL", "garbage"));
      await fails("22023", () => search(memberA, "x"));
      const fn = (
        await client.query(
          "select prosecdef,provolatile from pg_proc where oid='public.r19_search_personal(uuid,text,text,integer,integer)'::regprocedure",
        )
      ).rows[0];
      assert.equal(fn.prosecdef, false);
      assert.equal(fn.provolatile, "s");
      await client.query(
        "delete from public.r19_personal_annotations where user_id=$1",
        [memberA],
      );
      await client.query(
        "delete from public.r19_personal_learning where user_id=$1 and record_key like 'p27-%'",
        [memberA],
      );
    },
  );
  await check(
    "Wortliste shares only educational cards with members and denies client writes and nonmember reads",
    async () => {
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261107204425_wortliste_card_cache.sql",
          ),
          "utf8",
        ),
      );
      const hash = "a".repeat(64),
        id = "g-" + "b".repeat(20),
        recipe = "test";
      const insert =
        "insert into public.wortliste_cards(corpus_hash,entry_id,recipe,explanation,model) values($1,$2,$3,'{}','gemini-3.8-live')";
      await actor(
        "service_role",
        null,
        () => client.query(insert, [hash, id, recipe]),
        true,
      );
      for (const uid of [memberA, memberB])
        assert.equal(
          (
            await actor("authenticated", uid, () =>
              client.query("select * from public.wortliste_cards"),
            )
          ).rowCount,
          1,
        );
      assert.equal(
        (
          await actor("authenticated", nonmember, () =>
            client.query("select * from public.wortliste_cards"),
          )
        ).rowCount,
        0,
      );
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.wortliste_cards"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(insert, [hash, "g-" + "c".repeat(20), recipe]),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("update public.wortliste_cards set explanation='{}'"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("delete from public.wortliste_cards"),
        ),
      );
      await client.query(
        "update public.private_app_members set is_active=false where user_id=$1",
        [memberB],
      );
      assert.equal(
        (
          await actor("authenticated", memberB, () =>
            client.query("select * from public.wortliste_cards"),
          )
        ).rowCount,
        0,
      );
      await client.query(
        "update public.private_app_members set is_active=true where user_id=$1",
        [memberB],
      );
      await fails("23514", () =>
        actor("service_role", null, () =>
          client.query(insert, ["invalid", id, recipe]),
        ),
      );
      await actor(
        "service_role",
        null,
        () => client.query("delete from public.wortliste_cards"),
        true,
      );
    },
  );
  await check(
    "Tutor search covers every own turn and atomic single deletion clears only its draft",
    async () => {
      const thread = (
        await client.query(
          "select id from public.tutor_threads where user_id=$1 and material_edition_id=$2 order by updated_at desc limit 1",
          [memberA, editionId],
        )
      ).rows[0].id;
      const search = (uid, q) =>
        actor(
          "authenticated",
          uid,
          async () =>
            (
              await client.query(
                "select * from public.r19_search_tutor_history($1,$2,null,13,0)",
                [editionId, q],
              )
            ).rows,
        );
      assert.ok(
        (await search(memberA, "CEKIMLI FIIL")).some((r) => r.id === thread),
        "Search must include the older assistant message and fold Turkish accents",
      );
      assert.equal((await search(memberB, "CEKIMLI FIIL")).length, 0);
      assert.equal(
        (await search(memberA, "%_")).length,
        0,
        "Percent and underscore remain literal, not wildcards",
      );
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query(
            "select * from public.r19_search_tutor_history($1,'',null,13,0)",
            [editionId],
          ),
        ),
      );
      const commit =
        "select public.r19_commit_personal_learning($1,$2,$3::jsonb)";
      await actor(
        "service_role",
        null,
        () =>
          client.query(commit, [
            memberA,
            editionId,
            JSON.stringify([
              {
                kind: "workspace",
                key: "draft:tutor:" + thread,
                expectedRevision: 0,
                value: { text: "Synthetic draft" },
              },
            ]),
          ]),
        true,
      );
      const remove = (uid) =>
        actor(
          "service_role",
          null,
          async () =>
            (
              await client.query(
                "select public.r19_delete_tutor_history($1,$2,$3) as n",
                [uid, editionId, thread],
              )
            ).rows[0].n,
          true,
        );
      assert.equal(await remove(memberB), 0);
      assert.ok(
        (await search(memberA, "CEKIMLI FIIL")).some((r) => r.id === thread),
      );
      assert.equal(await remove(memberA), 1);
      assert.equal((await search(memberA, "CEKIMLI FIIL")).length, 0);
      const draft = (
        await client.query(
          "select value,revision from public.r19_personal_learning where user_id=$1 and record_key=$2",
          [memberA, "draft:tutor:" + thread],
        )
      ).rows[0];
      assert.equal(draft.value, null);
      assert.ok(draft.revision > 0);
      await fails("22023", () =>
        actor("service_role", null, () =>
          client.query(commit, [
            memberA,
            editionId,
            JSON.stringify([
              {
                kind: "workspace",
                key: "draft:tutor:" + thread,
                expectedRevision: Number(draft.revision),
                value: { text: "Stale resurrection" },
              },
            ]),
          ]),
        ),
      );
    },
  );
  await check(
    "Private source-bound notes preserve ownership, revisions and learning state",
    async () => {
      const sql =
        "select public.r19_save_personal_annotation($1,'R19-T-001',$2,$3,$4,$5) as data";
      const call = (
        uid,
        source,
        revision,
        note,
        mark,
        commit = false,
        edition = editionId,
      ) =>
        actor(
          "authenticated",
          uid,
          async () =>
            (await client.query(sql, [edition, source, revision, note, mark]))
              .rows[0].data,
          commit,
        );
      const mastery = (
        await client.query(
          "select count(*)::integer as n from public.user_objective_state",
        )
      ).rows[0].n;
      const first = await call(
        memberA,
        "r19-t001-n001",
        0,
        "Kişisel tekrar notu",
        true,
        true,
      );
      assert.equal(first.revision, 1);
      assert.equal(first.note, "Kişisel tekrar notu");
      await actor("authenticated", memberB, async () => {
        assert.equal(
          (
            await client.query(
              "select count(*)::integer as n from public.r19_personal_annotations",
            )
          ).rows[0].n,
          0,
        );
        assert.equal(
          (
            await client.query(
              "update public.r19_personal_annotations set note_text='foreign' returning *",
            )
          ).rowCount,
          0,
        );
      });
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query(sql, [editionId, "", 0, "No", true]),
        ),
      );
      await fails("42501", () => call(nonmember, "", 0, "No", true));
      await fails("PT409", () =>
        call(memberA, "r19-t001-n001", 0, "Stale overwrite", null),
      );
      await fails("22023", () =>
        call(memberA, "r19-t002-n001", 0, "Wrong topic", true),
      );
      await fails("55000", () =>
        call(memberA, "", 0, "Old edition", true, false, randomUUID()),
      );
      const changed = await call(
        memberA,
        "r19-t001-n001",
        1,
        "Düzeltilmiş not",
        null,
        true,
      );
      assert.equal(changed.revision, 2);
      assert.equal(changed.bookmarked, true);
      await fails("PT409", () =>
        call(memberA, "r19-t001-n001", 1, "Concurrent old edit", null),
      );
      const mark = await call(memberA, "r19-t001-n001", 2, "", null, true);
      assert.equal(mark.note, "");
      assert.equal(mark.bookmarked, true);
      assert.equal(mark.revision, 3);
      assert.equal(
        await call(memberA, "r19-t001-n001", 3, null, false, true),
        null,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.r19_personal_annotations",
          )
        ).rows[0].n,
        0,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::integer as n from public.user_objective_state",
          )
        ).rows[0].n,
        mastery,
      );
    },
  );
  await check(
    "Preference changes refresh pending R19 daily suggestions while preserving completed work",
    async () => {
      await client.query(
        "insert into public.study_preferences(user_id,curriculum_id) values($1,$2) on conflict(user_id) do update set curriculum_id=excluded.curriculum_id",
        [memberB, bundle.release.curriculum_id],
      );
      const date = (
        await client.query(
          "select (current_timestamp at time zone 'Europe/Istanbul')::date::text as day",
        )
      ).rows[0].day;
      const second = bundle.contract.objectives.find(
        (goal) => goal.id !== formGoal.id,
      );
      const sql =
        "select public.r19_save_daily_plan($1,$2,$3,$4::jsonb,$5) as id";
      const save = (target, items, signature) =>
        actor(
          "service_role",
          null,
          async () =>
            (
              await client.query(sql, [
                memberB,
                date,
                target,
                JSON.stringify(items),
                signature,
              ])
            ).rows[0].id,
          true,
        );
      const first = [
        {
          id: formGoal.id,
          kind: "learn",
          minutes: 20,
          rationale: "Birlikte okuyabiliriz.",
        },
        {
          id: second.id,
          kind: "grammar_production",
          minutes: 20,
          rationale: "Kendi cümlenle deneyebilirsin.",
        },
      ];
      const id = await save(60, first, "a".repeat(64));
      assert.equal(await save(60, first, "a".repeat(64)), id);
      const completed = (
        await client.query(
          "update public.daily_study_plan_items set status='completed' where plan_id=$1 and activity_type='learn' returning id",
          [id],
        )
      ).rows[0].id;
      const changed = first.map((item) => ({ ...item, minutes: 10 }));
      assert.equal(await save(30, changed, "b".repeat(64)), id);
      const items = (
        await client.query(
          "select id,status,planned_minutes from public.daily_study_plan_items where plan_id=$1 order by item_order",
          [id],
        )
      ).rows;
      assert.equal(items.length, 2);
      assert.equal(items[0].id, completed);
      assert.equal(items[0].status, "completed");
      assert.equal(items[1].planned_minutes, 10);
      assert.equal(
        items.reduce((n, item) => n + item.planned_minutes, 0),
        30,
      );
      assert.equal(
        (
          await client.query(
            "select target_minutes from public.daily_study_plans where id=$1",
            [id],
          )
        ).rows[0].target_minutes,
        30,
      );
      await fails("22023", () =>
        save(30, [{ ...changed[0], id: randomUUID() }], "c".repeat(64)),
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.daily_study_plan_items where plan_id=$1",
            [id],
          )
        ).rows[0].n,
        2,
        "Failed refresh must roll back removal of pending items",
      );
      await fails("42501", () =>
        actor("authenticated", memberB, () =>
          client.query(sql, [
            memberB,
            date,
            30,
            JSON.stringify(changed),
            "d".repeat(64),
          ]),
        ),
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.user_objective_state where user_id=$1",
            [memberB],
          )
        ).rows[0].n,
        0,
      );
    },
  );
  phase = "Authored R19 activity bank";
  const activityBundle = await loadR19Activities(root);
  const activityChunks = activityStageChunks(activityBundle, {
    allowActive: true,
  });
  await check(
    "All newly authored activities and source/profile bindings round-trip in native PostgreSQL",
    async () => {
      for (const chunk of activityChunks) await client.query(chunk.sql);
      const ids = activityBundle.bank.items.map((item) => item.id);
      const counts = (
        await client.query(
          `select count(*)::int as activities,count(*) filter(where material_activity_kind='closed')::int as closed,
      count(distinct l.objective_id)::int as goals from public.exercises e join public.exercise_objectives l on l.exercise_id=e.id where e.id=any($1::uuid[])`,
          [ids],
        )
      ).rows[0];
      assert.equal(counts.activities, activityBundle.bank.items.length);
      assert.equal(counts.closed, activityBundle.bank.coverage.curated_closed);
      assert.equal(counts.goals, activityBundle.contract.objectives.length);
      const links = (
        await client.query(
          "select count(*)::int as n from public.objective_review_profiles where is_primary and objective_id=any($1::uuid[])",
          [activityBundle.contract.objectives.map((goal) => goal.id)],
        )
      ).rows[0].n;
      assert.equal(links, activityBundle.contract.objectives.length);
      for (const chunk of activityChunks) await client.query(chunk.sql);
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.exercises where id=any($1::uuid[])",
            [ids],
          )
        ).rows[0].n,
        ids.length,
        "Reapplying the bank must not duplicate items",
      );
    },
  );
  await check(
    "Every authored closed question uses its one protected key for the exact source-bound item",
    async () => {
      for (const item of activityBundle.bank.items.filter(
        (item) => item.kind === "closed",
      )) {
        const values = { ...item, hash: item.content_sha256 };
        const correct = await submitClosed(
          values,
          randomUUID(),
          memberB,
          item.correct_option_order,
        );
        assert.equal(correct.is_correct, true, item.code);
        const wrong = item.options.find(
          (option) => option.option_order !== item.correct_option_order,
        ).option_order;
        const incorrect = await submitClosed(
          values,
          randomUUID(),
          memberB,
          wrong,
        );
        assert.equal(incorrect.is_correct, false, item.code);
      }
    },
  );
  await check(
    "Guided open activities stay formative and do not manufacture measured goal coverage",
    async () => {
      const item = activityBundle.bank.items.find(
        (item) => item.kind === "open_feedback",
      );
      const attempt = await submitOpen(
        { ...item, hash: item.content_sha256 },
        randomUUID(),
        memberB,
        "Heute lerne ich Deutsch.",
      );
      await finish(attempt, memberB);
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.user_objective_state where user_id=$1",
            [memberB],
          )
        ).rows[0].n,
        0,
      );
      const progress = await actor(
        "authenticated",
        memberB,
        async () =>
          (await client.query("select public.r19_get_progress() as data"))
            .rows[0].data,
      );
      assert.equal(
        progress.practice_objectives_available,
        activityBundle.contract.objectives.length,
      );
      assert.equal(progress.practice_objectives_measured, 0);
      assert.equal(progress.topics_read, 0);
    },
  );
  await check(
    "Batched reader preserves both members' data and keeps nonmembers out",
    async () => {
      const read = (id) =>
        actor(
          "authenticated",
          id,
          async () =>
            (
              await client.query(`select public.r19_get_catalog() as catalog,
        public.get_curriculum_overview() as overview, public.r19_get_progress() as progress,
        (select count(*)::int from public.exercise_objectives) as visible_links`)
            ).rows[0],
        );
      const before = [await read(memberA), await read(memberB)];
      assert.equal(before[0].catalog.topics.length, 183);
      assert.equal(before[0].overview.length, 404);
      assert.ok(before[0].visible_links > 0);
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261105183700_r19_batched_reader.sql",
          ),
          "utf8",
        ),
      );
      assert.deepEqual([await read(memberA), await read(memberB)], before);
      await actor("authenticated", nonmember, async () => {
        const links = await client.query(
          "select count(*)::int as n from public.exercise_objectives",
        );
        assert.equal(links.rows[0].n, 0);
      });
      for (const call of [
        "r19_get_catalog()",
        "get_curriculum_overview()",
        "r19_get_progress()",
      ]) {
        await fails("42501", () =>
          actor("authenticated", nonmember, () =>
            client.query(`select public.${call}`),
          ),
        );
      }
    },
  );
  await check(
    "Question revisions preserve exact owned history without exposing keys or changing attempts",
    async () => {
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261107212803_r19_activity_history_versions.sql",
          ),
          "utf8",
        ),
      );
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261107220708_r19_activity_history_edition_index.sql",
          ),
          "utf8",
        ),
      );
      assert.ok(
        (
          await client.query(
            "select indexdef from pg_indexes where schemaname='public' and indexname='r19_activity_versions_edition'",
          )
        ).rows[0].indexdef.includes("(material_edition_id)"),
      );
      const row = (
        await client.query(
          `select e.id,e.material_content_sha256 as hash,e.prompt_markdown,a.id as attempt_id
     from public.exercise_attempts a join public.exercises e on e.id=a.exercise_id
     where a.user_id=$1 and a.material_edition_id=$2 and a.submitted_at is not null
     and a.material_content_sha256=e.material_content_sha256
     and not exists(select 1 from public.exercise_attempts b where b.user_id=$3 and b.exercise_id=e.id and b.material_content_sha256=e.material_content_sha256 and b.submitted_at is not null)
     order by a.id limit 1`,
          [memberA, editionId, memberB],
        )
      ).rows[0];
      assert.ok(row);
      const before = (
        await client.query(
          "select to_jsonb(a) as data from public.exercise_attempts a where id=$1",
          [row.attempt_id],
        )
      ).rows[0].data;
      const revised = sha256(row.hash + "/editorial-revision");
      await client.query(
        "update public.exercises set prompt_markdown='Revised synthetic question',material_content_sha256=$2 where id=$1",
        [row.id, revised],
      );
      const read = (uid) =>
        actor("authenticated", uid, () =>
          client.query(
            "select payload from public.r19_activity_versions where exercise_id=$1 and content_sha256=$2",
            [row.id, row.hash],
          ),
        );
      const own = (await read(memberA)).rows[0].payload;
      assert.equal(own.prompt_markdown, row.prompt_markdown);
      assert.equal(own.content_sha256, row.hash);
      assert.equal(own.id, row.id);
      assert.ok(Array.isArray(own.options));
      assert.equal(Object.hasOwn(own, "correct_option_order"), false);
      assert.equal(Object.hasOwn(own, "explanation_tr"), false);
      assert.ok(
        own.options.every((o) =>
          Object.keys(o).every((k) =>
            ["id", "option_order", "option_text"].includes(k),
          ),
        ),
      );
      assert.equal((await read(memberB)).rowCount, 0);
      assert.equal((await read(nonmember)).rowCount, 0);
      await fails("55000", () =>
        client.query(
          "update public.exercises set material_edition_id=null where id=$1",
          [row.id],
        ),
      );
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.r19_activity_versions"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("update public.r19_activity_versions set payload='{}'"),
        ),
      );
      assert.deepEqual(
        (
          await client.query(
            "select to_jsonb(a) as data from public.exercise_attempts a where id=$1",
            [row.attempt_id],
          )
        ).rows[0].data,
        before,
      );
      await client.query(
        "alter table public.exercises disable trigger r19_capture_activity_before_revision",
      );
      try {
        await fails("55000", () =>
          client.query(
            "update public.exercises set material_content_sha256=$2 where id=$1",
            [row.id, sha256(revised + "/unpreserved")],
          ),
        );
      } finally {
        await client.query(
          "alter table public.exercises enable trigger r19_capture_activity_before_revision",
        );
      }
      await client.query(
        "update public.exercises set prompt_markdown=$2,material_content_sha256=$3 where id=$1",
        [row.id, row.prompt_markdown, row.hash],
      );
      assert.equal(
        (await read(memberA)).rows[0].payload.prompt_markdown,
        row.prompt_markdown,
      );
    },
  );
  await check(
    "Private vocabulary marks keep source preferences owned, versioned and safe to retry",
    async () => {
      await client.query(
        await readFile(
          join(
            root,
            "supabase/migrations/20261108093710_wortliste_private_marks.sql",
          ),
          "utf8",
        ),
      );
      const hash = "b".repeat(64),
        id = "g-" + "1".repeat(20);
      const mark = (uid, value, revision) =>
        actor(
          "service_role",
          null,
          async () =>
            (
              await client.query(
                "select public.wortliste_set_mark($1,$2,$3,$4,$5) as value",
                [uid, hash, id, value, revision],
              )
            ).rows[0].value,
          true,
        );
      const first = await mark(memberA, true, 0);
      assert.equal(first.marked, true);
      assert.ok(first.revision > 0);
      assert.deepEqual(await mark(memberA, true, 0), first);
      await fails("PT409", () => mark(memberA, false, 0));
      const own = (uid) =>
        actor("authenticated", uid, () =>
          client.query(
            "select entry_id,marked,revision from public.wortliste_marks where corpus_hash=$1",
            [hash],
          ),
        );
      assert.equal((await own(memberA)).rowCount, 1);
      assert.equal((await own(memberB)).rowCount, 0);
      assert.equal((await own(nonmember)).rowCount, 0);
      await fails("42501", () =>
        actor("anon", null, () =>
          client.query("select * from public.wortliste_marks"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("select public.wortliste_set_mark($1,$2,$3,false,$4)", [
            memberA,
            hash,
            id,
            first.revision,
          ]),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("update public.wortliste_marks set marked=false"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query("delete from public.wortliste_marks"),
        ),
      );
      await fails("42501", () =>
        actor("authenticated", memberA, () =>
          client.query(
            "insert into public.wortliste_marks(user_id,corpus_hash,entry_id,marked) values($1,$2,$3,true)",
            [memberA, hash, "g-" + "2".repeat(20)],
          ),
        ),
      );
      await fails("42501", () => mark(nonmember, true, 0));
      await fails("22023", () =>
        actor("service_role", null, () =>
          client.query("select public.wortliste_set_mark($1,$2,$3,true,0)", [
            memberA,
            "bad",
            id,
          ]),
        ),
      );
      const removed = await mark(memberA, false, first.revision);
      assert.equal(removed.marked, false);
      assert.ok(removed.revision > first.revision);
      assert.deepEqual(await mark(memberA, false, first.revision), removed);
      await fails("PT409", () => mark(memberA, true, first.revision));
      const again = await mark(memberA, true, removed.revision);
      assert.ok(again.revision > removed.revision);
      assert.equal((await own(memberA)).rows[0].marked, true);
      await client.query(
        "delete from public.wortliste_marks where user_id=$1 and corpus_hash=$2",
        [memberA, hash],
      );
    },
  );
  const cleanupAllowlist = JSON.parse(
    await readFile(
      join(root, "artifacts/r19/P0/cleanup_allowlist.json"),
      "utf8",
    ),
  );
  const cutover = buildR19Cutover(bundle, activityBundle, cleanupAllowlist);
  await check(
    "A wrong cutover source lock aborts before deleting any history",
    async () => {
      const before = (
        await client.query(
          "select count(*)::int as n from public.exercise_attempts",
        )
      ).rows[0].n;
      const invalid = buildR19Cutover(
        {
          ...bundle,
          release: {
            ...bundle.release,
            source_lock: {
              ...bundle.release.source_lock,
              corpus_sha256: "0".repeat(64),
            },
          },
        },
        activityBundle,
        cleanupAllowlist,
      );
      await assert.rejects(
        client.query(invalid.sql),
        (error) =>
          error.code === "P0001" && error.message === "R19_CUTOVER_SOURCE_LOCK",
      );
      await client.query("rollback");
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.exercise_attempts",
          )
        ).rows[0].n,
        before,
      );
    },
  );
  await client.query(
    "update public.material_editions set is_active=false,activated_at=null",
  );
  await client.query(
    "create schema storage;create table storage.objects(bucket_id text,name text);insert into storage.objects values('audio-private','synthetic-old.wav')",
  );
  await check(
    "Cutover refuses pending old Storage objects and never deletes them with SQL",
    async () => {
      await assert.rejects(
        client.query(cutover.sql),
        (error) =>
          error.code === "P0001" &&
          error.message === "R19_CUTOVER_STORAGE_API_CLEANUP_REQUIRED",
      );
      await client.query("rollback");
      assert.equal(
        (await client.query("select count(*)::int as n from storage.objects"))
          .rows[0].n,
        1,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.material_topics",
          )
        ).rows[0].n,
        183,
      );
    },
  );
  // A synthetic local Storage fixture only; hosted Storage must use its API.
  await client.query("delete from storage.objects");
  const legacyCurriculum = randomUUID(),
    legacyPhase = randomUUID(),
    legacyModule = randomUUID(),
    legacyGoal = randomUUID(),
    legacyItem = randomUUID();
  await client.query(
    "insert into public.curricula(id,code,name,version) values($1,'CUTOVER_OLD','Synthetic old corpus','5')",
    [legacyCurriculum],
  );
  await client.query(
    "insert into public.curriculum_phases(id,curriculum_id,code,name,phase_order) values($1,$2,'CUTOVER_OLD_PHASE','Old phase',1)",
    [legacyPhase, legacyCurriculum],
  );
  await client.query(
    "insert into public.modules(id,phase_id,code,name,module_order) values($1,$2,'CUTOVER_OLD_MODULE','Old module',1)",
    [legacyModule, legacyPhase],
  );
  await client.query(
    "insert into public.learning_objectives(id,module_id,topic_code,title,objective_order) values($1,$2,'OLD-O-001','Old objective',1)",
    [legacyGoal, legacyModule],
  );
  await client.query(
    "insert into public.exercises(id,code,prompt_markdown,exercise_type_id,version) values($1,'OLD-P-001','Synthetic old prompt',(select min(id) from public.exercise_types),5)",
    [legacyItem],
  );
  await client.query(
    "insert into public.exercise_objectives(exercise_id,objective_id) values($1,$2)",
    [legacyItem, legacyGoal],
  );
  await client.query(
    "update public.study_preferences set curriculum_id=$1,daily_minutes_target=case when user_id=$2 then 37 else 83 end,preferred_study_time='21:15'::time",
    [legacyCurriculum, memberA],
  );
  const compatibleBefore = (
    await client.query(
      "select user_id,daily_minutes_target,preferred_study_time,fast_track_enabled from public.study_preferences order by user_id",
    )
  ).rows;
  async function runCutover() {
    const responses = await client.query(cutover.sql);
    return responses
      .flatMap((response) => response.rows)
      .find((row) => row?.cutover_proof)?.cutover_proof;
  }
  await check(
    "Atomic cutover removes only the allowlisted old corpus/history and preserves complete R19, identities and preferences",
    async () => {
      const proof = await runCutover();
      assert.equal(proof.status, "CUTOVER_COMMITTED");
      assert.equal(Object.keys(proof.deleted_rows).length, 58);
      assert.ok(proof.preservation_checks >= 20);
      assert.equal(
        (await client.query("select count(*)::int as n from public.curricula"))
          .rows[0].n,
        1,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.learning_objectives",
          )
        ).rows[0].n,
        404,
      );
      assert.equal(
        (await client.query("select count(*)::int as n from public.exercises"))
          .rows[0].n,
        446,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.exercise_attempts",
          )
        ).rows[0].n,
        0,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.error_types where code in ('EXAM','FSP','EXAM_TIME','MEDICAL_TERMINOLOGY')",
          )
        ).rows[0].n,
        0,
      );
      const compatibleAfter = (
        await client.query(
          "select user_id,daily_minutes_target,preferred_study_time,fast_track_enabled from public.study_preferences order by user_id",
        )
      ).rows;
      assert.deepEqual(
        compatibleAfter.filter((row) =>
          compatibleBefore.some((before) => before.user_id === row.user_id),
        ),
        compatibleBefore,
      );
      for (const row of compatibleAfter.filter(
        (row) =>
          !compatibleBefore.some((before) => before.user_id === row.user_id),
      ))
        assert.equal(row.daily_minutes_target, 180);
      const catalog = await actor(
        "authenticated",
        memberA,
        async () =>
          (await client.query("select public.r19_get_catalog() as data"))
            .rows[0].data,
      );
      assert.equal(catalog.topics.length, 183);
      const receipt = {
        scope:
          "Isolated native PostgreSQL, synthetic legacy source/history and Storage table; no hosted mutation",
        status: "PASS",
        cutover_sql_sha256: cutover.sha256,
        proof,
      };
      await mkdir(cutoverReportDirectory, { recursive: true });
      await writeFile(
        join(cutoverReportDirectory, "clean_cutover_rehearsal.json"),
        JSON.stringify(receipt, null, 2) + "\n",
      );
    },
  );
  await check(
    "Replaying cutover never deletes new R19 practice history",
    async () => {
      const item = activityBundle.bank.items.find(
        (item) => item.kind === "open_feedback",
      );
      await submitOpen(
        { ...item, hash: item.content_sha256 },
        randomUUID(),
        memberA,
        "Heute lerne ich Deutsch.",
      );
      const before = (
        await client.query(
          "select count(*)::int as n from public.exercise_attempts",
        )
      ).rows[0].n;
      assert.ok(before > 0);
      const proof = await runCutover();
      assert.equal(proof.status, "ALREADY_ACTIVE_NO_DELETE");
      assert.deepEqual(proof.deleted_rows, {});
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.exercise_attempts",
          )
        ).rows[0].n,
        before,
      );
    },
  );
  await check(
    "An active source alone is never mistaken for a completed clean cutover",
    async () => {
      const id = randomUUID();
      await client.query(
        "insert into public.curricula(id,code,name,version) values($1,'DIRTY_ACTIVE_FIXTURE','Synthetic old row','5')",
        [id],
      );
      await assert.rejects(
        client.query(cutover.sql),
        (error) =>
          error.code === "P0001" &&
          error.message === "R19_ACTIVE_EDITION_HAS_LEGACY_ROWS_curricula",
      );
      await client.query("rollback");
      assert.equal(
        (
          await client.query(
            "select count(*)::int as n from public.exercise_attempts",
          )
        ).rows[0].n,
        1,
      );
      await client.query("delete from public.curricula where id=$1", [id]);
    },
  );
} catch (error) {
  results.push({
    status: "FAIL",
    phase,
    code: error.code ?? "ASSERTION",
    message: error.message,
  });
  process.exitCode = 1;
} finally {
  if (client) await client.end().catch(() => {});
  let stopped = !initialized;
  if (initialized) {
    try {
      await postgres.stop();
      stopped = true;
    } catch {
      results.push({
        status: "FAIL",
        code: "CLEANUP",
        message:
          "Local PostgreSQL stop could not be confirmed; directory retained",
        directory,
        started,
      });
      process.exitCode = 1;
    }
  }
  if (stopped) await rm(directory, { recursive: true, force: true });
  const report = {
    scope:
      "Isolated native PostgreSQL; synthetic Auth fixtures; no hosted mutations",
    passed: results.filter((result) => result.status === "PASS").length,
    failed: results.filter((result) => result.status === "FAIL").length,
    duration_ms: Math.round(performance.now() - startedAt),
    results,
  };
  await mkdir(reportDirectory, { recursive: true });
  await writeFile(
    join(reportDirectory, "local_material_database_tests.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.failed ? 1 : 0;
  if (report.failed) process.exit(1);
}
