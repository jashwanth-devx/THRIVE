import fs from 'node:fs';
import path from 'node:path';

// Load .env when present (Node 20.12+ built-in).
try {
  process.loadEnvFile();
} catch {
  // No .env file is fine.
}

export const NODE_ENV = process.env.NODE_ENV || 'development';
export const IS_PROD = NODE_ENV === 'production';
export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, process.env.DATA_DIR || 'data');
export const STORAGE_DIR = path.resolve(ROOT_DIR, process.env.STORAGE_DIR || 'storage');
export const PROOFS_DIR = path.join(STORAGE_DIR, 'proofs');
export const DB_PATH = path.join(DATA_DIR, 'thrive.db');
export const DB_SCHEMA = process.env.DB_SCHEMA || '';
export const PROOF_BUCKET = process.env.PROOF_BUCKET || 'proofs';
export const AVATAR_BUCKET = process.env.AVATAR_BUCKET || 'avatars';
export const SUPABASE_URL_ENV = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
export const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
export const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const PORT = Number(process.env.PORT || (IS_PROD ? 3000 : 3001));
export const APP_URL = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
export const OCR_ENABLED = (process.env.OCR_ENABLED || 'true').toLowerCase() !== 'false';
export const PROOF_MAX_FILE_MB = Number(process.env.PROOF_MAX_FILE_MB || 8);
export const OCR_MAX_FILE_MB = Number(process.env.OCR_MAX_FILE_MB || 8);
export const COMPETITION_TZ = 'Asia/Kolkata';
export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;
export const RESET_MINUTES = 60;

export const SEED = {
  ownerEmail: (process.env.OWNER_EMAIL || 'owner@thrive.local').toLowerCase(),
  ownerPassword: process.env.OWNER_PASSWORD || '',
  ownerName: process.env.OWNER_NAME || 'Aarav Mehta',
  memberEmail: (process.env.MEMBER_EMAIL || 'riya@thrive.local').toLowerCase(),
  memberPassword: process.env.MEMBER_PASSWORD || '',
  memberName: process.env.MEMBER_NAME || 'Riya Kapoor',
  demoMemberEmail: (process.env.DEMO_MEMBER_EMAIL || 'kabir@thrive.local').toLowerCase(),
  demoMemberPassword: process.env.DEMO_MEMBER_PASSWORD || '',
  demoMemberName: process.env.DEMO_MEMBER_NAME || 'Kabir Shah',
  // Demo seeding is off by default. Enable it only with SEED_DEMO_DATA=true for local tests.
  demoData: (process.env.SEED_DEMO_DATA || 'false').toLowerCase() === 'true',
};

for (const dir of [DATA_DIR, STORAGE_DIR, PROOFS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}
