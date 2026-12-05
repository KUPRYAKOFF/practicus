import assert from "node:assert/strict";
import { makeFirestore } from "../supabase/functions/practicum-api/google.mjs";
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host)
  throw new Error(
    "Run npm run test:rules; this script never contacts production.",
  );
const base = `http://${host}/v1/projects/demo-practicum/databases/(default)/documents`;
const fake = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify({ aud: "demo-practicum", iss: "https://securetoken.google.com/demo-practicum", sub: "student", user_id: "student", iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, firebase: { sign_in_provider: "password" } })).toString("base64url")}.`;
let count = 0;
for (const collection of [
  "profiles",
  "groups",
  "tasks",
  "submissions",
  "uploads",
  "locks",
  "orphans/parent/children",
]) {
  const endpoint = `${base}/${collection}/student`;
  const seeded = await fetch(endpoint, {
    method: "PATCH",
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: { secret: { stringValue: "private" } } }),
  });
  assert.equal(seeded.status, 200, await seeded.text());
  for (const headers of [{}, { Authorization: `Bearer ${fake}` }]) {
    for (const [url, method, body] of [
      [endpoint, "GET"],
      [endpoint, "PATCH", { fields: { role: { stringValue: "admin" } } }],
      [endpoint, "DELETE"],
      [`${base}/${collection}`, "GET"],
    ]) {
      const r = await fetch(url, {
        method,
        headers: { ...headers, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      assert.equal(r.status, 403, `${collection} ${method}: ${await r.text()}`);
      count++;
    }
  }
}
// Exercise the real REST adapter against the emulator, including verify preconditions.
const actualFetch = globalThis.fetch;
globalThis.fetch = (url, options) =>
  actualFetch(
    String(url).replace("https://firestore.googleapis.com", `http://${host}`),
    options,
  );
try {
  const store = makeFirestore({
    projectId: "demo-practicum",
    accessToken: async () => "owner",
  });
  await store.atomic(async (tx) => {
    const p = await tx.get("profiles/student");
    assert.equal(p.secret, "private");
    await tx.get("tasks/adapter");
    tx.set("tasks/adapter", {
      title: "Тест",
      state: "draft",
      createdAt: "2026-12-05T00:00:00Z",
    });
  });
  assert.equal((await store.get("tasks/adapter")).title, "Тест");
  assert.equal((await store.list("tasks", "state", "draft")).length, 1);
} finally {
  globalThis.fetch = actualFetch;
}
console.log(
  `${count} Firestore access checks passed; REST adapter transactions and query passed.`,
);
