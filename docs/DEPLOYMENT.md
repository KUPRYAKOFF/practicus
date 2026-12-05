# Подключение сервисов

Эта инструкция рассчитана на Windows 11 / PowerShell и Node.js 22+. Все команды выполняются в корне репозитория. Секреты не нужно отправлять в чат или размещать на GitHub.

## 1. GitHub Pages и проверка демо

1. В репозитории откройте Settings → Pages → Source → **GitHub Actions**.
2. Workflow `Publish Practicum` публикует папку `web` при изменении `main`.
3. После успешного workflow ожидаемый адрес для этого репозитория: `https://kupryakoff.github.io/practicus/`. Это ожидаемый адрес, а не гарантия выполненного развёртывания.
4. Проверьте оба демонстрационных кабинета. Демо-файлы не попадают на Google Drive.

## 2. Firebase

Откройте https://console.firebase.google.com/ и создайте проект без подключения платёжного аккаунта. Аналитика для этого приложения не нужна.

1. Authentication → Sign-in method → включите **Email/Password**.
2. Authentication → Settings → Authorized domains → добавьте `kupryakoff.github.io` и `localhost` без протокола, пути и порта.
3. Firestore Database → создайте **Standard edition**, Native mode, `(default)`. Для этого бесплатного прототипа Enterprise не используется. Выберите доступный регион с подходящей задержкой и учтите, что регион базы впоследствии не меняется простым переключателем.
4. Используйте production/locked mode и замените правила содержимым корневого `firestore.rules`; опубликуйте их.
5. Project Settings → General → добавьте Web app и сохраните публичные `apiKey`, `authDomain`, `projectId`, `appId` для шага 7.
6. Authentication → Users → Add user: создайте **свою** учётную запись с email и паролем. Скопируйте её UID. Не используйте пароль Google-аккаунта как пароль сервиса.

Прямые чтение и запись Firestore из браузера запрещены, в том числе после входа. Все операции выполняет API с собственной проверкой полномочий. Публичный Firebase API key сам по себе доступ к данным не даёт. Даже если посторонний создаст Firebase Auth-пользователя через публичный API, без созданного администратором профиля он не получит доступа к приложению. Для защиты самих Auth-квот отдельно нужны ограничения API key/App Check и настройки проекта; в прототипе они не настраиваются автоматически.

### Сервисный аккаунт Firebase

В Google Cloud Console / IAM создайте отдельный сервисный аккаунт и JSON-ключ. Ему требуются роли **Cloud Datastore User** (`roles/datastore.user`) и **Firebase Authentication Admin** (`roles/firebaseauth.admin`) в вашем Firebase-проекте. Не выдавайте Owner ради работы приложения.

Сохраните файл локально как `secrets/firebase.json` (создайте папку `secrets`, если её ещё нет). Если используете существующий сервисный аккаунт из Firebase Admin SDK, проверьте его права.

Один раз создайте профиль администратора, подставив UID из Authentication:

```powershell
node tools/bootstrap-admin.mjs --service-account secrets/firebase.json --uid ВАШ_UID
```

Команда проверяет существование Auth-пользователя, создаёт его профиль с ролью `admin` и отказывается повторно инициализировать администратора. Публичного маршрута bootstrap в API нет.

Если используется ограниченный API key, его ограничения должны разрешать Identity Toolkit API и Secure Token API для браузера. Для серверной проверки Firebase Auth нельзя применять к тому же ключу ограничения HTTP referrer, которые исключают серверные запросы: в таком случае создайте отдельный ключ для сервера с ограничением по API. Значение серверного ключа передаётся в `FIREBASE_WEB_API_KEY`.

## 3. Google Drive API и OAuth

В Google Cloud Console того же проекта включите **Google Drive API**. OAuth-авторизация выполняется именно от вашего пользовательского аккаунта; сервисный аккаунт Firebase не используется как владелец личного Google Drive.

1. Настройте Google Auth Platform / OAuth consent screen: название приложения, почта поддержки, audience.
2. Для доступа запросите только `https://www.googleapis.com/auth/drive.file`. Это разрешение на файлы приложения; полный `drive` не нужен.
3. Создайте OAuth Client ID типа **Desktop app** и скачайте JSON как `secrets/oauth-client.json`.
4. Перед постоянной эксплуатацией выведите OAuth-приложение из режима **Testing**, либо используйте Personal mode, если он доступен вашему аккаунту и соответствует сценарию. В обычном External / Testing refresh token с Drive scope истекает через 7 дней. Настройки Google могут потребовать дополнительные сведения об audience и приложении. Non-sensitive `drive.file` уменьшает требования к проверке, но не отменяет правила OAuth.
5. На своём компьютере запустите:

```powershell
node tools/connect-drive.mjs secrets/oauth-client.json
```

Откройте выведенную ссылку в браузере **этого же компьютера**, выберите аккаунт владельца Диска и предоставьте разрешение. Скрипт слушает только loopback `127.0.0.1:8765`, проверяет OAuth state и создаёт отдельную закрытую папку приложения на вашем Диске. При использовании OAuth-клиента типа Web app заранее добавьте redirect URI `http://127.0.0.1:8765/callback`.

Секреты и идентификатор папки сохранятся в `secrets/drive.env`. Повторный запуск не перезаписывает существующий файл: сначала сохраните нужный файл отдельно. Не публикуйте папку через «Доступ всем по ссылке».

## 4. Supabase

Создайте Free-проект на https://supabase.com/dashboard. Его SQL-база и Supabase Auth приложению не нужны; используется только Edge Function. Не включайте платные дополнения ради этого прототипа.

