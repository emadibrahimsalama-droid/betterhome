import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(
  url && anonKey && /^https:\/\/.+\.supabase\.co$/.test(url) && !url.includes('your-project'),
);

// Only the anon key ships to the browser. Row level security decides what a
// signed-in user can read or write; the service role key never leaves the
// server and is not part of this app.
export const supabase = isConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'hasr-shamel-auth',
      },
    })
  : null;
