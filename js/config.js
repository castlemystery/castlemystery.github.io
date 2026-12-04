// Supabase bağlantı bilgileri. Supabase panelinde: Project Settings → API Keys.
// Buraya yalnızca "Project URL" ve herkese açık "publishable" anahtar yazılır.
// Gizli (secret / service_role) anahtar ASLA buraya yazılmaz.
export const SUPABASE_URL = 'https://lpkthmkselumrqyjclpx.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_slxM7go1CrRIDzyn8GqYLA_gqZF2u5-';
export const VAPID_PUBLIC_KEY = '';    // isteğe bağlı: push bildirimleri için

export const ONLINE_READY = () => !!(SUPABASE_URL && SUPABASE_ANON_KEY);
