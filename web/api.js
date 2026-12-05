import { config } from "./config.js";
export async function createClient() {
  if (config.mode === "demo") {
    const { createDemo } = await import("./demo.js");
    return createDemo();
  }
  if (
    !config.apiBase.startsWith("https://") ||
    !config.firebase.apiKey ||
    !config.firebase.projectId
  )
    throw new Error("Сервис ещё не подключён. Заполните web/config.js.");
  const [{ initializeApp }, sdk] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js"),
  ]);
  const auth = sdk.getAuth(initializeApp(config.firebase));
  await sdk.setPersistence(auth, sdk.browserSessionPersistence);
  await new Promise((resolve) => {
    const stop = sdk.onAuthStateChanged(auth, () => {
      stop();
      resolve();
    });
  });
  async function request(
    path,
    { method = "GET", body, raw = false } = {},
    refreshed = false,
  ) {
    if (!auth.currentUser) throw new Error("Сначала войдите в учётную запись.");
    let r;
    try {
      r = await fetch(`${config.apiBase.replace(/\/$/, "")}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await auth.currentUser.getIdToken(refreshed)}`,
          ...(raw ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined
          ? {}
          : { body: raw ? body : JSON.stringify(body) }),
        signal: AbortSignal.timeout(60000),
      });
    } catch {
      throw new Error(
        "Нет ответа от сервера. Проверьте подключение и повторите действие.",
      );
    }
    if (r.status === 401 && !refreshed)
      return request(path, { method, body, raw }, true);
    if (!r.ok) {
      let msg = "Не удалось выполнить запрос.";
      try {
        msg = (await r.json()).error || msg;
      } catch {}
      const e = new Error(msg);
      e.status = r.status;
      throw e;
    }
    return path.startsWith("/files/") ? r : r.json();
  }
  return {
    demo: false,
    hasSession: () => Boolean(auth.currentUser),
    async login(email, password) {
      try {
        await sdk.signInWithEmailAndPassword(auth, email, password);
      } catch (e) {
        if (e.code === "auth/network-request-failed")
          throw new Error("Не удалось подключиться к Firebase.");
        throw new Error("Не удалось войти. Проверьте почту и пароль.");
      }
    },
    async logout() {
      await sdk.signOut(auth);
    },
    request,
    async upload(taskId, kind, file, progress) {
      if (!file || file.size < 1 || file.size > 25 * 1024 * 1024)
        throw new Error("Выберите файл размером до 25 МБ.");
      progress(0, "Проверяем файл…");
      const fingerprint = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
        ),
      )
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
      const key = `practicum-upload:${auth.currentUser.uid}:${taskId}:${kind}`;
      let upload;
      const previousId = localStorage.getItem(key);
      if (previousId) {
        try {
          const previous = await request(`/uploads/${previousId}`);
          if (
            previous.fingerprint === fingerprint &&
            previous.name === file.name &&
            previous.size === file.size
          ) {
            if (previous.state === "complete") {
              localStorage.removeItem(key);
              progress(100, "Файл уже сохранён");
              return previous;
            }
            if (previous.state === "pending") upload = previous;
          }
        } catch (e) {
          if (![404, 410].includes(e.status)) throw e;
          localStorage.removeItem(key);
        }
      }
      upload ||= await request("/uploads", {
        method: "POST",
        body: { taskId, kind, name: file.name, size: file.size, fingerprint },
      });
      localStorage.setItem(key, upload.id);
      let state = await request(`/uploads/${upload.id}/status`);
      let offset = state.offset;
      let failures = 0;
      while (offset < file.size) {
        progress(Math.round((offset / file.size) * 100), "Загружаем файл…");
        try {
          state = await request(
            `/uploads/${upload.id}/chunk?offset=${offset}`,
            {
              method: "PUT",
              body: file.slice(
                offset,
                Math.min(offset + 4 * 1024 * 1024, file.size),
              ),
              raw: true,
            },
          );
          if (state.offset <= offset)
            throw new Error("Сервер не подтвердил получение части файла.");
          offset = state.offset;
          failures = 0;
        } catch (e) {
          if (e.status && ![409, 429, 500, 502, 503, 504].includes(e.status))
            throw e;
          if (++failures > 3) throw e;
          progress(
            Math.round((offset / file.size) * 100),
            "Соединение прервалось. Повторяем…",
          );
          await new Promise((resolve) => setTimeout(resolve, failures * 1000));
          state = await request(`/uploads/${upload.id}/status`);
          offset = state.offset;
        }
      }
      progress(99, "Подтверждаем сохранение…");
      const completed = await request(`/uploads/${upload.id}/complete`, {
        method: "POST",
        body: {},
      });
      localStorage.removeItem(key);
      progress(100, "Файл сохранён");
      return completed;
    },
    async cancelUpload(taskId, kind) {
      const key = `practicum-upload:${auth.currentUser.uid}:${taskId}:${kind}`;
      const uploadId = localStorage.getItem(key);
      if (!uploadId)
        throw new Error(
          "В этом браузере нет незавершённой загрузки. Выберите исходный файл, чтобы продолжить.",
        );
      await request(`/uploads/${uploadId}/cancel`, {
        method: "POST",
        body: {},
      });
      localStorage.removeItem(key);
    },
    async file(uploadId) {
      const r = await request(`/files/${encodeURIComponent(uploadId)}`);
      return {
        blob: await r.blob(),
        name: decodeURIComponent(r.headers.get("X-File-Name") || "download"),
        mime: r.headers.get("X-File-Mime") || "application/octet-stream",
      };
    },
  };
}
