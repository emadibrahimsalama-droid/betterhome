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
        // the two apps live on the same site (…github.io/hasr-shamel and
        // …github.io/betterhome), so each edition keeps its own stored session;
        // one shared key made the second app open signed in with a login that
        // belongs to the other project
        storageKey: `hasr-shamel-auth-${import.meta.env.VITE_APP_EDITION || 'personal'}`,
      },
    })
  : null;
