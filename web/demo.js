const KEY = "practicum-demo-v1";
const sessionKey = "practicum-demo-session";
const today = () => new Date().toISOString();
const date = (n) => new Date(Date.now() + n * 86400000).toISOString();
const material =
  '<!doctype html><html lang="ru"><meta charset="utf-8"><style>body{font:17px/1.7 system-ui;max-width:760px;margin:40px auto;padding:0 24px;color:#18333e}h1{line-height:1.25}h2{margin-top:32px}code{background:#edf4f0;padding:3px 6px}</style><p>ИЭК · Практическая работа</p><h1>Оформление документа в Microsoft Word</h1><p><b>Цель:</b> научиться применять стили, настраивать страницы и создавать оглавление.</p><h2>Порядок выполнения</h2><ol><li>Создайте документ. Установите поля: слева 30 мм, справа 15 мм, сверху и снизу 20 мм.</li><li>Добавьте титульный лист с названием работы, ФИО и группой.</li><li>Создайте три раздела. Примените стили «Заголовок 1» и «Заголовок 2».</li><li>Вставьте таблицу 5 × 4 и настройте её оформление.</li><li>Добавьте автоматическое оглавление и номера страниц.</li></ol><h2>Что необходимо сдать</h2><p>Один файл <code>Фамилия_ПР1.docx</code>. Проверьте оформление перед отправкой.</p><h2>Критерии оценки</h2><p>Настройки страницы — 1 балл; стили и структура — 1 балл; таблица — 1 балл; оглавление и нумерация — 1 балл; аккуратность — 1 балл.</p></html>';
