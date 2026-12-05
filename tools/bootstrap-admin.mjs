import { readFile } from "node:fs/promises";
import {
  serviceAccountToken,
  cachedToken,
  makeFirestore,
} from "../supabase/functions/practicum-api/google.mjs";
const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, x, i, all) => {
    if (x.startsWith("--")) a.push([x.slice(2), all[i + 1]]);
    return a;
  }, []),
);
if (!args["service-account"] || !args.uid)
  throw new Error(
    "Usage: node tools/bootstrap-admin.mjs --service-account secrets/firebase.json --uid FIREBASE_AUTH_UID",
  );
const account = JSON.parse(await readFile(args["service-account"], "utf8"));
const accessToken = cachedToken(() => serviceAccountToken(account));
const store = makeFirestore({ projectId: account.project_id, accessToken });
if ((await store.list("profiles", "role", "admin")).length)
  throw new Error(
    "Администратор уже существует. Автоматическая повторная инициализация запрещена.",
  );
const r = await fetch(
  `https://identitytoolkit.googleapis.com/v1/projects/${account.project_id}/accounts:lookup`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ localId: [args.uid] }),
  },
);
if (!r.ok)
  throw new Error(
    "Не удалось проверить пользователя в Firebase Authentication. Проверьте IAM-права сервисного аккаунта.",
  );
const user = (await r.json()).users?.[0];
if (!user?.email || user.disabled)
  throw new Error(
    "Сначала создайте активного пользователя с email в Firebase Authentication.",
  );
await store.atomic(async (tx) => {
  if (await tx.get(`profiles/${args.uid}`))
    throw new Error("Профиль с таким UID уже существует.");
  tx.set(`profiles/${args.uid}`, {
    id: args.uid,
    name: user.displayName || args.name || "Преподаватель ИЭК",
    email: user.email,
    role: "admin",
    groupId: "",
    active: true,
    usedBytes: 0,
    reservedBytes: 0,
    createdAt: new Date().toISOString(),
  });
});
console.log("Профиль первого администратора создан. Секреты не выводились.");
