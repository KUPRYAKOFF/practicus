// Только публичная конфигурация. Секретные ключи сюда не добавлять.
export const config = {
  appName: "Практикум",
  organization: "Иркутский энергетический колледж",
  mode: "demo", // Переключить на 'firebase' после настройки серверных секретов и Google Drive.
  apiBase: "https://piliwgnylbxaykdhzqlj.supabase.co/functions/v1/practicum-api",
  firebase: {
    apiKey: "AIzaSyDP5Ey_8cJKZRFARfJUWHa2imqyS_Jm-zs",
    authDomain: "practicus-iek.firebaseapp.com",
    projectId: "practicus-iek",
    appId: "1:953515524953:web:5bb5359d4f285910d18248",
  },
};

