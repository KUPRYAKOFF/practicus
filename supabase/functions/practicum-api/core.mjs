export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const MiB = 1024 * 1024;
export const LIMITS = {
  file: 25 * MiB,
  chunk: 4 * MiB,
  student: 125 * MiB,
  teacher: 250 * MiB,
};
export const MIME = {
  html: "text/html",
  htm: "text/html",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pdf: "application/pdf",
  zip: "application/zip",
  txt: "text/plain",
  csv: "text/csv",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
const must = (ok, status, message) => {
  if (!ok) throw new HttpError(status, message);
};
const id = (value) => {
  must(
    typeof value === "string" && /^[a-zA-Z0-9_-]{1,150}$/.test(value),
    400,
    "Некорректный идентификатор.",
  );
  return value;
};
const text = (value, min, max) => {
  must(
    typeof value === "string" &&
      value.trim().length >= min &&
      value.length <= max,
    400,
    "Проверьте заполнение и длину полей.",
  );
  return value.trim();
};
const staff = (p) => ["admin", "teacher"].includes(p.role);
const owns = (p, t) =>
  p.role === "admin" || (p.role === "teacher" && t.ownerId === p.id);
const visible = (p, t) =>
  owns(p, t) ||
  (p.role === "student" && p.groupId === t.groupId && t.state === "published");
const canSubmit = (p, t, now) =>
  p.role === "student" &&
  visible(p, t) &&
  (!t.dueAt || Date.parse(t.dueAt) >= now());
const subId = (taskId, uid) => `${taskId}__${uid}`;
const lockId = (uid, taskId, kind) => `${uid}__${taskId}__${kind}`;
const publicUpload = (u) => ({
  id: u.id,
  name: u.name,
  size: u.size,
  mime: u.mime,
  state: u.state,
  fingerprint: u.fingerprint,
});
const publicProfile = ({ reservedBytes = 0, usedBytes = 0, ...p }) => ({
  ...p,
  reservedBytes,
  usedBytes,
});
const stamp = (now) => new Date(now()).toISOString();

async function jsonBody(req) {
  const bytes = await readLimited(req, 16 * 1024);
  try {
    const x = JSON.parse(new TextDecoder().decode(bytes));
    must(
      x && typeof x === "object" && !Array.isArray(x),
      400,
      "Ожидается объект JSON.",
    );
    return x;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Некорректный JSON.");
  }
}
export async function readLimited(req, limit) {
  must(
    Number(req.headers.get("content-length") || 0) <= limit,
    413,
    "Превышен размер запроса.",
  );
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, "Превышен размер запроса.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

// All data access goes through this server. Firestore rules deny browser access.
// Dependency injection lets tests exercise the same authorization and state transitions.
export function createHandler({
  store,
  auth,
  drive,
  origins,
  now = Date.now,
  uuid = () => crypto.randomUUID(),
}) {
  const get = async (path) => {
    const x = await store.get(path);
    must(x, 404, "Запись не найдена.");
    return x;
  };
  async function route(req, path, p) {
    const method = req.method;
    if (path === "/me" && method === "GET") return publicProfile(p);
    if (path === "/dashboard" && method === "GET") {
      const [groups, tasks, submissions] = await Promise.all([
        p.role === "student"
          ? Promise.all([get(`groups/${p.groupId}`)])
          : store.list("groups"),
        p.role === "student"
          ? store.list("tasks", "groupId", p.groupId)
          : p.role === "teacher"
            ? store.list("tasks", "ownerId", p.id)
            : store.list("tasks"),
        p.role === "student"
          ? store.list("submissions", "uid", p.id)
          : Promise.resolve([]),
      ]);
      return {
        me: publicProfile(p),
        groups,
        tasks: tasks
          .filter((t) => visible(p, t))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        submissions,
      };
    }
    if (path === "/groups" && method === "POST") {
      must(p.role === "admin", 403, "Группы создаёт администратор.");
      const b = await jsonBody(req);
      const group = {
        id: uuid(),
        name: text(b.name, 1, 50),
        studentCount: 0,
        createdAt: stamp(now),
      };
      await store.put(`groups/${group.id}`, group);
      return group;
    }
    if (path === "/users" && method === "GET") {
      must(p.role === "admin", 403, "Нет доступа к списку пользователей.");
      return { users: (await store.list("profiles")).map(publicProfile) };
    }
    if (path === "/users" && method === "POST") {
      must(p.role === "admin", 403, "Пользователей создаёт администратор.");
      const b = await jsonBody(req);
      const name = text(b.name, 2, 120);
      const email = text(b.email, 3, 254).toLowerCase();
      must(
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        400,
        "Проверьте адрес электронной почты.",
      );
      must(
        ["teacher", "student"].includes(b.role),
        400,
        "Допустимы роли преподавателя и студента.",
      );
      const password = text(b.password, 10, 128);
      const groupId = b.role === "student" ? id(b.groupId) : "";
      if (groupId) await get(`groups/${groupId}`);
      const uid = await auth.createUser({ name, email, password });
      const profile = {
        id: uid,
        name,
        email,
        role: b.role,
        groupId,
        active: true,
        usedBytes: 0,
        reservedBytes: 0,
        createdAt: stamp(now),
      };
      try {
        await store.atomic(async (tx) => {
          await tx.get(`profiles/${uid}`);
          tx.set(`profiles/${uid}`, profile);
          if (groupId) {
            const g = await tx.get(`groups/${groupId}`);
            must(g, 404, "Группа удалена.");
            tx.set(`groups/${groupId}`, {
              ...g,
              studentCount: (g.studentCount || 0) + 1,
            });
          }
        });
      } catch (e) {
        await auth.deleteUser(uid).catch(() => {});
        throw e;
      }
      return publicProfile(profile);
    }
    const userMatch = path.match(/^\/users\/([\w-]+)$/);
    if (userMatch && method === "PATCH") {
      must(
        p.role === "admin" && p.id !== userMatch[1],
        403,
        "Нет доступа к этому действию.",
      );
      const b = await jsonBody(req);
      must(typeof b.active === "boolean", 400, "Укажите состояние аккаунта.");
      const target = await get(`profiles/${userMatch[1]}`);
      must(
        target.role !== "admin",
        403,
        "Изменение администратора здесь недоступно.",
      );
      await store.atomic(async (tx) => {
        const current = await tx.get(`profiles/${target.id}`);
        tx.set(`profiles/${target.id}`, { ...current, active: b.active });
      });
      return { ok: true };
    }
    if (path === "/tasks" && method === "POST") {
      must(staff(p), 403, "Задания создаёт преподаватель.");
      const b = await jsonBody(req);
      const groupId = id(b.groupId);
      await get(`groups/${groupId}`);
      let dueAt = null;
      if (b.dueAt) {
        must(
          typeof b.dueAt === "string" && Number.isFinite(Date.parse(b.dueAt)),
          400,
          "Проверьте срок сдачи.",
        );
        dueAt = new Date(b.dueAt).toISOString();
      }
      const t = {
        id: uuid(),
        title: text(b.title, 2, 160),
        description: text(b.description || "", 0, 6000),
        groupId,
        ownerId: p.id,
        dueAt,
        state: "draft",
        materialId: null,
        submittedCount: 0,
        reviewedCount: 0,
        createdAt: stamp(now),
      };
      await store.put(`tasks/${t.id}`, t);
      return t;
    }
    const taskMatch = path.match(/^\/tasks\/([\w-]+)$/);
    if (taskMatch && method === "PATCH") {
      const b = await jsonBody(req);
      must(
        ["published", "archived"].includes(b.state),
        400,
        "Некорректное состояние задания.",
      );
      await store.atomic(async (tx) => {
        const t = await tx.get(`tasks/${taskMatch[1]}`);
        must(t && owns(p, t), 403, "Нет доступа к заданию.");
        must(
          b.state !== "published" || t.materialId,
          400,
          "Сначала загрузите файл задания.",
        );
        tx.set(`tasks/${t.id}`, { ...t, state: b.state });
      });
      return { ok: true };
    }
    const submissionsMatch = path.match(/^\/tasks\/([\w-]+)\/submissions$/);
    if (submissionsMatch && method === "GET") {
      const t = await get(`tasks/${submissionsMatch[1]}`);
      must(owns(p, t), 403, "Нет доступа к работам группы.");
      const [submissions, students] = await Promise.all([
        store.list("submissions", "taskId", t.id),
        store.list("profiles", "groupId", t.groupId),
      ]);
      return {
        submissions,
        students: students
          .filter((x) => x.role === "student")
          .map((x) => ({ id: x.id, name: x.name, active: x.active })),
      };
    }
    const reviewMatch = path.match(/^\/submissions\/([\w-]+)\/review$/);
    if (reviewMatch && method === "POST") {
      const b = await jsonBody(req);
      const status = b.status;
      must(
        ["graded", "returned"].includes(status),
        400,
        "Проверьте результат проверки.",
      );
      must(
        status !== "graded" ||
          (Number.isInteger(b.grade) && b.grade >= 2 && b.grade <= 5),
        400,
        "Оценка должна быть от 2 до 5.",
      );
      const feedback = text(
        b.feedback || "",
        status === "returned" ? 1 : 0,
        3000,
      );
      await store.atomic(async (tx) => {
        const s = await tx.get(`submissions/${reviewMatch[1]}`);
        must(s, 404, "Работа не найдена.");
        const t = await tx.get(`tasks/${s.taskId}`);
        must(t && owns(p, t), 403, "Нет доступа к проверке.");
        // An open review must not silently grade a newer resubmission.
        must(
          b.uploadId === s.uploadId,
          409,
          "Студент отправил новую версию. Откройте работу заново.",
        );
        const delta =
          Number(status === "graded") - Number(s.status === "graded");
        tx.set(`tasks/${t.id}`, {
          ...t,
          reviewedCount: Math.max(0, (t.reviewedCount || 0) + delta),
        });
        tx.set(`submissions/${s.id}`, {
          ...s,
          status,
          grade: status === "graded" ? b.grade : null,
          feedback,
          reviewedAt: stamp(now),
        });
      });
      return { ok: true };
    }
    if (path === "/uploads" && method === "POST") {
      must(
        drive.configured !== false,
        503,
        "Google Drive ещё не подключён администратором.",
      );
      const b = await jsonBody(req);
      const taskId = id(b.taskId);
      const t = await get(`tasks/${taskId}`);
      must(
        ["material", "submission"].includes(b.kind),
        400,
        "Некорректный вид файла.",
      );
      must(
        b.kind === "material"
          ? owns(p, t) && t.state !== "archived"
          : canSubmit(p, t, now),
        403,
        "Загрузка недоступна: проверьте назначение и срок сдачи.",
      );
      const name = text(b.name, 1, 180);
      must(!/[\x00-\x1f/\\]/.test(name), 400, "Некорректное имя файла.");
      const fingerprint = text(b.fingerprint, 64, 64);
      must(
        /^[a-f0-9]{64}$/.test(fingerprint),
        400,
        "Некорректная контрольная сумма файла.",
      );
      const ext = name.split(".").pop().toLowerCase();
      const mime = MIME[ext];
      must(
        mime &&
          (b.kind !== "material" || ["html", "htm", "docx"].includes(ext)),
        400,
        "Этот формат файла не поддерживается.",
      );
      must(
        Number.isSafeInteger(b.size) && b.size > 0 && b.size <= LIMITS.file,
        400,
        "Размер файла должен быть от 1 байта до 25 МБ.",
      );
      const uploadId = uuid();
      const lockPath = `locks/${lockId(p.id, taskId, b.kind)}`;
      let result;
      await store.atomic(async (tx) => {
        const profile = await tx.get(`profiles/${p.id}`);
        must(profile?.active, 403, "Учётная запись отключена.");
        const lock = await tx.get(lockPath);
        if (lock) {
          const previous = await tx.get(`uploads/${lock.uploadId}`);
          if (
            previous &&
            previous.state === "pending" &&
            Date.parse(previous.expiresAt) > now()
          ) {
            must(
              previous.name === name &&
                previous.size === b.size &&
                previous.fingerprint === fingerprint,
              409,
              "Для этого задания уже начата другая загрузка. Продолжите её или отмените.",
            );
            result = publicUpload(previous);
            return;
          }
          if (previous && previous.state === "pending") {
            profile.reservedBytes = Math.max(
              0,
              (profile.reservedBytes || 0) - previous.size,
            );
            tx.set(`uploads/${previous.id}`, { ...previous, state: "expired" });
          }
        }
        const quota = p.role === "student" ? LIMITS.student : LIMITS.teacher;
        must(
          (profile.usedBytes || 0) + (profile.reservedBytes || 0) + b.size <=
            quota,
          413,
          "Личный лимит хранилища исчерпан. Обратитесь к преподавателю.",
        );
        const upload = {
          id: uploadId,
          uid: p.id,
          taskId,
          kind: b.kind,
          name,
          mime,
          size: b.size,
          fingerprint,
          state: "pending",
          sessionUrl: null,
          fileId: null,
          createdAt: stamp(now),
          expiresAt: new Date(now() + 8 * 86400000).toISOString(),
        };
        await tx.get(`uploads/${uploadId}`);
        tx.set(`uploads/${uploadId}`, upload);
        tx.set(lockPath, { uploadId });
        tx.set(`profiles/${p.id}`, {
          ...profile,
          reservedBytes: (profile.reservedBytes || 0) + b.size,
        });
        result = publicUpload(upload);
      });
      return result;
    }
    const uploadMatch = path.match(
      /^\/uploads\/([\w-]+)(?:\/(status|chunk|complete|cancel))?$/,
    );
    if (uploadMatch) {
      let u = await get(`uploads/${uploadMatch[1]}`);
      must(u.uid === p.id, 403, "Нет доступа к загрузке.");
      const action = uploadMatch[2];
      if (method === "GET" && !action) return publicUpload(u);
      if (action === "cancel" && method === "POST") {
        if (u.state === "canceled") return { ok: true };
        must(
          ["pending", "canceling"].includes(u.state),
          409,
          "Эту загрузку уже нельзя отменить.",
        );
        must(
          !u.creatingAt || now() - Date.parse(u.creatingAt) > 60000,
          409,
          "Подождите окончания подготовки загрузки.",
        );
        // Stop API access first, while retaining the reservation until cleanup succeeds.
        await store.atomic(async (tx) => {
          const v = await tx.get(`uploads/${u.id}`);
          must(
            ["pending", "canceling", "canceled"].includes(v.state),
            409,
            "Загрузка уже завершена.",
          );
          if (v.state !== "canceled")
            tx.set(`uploads/${u.id}`, { ...v, state: "canceling" });
        });
        if (u.sessionUrl) await drive.cancel(u.sessionUrl);
        if (u.fileId) await drive.trash(u.fileId);
        await store.atomic(async (tx) => {
          const v = await tx.get(`uploads/${u.id}`);
          const profile = await tx.get(`profiles/${p.id}`);
          if (v.state === "canceled") return;
          must(v.state === "canceling", 409, "Состояние загрузки изменилось.");
          tx.set(`profiles/${p.id}`, {
            ...profile,
            reservedBytes: Math.max(0, (profile.reservedBytes || 0) - v.size),
          });
          tx.set(`uploads/${u.id}`, {
            ...v,
            state: "canceled",
            sessionUrl: null,
          });
        });
        return { ok: true };
      }
      if (u.state === "complete") return { ...publicUpload(u), offset: u.size };
      must(
        u.state === "pending" && Date.parse(u.expiresAt) > now(),
        410,
        "Загрузка отменена или срок её действия истёк.",
      );
      const t = await get(`tasks/${u.taskId}`);
      must(
        u.kind === "material"
          ? owns(p, t) && t.state !== "archived"
          : canSubmit(p, t, now),
        403,
        "Загрузка этого задания больше недоступна.",
      );
      // Session creation is claimed with a lease. No two requests may create orphan files.
      if (!u.sessionUrl && ["status", "chunk"].includes(action)) {
        await store.atomic(async (tx) => {
          const v = await tx.get(`uploads/${u.id}`);
          must(
            !v.creatingAt || now() - Date.parse(v.creatingAt) > 60000,
            409,
            "Подготовка загрузки. Повторите через несколько секунд.",
          );
          must(
            v.state === "pending" && !v.sessionUrl,
            409,
            "Состояние загрузки изменилось. Повторите запрос.",
          );
          tx.set(`uploads/${u.id}`, { ...v, creatingAt: stamp(now) });
        });
        try {
          const session = await drive.start(u);
          await store.atomic(async (tx) => {
            const v = await tx.get(`uploads/${u.id}`);
            must(v.state === "pending", 409, "Загрузка отменена.");
            tx.set(`uploads/${u.id}`, { ...v, ...session, creatingAt: null });
          });
        } catch (e) {
          await store.atomic(async (tx) => {
            const v = await tx.get(`uploads/${u.id}`);
            if (v?.state === "pending")
              tx.set(`uploads/${u.id}`, { ...v, creatingAt: null });
          });
          throw e;
        }
        u = await get(`uploads/${u.id}`);
      }
      if (action === "status" && method === "GET")
        return { ...publicUpload(u), ...(await drive.status(u)) };
      if (action === "chunk" && method === "PUT") {
        const offset = Number(new URL(req.url).searchParams.get("offset"));
        must(
          Number.isSafeInteger(offset) &&
            offset >= 0 &&
            offset < u.size &&
            offset % (256 * 1024) === 0,
          400,
          "Некорректная позиция загрузки.",
        );
        const bytes = await readLimited(req, LIMITS.chunk);
        must(
          bytes.length > 0 &&
            offset + bytes.length <= u.size &&
            (offset + bytes.length === u.size ||
              bytes.length % (256 * 1024) === 0),
          400,
          "Некорректный размер части файла.",
        );
        return { ...publicUpload(u), ...(await drive.chunk(u, offset, bytes)) };
      }
      if (action === "complete" && method === "POST") {
        must(u.fileId, 409, "Файл ещё не загружен.");
        const metadata = await drive.metadata(u.fileId);
        must(
          !metadata.trashed &&
            Number(metadata.size) === u.size &&
            metadata.appProperties?.uploadId === u.id &&
            metadata.parents?.includes(drive.rootFolderId),
          409,
          "Файл не прошёл проверку загрузки.",
        );
        await store.atomic(async (tx) => {
          const v = await tx.get(`uploads/${u.id}`);
          if (v.state === "complete") return;
          must(v.state === "pending", 409, "Состояние загрузки изменилось.");
          const profile = await tx.get(`profiles/${p.id}`);
          must(profile?.active, 403, "Учётная запись отключена.");
          const current = await tx.get(`tasks/${u.taskId}`);
          must(
            current &&
              (u.kind === "material"
                ? owns(p, current) && current.state !== "archived"
                : canSubmit(p, current, now)),
            403,
            "Задание больше не принимает файлы.",
          );
          tx.set(`profiles/${p.id}`, {
            ...profile,
            reservedBytes: Math.max(0, (profile.reservedBytes || 0) - u.size),
            usedBytes: (profile.usedBytes || 0) + u.size,
          });
          tx.set(`uploads/${u.id}`, {
            ...v,
            state: "complete",
            sessionUrl: null,
          });
          if (u.kind === "material")
            tx.set(`tasks/${current.id}`, { ...current, materialId: u.id });
          else {
            const sid = subId(u.taskId, p.id);
            const previous = await tx.get(`submissions/${sid}`);
            tx.set(`submissions/${sid}`, {
              id: sid,
              taskId: u.taskId,
              uid: p.id,
              studentName: p.name,
              groupId: p.groupId,
              uploadId: u.id,
              status: "submitted",
              grade: null,
              feedback: "",
              submittedAt: stamp(now),
              reviewedAt: null,
            });
            tx.set(`tasks/${current.id}`, {
              ...current,
              submittedCount: (current.submittedCount || 0) + Number(!previous),
              reviewedCount: Math.max(
                0,
                (current.reviewedCount || 0) -
                  Number(previous?.status === "graded"),
              ),
            });
          }
        });
        return {
          id: u.id,
          state: "complete",
          name: u.name,
          size: u.size,
          offset: u.size,
        };
      }
    }
    const fileMatch = path.match(/^\/files\/([\w-]+)$/);
    if (fileMatch && method === "GET") {
      const u = await get(`uploads/${fileMatch[1]}`);
      const t = await get(`tasks/${u.taskId}`);
      must(
        u.state === "complete" &&
          (owns(p, t) ||
            (u.kind === "material" && visible(p, t)) ||
            (u.kind === "submission" && u.uid === p.id)),
        403,
        "Нет доступа к файлу.",
      );
      const upstream = await drive.download(u.fileId);
      return new Response(upstream.body, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(u.name)}`,
          "X-File-Name": encodeURIComponent(u.name),
          "X-File-Mime": u.mime,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    throw new HttpError(404, "Метод API не найден.");
  }
  return async function handler(req) {
    const origin = req.headers.get("origin");
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Expose-Headers":
        "X-File-Name, X-File-Mime, Content-Disposition",
    };
    if (origin && origins.includes(origin))
      headers["Access-Control-Allow-Origin"] = origin;
    try {
      must(
        !origin || origins.includes(origin),
        403,
        "Этот адрес сайта не разрешён.",
      );
      if (req.method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      const pathname = new URL(req.url).pathname;
      const path =
        pathname.replace(/^.*\/practicum-api(?=\/|$)/, "").replace(/\/$/, "") ||
        "/";
      if (path === "/health" && req.method === "GET")
        return Response.json(
          {
            ok: true,
            version: "0.1.0",
            driveConfigured: drive.configured !== false,
          },
          { headers },
        );
      const token = req.headers
        .get("authorization")
        ?.match(/^Bearer ([^ ]+)$/)?.[1];
      must(token, 401, "Войдите в учётную запись.");
      const uid = await auth.verify(token);
      const p = await get(`profiles/${id(uid)}`);
      must(
        p.active === true && ["student", "teacher", "admin"].includes(p.role),
        403,
        "Учётная запись не активирована администратором.",
      );
      const result = await route(req, path, p);
      if (result instanceof Response) {
        const h = new Headers(result.headers);
        for (const [k, v] of Object.entries(headers))
          if (k !== "Content-Type") h.set(k, v);
        return new Response(result.body, { status: result.status, headers: h });
      }
      return Response.json(result, { headers });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error("API failure", error?.name || "Error");
      return Response.json(
        {
          error:
            status === 500
              ? "Сервис временно недоступен. Повторите запрос."
              : error.message,
        },
        { status, headers },
      );
    }
  };
}
