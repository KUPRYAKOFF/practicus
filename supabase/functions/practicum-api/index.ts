import { createHandler, HttpError } from "./core.mjs";
import {
  cachedToken,
  serviceAccountToken,
  makeFirestore,
  makeFirebaseAuth,
  makeDrive,
} from "./google.mjs";

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}
const projectId = required("FIREBASE_PROJECT_ID");
const account = JSON.parse(required("FIREBASE_SERVICE_ACCOUNT_JSON"));
if (account.project_id !== projectId)
  throw new Error("Service account belongs to another Firebase project");
const accessToken = cachedToken(() => serviceAccountToken(account));
const store = makeFirestore({ projectId, accessToken });
const auth = makeFirebaseAuth({
  projectId,
  apiKey: required("FIREBASE_WEB_API_KEY"),
  accessToken,
});
const driveConfig = {
  clientId: Deno.env.get("GOOGLE_CLIENT_ID") || "",
  clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET") || "",
  refreshToken: Deno.env.get("GOOGLE_REFRESH_TOKEN") || "",
  rootFolderId: Deno.env.get("DRIVE_ROOT_FOLDER_ID") || "",
};
const unavailable = async () => {
  throw new HttpError(503, "Google Drive ещё не подключён администратором.");
};
// Auth and database can be verified before the owner's Drive consent is complete.
// File operations fail closed and do not reserve space until Drive is configured.
const drive = Object.values(driveConfig).every(Boolean)
  ? { ...makeDrive(driveConfig), configured: true }
  : {
      configured: false,
      rootFolderId: "",
      start: unavailable,
      status: unavailable,
      chunk: unavailable,
      metadata: unavailable,
      download: unavailable,
      cancel: unavailable,
      trash: unavailable,
    };
const origins = required("ALLOWED_ORIGINS")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
Deno.serve(createHandler({ store, auth, drive, origins }));
