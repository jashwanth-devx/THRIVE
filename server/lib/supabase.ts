import {
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY,
  SUPABASE_URL_ENV,
} from '../config';

/**
 * Server-only Supabase Auth helpers.
 *
 * THRIVE keeps its own signed, HTTP-only session cookie. Password checks and
 * password changes are done by Supabase Auth, and each profile stores its
 * auth_user_id so Supabase Row Level Security can identify the member.
 */

export interface SupabaseAuthUser {
  id: string;
  email?: string;
}

export function supabaseAuthConfigured(): boolean {
  return Boolean(SUPABASE_URL_ENV && SUPABASE_SECRET_KEY && SUPABASE_PUBLISHABLE_KEY);
}

function projectKey(): string {
  return SUPABASE_PUBLISHABLE_KEY || SUPABASE_SECRET_KEY;
}

function adminHeaders(): Record<string, string> {
  return {
    apikey: SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
    'Content-Type': 'application/json',
  };
}

async function readError(response: Response): Promise<{ message: string; code?: string }> {
  let text = '';
  try {
    text = await response.text();
  } catch {
    // ignore body read failure
  }
  let message = `Supabase Auth request failed (${response.status}).`;
  let code: string | undefined;
  if (text) {
    try {
      const data = JSON.parse(text) as Record<string, unknown>;
      const raw = data.error_description || data.msg || data.message || data.error;
      if (typeof raw === 'string' && raw) message = raw;
      if (typeof data.error_code === 'string') code = data.error_code;
      else if (typeof data.error === 'string') code = data.error;
    } catch {
      message = text.slice(0, 300);
    }
  }
  return { message, code };
}

/** Verify an email and password with Supabase Auth. Returns the Auth user on success. */
export async function verifySupabasePassword(email: string, password: string): Promise<SupabaseAuthUser | null> {
  if (!supabaseAuthConfigured()) throw new Error('Supabase Auth is not configured.');
  const response = await fetch(`${SUPABASE_URL_ENV}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: projectKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  if (!response.ok) {
    // Invalid credentials are a normal failed sign-in. Other failures (rate limit,
    // service outage) are surfaced so they are not reported as a wrong password.
    if ([400, 401].includes(response.status)) {
      const err = await readError(response);
      if (['invalid_credentials', 'invalid_grant', 'user_not_found', 'email_not_confirmed'].includes(err.code || '') || /invalid/i.test(err.message)) {
        return null;
      }
    }
    const err = await readError(response);
    throw new Error(`Supabase Auth sign-in failed: ${err.message}`);
  }
  const data = (await response.json()) as { access_token?: string; user?: SupabaseAuthUser };
  if (!data.user?.id) return null;
  // The API only needs to verify the password. Revoke the short-lived Auth session
  // so unused access/refresh tokens do not accumulate.
  if (data.access_token) {
    fetch(`${SUPABASE_URL_ENV}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: projectKey(), Authorization: `Bearer ${data.access_token}` },
    }).catch(() => {});
  }
  return data.user;
}

async function listAuthUsers(): Promise<SupabaseAuthUser[]> {
  if (!supabaseAuthConfigured()) throw new Error('Supabase Auth is not configured.');
  const users: SupabaseAuthUser[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const response = await fetch(`${SUPABASE_URL_ENV}/auth/v1/admin/users?page=${page}&per_page=200`, {
      method: 'GET',
      headers: adminHeaders(),
    });
    if (!response.ok) {
      const err = await readError(response);
      throw new Error(`Supabase Auth admin list failed: ${err.message}`);
    }
    const data = (await response.json()) as { users?: SupabaseAuthUser[] };
    const batch = data.users || [];
    users.push(...batch);
    if (batch.length < 200) break;
  }
  return users;
}

export async function findSupabaseUserByEmail(email: string): Promise<SupabaseAuthUser | null> {
  const users = await listAuthUsers();
  const lower = email.trim().toLowerCase();
  return users.find((u) => String(u.email || '').toLowerCase() === lower) || null;
}

export async function createSupabaseUser(
  email: string,
  password: string,
  metadata?: Record<string, unknown>
): Promise<SupabaseAuthUser> {
  if (!supabaseAuthConfigured()) throw new Error('Supabase Auth is not configured.');
  const response = await fetch(`${SUPABASE_URL_ENV}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
      email_confirm: true,
      user_metadata: metadata || {},
    }),
  });
  if (!response.ok) {
    const err = await readError(response);
    const error = new Error(err.message || 'Could not create the sign-in account.') as Error & { code?: string; status?: number };
    error.code = err.code;
    error.status = response.status;
    throw error;
  }
  const user = (await response.json()) as SupabaseAuthUser;
  if (!user?.id) throw new Error('Supabase Auth did not return a user id.');
  return user;
}

export async function updateSupabasePassword(authUserId: string, password: string): Promise<void> {
  if (!supabaseAuthConfigured()) throw new Error('Supabase Auth is not configured.');
  const response = await fetch(`${SUPABASE_URL_ENV}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify({ password }),
  });
  if (!response.ok) {
    const err = await readError(response);
    throw new Error(`Supabase Auth password update failed: ${err.message}`);
  }
}

export async function deleteSupabaseUser(authUserId: string): Promise<void> {
  if (!supabaseAuthConfigured()) throw new Error('Supabase Auth is not configured.');
  const response = await fetch(`${SUPABASE_URL_ENV}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  if (!response.ok && response.status !== 404) {
    const err = await readError(response);
    throw new Error(`Supabase Auth user delete failed: ${err.message}`);
  }
}

/** Ensure a user exists in Supabase Auth and return its id (used by first-run seed). */
export async function ensureSupabaseUser(
  email: string,
  password: string,
  metadata?: Record<string, unknown>
): Promise<SupabaseAuthUser> {
  const existing = await findSupabaseUserByEmail(email);
  if (existing) return existing;
  return createSupabaseUser(email, password, metadata);
}
