// 填入「那個唯一的」Supabase 專案連線資訊：Dashboard → 右上角 Connect，
// 或 Settings → API Keys。兩個網站（問卷／結果）要填同一個專案的同一組值。
// SUPABASE_URL 長相：https://abcdefghijklmnop.supabase.co（結尾不要加 /）
// SUPABASE_ANON_KEY 請填 publishable key（sb_publishable_...）；
// 舊專案若只有 Legacy API Keys，填 anon public（eyJ... 開頭）也可以。
// 這把 key 設計成公開的；真正的寫入／讀取權限由資料庫的 RPC 控制。
// 千萬不要填 service_role / secret key（sb_secret_...），那等於把整庫交給所有人。
window.APP_CONFIG = {
  SUPABASE_URL: "https://svssdnpejlzkzspliddg.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_EKX4lU7-BXb2fxiAyEGW_A_Aa5JnyPC",
  // 部署後若 repo 名稱不同，記得同步修改這裡。
  RESULTS_URL: "https://yineason0221-maker.github.io/questions-results/"
};
