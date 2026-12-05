import { createHandler } from "./core.mjs";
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
const drive = makeDrive({
  clientId: required("GOOGLE_CLIENT_ID"),
  clientSecret: required("GOOGLE_CLIENT_SECRET"),
  refreshToken: required("GOOGLE_REFRESH_TOKEN"),
  rootFolderId: required("DRIVE_ROOT_FOLDER_ID"),
});
const origins = required("ALLOWED_ORIGINS")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
Deno.serve(createHandler({ store, auth, drive, origins }));
