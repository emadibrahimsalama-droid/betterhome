import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase, isConfigured } from '../data/supabase';

export interface AuthUser {
  id: string;
  email: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  configured: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName?: string) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  recovery: boolean;
  clearRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Members sign in with a username; auth needs an address, so the username is
// mapped to the same fixed internal address the database creates for it. An
// input that already looks like an address (the owner's) is used as it is.
export const MEMBER_EMAIL_DOMAIN = 'members.hasr.app';
export function loginEmail(value: string): string {
  const text = value.trim();
  if (!text) return text;
  return text.includes('@') ? text : `${text.toLowerCase()}@${MEMBER_EMAIL_DOMAIN}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!alive) return;
        const session = data.session;
        setUser(session?.user ? { id: session.user.id, email: session.user.email ?? null } : null);
      })
      .finally(() => alive && setLoading(false));

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ? { id: session.user.id, email: session.user.email ?? null } : null);
      // a link from the reset email signs the user in and asks for a new password
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setLoading(false);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      configured: isConfigured,
      error,
      recovery,
      clearRecovery: () => setRecovery(false),
      async signIn(email, password) {
        setError(null);
        if (!supabase) throw new Error('SUPABASE_NOT_CONFIGURED');
        const { error: err } = await supabase.auth.signInWithPassword({ email: loginEmail(email), password });
        if (err) {
          setError(err.message);
          throw err;
        }
      },
      async signUp(email, password, fullName) {
        setError(null);
        if (!supabase) throw new Error('SUPABASE_NOT_CONFIGURED');
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: fullName ? { full_name: fullName } : undefined },
        });
        if (err) {
          setError(err.message);
          throw err;
        }
        return { needsConfirmation: !data.session };
      },
      async signOut() {
        if (!supabase) return;
        await supabase.auth.signOut();
      },
      async updatePassword(password) {
        setError(null);
        if (!supabase) throw new Error('SUPABASE_NOT_CONFIGURED');
        const { error: err } = await supabase.auth.updateUser({ password });
        if (err) {
          setError(err.message);
          throw err;
        }
        setRecovery(false);
      },
      async resetPassword(email) {
        setError(null);
        if (!supabase) throw new Error('SUPABASE_NOT_CONFIGURED');
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin + window.location.pathname,
        });
        if (err) {
          setError(err.message);
          throw err;
        }
      },
    }),
    [user, loading, error, recovery],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
