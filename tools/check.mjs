import { readdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
const files = [];
async function walk(path) {
  for (const e of await readdir(path, { withFileTypes: true })) {
    if (
      [".git", "node_modules", "test-results", "secrets", ".temp"].includes(
        e.name,
      )
    )
      continue;
    const p = `${path}/${e.name}`;
    if (e.isDirectory()) await walk(p);
    else files.push(p);
  }
}
await walk(".");
let failed = false;
for (const file of files) {
  if (/\.(mjs|js)$/.test(file)) {
    const r = spawnSync(process.execPath, ["--check", file], {
      encoding: "utf8",
    });
    if (r.status) {
      failed = true;
      console.error(file, r.stderr);
    }
  }
  if (/\.json$/.test(file)) {
    try {
      JSON.parse(await readFile(file, "utf8"));
    } catch {
      failed = true;
      console.error("Invalid JSON:", file);
    }
  }
  if (/^\.\/web\//.test(file)) {
    const text = await readFile(file, "utf8");
    if (
      /-----BEGIN PRIVATE KEY-----|"private_key"\s*:|GOOGLE_REFRESH_TOKEN\s*[:=]/.test(
        text,
      )
    ) {
      failed = true;
      console.error("Secret in frontend:", file);
    }
  }
}
if (failed) process.exit(1);
console.log(
  `Syntax, JSON and public-file secret checks passed (${files.length} files).`,
);
