// Только публичная конфигурация. Секретные ключи сюда не добавлять.
export const config = {
  appName: "Практикум",
  organization: "Иркутский энергетический колледж",
  mode: "demo", // После подключения сервисов: 'firebase'.
  apiBase: "", // https://PROJECT.supabase.co/functions/v1/practicum-api
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    appId: "",
  },
};
