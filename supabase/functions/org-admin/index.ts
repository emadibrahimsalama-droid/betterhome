// Member lifecycle for the company owner.
//
// Creating an account, replacing a password, banning and deleting all need the
// service role key, which must never reach the browser. This function is the
// only place it is used: it checks the caller's own token, confirms the caller
// is an owner of a company, and then acts only on members of that company.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS },
  });
}

function admin(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  });
}

async function caller(req: Request) {
  const auth = req.headers.get('Authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE, Authorization: auth },
  });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  return user && user.id ? user : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'unauthorized' }, 401);

  const mine = await admin(`/rest/v1/memberships?user_id=eq.${user.id}&select=org_id,role`);
  const rows = (await mine.json().catch(() => [])) as { org_id: string; role: string }[];
  const owner = (rows || []).find((row) => row.role === 'owner');
  if (!owner) return json({ error: 'not an owner' }, 403);
  const orgId = owner.org_id;

  const body = await req.json().catch(() => ({} as any));
  const action = String(body.action || '');

  async function memberOf(targetId: string) {
    if (!targetId) return null;
    const res = await admin(`/rest/v1/memberships?org_id=eq.${orgId}&user_id=eq.${targetId}&select=user_id,role`);
    const list = (await res.json().catch(() => [])) as { user_id: string; role: string }[];
    return (list || [])[0] || null;
  }

  if (action === 'create_member') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email.includes('@')) return json({ error: 'اكتب إيميل صحيح' }, 400);
    if (password.length < 6) return json({ error: 'كلمة السر لازم 6 حروف أو أرقام على الأقل' }, 400);

    const created = await admin('/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    const data = await created.json().catch(() => ({}));
    if (!created.ok) {
      const message = data?.msg || data?.error_description || data?.message || 'could not create the account';
      return json({ error: message }, 400);
    }

    // the signup trigger adds a membership in the first company; pin it to this one
    await admin('/rest/v1/memberships?on_conflict=org_id,user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ org_id: orgId, user_id: data.id, role: 'member' }),
    });

    return json({ user_id: data.id, email });
  }

  if (action === 'set_password') {
    const target = await memberOf(String(body.user_id || ''));
    if (!target) return json({ error: 'not a member of this company' }, 404);
    if (target.role === 'owner') return json({ error: 'كلمة سر المالك مش بتتغير من هنا' }, 400);
    const password = String(body.password || '');
    if (password.length < 6) return json({ error: 'كلمة السر لازم 6 حروف أو أرقام على الأقل' }, 400);
    const res = await admin(`/auth/v1/admin/users/${target.user_id}`, {
      method: 'PUT',
      body: JSON.stringify({ password }),
    });
    if (!res.ok) return json({ error: 'could not set the password' }, 400);
    return json({ ok: true });
  }

  if (action === 'set_disabled') {
    const target = await memberOf(String(body.user_id || ''));
    if (!target) return json({ error: 'not a member of this company' }, 404);
    if (target.role === 'owner') return json({ error: 'مش ممكن توقف حساب المالك' }, 400);
    const disabled = Boolean(body.disabled);
    const res = await admin(`/auth/v1/admin/users/${target.user_id}`, {
      method: 'PUT',
      body: JSON.stringify({ ban_duration: disabled ? '876000h' : 'none' }),
    });
    if (!res.ok) return json({ error: 'could not change the account state' }, 400);
    await admin(`/rest/v1/memberships?org_id=eq.${orgId}&user_id=eq.${target.user_id}`, {
      method: 'PATCH',
      body: JSON.stringify({ disabled_at: disabled ? new Date().toISOString() : null }),
    });
    return json({ ok: true, disabled });
  }

  if (action === 'delete_member') {
    const target = await memberOf(String(body.user_id || ''));
    if (!target) return json({ error: 'not a member of this company' }, 404);
    if (target.role === 'owner') return json({ error: 'مش ممكن تمسح حساب المالك' }, 400);

    const keepProjects = body.keep_projects !== false;
    if (keepProjects) {
      // the work stays in the company: the owner takes it over
      await admin(`/rest/v1/projects?owner_id=eq.${target.user_id}&org_id=eq.${orgId}`, {
        method: 'PATCH',
        body: JSON.stringify({ owner_id: user.id }),
      });
    } else {
      await admin(`/rest/v1/projects?owner_id=eq.${target.user_id}&org_id=eq.${orgId}`, { method: 'DELETE' });
    }

    await admin(`/rest/v1/memberships?org_id=eq.${orgId}&user_id=eq.${target.user_id}`, { method: 'DELETE' });
    const res = await admin(`/auth/v1/admin/users/${target.user_id}`, { method: 'DELETE' });
    if (!res.ok) return json({ error: 'could not delete the account' }, 400);
    return json({ ok: true, kept_projects: keepProjects });
  }

  return json({ error: 'unknown action' }, 400);
});
