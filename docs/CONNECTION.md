# Состояние подключения

Обновлено 5 декабря 2026 года. Подключение ещё не завершено; интерфейс пока остаётся в демонстрационном режиме.

| Компонент | Проект | Состояние |
|---|---|---|
| GitHub Pages | KUPRYAKOFF/practicus | Опубликован |
| Firebase | practicus-iek | Spark, без платёжного аккаунта |
| Firebase Authentication | practicus-iek | Email/Password включён |
| Cloud Firestore | (default), Standard, asia-northeast3 | Создан в production mode, прямые клиентские чтения и записи запрещены |
| Supabase | piliwgnylbxaykdhzqlj, Practicus IEK | Free, ap-northeast-2, ACTIVE_HEALTHY |
| Edge Function | practicum-api | Развёрнута; health отвечает, запрос без авторизации отклоняется |
| Учётная запись сервера | practicus-api@practicus-iek.iam.gserviceaccount.com | Cloud Datastore User и Firebase Authentication Admin |
| Серверный ключ | Supabase Edge Function Secrets | Сохранён зашифрованно, в репозитории отсутствует |
| Google Drive | — | OAuth-подключение владельца пока не выполнено |
| Первый администратор | — | Учётная запись и профиль ещё не созданы |

API: `https://piliwgnylbxaykdhzqlj.supabase.co/functions/v1/practicum-api`

Проверено на развёрнутой функции:

- `/health` возвращает `ok: true` и `driveConfigured: false`.
- `/me` без Firebase token требует вход.
- JSON серверного аккаунта загружается из защищённых секретов, а не из публичного кода.

`driveConfigured` показывает наличие настроек, а не результат проверки доступа к Диску. Пока Диск не подключён, файловые операции возвращают понятную ошибку и не резервируют личную квоту. Вход и работа с базой могут проверяться независимо от подключения файлов.

Для завершения нужны OAuth Drive, первый администратор, проверка настоящей сдачи/проверки работы и переключение `web/config.js` на `mode: "firebase"`. Публичная конфигурация реальных проектов уже записана в этом файле. Секретные файлы находятся вне Git и не должны добавляться в репозиторий.