const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
};
const write = (db) => localStorage.setItem(KEY, JSON.stringify(db));
function seed() {
  const users = [
    {
      id: "demo-admin",
      name: "Преподаватель ИЭК",
      email: "teacher@example.test",
      role: "admin",
      groupId: "",
      active: true,
      usedBytes: 0,
      reservedBytes: 0,
      createdAt: today(),
    },
    {
      id: "demo-student",
      name: "Алексей Смирнов",
      email: "student@example.test",
      role: "student",
      groupId: "g1",
      active: true,
      usedBytes: 0,
      reservedBytes: 0,
      createdAt: today(),
    },
  ];
  for (const [i, name] of [
    "Мария Иванова",
    "Дмитрий Кузнецов",
    "Анна Петрова",
    "Илья Соколов",
    "Софья Попова",
  ].entries())
    users.push({
      ...users[1],
      id: `student-${i}`,
      name,
      email: `student${i}@example.test`,
      groupId: i > 3 ? "g2" : "g1",
    });
  const groups = [
    { id: "g1", name: "2ТиТО-25", studentCount: 5 },
    { id: "g2", name: "1ЭС-26", studentCount: 1 },
    { id: "g3", name: "3ИСП-24", studentCount: 0 },
  ];
  const titles = [
    "Оформление документа в Microsoft Word",
    "Формулы и функции в Excel",
    "Создание HTML-страницы",
    "Подготовка презентации",
  ];
  const tasks = titles.map((title, i) => ({
    id: `t${i + 1}`,
    title,
    description: [
      "Настройте стили, создайте таблицу и автоматическое оглавление. Выполненную работу прикрепите в формате DOCX.",
      "Закрепите работу с формулами и относительными ссылками. Результат сохраните в формате XLSX.",
      "Создайте страницу с заголовками, списком и таблицей. Прикрепите HTML-файл или ZIP-архив.",
      "Создайте презентацию по предложенному плану. Используйте единый стиль оформления.",
    ][i],
    groupId: i === 3 ? "g2" : "g1",
    ownerId: "demo-admin",
    dueAt: date([3, 6, 8, 12][i]),
    state: i === 3 ? "draft" : "published",
    materialId: `m${i}`,
    submittedCount: 0,
    reviewedCount: 0,
    createdAt: date(-i - 1),
  }));
  const files = Object.fromEntries(
    tasks.map((t, i) => [
      `m${i}`,
      {
        name: `Практика_${i + 1}.html`,
        mime: "text/html",
        text:
          i === 0
            ? material
            : material.replaceAll(
                "Оформление документа в Microsoft Word",
                t.title,
              ),
        taskId: t.id,
        kind: "material",
      },
    ]),
  );
  return { users, groups, tasks, submissions: [], files };
}
const blobs = () =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open("practicum-demo-files", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
async function saveBlob(id, blob) {
  const db = await blobs();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put(blob, id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function getBlob(id) {
  const db = await blobs();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction("files").objectStore("files").get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
export function createDemo() {
  if (!read()) write(seed());
  const me = () => {
    const p = read().users.find(
      (x) => x.id === sessionStorage.getItem(sessionKey),
    );
    if (!p?.active) throw new Error("Демонстрационная сессия завершена.");
    return p;
  };
  return {
    demo: true,
    hasSession: () => Boolean(sessionStorage.getItem(sessionKey)),
    async login(role) {
      sessionStorage.setItem(
        sessionKey,
        role === "student" ? "demo-student" : "demo-admin",
      );
    },
    async logout() {
      sessionStorage.removeItem(sessionKey);
    },
    async request(path, { method = "GET", body: b = {} } = {}) {
      const db = read();
      const p = me();
      const isStaff = p.role !== "student";
      let result;
      if (path === "/me") return p;
      if (path === "/dashboard")
        return {
          me: p,
          groups:
            p.role === "student"
              ? db.groups.filter((x) => x.id === p.groupId)
              : db.groups,
          tasks: db.tasks
            .filter(
              (x) =>
                isStaff || (x.groupId === p.groupId && x.state === "published"),
            )
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          submissions:
            p.role === "student"
              ? db.submissions.filter((x) => x.uid === p.id)
              : [],
        };
      if (path === "/users" && method === "GET" && p.role === "admin")
        return { users: db.users };
      if (path === "/groups" && method === "POST" && p.role === "admin") {
        result = {
          id: crypto.randomUUID(),
          name: b.name,
          studentCount: 0,
          createdAt: today(),
        };
        db.groups.push(result);
      } else if (path === "/users" && method === "POST" && p.role === "admin") {
        if (db.users.some((x) => x.email === b.email))
          throw new Error("Такая почта уже используется.");
        result = {
          id: crypto.randomUUID(),
          ...b,
          active: true,
          usedBytes: 0,
          reservedBytes: 0,
          createdAt: today(),
        };
        delete result.password;
        db.users.push(result);
        const g = db.groups.find((x) => x.id === b.groupId);
        if (g) g.studentCount++;
      } else if (
        /^\/users\/[^/]+$/.test(path) &&
        method === "PATCH" &&
        p.role === "admin"
      ) {
        const target = db.users.find((x) => x.id === path.split("/")[2]);
        target.active = b.active;
        result = { ok: true };
      } else if (path === "/tasks" && method === "POST" && isStaff) {
        result = {
          ...b,
          id: crypto.randomUUID(),
          ownerId: p.id,
          state: "draft",
          materialId: null,
          submittedCount: 0,
          reviewedCount: 0,
          createdAt: today(),
        };
        db.tasks.unshift(result);
      } else if (
        /^\/tasks\/[^/]+$/.test(path) &&
        method === "PATCH" &&
        isStaff
      ) {
        const t = db.tasks.find((x) => x.id === path.split("/")[2]);
        if (b.state === "published" && !t.materialId)
          throw new Error("Сначала загрузите файл задания.");
        t.state = b.state;
        result = { ok: true };
      } else if (/^\/tasks\/[^/]+\/submissions$/.test(path) && isStaff) {
        const task = db.tasks.find((x) => x.id === path.split("/")[2]);
        return {
          submissions: db.submissions.filter((x) => x.taskId === task.id),
          students: db.users.filter(
            (x) => x.role === "student" && x.groupId === task.groupId,
          ),
        };
      } else if (
        /^\/submissions\/[^/]+\/review$/.test(path) &&
        method === "POST" &&
        isStaff
      ) {
        const s = db.submissions.find((x) => x.id === path.split("/")[2]);
        const t = db.tasks.find((x) => x.id === s.taskId);
        t.reviewedCount +=
          Number(b.status === "graded") - Number(s.status === "graded");
        Object.assign(s, b, { reviewedAt: today() });
        result = { ok: true };
      } else throw new Error("Действие недоступно в этом режиме.");
      write(db);
      return result;
    },
    async upload(taskId, kind, file, progress) {
      if (!file?.size || file.size > 25 * 1024 * 1024)
        throw new Error("Выберите файл размером до 25 МБ.");
      const ext = file.name.split(".").pop().toLowerCase();
      if (
        !(
          kind === "material"
            ? ["html", "htm", "docx"]
            : [
                "html",
                "htm",
                "docx",
                "xlsx",
                "pptx",
                "pdf",
                "zip",
                "txt",
                "csv",
                "jpg",
                "jpeg",
                "png",
              ]
        ).includes(ext)
      )
        throw new Error("Формат файла не поддерживается.");
      progress(20, "Сохраняем демонстрационный файл…");
      const db = read();
      const p = me();
      const t = db.tasks.find((x) => x.id === taskId);
      if (
        kind === "submission" &&
        (p.role !== "student" ||
          p.groupId !== t.groupId ||
          t.state !== "published" ||
          (t.dueAt && Date.parse(t.dueAt) < Date.now()))
      )
        throw new Error("Сдача этого задания недоступна.");
      const uploadId = crypto.randomUUID();
      await saveBlob(uploadId, file);
      db.files[uploadId] = {
        name: file.name,
        mime:
          file.type ||
          (ext === "html" ? "text/html" : "application/octet-stream"),
        taskId,
        kind,
        uid: p.id,
      };
      if (kind === "material") t.materialId = uploadId;
      else {
        const existing = db.submissions.find(
          (x) => x.taskId === taskId && x.uid === p.id,
        );
        const s = {
          id: `${taskId}__${p.id}`,
          taskId,
          uid: p.id,
          studentName: p.name,
          groupId: p.groupId,
          uploadId,
          status: "submitted",
          grade: null,
          feedback: "",
          submittedAt: today(),
          reviewedAt: null,
        };
        if (existing) {
          t.reviewedCount -= Number(existing.status === "graded");
          Object.assign(existing, s);
        } else {
          db.submissions.push(s);
          t.submittedCount++;
        }
      }
      db.users.find((x) => x.id === p.id).usedBytes += file.size;
      write(db);
      progress(100, "Файл сохранён в этом браузере");
      return { id: uploadId };
    },
    async cancelUpload() {},
    async file(uploadId) {
      const db = read();
      const info = db.files[uploadId];
      if (!info) throw new Error("Файл не найден.");
      const p = me();
      const t = db.tasks.find((x) => x.id === info.taskId);
      if (
        p.role === "student" &&
        !(
          info.kind === "material" &&
          t.groupId === p.groupId &&
          t.state === "published"
        ) &&
        info.uid !== p.id
      )
        throw new Error("Нет доступа к файлу.");
      const blob =
        "text" in info
          ? new Blob([info.text], { type: info.mime })
          : await getBlob(uploadId);
      if (!blob)
        throw new Error(
          "Файл удалён из памяти браузера. Загрузите его ещё раз.",
        );
      return { ...info, blob };
    },
    reset() {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(sessionKey);
    },
  };
}
