import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
const source = process.argv[2];
if (!source)
  throw new Error(
    "Usage: node tools/connect-drive.mjs secrets/oauth-client.json",
  );
const input = JSON.parse(await readFile(source, "utf8"));
const client = input.installed || input.web;
if (!client?.client_id || !client?.client_secret)
  throw new Error("Нужен JSON OAuth-клиента Google Cloud.");
const state = randomBytes(32).toString("hex");
const redirect = "http://127.0.0.1:8765/callback";
const authURL = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authURL.search = new URLSearchParams({
  client_id: client.client_id,
  redirect_uri: redirect,
  response_type: "code",
  scope: "https://www.googleapis.com/auth/drive.file",
  access_type: "offline",
  prompt: "consent",
  state,
}).toString();
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, redirect);
    if (url.pathname !== "/callback") {
      res.writeHead(404);
      res.end();
      return;
    }
    if (
      url.searchParams.get("state") !== state ||
      !url.searchParams.get("code")
    )
      throw new Error("Авторизация отменена или не прошла проверку.");
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: client.client_id,
        client_secret: client.client_secret,
        code: url.searchParams.get("code"),
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    });
    const token = await response.json();
    if (!response.ok || !token.refresh_token)
      throw new Error(
        "Google не выдал refresh token. Повторите авторизацию с предоставлением доступа.",
      );
    const folderResponse = await fetch(
      "https://www.googleapis.com/drive/v3/files?fields=id",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Практикум ИЭК — задания и работы",
          mimeType: "application/vnd.google-apps.folder",
        }),
      },
    );
    if (!folderResponse.ok)
      throw new Error(
        "Не удалось создать папку Google Drive. Проверьте включение Drive API.",
      );
    const folder = await folderResponse.json();
    await mkdir("secrets", { recursive: true });
    const env = {
      GOOGLE_CLIENT_ID: client.client_id,
      GOOGLE_CLIENT_SECRET: client.client_secret,
      GOOGLE_REFRESH_TOKEN: token.refresh_token,
      DRIVE_ROOT_FOLDER_ID: folder.id,
    };
    await writeFile(
      "secrets/drive.env",
      Object.entries(env)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join("\n") + "\n",
      { mode: 0o600, flag: "wx" },
    );
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'",
    });
    res.end(
      "<h1>Google Drive подключён</h1><p>Можно закрыть эту вкладку и вернуться к настройке.</p>",
    );
    console.log(
      "Папка создана. Подключение записано в secrets/drive.env. Не публикуйте этот файл.",
    );
  } catch (e) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Не удалось подключить Google Drive. Подробности в терминале.");
    console.error(e.message);
  } finally {
    server.close();
  }
});
server.listen(8765, "127.0.0.1", () => {
  console.log(
    "Откройте ссылку на ЭТОМ компьютере и выберите Google-аккаунт владельца Диска:",
  );
  console.log(authURL.toString());
});
server.setTimeout(120000);
setTimeout(() => {
  console.error(
    "Время ожидания авторизации истекло. Запустите команду заново.",
  );
  server.close();
}, 10 * 60000).unref();
