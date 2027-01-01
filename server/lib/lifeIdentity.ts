import crypto from 'node:crypto';
import { get, run, tx } from '../db';
import { findProfileByEmail, type ProfileRow } from './auth';
import type { SupabaseAuthUser } from './supabase';

/** Call only after Supabase has authenticated the user. Existing profiles retain their roles. */
export function ensureLifeProfile(user: SupabaseAuthUser): ProfileRow {
  if (!user.id || !user.email) throw new Error('Authenticated identity has no email.');
  const email = user.email.trim().toLowerCase();
  return tx(() => {
    const existing = findProfileByEmail(email);
    if (existing) {
      if (existing.auth_user_id && existing.auth_user_id !== user.id) throw new Error('Identity mapping mismatch.');
      if (!existing.auth_user_id) run('UPDATE profiles SET auth_user_id=?,updated_at=now() WHERE id=?',user.id,existing.id);
      return {...existing, auth_user_id:user.id};
    }
    const id = crypto.randomUUID(), suffix = crypto.randomBytes(5).toString('hex');
    const name = email.split('@')[0].slice(0,60);
    run("INSERT INTO profiles (id,auth_user_id,email,password_hash,display_name,username,role,status,approval_status,public_profile,joined_at,updated_at) VALUES (?,?,?,'supabase-auth',?,?,'member','active','approved',0,now(),now())",
      id,user.id,email,name,'member_'+suffix);
    return get<ProfileRow>('SELECT * FROM profiles WHERE id=?',id)!;
  });
}
