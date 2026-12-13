import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const sourceRoots = ["app", "components", "lib"].map((name) =>
  join(root, name),
);
const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
const secretNames = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_DB_URL",
  "MERT_AUTH_UUID",
  "KARDELEN_AUTH_UUID",
  "GROQ_API_KEY",
  "GEMINI_API_KEY",
  "PADDLE_API_KEY",
  "PADDLE_WEBHOOK_SECRET",
  "GOOGLE_API_KEY",
  "DK_PROXY_SHARED_SECRET",
  "OPENROUTER_API_KEY",
  "CLOUDFLARE_AI_API_TOKEN",
];
const serverImports = [
  '"server-only"',
  "'server-only'",
  "@/lib/supabase/admin",
  "@/lib/supabase/server",
  "@/lib/ai/providers",
  "@/lib/ai/grader",
  "@/lib/db/actions",
  "@/lib/db/queries",
];

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await filesUnder(path)));
    else if (sourceExtensions.includes(extname(entry.name))) files.push(path);
  }
  return files;
}

function isClientModule(text) {
  return /^\s*["']use client["'];?/m.test(text);
}

function importedSpecifiers(text) {
  const specs = [];
  const pattern =
    /(?:import\s+(?:[^"']+?\s+from\s+)?|export\s+[^"']+?\s+from\s+|import\s*\()(["'])([^"']+)\1/g;
  for (const match of text.matchAll(pattern)) specs.push(match[2]);
  return specs;
}

async function resolveLocal(specifier, importer) {
  let base;
  if (specifier.startsWith("@/")) base = join(root, specifier.slice(2));
  else if (specifier.startsWith("."))
    base = resolve(dirname(importer), specifier);
  else return null;
  const candidates = [
    base,
    ...sourceExtensions.map((extension) => `${base}${extension}`),
    ...sourceExtensions.map((extension) => join(base, `index${extension}`)),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate);
      return candidate;
    } catch {
      /* continue */
    }
  }
  return null;
}

const allFiles = (await Promise.all(sourceRoots.map(filesUnder))).flat();
const clientFiles = [];
const violations = [];
for (const file of allFiles) {
  const text = await readFile(file, "utf8");
  if (isClientModule(text)) clientFiles.push(file);
}

for (const entry of clientFiles) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift();
    if (!file || seen.has(file)) continue;
    seen.add(file);
    const text = await readFile(file, "utf8");
    for (const name of secretNames) {
      if (text.includes(name))
        violations.push(
          `${relative(root, entry)} reaches secret environment name ${name} through ${relative(root, file)}`,
        );
    }
    for (const marker of serverImports) {
      if (text.includes(marker))
        violations.push(
          `${relative(root, entry)} reaches server-only marker ${marker} through ${relative(root, file)}`,
        );
    }
    for (const specifier of importedSpecifiers(text)) {
      const local = await resolveLocal(specifier, file);
      if (local) queue.push(local);
    }
  }
}

if (violations.length) {
  console.error("CLIENT BOUNDARY FAIL");
  for (const violation of [...new Set(violations)])
    console.error(` - ${violation}`);
  process.exit(1);
}

console.log(`CLIENT BOUNDARY PASS client_files=${clientFiles.length}`);
