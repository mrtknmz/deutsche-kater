import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
const folder = process.argv[2] ?? "artifacts/r19/P6";
assert.match(folder, /^artifacts\/r19\/P(?:[6789]|1[0-9])$/);
const manifest = JSON.parse(
  await readFile(folder + "/vercel_upload_dry.json", "utf8"),
);
assert.equal(resolve(manifest.basePath), process.cwd());
assert.equal(manifest.framework.slug, "nextjs");
const files = new Map(manifest.files.map((file) => [file.path, file]));
async function codeFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = directory + "/" + entry.name;
    if (entry.isDirectory()) files.push(...(await codeFiles(path)));
    else if (entry.name !== ".DS_Store") files.push(path);
  }
  return files;
}
const required = [
  ...(await codeFiles("app")),
  ...(await codeFiles("components")),
  ...(await codeFiles("lib")),
  ...(await codeFiles("public")),
  "proxy.ts",
  "next.config.ts",
  "tsconfig.json",
  "package.json",
  "package-lock.json",
  "content/r19/release.json",
];
for (const path of required) {
  const item = files.get(path);
  assert.ok(item, `Missing runtime source:${path}`);
  const actual = createHash("sha1")
    .update(await readFile(path))
    .digest("hex");
  assert.equal(actual, item.sha, `Outdated upload source:${path}`);
}
const forbidden =
  /^(?:\.env[^/]*|tmp(?:\/|$)|test-results(?:\/|$)|materials(?:\/|$)|content\/masterbook(?:\/|$)|artifacts(?:\/|$)|supabase(?:\/|$)|cloudflare-pages(?:\/|$))/;
for (const path of files.keys()) {
  if ((files.get(path).mode & 0o170000) === 0o040000) continue;
  assert.ok(!forbidden.test(path), `Forbidden upload:${path}`);
  assert.ok(
    !/^content\/r19\/(?!release\.json$)/.test(path),
    `Authoring or complete source should remain in the verified DB package:${path}`,
  );
}
const receipt = {
  status: "PASS",
  scope:
    "Exact Vercel dry-upload input; every local app/component/lib source byte hash checked",
  runtime_files_verified: required.length,
  upload_file_count: manifest.fileCount,
  upload_bytes: manifest.totalSize,
  excluded: [
    "credentials",
    "old material",
    "temporary/browser test artifacts",
    "root Supabase migrations",
    "Cloudflare deployment files",
    "non-runtime R19 authoring/closed keys",
  ],
  supabase_runtime_included: [...files.keys()].filter((path) =>
    path.startsWith("lib/supabase/"),
  ),
};
await writeFile(
  folder + "/vercel_upload_receipt.json",
  JSON.stringify(receipt, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    status: receipt.status,
    runtime_files: required.length,
    upload_files: manifest.fileCount,
    bytes: manifest.totalSize,
  }),
);
