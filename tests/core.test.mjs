import test from "node:test";
import assert from "node:assert/strict";
import {
  createHandler,
  HttpError,
  LIMITS,
  readLimited,
} from "../supabase/functions/practicum-api/core.mjs";
import {
  encodeValue,
  decodeValue,
  makeFirebaseAuth,
  makeFirestore,
  makeDrive,
} from "../supabase/functions/practicum-api/google.mjs";

function fixture() {
  const clock = { value: Date.parse("2026-12-05T04:00:00Z") };
  const data = new Map();
  const now = () => clock.value;
  for (const [uid, role, groupId] of [
    ["admin", "admin", ""],
    ["teacher", "teacher", ""],
    ["other-teacher", "teacher", ""],
    ["student", "student", "g1"],
    ["student2", "student", "g1"],
    ["outsider", "student", "g2"],
  ])
    data.set(`profiles/${uid}`, {
      id: uid,
      role,
      groupId,
      name: uid,
      email: `${uid}@example.test`,
      active: true,
      usedBytes: 0,
      reservedBytes: 0,
    });
  data.set("groups/g1", { id: "g1", name: "2ТиТО-25", studentCount: 2 });
  data.set("groups/g2", { id: "g2", name: "1ЭС-26", studentCount: 1 });
  data.set("tasks/task1", {
    id: "task1",
    title: "Практика",
    description: "",
    groupId: "g1",
    ownerId: "teacher",
    dueAt: "2026-12-20T00:00:00Z",
    state: "published",
    materialId: "material",
    submittedCount: 0,
    reviewedCount: 0,
    createdAt: "2026-12-01T00:00:00Z",
  });
  let queue = Promise.resolve();
  const store = {
    async get(path) {
      return structuredClone(data.get(path) || null);
    },
    async list(collection, field, value) {
      return [...data.entries()]
        .filter(
          ([path, x]) =>
            path.startsWith(`${collection}/`) && (!field || x[field] === value),
        )
        .map(([, x]) => structuredClone(x));
    },
    async put(path, value) {
      data.set(path, structuredClone(value));
    },
    async atomic(callback) {
      let release;
      const previous = queue;
      queue = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      const copy = new Map(structuredClone([...data]));
      try {
        const result = await callback({
          get: async (path) => structuredClone(copy.get(path) || null),
          set: (path, value) => copy.set(path, structuredClone(value)),
        });
        data.clear();
        for (const [k, v] of copy) data.set(k, v);
        return result;
      } finally {
        release();
      }
    },
  };
  const auth = {
    verify: async (token) => {
      if (!data.has(`profiles/${token}`))
        throw new HttpError(401, "Недействительная сессия.");
      return token;
    },
    createUser: async () => "new-student",
    deleteUser: async () => {},
  };
  const files = new Map();
  const drive = {
    rootFolderId: "root",
    async start(u) {
      files.set(u.id, { size: u.size, offset: 0 });
      return {
        sessionUrl: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${u.id}`,
        fileId: u.id,
      };
    },
    async status(u) {
      const f = files.get(u.id);
      return { offset: f.offset, uploaded: f.offset === f.size };
    },
    async chunk(u, offset, bytes) {
      const f = files.get(u.id);
      assert.equal(offset, f.offset);
      f.offset += bytes.length;
      return { offset: f.offset, uploaded: f.offset === f.size };
    },
    async metadata(fileId) {
      const f = files.get(fileId);
      return {
        size: f.offset,
        parents: ["root"],
        appProperties: { uploadId: fileId },
        trashed: false,
      };
    },
    async download() {
      return new Response("file data");
    },
    async cancel() {},
    async trash() {},
  };
  const handler = createHandler({
    store,
    auth,
    drive,
    origins: ["https://example.test"],
    now,
  });
  async function call(user, path, method = "GET", body) {
    const binary = body instanceof Uint8Array;
    return handler(
      new Request(
        `https://api.example.test/functions/v1/practicum-api${path}`,
        {
          method,
          headers: {
            ...(user ? { Authorization: `Bearer ${user}` } : {}),
            Origin: "https://example.test",
            "Content-Type": binary
              ? "application/octet-stream"
              : "application/json",
          },
          ...(body === undefined
            ? {}
            : { body: binary ? body : JSON.stringify(body) }),
        },
      ),
    );
  }
  const init = async (user = "student", fields = {}) => {
    const r = await call(user, "/uploads", "POST", {
      taskId: "task1",
      kind: "submission",
      name: "result.docx",
      size: 4,
      fingerprint: "a".repeat(64),
      ...fields,
    });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  async function submit(user = "student", fields = {}) {
    const upload = await init(user, fields);
    assert.equal(
      (await call(user, `/uploads/${upload.id}/status`)).status,
      200,
    );
    assert.equal(
      (
        await call(
          user,
          `/uploads/${upload.id}/chunk?offset=0`,
          "PUT",
          new Uint8Array(fields.size || 4),
        )
      ).status,
      200,
    );
    const r = await call(user, `/uploads/${upload.id}/complete`, "POST", {});
    assert.equal(r.status, 200, await r.clone().text());
    return upload;
  }
  return {
    data,
    store,
    drive,
    auth,
    call,
    init,
    submit,
    files,
    clock,
    handler,
  };
}

test("authentication, unknown and inactive profiles fail closed", async () => {
  const f = fixture();
  assert.equal((await f.call(null, "/dashboard")).status, 401);
  assert.equal((await f.call("nobody", "/dashboard")).status, 401);
  f.data.get("profiles/student").active = false;
  assert.equal((await f.call("student", "/dashboard")).status, 403);
});
test("CORS is restricted, health and preflight work without Firebase login", async () => {
  const f = fixture();
  const r = await f.handler(
    new Request("https://api.test/practicum-api/health", {
      headers: { Origin: "https://evil.test" },
    }),
  );
  assert.equal(r.status, 403);
  assert.equal(r.headers.has("access-control-allow-origin"), false);
  assert.equal((await f.call(null, "/health")).status, 200);
  assert.equal((await f.call(null, "/me", "OPTIONS")).status, 204);
});
test("student dashboard hides other groups, drafts and archived tasks", async () => {
  const f = fixture();
  const t = f.data.get("tasks/task1");
  for (const [id, fields] of [
    ["hidden", { state: "draft" }],
    ["archived", { state: "archived" }],
    ["other", { groupId: "g2" }],
  ])
    f.data.set(`tasks/${id}`, { ...t, id, ...fields });
  const db = await (await f.call("student", "/dashboard")).json();
  assert.deepEqual(
    db.tasks.map((x) => x.id),
    ["task1"],
  );
  assert.equal(db.groups.length, 1);
});
test("student cannot read user roster, list submissions, create users or assign a role", async () => {
  const f = fixture();
  for (const [path, method, body] of [
    ["/users", "GET"],
    ["/users", "POST", { role: "admin" }],
    ["/tasks/task1/submissions", "GET"],
    ["/groups", "POST", { name: "x" }],
    ["/tasks", "POST", {}],
  ])
    assert.equal((await f.call("student", path, method, body)).status, 403);
});
test("only admin provisions users; admin role cannot be provisioned by API", async () => {
  const f = fixture();
  const b = {
    name: "Новый студент",
    email: "new@example.test",
    password: "secure-password",
    role: "student",
    groupId: "g1",
  };
  assert.equal((await f.call("teacher", "/users", "POST", b)).status, 403);
  assert.equal(
    (await f.call("admin", "/users", "POST", { ...b, role: "admin" })).status,
    400,
  );
  assert.equal((await f.call("admin", "/users", "POST", b)).status, 200);
  assert.equal(f.data.get("profiles/new-student").role, "student");
  assert.equal(f.data.get("groups/g1").studentCount, 3);
  assert.equal("password" in f.data.get("profiles/new-student"), false);
});
test("admin cannot disable own account or another admin; disabling students takes effect", async () => {
  const f = fixture();
  assert.equal(
    (await f.call("admin", "/users/admin", "PATCH", { active: false })).status,
    403,
  );
  assert.equal(
    (await f.call("admin", "/users/student", "PATCH", { active: false }))
      .status,
    200,
  );
  assert.equal((await f.call("student", "/me")).status, 403);
});
test("upload refuses arbitrary types, path traversal, zero bytes, bad hashes and oversize", async () => {
  const f = fixture();
  const base = {
    taskId: "task1",
    kind: "submission",
    name: "work.docx",
    size: 4,
    fingerprint: "a".repeat(64),
  };
  for (const fields of [
    { name: "run.exe" },
    { name: "../work.docx" },
    { name: "bad\n.docx" },
    { size: 0 },
    { size: LIMITS.file + 1 },
    { fingerprint: "invalid" },
    { taskId: "../x" },
  ])
    assert.equal(
      (await f.call("student", "/uploads", "POST", { ...base, ...fields }))
        .status,
      400,
    );
  assert.equal(
    (await f.call("outsider", "/uploads", "POST", base)).status,
    403,
  );
});
test("same pending upload is idempotent and fingerprint prevents accidental file mixing", async () => {
  const f = fixture();
  const [a, b] = await Promise.all([f.init(), f.init()]);
  assert.equal(a.id, b.id);
  assert.equal(f.data.get("profiles/student").reservedBytes, 4);
  const r = await f.call("student", "/uploads", "POST", {
    taskId: "task1",
    kind: "submission",
    name: "result.docx",
    size: 4,
    fingerprint: "b".repeat(64),
  });
  assert.equal(r.status, 409);
});
test("reservations enforce personal quota before any Drive upload is created", async () => {
  const f = fixture();
  f.data.get("profiles/student").usedBytes = LIMITS.student - 2;
  const r = await f.call("student", "/uploads", "POST", {
    taskId: "task1",
    kind: "submission",
    name: "work.docx",
    size: 4,
    fingerprint: "a".repeat(64),
  });
  assert.equal(r.status, 413);
  assert.equal(f.files.size, 0);
});
test("unconfigured Drive leaves authentication working and reserves no space", async () => {
  const f = fixture();
  f.drive.configured = false;
  assert.equal((await f.call("student", "/me")).status, 200);
  const health = await (await f.call(null, "/health")).json();
  assert.equal(health.driveConfigured, false);
  const response = await f.call("student", "/uploads", "POST", {
    taskId: "task1",
    kind: "submission",
    name: "result.docx",
    size: 4,
    fingerprint: "a".repeat(64),
  });
  assert.equal(response.status, 503);
  assert.equal(f.data.get("profiles/student").reservedBytes, 0);
  assert.equal(f.files.size, 0);
});
test("foreign upload session is inaccessible and never leaks Google session URL", async () => {
  const f = fixture();
  const u = await f.init();
  const response = await f.call("student", `/uploads/${u.id}/status`);
  assert.equal(
    (await f.call("student2", `/uploads/${u.id}/status`)).status,
    403,
  );
  const body = await response.json();
  assert.equal("sessionUrl" in body, false);
});
test("incomplete file cannot be finalized; successful finalize is idempotent", async () => {
  const f = fixture();
  const u = await f.init();
  await f.call("student", `/uploads/${u.id}/status`);
  assert.equal(
    (await f.call("student", `/uploads/${u.id}/complete`, "POST", {})).status,
    409,
  );
  await f.call(
    "student",
    `/uploads/${u.id}/chunk?offset=0`,
    "PUT",
    new Uint8Array(4),
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await f.call("student", `/uploads/${u.id}/complete`, "POST", {})).status,
      200,
    );
  assert.equal(f.data.get("tasks/task1").submittedCount, 1);
  assert.equal(f.data.get("profiles/student").usedBytes, 4);
  assert.equal(f.data.get("profiles/student").reservedBytes, 0);
});
test("finalize checks Drive root, upload binding, size and trashed state", async () => {
  for (const bad of [
    { parents: ["other"] },
    { appProperties: { uploadId: "other" } },
    { size: 1 },
    { trashed: true },
  ]) {
    const f = fixture();
    const u = await f.init();
    await f.call("student", `/uploads/${u.id}/status`);
    const original = f.drive.metadata;
    f.drive.metadata = async (id) => ({
      ...(await original(id)),
      size: 4,
      ...bad,
    });
    assert.equal(
      (await f.call("student", `/uploads/${u.id}/complete`, "POST", {})).status,
      409,
    );
    assert.equal(f.data.has("submissions/task1__student"), false);
  }
});
test("deadline and task withdrawal are checked again at finalize", async () => {
  const f = fixture();
  const u = await f.init();
  await f.call("student", `/uploads/${u.id}/status`);
  await f.call(
    "student",
    `/uploads/${u.id}/chunk?offset=0`,
    "PUT",
    new Uint8Array(4),
  );
  f.data.get("tasks/task1").dueAt = new Date(
    f.clock.value - 1000,
  ).toISOString();
  assert.equal(
    (await f.call("student", `/uploads/${u.id}/complete`, "POST", {})).status,
    403,
  );
  f.data.get("tasks/task1").dueAt = null;
  f.data.get("tasks/task1").state = "archived";
  assert.equal(
    (await f.call("student", `/uploads/${u.id}/complete`, "POST", {})).status,
    403,
  );
});
test("full submission, private download, grade, return and resubmission", async () => {
  const f = fixture();
  const u = await f.submit();
  assert.equal((await f.call("student2", `/files/${u.id}`)).status, 403);
  assert.equal((await f.call("other-teacher", `/files/${u.id}`)).status, 403);
  const download = await f.call("teacher", `/files/${u.id}`);
  assert.equal(download.status, 200);
  assert.equal(
    download.headers.get("content-type"),
    "application/octet-stream",
  );
  assert.equal(download.headers.get("cache-control"), "no-store");
  let r = await f.call(
    "teacher",
    "/submissions/task1__student/review",
    "POST",
    { uploadId: u.id, status: "graded", grade: 5, feedback: "Хорошая работа." },
  );
  assert.equal(r.status, 200);
  assert.equal(f.data.get("tasks/task1").reviewedCount, 1);
  const replacement = await f.submit();
  assert.notEqual(replacement.id, u.id);
  assert.equal(f.data.get("tasks/task1").submittedCount, 1);
  assert.equal(f.data.get("tasks/task1").reviewedCount, 0);
  assert.equal(f.data.get("profiles/student").usedBytes, 8);
  r = await f.call("teacher", "/submissions/task1__student/review", "POST", {
    uploadId: u.id,
    status: "graded",
    grade: 3,
  });
  assert.equal(r.status, 409);
  r = await f.call("teacher", "/submissions/task1__student/review", "POST", {
    uploadId: replacement.id,
    status: "returned",
    feedback: "Исправьте таблицу.",
  });
  assert.equal(r.status, 200);
  assert.equal(f.data.get("submissions/task1__student").grade, null);
});
test("unrelated teacher and student cannot grade, grade and return payloads are validated", async () => {
  const f = fixture();
  const u = await f.submit();
  const body = { uploadId: u.id, status: "graded", grade: 5 };
  for (const user of ["other-teacher", "student"])
    assert.equal(
      (await f.call(user, "/submissions/task1__student/review", "POST", body))
        .status,
      403,
    );
  assert.equal(
    (
      await f.call("teacher", "/submissions/task1__student/review", "POST", {
        ...body,
        grade: 6,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.call("teacher", "/submissions/task1__student/review", "POST", {
        uploadId: u.id,
        status: "returned",
        feedback: "",
      })
    ).status,
    400,
  );
});
test("cancel is idempotent and releases only its own reservation", async () => {
  const f = fixture();
  const u = await f.init();
  await f.call("student", `/uploads/${u.id}/status`);
  f.data.get("profiles/student").reservedBytes += 10;
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await f.call("student", `/uploads/${u.id}/cancel`, "POST", {})).status,
      200,
    );
  assert.equal(f.data.get("profiles/student").reservedBytes, 10);
  assert.equal(
    (await f.call("student", `/uploads/${u.id}/complete`, "POST", {})).status,
    410,
  );
});
test("task draft requires material before publication, unrelated teacher cannot publish", async () => {
  const f = fixture();
  const r = await f.call("teacher", "/tasks", "POST", {
    title: "Новое задание",
    groupId: "g1",
  });
  assert.equal(r.status, 200);
  const t = await r.json();
  assert.equal(t.state, "draft");
  assert.equal(
    (await f.call("teacher", `/tasks/${t.id}`, "PATCH", { state: "published" }))
      .status,
    400,
  );
  await f.submit("teacher", {
    taskId: t.id,
    kind: "material",
    name: "practice.html",
  });
  assert.equal(
    (
      await f.call("other-teacher", `/tasks/${t.id}`, "PATCH", {
        state: "published",
      })
    ).status,
    403,
  );
  assert.equal(
    (await f.call("teacher", `/tasks/${t.id}`, "PATCH", { state: "published" }))
      .status,
    200,
  );
});
test("readLimited checks actual stream length, not just Content-Length", async () => {
  await assert.rejects(
    () =>
      readLimited(
        new Request("https://test", { method: "POST", body: "1234567890" }),
        4,
      ),
    (e) => e.status === 413,
  );
});
test("Firestore scalar, map and array encoding round trip", () => {
  const value = {
    text: "Русский текст",
    count: 42,
    ratio: 1.5,
    empty: null,
    yes: true,
    list: ["a", false, { nested: 5 }],
  };
  assert.deepEqual(decodeValue(encodeValue(value)), value);
});
test("Firestore commit verifies read-only decisions and preconditions and retries conflicts", async (t) => {
  let commits = 0;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.endsWith(":commit")) {
      const b = JSON.parse(opts.body);
      requests.push(b);
      return ++commits === 1
        ? Response.json({}, { status: 409 })
        : Response.json({});
    }
    if (url.endsWith("/profiles/student"))
      return Response.json({
        name: "projects/p/databases/(default)/documents/profiles/student",
        fields: { usedBytes: { integerValue: "0" } },
        updateTime: "2026-12-05T00:00:00Z",
      });
    return Response.json({}, { status: 404 });
  });
  const db = makeFirestore({
    projectId: "p",
    accessToken: async () => "token",
  });
  await db.atomic(async (tx) => {
    await tx.get("profiles/student");
    await tx.get("uploads/new");
    tx.set("uploads/new", { state: "pending" });
  });
  assert.equal(commits, 2);
  assert.ok(
    requests[0].writes.some((x) => x.verify?.endsWith("/profiles/student")),
  );
  assert.equal(
    requests[0].writes.find((x) => x.update).currentDocument.exists,
    false,
  );
});
test("Firebase token rejects foreign project before lookup and delegates signature validation to Google", async (t) => {
  const auth = makeFirebaseAuth({
    projectId: "p",
    apiKey: "public",
    accessToken: async () => "token",
  });
  const token = (claims) =>
    `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.invalid`;
  let called = 0;
  t.mock.method(globalThis, "fetch", async () => {
    called++;
    return Response.json({ error: {} }, { status: 400 });
  });
  await assert.rejects(
    () => auth.verify(token({ aud: "other", iss: "other", sub: "student" })),
    (e) => e.status === 401,
  );
  assert.equal(called, 0);
  await assert.rejects(
    () =>
      auth.verify(
        token({
          aud: "p",
          iss: "https://securetoken.google.com/p",
          sub: "student",
        }),
      ),
    (e) => e.status === 401,
  );
  assert.equal(called, 1);
});
test("Drive resumption parses 308 Range without following redirects or leaking session to clients", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "private-token", expires_in: 3600 });
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, "Bearer private-token");
    return new Response(null, {
      status: 308,
      headers: { Range: "bytes=0-262143" },
    });
  });
  const drive = makeDrive({
    clientId: "x",
    clientSecret: "y",
    refreshToken: "z",
    rootFolderId: "root",
  });
  const state = await drive.status({
    sessionUrl:
      "https://www.googleapis.com/upload/drive/v3/files?upload_id=abc",
    size: 1000000,
  });
  assert.equal(state.offset, 262144);
  await assert.rejects(
    () => drive.status({ sessionUrl: "https://evil.test/steal", size: 1 }),
    (e) => e.status === 500,
  );
});
