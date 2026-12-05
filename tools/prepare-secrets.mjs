import { readFile, writeFile, mkdir } from "node:fs/promises";
const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, x, i, all) => {
    if (x.startsWith("--")) a.push([x.slice(2), all[i + 1]]);
    return a;
  }, []),
);
if (!args["service-account"] || !args["api-key"] || !args.origin)
  throw new Error(
    "Usage: node tools/prepare-secrets.mjs --service-account secrets/firebase.json --api-key PUBLIC_FIREBASE_KEY --origin https://YOUR-LOGIN.github.io",
  );
const account = JSON.parse(await readFile(args["service-account"], "utf8"));
const lines = (await readFile("secrets/drive.env", "utf8"))
  .split("\n")
  .filter(Boolean);
const drive = {};
for (const line of lines) {
  const i = line.indexOf("=");
  drive[line.slice(0, i)] = JSON.parse(line.slice(i + 1));
}
for (const name of [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "DRIVE_ROOT_FOLDER_ID",
])
  if (!drive[name]) throw new Error(`В drive.env отсутствует ${name}`);
const origin = new URL(args.origin).origin;
const values = {
  ...drive,
  FIREBASE_PROJECT_ID: account.project_id,
  FIREBASE_WEB_API_KEY: args["api-key"],
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(account),
  ALLOWED_ORIGINS: `${origin},http://localhost:8080,http://127.0.0.1:8080`,
};
const encode = (value) => {
  if (value.includes("'"))
    throw new Error("Недопустимая кавычка в значении конфигурации.");
  return `'${value}'`;
};
await mkdir("secrets", { recursive: true });
await writeFile(
  "secrets/server.env",
  Object.entries(values)
    .map(([k, v]) => `${k}=${encode(v)}`)
    .join("\n") + "\n",
  { mode: 0o600 },
);
console.log(
  "secrets/server.env подготовлен. Секреты не выводились. Не добавляйте его в Git.",
);
