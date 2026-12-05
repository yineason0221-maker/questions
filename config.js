// 填入 Supabase 專案的連線資訊（Project Settings → API）。
// anon key 是設計成公開的；真正的寫入權限由資料庫的 RPC 控制。
window.APP_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  // 部署後若 repo 名稱不同，記得同步修改這裡。
  RESULTS_URL: "https://yineason0221-maker.github.io/questions-results/"
};