Соберите серверную конфигурацию, подставив **публичный** Firebase API key:

```powershell
node tools/prepare-secrets.mjs --service-account secrets/firebase.json --api-key ВАШ_FIREBASE_API_KEY --origin https://kupryakoff.github.io
```

Будет создан локальный `secrets/server.env`. Далее:

```powershell
npx -y supabase@latest login
npx -y supabase@latest link --project-ref ВАШ_SUPABASE_PROJECT_REF
npx -y supabase@latest secrets set --env-file secrets/server.env
npx -y supabase@latest functions deploy practicum-api --no-verify-jwt
```

`--no-verify-jwt` отключает проверку **Supabase JWT на шлюзе**. Входящие Firebase ID tokens функция самостоятельно проверяет через Google, затем читает активный профиль и роль. Оставлять маршруты без этой проверки нельзя. Не удаляйте код проверки Firebase при развёртывании.

Функция использует `Deno.serve` и стандартные Web API, без npm-зависимостей. Папка с файлами `core.mjs`, `google.mjs`, `index.ts` должна попадать в один deployment. В случае ошибки JSON-конфигурации проверьте, что CLI сохранил `FIREBASE_SERVICE_ACCOUNT_JSON` как строку JSON с исходными `\n` в private key, а не с заменой их на пробелы. Значения секретов не логируйте.

Адрес функции:

```text
https://PROJECT_REF.supabase.co/functions/v1/practicum-api
```

Маршрут `/health` отвечает объектом с `ok`, `version` и `driveConfigured`. Health проверяет запуск функции и наличие настроек Диска, но не выполняет операции Firebase/Drive и не подтверждает правильность всех токенов.

Функцию можно развернуть после настройки Firebase, до выдачи OAuth-разрешения на Google Drive. В этом случае `driveConfigured` будет `false`; вход и база продолжают работать, а создание загрузки возвращает ошибку без резервирования квоты. После добавления четырёх настроек Drive выполните повторное развёртывание функции и проверьте загрузку файла.

## 5. Дополнительные серверные ограничения

`ALLOWED_ORIGINS` содержит **origin**, без `/practicus/`. Для Pages это `https://kupryakoff.github.io`. CORS дополняет проверку авторизации, но не заменяет её. Запрос без Origin всё равно обязан иметь действительный Firebase token и разрешённый профиль.

Все данные приходят через API. Секретный IAM-ключ не должен попадать в браузер. Файлы скачиваются через API с `Content-Disposition: attachment` и `no-store`, общих публичных Drive-ссылок нет.

## 6. Публикация правил через CLI (необязательно)

Вместо ручной публикации в Firebase Console:

```powershell
npx -y firebase-tools@latest login
npx -y firebase-tools@latest deploy --only firestore:rules --project ВАШ_FIREBASE_PROJECT_ID
```

Команда не подключает Blaze. Не развёртывайте Cloud Functions for Firebase: в этой архитектуре они не используются.

## 7. Переключение интерфейса

Отредактируйте `web/config.js`:

```javascript
export const config = {
  appName: 'Практикум',
  organization: 'Иркутский энергетический колледж',
  mode: 'firebase',
  apiBase: 'https://PROJECT_REF.supabase.co/functions/v1/practicum-api',
  firebase: {
    apiKey: 'ПУБЛИЧНЫЙ_FIREBASE_API_KEY',
    authDomain: 'PROJECT_ID.firebaseapp.com',
    projectId: 'PROJECT_ID',
    appId: 'ВАШ_APP_ID',
  },
};
```

Закоммитьте только публичную конфигурацию. Секретов Google, IAM JSON и refresh token в этом файле быть не должно. После успешного workflow интерфейс переключится с демо на настоящий вход. При недоступности облачного API приложение покажет ошибку, а не переключится незаметно на демо.

## 8. Проверка в реальных условиях

1. Войдите администратором, создайте группу и тестового студента.
2. Создайте черновик, прикрепите небольшой HTML, опубликуйте.
3. В отдельном браузере/профиле войдите студентом. Проверьте назначение и просмотр HTML.
4. Загрузите DOCX, убедитесь, что файл появился на вашем Диске и у преподавателя.
5. Скачайте и откройте файл; выставьте оценку, проверьте её в кабинете студента.
6. Верните на доработку, повторно отправьте файл, проверьте сброс старой оценки.
7. На файле больше 4 МиБ прервите сеть, восстановите соединение и повторно выберите тот же файл. Проверьте продолжение и отсутствие повторной сдачи.
8. Убедитесь, что студент другой группы и другой преподаватель не видят чужие работы.
9. Повторите проверку из сети колледжа и мобильной сети. Затем проверьте несколько одновременных загрузок и квоты Firebase/Supabase/Drive.

До этой проверки не считайте облачную интеграцию подтверждённой. Прототипные правила запрещают прямой клиентский доступ, а права API проверяются отдельно; перед широким запуском их нужно повторно проверить на реальном проекте.

## Официальные материалы

- Firebase Spark и Blaze: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- Firestore free quota: https://firebase.google.com/docs/firestore/pricing
- Google OAuth offline access: https://developers.google.com/identity/protocols/oauth2/web-server
- Срок refresh token в Testing: https://developers.google.com/identity/protocols/oauth2
- Drive `drive.file`: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Возобновляемые загрузки: https://developers.google.com/workspace/drive/api/guides/manage-uploads
- Supabase Free: https://supabase.com/pricing
