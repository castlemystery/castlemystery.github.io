// Supabase bağlantı bilgileri. Supabase panelinde: Project Settings → API (Data API).
// Buraya yalnızca "Project URL" ve herkese açık "anon / publishable" anahtar yazılır.
// Gizli (service_role / secret) anahtar ASLA buraya yazılmaz.
export const SUPABASE_URL = '';        // örnek: https://abcdxyz.supabase.co
export const SUPABASE_ANON_KEY = '';   // örnek: eyJhbGciOi... veya sb_publishable_...
export const VAPID_PUBLIC_KEY = '';    // isteğe bağlı: push bildirimleri için

export const ONLINE_READY = () => !!(SUPABASE_URL && SUPABASE_ANON_KEY);
