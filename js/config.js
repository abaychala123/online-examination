// Use the URL and publishable/anon key from your NEW Supabase project.
// Never put a service_role/secret key in browser code.
export const SUPABASE_URL = "https://zhffxmjirswydezlrxsq.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_KWxwWAx69QFcGxBEOwTb8A_bqDUVYOy";

export const isConfigured = () =>
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("YOUR-PROJECT") &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");