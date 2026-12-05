import { config } from "./config.js";
import { createClient } from "./api.js";

const root = document.querySelector("#app");
const modal = document.querySelector("#modal");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const paths = {
  book: '<path d="M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-3H4z"/><path d="M13 7a3 3 0 0 1 3-3h5v14h-4a4 4 0 0 0-4 3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  users:
    '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8zm-9 10 9 5 9-5M3 18l9 5 9-5"/>',
  settings:
    '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="16" cy="17" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  file: '<path d="M14 2H5v20h14V7zm0 0v5h5M8 12h8M8 16h6"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  check: '<path d="m5 12 4 4L20 5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  out: '<path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/>',
  refresh: '<path d="M20 7a8 8 0 1 0 0 10M20 3v5h-5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12"/><circle cx="12" cy="12" r="3"/>',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.file}</svg>`;
const initials = (name) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
const date = (x) =>
  x
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "short",
        timeZone: "Asia/Irkutsk",
      }).format(new Date(x))
    : "Без срока";
const fullDate = (x) =>
  x
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Irkutsk",
      }).format(new Date(x))
    : "Без срока";
const bytes = (x) =>
  `${(x / 1024 / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;
const roles = {
  admin: "Администратор · преподаватель",
  teacher: "Преподаватель",
  student: "Студент",
};
let client,
  db,
  page = "tasks",
  search = "",
  group = "",
  status = "",
  users = [],
  uploadBusy = false,
  toastTimer;
const isStaff = () => db.me.role !== "student";
const groupName = (id) => db.groups.find((g) => g.id === id)?.name || "—";
const submission = (taskId) => db.submissions.find((s) => s.taskId === taskId);
function toast(message, error = false) {
  const el = document.querySelector("#toast");
  clearTimeout(toastTimer);
  el.textContent = message;
  el.className = `visible ${error ? "error" : ""}`;
  toastTimer = setTimeout(() => {
    el.className = "";
  }, 6000);
}
function errorBox(e) {
  const el =
    modal.querySelector(".form-error") || root.querySelector(".form-error");
  if (el) {
    el.textContent = e.message;
    el.hidden = false;
  } else toast(e.message, true);
}
function showModal(title, content, wide = false) {
  modal.className = wide ? "wide" : "";
  modal.innerHTML = `<div class="modal-head"><div><span class="eyebrow">ПРАКТИКУМ / ИЭК</span><h2 id="modal-title">${esc(title)}</h2></div><button class="icon-btn" data-close aria-label="Закрыть">${icon("close")}</button></div><div class="modal-body">${content}</div>`;
  if (!modal.open) modal.showModal();
}
modal.addEventListener("cancel", (e) => {
  if (uploadBusy) e.preventDefault();
});
modal.addEventListener("click", (e) => {
  if (!uploadBusy && (e.target.closest("[data-close]") || e.target === modal))
    modal.close();
});

function loginView() {
  root.innerHTML = `<main class="login"><section class="login-story"><a class="brand" href="#">${icon("book")}<span>Практикум<span class="brand-dot" aria-hidden="true">.</span></span></a><div class="login-intro"><span class="eyebrow">УЧЕБНАЯ РАБОТА БЕЗ ЛИШНИХ ШАГОВ</span><h1>От задания<br>до результата.</h1><p>Практические работы, сдача файлов<br>и обратная связь — в одном месте.</p><div class="story-art" aria-hidden="true"><div class="art-sheet"><span>ПРАКТИЧЕСКАЯ № 01</span><b>Знания становятся<br>навыками.</b><i></i><i></i><i></i><div>${icon("check")} Работа принята</div></div><span class="art-star">✳</span></div></div><p class="login-footer">ИРКУТСКИЙ ЭНЕРГЕТИЧЕСКИЙ КОЛЛЕДЖ</p></section><section class="login-panel"><div class="login-box"><span class="section-kicker">ВАШЕ УЧЕБНОЕ ПРОСТРАНСТВО</span><h2>С возвращением</h2><p class="muted">${client.demo ? "Познакомьтесь с сервисом в роли преподавателя или студента." : "Войдите с учётной записью, выданной администратором."}</p>${client.demo ? `<div class="demo-notice">Демонстрационный режим. Данные и файлы сохраняются только в этом браузере.</div><button class="btn primary full" data-demo="admin">Кабинет преподавателя ${icon("arrow")}</button><button class="btn full secondary" data-demo="student">Кабинет студента ${icon("arrow")}</button><p class="fine">Для настоящих аккаунтов необходимо подключить Firebase и серверный API по инструкции в репозитории.</p>` : `<form id="login-form"><label>Электронная почта<input name="email" type="email" autocomplete="username" placeholder="name@example.ru" required></label><label>Пароль<input name="password" type="password" autocomplete="current-password" placeholder="Введите пароль" required></label><p class="form-error" role="alert" hidden></p><button class="btn primary full">Войти ${icon("arrow")}</button></form><p class="fine">Для получения доступа или восстановления пароля обратитесь к администратору.</p>`}<div class="login-note">${icon("book")} Работы доступны с компьютера и телефона</div></div></section></main>`;
}
async function reload(render = true) {
  db = await client.request("/dashboard");
  if (render) renderShell();
}
function stat(label, value, note, name) {
  return `<div class="stat"><div class="stat-top"><span>${label}</span>${icon(name)}</div><strong>${value}</strong><small>${note}</small></div>`;
}
function renderShell() {
  const p = db.me;
  const nav = [
    ["tasks", "Практические работы", "grid"],
    ...(p.role === "admin"
      ? [
          ["students", "Пользователи", "users"],
          ["groups", "Учебные группы", "layers"],
        ]
      : []),
    ["settings", "Мой профиль", "settings"],
  ];
  const title = {
    tasks: isStaff() ? "Практические работы" : "Мои практические работы",
    students: "Пользователи",
    groups: "Учебные группы",
    settings: "Мой профиль",
  }[page];
  root.innerHTML = `<div class="layout"><aside class="sidebar"><a class="brand" href="#">${icon("book")}<span>Практикум<span class="brand-dot" aria-hidden="true">.</span></span></a><div class="workspace-label">УЧЕБНОЕ ПРОСТРАНСТВО</div><nav>${nav.map(([key, label, name]) => `<button class="nav-item ${page === key ? "active" : ""}" data-page="${key}">${icon(name)}<span>${label}</span>${page === key ? "<i></i>" : ""}</button>`).join("")}</nav><div class="sidebar-card"><span class="tiny-mark">ИЭК</span><p>Практика — основа<br>профессионализма.</p><small>Учимся. Применяем. Растём.</small></div><div class="profile"><span class="avatar">${esc(initials(p.name))}</span><div><b>${esc(p.name)}</b><small>${p.role === "student" ? esc(groupName(p.groupId)) : "Преподаватель"}</small></div><button class="icon-btn" data-logout aria-label="Выйти">${icon("out")}</button></div></aside><div class="main-wrap">${client.demo ? `<div class="demo-bar"><span><b>Демонстрация</b><span class="demo-extra"> · Файлы хранятся только в этом браузере</span></span><button data-switch>Перейти в кабинет ${p.role === "student" ? "преподавателя" : "студента"} ${icon("arrow")}</button></div>` : ""}<header class="topbar"><span>Иркутский энергетический колледж</span><div><span class="online-dot"></span> ${esc(roles[p.role])}</div></header><main class="content"><div class="page-heading"><div><div class="breadcrumb">Учебное пространство <span>/</span> ${page === "tasks" ? "Практика" : "Управление"}</div><h1>${title}<span class="title-dot" aria-hidden="true">.</span></h1><p>${page === "tasks" ? (isStaff() ? "Назначайте задания и следите за результатами студентов." : "Выполняйте задания, отправляйте работы и получайте обратную связь.") : page === "students" ? "Учётные записи, доступ и распределение по группам." : page === "groups" ? "Группы студентов вашего учебного пространства." : "Данные учётной записи и использование хранилища."}</p></div>${page === "tasks" && isStaff() ? `<button class="btn primary" data-new-task>${icon("plus")} Создать практику</button>` : page === "students" ? `<button class="btn primary" data-new-user>${icon("plus")} Добавить пользователя</button>` : page === "groups" ? `<button class="btn primary" data-new-group>${icon("plus")} Создать группу</button>` : `<button class="btn secondary" data-refresh>${icon("refresh")} Обновить</button>`}</div><div id="page-content"></div><footer class="content-footer"><span>ПРАКТИКУМ <span class="muted">/</span> ИЭК</span><span>Каждая работа — шаг вперёд.</span></footer></main></div></div>`;
  if (page === "tasks") tasksView();
  if (page === "groups") groupsView();
  if (page === "settings") settingsView();
  if (page === "students") usersView();
}
function tasksView() {
  const published = db.tasks.filter((t) => t.state === "published");
  const reviewed = isStaff()
    ? db.tasks.reduce((n, t) => n + (t.reviewedCount || 0), 0)
    : db.submissions.filter((s) => s.status === "graded").length;
  document.querySelector("#page-content").innerHTML =
    `<section class="stats">${stat("Активных практик", published.length, "Доступны для выполнения", "book")}${stat(isStaff() ? "Работ сдано" : "Отправлено работ", isStaff() ? db.tasks.reduce((n, t) => n + (t.submittedCount || 0), 0) : db.submissions.length, isStaff() ? "По всем вашим заданиям" : "Сохранены в личном кабинете", "upload")}${stat(isStaff() ? "Без оценки" : "На проверке", isStaff() ? db.tasks.reduce((n, t) => n + Math.max(0, (t.submittedCount || 0) - (t.reviewedCount || 0)), 0) : db.submissions.filter((s) => s.status === "submitted").length, isStaff() ? "Включая возвращённые работы" : "Ожидают обратной связи", "clock")}${stat("Проверено", reviewed, isStaff() ? "Работы с выставленной оценкой" : "Посмотрите оценки и комментарии", "check")}</section><section class="task-section"><div class="section-heading"><h2>${isStaff() ? "Ваши задания" : "Назначенные задания"} <span class="count">${db.tasks.length}</span></h2><span class="muted">${isStaff() ? "Все группы под контролем" : esc(groupName(db.me.groupId))}</span></div><div class="filters"><div class="search-field">${icon("search")}<input id="search" type="search" placeholder="Найти практическую работу…" value="${esc(search)}" aria-label="Поиск практических работ"></div>${isStaff() ? `<select id="group-filter" aria-label="Фильтр по группе"><option value="">Все группы</option>${db.groups.map((g) => `<option value="${g.id}" ${group === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select>` : ""}<select id="status-filter" aria-label="Фильтр по статусу"><option value="">Все статусы</option>${(isStaff()
      ? [
          ["published", "Опубликованы"],
          ["draft", "Черновики"],
          ["archived", "В архиве"],
        ]
      : [
          ["none", "Не сдано"],
          ["submitted", "На проверке"],
          ["returned", "На доработке"],
          ["graded", "Оценено"],
        ]
    )
      .map(
        ([v, label]) =>
          `<option value="${v}" ${status === v ? "selected" : ""}>${label}</option>`,
      )
      .join(
        "",
      )}</select></div><div id="results" class="task-grid"></div></section>`;
  taskResults();
}
function taskResults() {
  const list = db.tasks.filter(
    (t) =>
      (!group || t.groupId === group) &&
      (!status ||
        (isStaff()
          ? t.state === status
          : (submission(t.id)?.status || "none") === status)) &&
      `${t.title} ${t.description} ${groupName(t.groupId)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  document.querySelector("#results").innerHTML = list.length
    ? list
        .map((t, i) => {
          const s = submission(t.id);
          const g = db.groups.find((g) => g.id === t.groupId);
          const badge = isStaff()
            ? t.state === "draft"
              ? ["neutral", "Черновик"]
              : t.state === "archived"
                ? ["neutral", "В архиве"]
                : ["green", "Опубликовано"]
            : s?.status === "graded"
              ? ["green", `Оценка: ${s.grade}`]
              : s?.status === "returned"
                ? ["orange", "На доработке"]
                : s
                  ? ["blue", "На проверке"]
                  : ["neutral", "Не сдано"];
          const percent = g?.studentCount
            ? Math.min(
                100,
                Math.round(((t.submittedCount || 0) / g.studentCount) * 100),
              )
            : 0;
          return `<article class="task-card"><div class="card-top"><span class="doc-icon doc-${i % 3}">${icon("file")}</span><span class="badge ${badge[0]}">${badge[1]}</span></div><div class="card-group">${esc(groupName(t.groupId))}<span>ПРАКТИЧЕСКАЯ РАБОТА</span></div><h3><button data-task="${t.id}">${esc(t.title)}</button></h3><p class="card-description">${esc(t.description || "Откройте задание, чтобы прочитать условия практической работы.")}</p><div class="card-deadline">${icon("clock")}<span>${t.dueAt ? `Сдать до ${date(t.dueAt)}` : "Без ограничения по сроку"}</span>${t.dueAt && Date.parse(t.dueAt) < Date.now() && !s ? '<span class="overdue">Срок истёк</span>' : ""}</div>${isStaff() ? `<div class="card-progress"><div><span>Сдали работу</span><b>${t.submittedCount || 0}<span> / ${g?.studentCount || 0}</span></b></div><div class="progress-track"><i style="width:${percent}%"></i></div></div>` : `<div class="student-card-note">${icon(s?.status === "graded" ? "check" : "file")}<span>${s ? `Отправлено ${date(s.submittedAt)}` : "Прикрепите файл выполненной работы"}</span></div>`}<button class="card-action" data-task="${t.id}">${isStaff() ? "Открыть практику" : "Перейти к заданию"} ${icon("arrow")}</button></article>`;
        })
        .join("")
    : `<div class="empty-state">${icon("book")}<h3>${db.tasks.length ? "Ничего не найдено" : "Здесь появятся практические работы"}</h3><p>${db.tasks.length ? "Попробуйте изменить запрос или фильтры." : isStaff() ? "Создайте первое задание и назначьте его группе." : "Преподаватель пока не назначил вам заданий."}</p></div>`;
}
function groupsView() {
  document.querySelector("#page-content").innerHTML =
    `<div class="group-grid">${db.groups.map((g) => `<article class="group-card"><span class="doc-icon">${icon("users")}</span><h2>${esc(g.name)}</h2><p>${g.studentCount || 0} студентов</p><button class="text-btn" data-group-tasks="${g.id}">Практики группы ${icon("arrow")}</button></article>`).join("") || '<div class="empty-state"><h3>Создайте первую учебную группу</h3></div>'}</div>`;
}
function settingsView() {
  const p = db.me;
  const quota = (p.role === "student" ? 125 : 250) * 1024 * 1024;
  document.querySelector("#page-content").innerHTML =
    `<div class="settings-grid"><section class="panel"><span class="avatar large">${esc(initials(p.name))}</span><h2>${esc(p.name)}</h2><dl><dt>Роль</dt><dd>${esc(roles[p.role])}</dd><dt>Почта</dt><dd>${esc(p.email)}</dd>${p.groupId ? `<dt>Группа</dt><dd>${esc(groupName(p.groupId))}</dd>` : ""}<dt>Состояние</dt><dd><span class="badge green">Доступ открыт</span></dd></dl></section><section class="panel"><span class="doc-icon">${icon("layers")}</span><h2>Личное хранилище</h2><p>Загружено ${bytes(p.usedBytes || 0)} из ${bytes(quota)}</p><div class="progress-track"><i style="width:${Math.min(100, ((p.usedBytes || 0) / quota) * 100)}%"></i></div><p class="muted">Незавершённые загрузки: ${bytes(p.reservedBytes || 0)}.</p><p class="fine">${client.demo ? "В демонстрации файлы находятся в памяти браузера." : "Файлы хранятся на Google Drive преподавателя. Предыдущие отправленные версии также занимают место."}</p></section></div><div class="form-actions"><button class="btn secondary" data-logout>Выйти из аккаунта</button>${client.demo ? '<button class="btn secondary danger-text" data-reset>Сбросить демонстрационные данные</button>' : ""}</div>`;
}
async function usersView() {
  const container = document.querySelector("#page-content");
  container.innerHTML = '<p class="muted">Загружаем пользователей…</p>';
  try {
    users = (await client.request("/users")).users;
    if (page !== "students") return;
    container.innerHTML = `<div class="panel table-panel"><div class="section-heading"><h2>Учётные записи <span class="count">${users.length}</span></h2><span class="muted">Регистрация администратором</span></div><div class="table-scroll"><table><thead><tr><th>Пользователь</th><th>Группа</th><th>Роль</th><th>Доступ</th><th></th></tr></thead><tbody>${users.map((u) => `<tr><td><div class="table-person"><span class="avatar small">${esc(initials(u.name))}</span><div><b>${esc(u.name)}</b><small>${esc(u.email)}</small></div></div></td><td>${esc(groupName(u.groupId))}</td><td>${u.role === "student" ? "Студент" : u.role === "teacher" ? "Преподаватель" : "Администратор"}</td><td><span class="badge ${u.active ? "green" : "neutral"}">${u.active ? "Открыт" : "Закрыт"}</span></td><td>${u.role !== "admin" ? `<button class="text-btn" data-toggle-user="${u.id}">${u.active ? "Отключить" : "Включить"}</button>` : ""}</td></tr>`).join("")}</tbody></table></div></div>`;
  } catch (e) {
    container.textContent = e.message;
  }
}
const groupOptions = () =>
  db.groups
    .map((g) => `<option value="${g.id}">${esc(g.name)}</option>`)
    .join("");
function newTask() {
  if (!db.groups.length) {
    toast("Сначала создайте учебную группу.");
    return;
  }
  showModal(
    "Новая практическая работа",
    `<form id="task-form"><label>Название<input name="title" placeholder="Например, ПР № 1. Оформление документа" minlength="2" maxlength="160" required></label><label>Описание и требования<textarea name="description" rows="4" maxlength="6000" placeholder="Что нужно выполнить и в каком виде сдать результат"></textarea></label><div class="form-row"><label>Учебная группа<select name="groupId" aria-label="Учебная группа">${groupOptions()}</select></label><label>Срок сдачи · Иркутск<input name="dueAt" type="datetime-local"></label></div><p class="hint">После создания черновика загрузите HTML или DOCX с условиями, затем опубликуйте задание.</p><p class="form-error" role="alert" hidden></p><div class="form-actions"><button type="button" class="btn secondary" data-close>Отмена</button><button class="btn primary">Создать черновик ${icon("arrow")}</button></div></form>`,
  );
}
function newUser() {
  showModal(
    "Добавить пользователя",
    `<form id="user-form"><label>Фамилия, имя, отчество<input name="name" autocomplete="off" minlength="2" maxlength="120" required placeholder="Иванов Иван Иванович"></label><label>Электронная почта<input name="email" type="email" autocomplete="off" maxlength="254" required placeholder="student@example.ru"></label><div class="form-row"><label>Роль<select name="role" id="new-role" aria-label="Роль"><option value="student">Студент</option><option value="teacher">Преподаватель</option></select></label><label>Группа<select name="groupId" id="new-user-group" aria-label="Группа"><option value="">Выберите группу</option>${groupOptions()}</select></label></div><label>Начальный пароль<input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required placeholder="Не менее 10 символов"></label><p class="hint">Передайте пользователю почту и пароль лично. Учётная запись не получает доступ к вашему Google-аккаунту.</p><p class="form-error" role="alert" hidden></p><div class="form-actions"><button type="button" class="btn secondary" data-close>Отмена</button><button class="btn primary">Создать аккаунт</button></div></form>`,
  );
}
function uploadForm(t, kind) {
  return `<form class="upload-form" data-upload-task="${t.id}" data-kind="${kind}"><label class="file-drop">${icon("upload")}<b>${kind === "material" ? "Прикрепить условия практики" : "Прикрепить выполненную работу"}</b><span data-selected>${kind === "material" ? "HTML или DOCX" : "DOCX, XLSX, PPTX, PDF, ZIP и другие документы"} · до 25 МБ</span><input type="file" name="file" aria-label="${kind === "material" ? "Файл задания" : "Файл выполненной работы"}" accept="${kind === "material" ? ".html,.htm,.docx" : ".docx,.xlsx,.pptx,.pdf,.zip,.txt,.csv,.html,.htm,.png,.jpg,.jpeg"}" required></label><div class="upload-progress" hidden><div class="progress-track"><i></i></div><small role="status"></small></div><p class="form-error" role="alert" hidden></p><div class="form-actions"><button type="button" class="text-btn" data-cancel-upload="${t.id}" data-kind="${kind}">Отменить незавершённую загрузку</button><button class="btn primary">${icon("upload")} ${kind === "material" ? "Загрузить задание" : "Отправить работу"}</button></div><p class="fine">${client.demo ? "Файл сохранится только в этом браузере." : "После обрыва связи выберите тот же файл и повторите отправку. Передача продолжится с подтверждённой части."}</p></form>`;
}
async function openTask(taskId) {
  const t = db.tasks.find((t) => t.id === taskId);
  if (!t) return;
  const s = submission(taskId);
  const expired = t.dueAt && Date.parse(t.dueAt) < Date.now();
  showModal(
    t.title,
    `<div class="task-meta"><span class="badge blue">${esc(groupName(t.groupId))}</span><span>${icon("clock")} ${t.dueAt ? `До ${fullDate(t.dueAt)}` : "Без срока сдачи"}</span><span>${t.state === "draft" ? "Черновик" : t.state === "archived" ? "В архиве" : "Опубликовано"}</span></div><p class="task-description">${esc(t.description)}</p><div class="material-box"><div class="doc-icon">${icon("file")}</div><div><b>Условия практической работы</b><small>${t.materialId ? "Файл задания прикреплён" : "Файл ещё не загружен"}</small></div>${t.materialId ? `<button class="btn secondary compact" data-preview="${t.materialId}">${icon("eye")} Открыть</button><button class="icon-btn" data-download="${t.materialId}" aria-label="Скачать условия">${icon("download")}</button>` : ""}</div>${isStaff() ? `<div class="task-controls">${t.state !== "published" && t.materialId ? `<button class="btn primary compact" data-task-state="published" data-id="${t.id}">${icon("check")} Опубликовать</button>` : ""}${t.state !== "archived" ? `<button class="btn secondary compact" data-task-state="archived" data-id="${t.id}">В архив</button>` : ""}</div>${t.state !== "archived" ? uploadForm(t, "material") : ""}<div class="divider"></div><h3 class="subheading">Работы студентов</h3><div id="submissions-list"><p class="muted">Загружаем список…</p></div>` : `${s ? `<div class="submission-result ${s.status === "returned" ? "returned" : ""}"><div><b>${s.status === "graded" ? `Работа оценена: ${s.grade}` : s.status === "returned" ? "Работа возвращена на доработку" : "Работа отправлена на проверку"}</b><span>${fullDate(s.submittedAt)}</span></div>${s.feedback ? `<p>${esc(s.feedback)}</p>` : ""}<button class="text-btn" data-download="${s.uploadId}">${icon("download")} Скачать мою работу</button></div>` : ""}${expired ? '<div class="demo-notice">Срок сдачи истёк. Для повторной отправки обратитесь к преподавателю.</div>' : uploadForm(t, "submission")}`}`,
    true,
  );
  if (isStaff()) {
    try {
      const { submissions, students } = await client.request(
        `/tasks/${taskId}/submissions`,
      );
      const el = modal.querySelector("#submissions-list");
      if (!el) return;
      el.innerHTML = `<div class="table-scroll"><table class="submissions-table"><thead><tr><th>Студент</th><th>Состояние</th><th>Отправлено</th><th></th></tr></thead><tbody>${
        students
          .map((student) => {
            const work = submissions.find((s) => s.uid === student.id);
            return `<tr><td><b>${esc(student.name)}</b></td><td><span class="badge ${work?.status === "graded" ? "green" : work?.status === "returned" ? "orange" : work ? "blue" : "neutral"}">${work?.status === "graded" ? `Оценка: ${work.grade}` : work?.status === "returned" ? "На доработке" : work ? "На проверке" : "Не сдано"}</span></td><td>${work ? date(work.submittedAt) : "—"}</td><td>${work ? `<button class="text-btn" data-review="${esc(work.id)}">Проверить ${icon("arrow")}</button>` : ""}</td></tr>`;
          })
          .join("") ||
        '<tr><td colspan="4">В группе пока нет студентов.</td></tr>'
      }</tbody></table></div>`;
      modal._submissions = submissions;
    } catch (e) {
      const el = modal.querySelector("#submissions-list");
      if (el) el.textContent = e.message;
    }
  }
}
function review(work) {
  showModal(
    `Проверка: ${work.studentName}`,
    `<div class="review-file"><button class="btn secondary" data-download="${work.uploadId}">${icon("download")} Скачать работу</button><span class="muted">${fullDate(work.submittedAt)}</span></div><form id="review-form" data-id="${work.id}" data-task="${work.taskId}" data-upload="${work.uploadId}"><div class="form-row"><label>Результат<select name="status" id="review-status" aria-label="Результат"><option value="graded">Выставить оценку</option><option value="returned">Вернуть на доработку</option></select></label><label>Оценка<select name="grade" id="review-grade" aria-label="Оценка">${[5, 4, 3, 2].map((g) => `<option ${work.grade === g ? "selected" : ""}>${g}</option>`).join("")}</select></label></div><label>Комментарий<textarea name="feedback" maxlength="3000" rows="4" placeholder="Объясните оценку или укажите, что необходимо исправить">${esc(work.feedback)}</textarea></label><p class="form-error" role="alert" hidden></p><div class="form-actions"><button type="button" class="btn secondary" data-task="${work.taskId}">Назад</button><button class="btn primary">Сохранить результат</button></div></form>`,
  );
}
async function fileAction(id, preview = false) {
  toast("Получаем файл…");
  const file = await client.file(id);
  if (preview && /\.html?$/i.test(file.name)) {
    const html = await file.blob.text();
    showModal(
      file.name,
      '<iframe id="html-preview" sandbox="" referrerpolicy="no-referrer" title="Условия практической работы"></iframe>',
      true,
    );
    const frame = modal.querySelector("iframe");
    // Inert sandbox + CSP prevent scripts, forms, external requests and top navigation.
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'">${html}`;
  } else {
    const url = URL.createObjectURL(file.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast(
      preview
        ? "DOCX скачан. Откройте его в текстовом редакторе."
        : "Файл подготовлен к скачиванию.",
    );
  }
}
async function busy(form, fn) {
  const buttons = [...form.querySelectorAll("button, input, select, textarea")];
  buttons.forEach((x) => {
    x.disabled = true;
  });
  const error = form.querySelector(".form-error");
  if (error) error.hidden = true;
  try {
    await fn();
  } catch (e) {
    errorBox(e);
  } finally {
    buttons.forEach((x) => {
      x.disabled = false;
    });
  }
}

document.addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  if (!button || button.disabled) return;
  try {
    if (button.dataset.demo) {
      await client.login(button.dataset.demo);
      await reload();
    }
    if (button.hasAttribute("data-logout")) {
      await client.logout();
      loginView();
    }
    if (button.hasAttribute("data-switch")) {
      await client.login(db.me.role === "student" ? "admin" : "student");
      page = "tasks";
      group = "";
      status = "";
      search = "";
      await reload();
    }
    if (button.dataset.page) {
      page = button.dataset.page;
      search = "";
      group = "";
      status = "";
      renderShell();
    }
    if (button.hasAttribute("data-refresh")) {
      button.disabled = true;
      await reload();
      toast("Данные обновлены.");
    }
    if (button.hasAttribute("data-new-task")) newTask();
    if (button.hasAttribute("data-new-user")) newUser();
    if (button.hasAttribute("data-new-group"))
      showModal(
        "Новая учебная группа",
        '<form id="group-form"><label>Название группы<input name="name" maxlength="50" required placeholder="Например, 2ТиТО-25"></label><p class="form-error" role="alert" hidden></p><div class="form-actions"><button class="btn primary">Создать группу</button></div></form>',
      );
    if (button.dataset.task) await openTask(button.dataset.task);
    if (button.dataset.groupTasks) {
      page = "tasks";
      group = button.dataset.groupTasks;
      status = "";
      search = "";
      renderShell();
    }
    if (button.dataset.download) await fileAction(button.dataset.download);
    if (button.dataset.preview) await fileAction(button.dataset.preview, true);
    if (button.dataset.review) {
      const work = modal._submissions?.find(
        (x) => x.id === button.dataset.review,
      );
      if (work) review(work);
    }
    if (button.dataset.taskState) {
      button.disabled = true;
      await client.request(`/tasks/${button.dataset.id}`, {
        method: "PATCH",
        body: { state: button.dataset.taskState },
      });
      await reload();
      await openTask(button.dataset.id);
      toast("Состояние задания изменено.");
    }
    if (button.dataset.toggleUser) {
      button.disabled = true;
      const u = users.find((x) => x.id === button.dataset.toggleUser);
      await client.request(`/users/${u.id}`, {
        method: "PATCH",
        body: { active: !u.active },
      });
      await usersView();
    }
    if (button.dataset.cancelUpload) {
      button.disabled = true;
      await client.cancelUpload(
        button.dataset.cancelUpload,
        button.dataset.kind,
      );
      button.disabled = false;
      toast("Незавершённая загрузка отменена.");
    }
    if (button.hasAttribute("data-reset")) {
      client.reset();
      location.reload();
    }
  } catch (e) {
    button.disabled = false;
    toast(e.message, true);
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    search = e.target.value;
    taskResults();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "group-filter") {
    group = e.target.value;
    taskResults();
  }
  if (e.target.id === "status-filter") {
    status = e.target.value;
    taskResults();
  }
  if (e.target.id === "new-role") {
    const field = document.querySelector("#new-user-group");
    field.disabled = e.target.value === "teacher";
  }
  if (e.target.id === "review-status")
    document.querySelector("#review-grade").disabled =
      e.target.value === "returned";
  if (e.target.type === "file") {
    const file = e.target.files[0];
    const label = e.target.closest("label").querySelector("[data-selected]");
    label.textContent = file
      ? `${file.name} · ${bytes(file.size)}`
      : "Выберите файл · до 25 МБ";
  }
});
document.addEventListener("submit", async (e) => {
  const form = e.target;
  e.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  await busy(form, async () => {
    if (form.id === "login-form") {
      await client.login(values.email, values.password);
      await reload();
    }
    if (form.id === "group-form") {
      await client.request("/groups", { method: "POST", body: values });
      modal.close();
      await reload();
      toast("Группа создана.");
    }
    if (form.id === "user-form") {
      if (values.role === "student" && !values.groupId)
        throw new Error("Выберите группу студента.");
      await client.request("/users", { method: "POST", body: values });
      modal.close();
      await reload();
      toast("Учётная запись создана.");
    }
    if (form.id === "task-form") {
      values.dueAt = values.dueAt
        ? new Date(`${values.dueAt}:00+08:00`).toISOString()
        : null;
      const t = await client.request("/tasks", {
        method: "POST",
        body: values,
      });
      await reload();
      await openTask(t.id);
      toast("Черновик создан. Прикрепите файл задания.");
    }
    if (form.classList.contains("upload-form")) {
      uploadBusy = true;
      const close = modal.querySelector("[data-close]");
      close.disabled = true;
      const progress = form.querySelector(".upload-progress");
      progress.hidden = false;
      try {
        await client.upload(
          form.dataset.uploadTask,
          form.dataset.kind,
          values.file,
          (percent, message) => {
            progress.querySelector("i").style.width = `${percent}%`;
            progress.querySelector("small").textContent =
              `${message} ${percent}%`;
          },
        );
        await reload();
        await openTask(form.dataset.uploadTask);
        toast(
          form.dataset.kind === "material"
            ? "Файл задания сохранён."
            : "Работа успешно отправлена.",
        );
      } finally {
        uploadBusy = false;
        close.disabled = false;
      }
    }
    if (form.id === "review-form") {
      await client.request(`/submissions/${form.dataset.id}/review`, {
        method: "POST",
        body: {
          ...values,
          grade: values.status === "graded" ? Number(values.grade) : null,
          uploadId: form.dataset.upload,
        },
      });
      await reload();
      await openTask(form.dataset.task);
      toast("Результат проверки сохранён.");
    }
  });
});

try {
  client = await createClient();
  if (client.hasSession()) {
    try {
      await reload();
    } catch (e) {
      loginView();
      toast(e.message, true);
    }
  } else loginView();
} catch (e) {
  root.innerHTML = `<main class="setup-error"><span class="doc-icon">${icon("settings")}</span><h1>Требуется подключение</h1><p>${esc(e.message)}</p><p class="muted">Проверьте конфигурацию Firebase и адрес серверного API.</p><button class="btn primary" onclick="location.reload()">Повторить</button></main>`;
}
