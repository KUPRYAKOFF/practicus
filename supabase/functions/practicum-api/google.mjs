import { HttpError } from "./core.mjs";

const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const utf8b64 = (value) =>
  b64url(new TextEncoder().encode(JSON.stringify(value)));
export async function serviceAccountToken(account) {
  const seconds = Math.floor(Date.now() / 1000);
  const head = utf8b64({ alg: "RS256", typ: "JWT" });
  const body = utf8b64({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: "https://oauth2.googleapis.com/token",
    iat: seconds,
    exp: seconds + 3600,
  });
  const pem = account.private_key
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return tokenRequest({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: `${head}.${body}.${b64url(new Uint8Array(signature))}`,
  });
}
async function tokenRequest(fields) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok)
    throw new HttpError(
      503,
      "Не удалось авторизовать сервер. Проверьте подключение Google.",
    );
  return r.json();
}
export function cachedToken(factory) {
  let token,
    expires = 0,
    pending;
  return async () => {
    if (token && Date.now() < expires) return token;
    if (!pending)
      pending = factory()
        .then((x) => {
          token = x.access_token;
          expires = Date.now() + (x.expires_in - 120) * 1000;
          return token;
        })
        .finally(() => {
          pending = null;
        });
    return pending;
  };
}
export const encodeValue = (x) => {
  if (x === null) return { nullValue: null };
  if (typeof x === "string") return { stringValue: x };
  if (typeof x === "boolean") return { booleanValue: x };
  if (typeof x === "number")
    return Number.isInteger(x)
      ? { integerValue: String(x) }
      : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(x) } };
};
const encodeFields = (obj) =>
  Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [
      k,
      k.endsWith("At") && typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)
        ? { timestampValue: v }
        : encodeValue(v),
    ]),
  );
export function decodeValue(x) {
  if ("nullValue" in x) return null;
  if ("integerValue" in x) return Number(x.integerValue);
  if ("doubleValue" in x) return x.doubleValue;
  if ("stringValue" in x) return x.stringValue;
  if ("timestampValue" in x) return x.timestampValue;
  if ("booleanValue" in x) return x.booleanValue;
  if ("arrayValue" in x) return (x.arrayValue.values || []).map(decodeValue);
  return Object.fromEntries(
    Object.entries(x.mapValue?.fields || {}).map(([k, v]) => [
      k,
      decodeValue(v),
    ]),
  );
}
const decodeDoc = (doc) =>
  doc
    ? {
        ...decodeValue({ mapValue: { fields: doc.fields || {} } }),
        id: doc.name.split("/").pop(),
      }
    : null;

export function makeFirestore({ projectId, accessToken }) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  async function call(suffix, options = {}) {
    return fetch(`https://firestore.googleapis.com/v1/${root}${suffix}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(20000),
    });
  }
  async function snapshot(path) {
    const r = await call(`/${path}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new HttpError(503, "База данных временно недоступна.");
    return r.json();
  }
  const store = {
    async get(path) {
      return decodeDoc(await snapshot(path));
    },
    async list(collection, field, value) {
      const query = { from: [{ collectionId: collection }], limit: 501 };
      if (field)
        query.where = {
          fieldFilter: {
            field: { fieldPath: field },
            op: "EQUAL",
            value: encodeValue(value),
          },
        };
      const r = await call(":runQuery", {
        method: "POST",
        body: JSON.stringify({ structuredQuery: query }),
      });
      if (!r.ok)
        throw new HttpError(503, "Не удалось получить список из базы данных.");
      const docs = (await r.json())
        .filter((x) => x.document)
        .map((x) => decodeDoc(x.document));
      if (docs.length > 500)
        throw new HttpError(
          422,
          "Превышен лимит первой версии: 500 записей в одном списке. Требуется добавить пагинацию.",
        );
      return docs;
    },
    async put(path, obj) {
      await store.atomic(async (tx) => {
        await tx.get(path);
        tx.set(path, obj);
      });
    },
    async atomic(callback) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const reads = new Map(),
          writes = new Map();
        const tx = {
          async get(path) {
            if (writes.has(path)) return structuredClone(writes.get(path));
            if (!reads.has(path)) reads.set(path, await snapshot(path));
            return decodeDoc(reads.get(path));
          },
          set(path, value) {
            writes.set(path, value);
          },
        };
        const result = await callback(tx);
        if (!writes.size) return result;
        // Include verify operations for read-only dependencies: decisions cannot race edits.
        const operations = [];
        for (const [path, snap] of reads) {
          const precondition = snap
            ? { updateTime: snap.updateTime }
            : { exists: false };
          operations.push(
            writes.has(path)
              ? {
                  update: {
                    name: `${root}/${path}`,
                    fields: encodeFields(writes.get(path)),
                  },
                  currentDocument: precondition,
                }
              : { verify: `${root}/${path}`, currentDocument: precondition },
          );
        }
        for (const [path, obj] of writes)
          if (!reads.has(path))
            operations.push({
              update: { name: `${root}/${path}`, fields: encodeFields(obj) },
              currentDocument: { exists: false },
            });
        const r = await call(":commit", {
          method: "POST",
          body: JSON.stringify({ writes: operations }),
        });
        if (r.ok) return result;
        if ([409, 412].includes(r.status)) continue;
        throw new HttpError(
          503,
          "Не удалось сохранить изменения в базе данных.",
        );
      }
      throw new HttpError(
        409,
        "Данные изменились одновременно. Повторите действие.",
      );
    },
  };
  return store;
}

