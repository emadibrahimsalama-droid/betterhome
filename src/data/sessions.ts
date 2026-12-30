// One active session per account.
//
// Supabase happily keeps a session on every device that ever signed in. A
// company account that changes hands (a storekeeper's phone, a shared laptop)
// should not stay open somewhere else, so the app keeps one row per account in
// active_sessions: whoever signs in last owns it, and every other open copy of
// the app sees the row change and closes itself.

import { supabase, isConfigured } from './supabase';

const SESSION_KEY = 'hasr-shamel-session';
const DEVICE_KEY = 'hasr-shamel-device';

export function mySessionId(): string {
  let id = window.localStorage.getItem(SESSION_KEY);
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    window.localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

// A device id that survives a reinstall.
//
// A random value in local storage was the obvious choice, but the storage belongs
// to the app package: installing a new APK over the old one, or clearing the
// app's data, wipes it and every sign-in then looks like a brand new device. So
// the id is derived from signals the device reports about itself and stays the
// same after the storage is gone. Two identical phones on the same browser
// version would share it, which is the trade for surviving a reinstall.
function fingerprint(): string {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const parts = [
    nav.userAgent || '',
    (nav as any).platform || '',
    (nav.languages && nav.languages.length ? nav.languages.join(',') : nav.language) || '',
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    String(nav.hardwareConcurrency || 0),
    String(nav.deviceMemory || 0),
    String(nav.maxTouchPoints || 0),
    String(window.screen ? window.screen.colorDepth : 0),
  ];
  const text = parts.join('|');
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return `fp${hash.toString(36)}`;
}

export function deviceId(): string {
  const derived = fingerprint();
  try {
    window.localStorage.setItem(DEVICE_KEY, derived);
  } catch {
    /* private mode: the derived id still works */
  }
  return derived;
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const kind = /iPhone|iPad|Android|Mobile/i.test(ua) ? 'موبايل' : 'كمبيوتر';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'متصفح';
  return `${kind} · ${browser}`;
}

function client() {
  if (!supabase || !isConfigured) throw new Error('SUPABASE_NOT_CONFIGURED');
  return supabase;
}

// Claim the account's single session. The database says whether somebody else
// held it a moment ago, which is what the owner's notification is about.
export async function startSession(sessionId: string): Promise<{ replaced: boolean }> {
  const { data, error } = await client().rpc('start_session', {
    p_session_id: sessionId,
    p_device: deviceLabel(),
    p_device_id: deviceId(),
  });
  if (error) throw error;
  const result = (data || {}) as { replaced?: boolean };
  return { replaced: Boolean(result.replaced) };
}

export async function sessionAlive(sessionId: string): Promise<boolean> {
  const { data, error } = await client().rpc('my_session_alive', { p_session_id: sessionId });
  if (error) throw error;
  return Boolean(data);
}

export async function endSession(sessionId: string): Promise<void> {
  if (!supabase || !isConfigured) return;
  await supabase.rpc('end_session', { p_session_id: sessionId });
}

// Why this copy of the app is closing itself: another device signed in, or the
// owner ended the session from the owner page.
export type SessionEnd = 'replaced' | 'ended';

// Live watch: the moment another device claims the account, this fires.
export function watchSession(userId: string, sessionId: string, onEnd: (reason: SessionEnd) => void): () => void {
  if (!supabase || !isConfigured) return () => {};
  const channel = supabase
    .channel(`session-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'active_sessions', filter: `user_id=eq.${userId}` },
      (payload: any) => {
        // the owner ended the session: the row disappears under this device
        if (payload?.eventType === 'DELETE') {
          onEnd('ended');
          return;
        }
        const next = payload?.new?.session_id;
        if (next && next !== sessionId) onEnd('replaced');
      },
    )
    .subscribe();
  return () => {
    void supabase?.removeChannel(channel);
  };
}

export interface SigninEvent {
  id: string;
  account: string | null;
  device: string | null;
  device_id: string | null;
  created_at: string;
  seen_at: string | null;
}

export async function fetchSigninEvents(limit = 20): Promise<SigninEvent[]> {
  const { data, error } = await client()
    .from('signin_events')
    .select('id, account, device, device_id, created_at, seen_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []) as SigninEvent[];
}

export async function markSigninEventsSeen(ids: string[]): Promise<void> {
  if (!supabase || !isConfigured || ids.length === 0) return;
  await supabase.from('signin_events').update({ seen_at: new Date().toISOString() }).in('id', ids);
}

// Where the owner wants to hear about a takeover. "in_app" is built in; set it
// to "telegram" here and the same events are picked up by the report script
// instead, with no new build.
export async function fetchNotifyChannel(): Promise<string> {
  try {
    const { data, error } = await client()
      .from('app_settings')
      .select('value')
      .eq('key', 'signin_notify_channel')
      .maybeSingle();
    if (error) throw error;
    return String((data as { value?: string } | null)?.value || 'in_app');
  } catch {
    return 'in_app';
  }
}