export function makeFirebaseAuth({ projectId, apiKey, accessToken }) {
  async function admin(method, body) {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts${method}?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await accessToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      },
    );
    const data = await r.json();
    if (!r.ok) {
      if (data.error?.message?.includes("EMAIL_EXISTS"))
        throw new HttpError(409, "Пользователь с такой почтой уже существует.");
      throw new HttpError(503, "Не удалось изменить учётную запись Firebase.");
    }
    return data;
  }
  return {
    async verify(idToken) {
      let claims;
      try {
        const part = idToken
          .split(".")[1]
          .replace(/-/g, "+")
          .replace(/_/g, "/");
        claims = JSON.parse(atob(part));
      } catch {
        throw new HttpError(401, "Недействительная сессия.");
      }
      if (
        claims.aud !== projectId ||
        claims.iss !== `https://securetoken.google.com/${projectId}`
      )
        throw new HttpError(401, "Сессия принадлежит другому приложению.");
      // Google verifies the signature and expiry. Decoded claims alone are never trusted.
      const r = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!r.ok) throw new HttpError(401, "Сессия истекла. Войдите снова.");
      const user = (await r.json()).users?.[0];
      if (!user || user.disabled || user.localId !== claims.sub)
        throw new HttpError(401, "Учётная запись недоступна.");
      return user.localId;
    },
    async createUser({ name, email, password }) {
      const x = await admin("", {
        email,
        password,
        displayName: name,
        emailVerified: false,
      });
      return x.localId;
    },
    async deleteUser(localId) {
      return admin(":delete", { localId });
    },
  };
}

export function makeDrive({
  clientId,
  clientSecret,
  refreshToken,
  rootFolderId,
}) {
  const accessToken = cachedToken(() =>
    tokenRequest({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  );
  async function call(url, options = {}) {
    return fetch(url, {
      ...options,
      headers: {
        ...options.headers,
        Authorization: `Bearer ${await accessToken()}`,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(35000),
    });
  }
  const safeSession = (url) => {
    const u = new URL(url);
    if (
      u.origin !== "https://www.googleapis.com" ||
      !u.pathname.startsWith("/upload/drive/")
    )
      throw new HttpError(500, "Некорректный адрес сессии Google.");
    return url;
  };
  async function uploadReply(r, size) {
    if ([200, 201].includes(r.status)) {
      const data = await r.json();
      return { offset: size, uploaded: true, fileId: data.id };
    }
    if (r.status === 308)
      return {
        offset: r.headers.has("range")
          ? Number(r.headers.get("range").match(/(\d+)$/)?.[1]) + 1
          : 0,
        uploaded: false,
      };
    if ([404, 410].includes(r.status))
      throw new HttpError(
        410,
        "Сессия Google Drive истекла. Отмените загрузку и начните заново.",
      );
    throw new HttpError(
      503,
      "Google Drive временно не принял файл. Повторите загрузку.",
    );
  }
  const drive = {
    rootFolderId,
    async start(u) {
      const ids = await call(
        "https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive&type=files",
      );
      if (!ids.ok)
        throw new HttpError(
          503,
          "Не удалось подготовить файл на Google Drive.",
        );
      const fileId = (await ids.json()).ids[0];
      const r = await call(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": String(u.size),
            "X-Upload-Content-Type": u.mime,
          },
          body: JSON.stringify({
            id: fileId,
            name: `${u.id} — ${u.name}`,
            mimeType: u.mime,
            parents: [rootFolderId],
            appProperties: { uploadId: u.id, taskId: u.taskId, uid: u.uid },
          }),
        },
      );
      if (!r.ok || !r.headers.get("location"))
        throw new HttpError(503, "Google Drive не создал сессию загрузки.");
      return { fileId, sessionUrl: safeSession(r.headers.get("location")) };
    },
    async status(u) {
      return uploadReply(
        await call(safeSession(u.sessionUrl), {
          method: "PUT",
          headers: {
            "Content-Range": `bytes */${u.size}`,
            "Content-Length": "0",
          },
          body: new Uint8Array(),
        }),
        u.size,
      );
    },
    async chunk(u, offset, bytes) {
      return uploadReply(
        await call(safeSession(u.sessionUrl), {
          method: "PUT",
          headers: {
            "Content-Type": u.mime,
            "Content-Range": `bytes ${offset}-${offset + bytes.length - 1}/${u.size}`,
          },
          body: bytes,
        }),
        u.size,
      );
    },
    async metadata(fileId) {
      const r = await call(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,size,parents,appProperties,trashed`,
      );
      if (!r.ok)
        throw new HttpError(
          409,
          "Файл ещё не полностью загружен на Google Drive.",
        );
      return r.json();
    },
    async download(fileId) {
      const r = await call(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      );
      if (!r.ok) throw new HttpError(503, "Файл недоступен на Google Drive.");
      return r;
    },
    async cancel(url) {
      const r = await call(safeSession(url), { method: "DELETE" });
      if (![200, 204, 404, 410, 499].includes(r.status))
        throw new HttpError(
          503,
          "Не удалось отменить сессию Google Drive. Повторите отмену.",
        );
    },
    async trash(fileId) {
      const r = await call(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ trashed: true }),
        },
      );
      if (!r.ok && r.status !== 404)
        throw new HttpError(503, "Не удалось очистить незавершённый файл.");
    },
  };
  return drive;
}
