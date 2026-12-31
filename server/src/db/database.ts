import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, ENV, getEnvBootstrapKeys } from '../env.js';

const dbPath = path.join(DATA_DIR, 'personal.db');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    api_key TEXT NOT NULL UNIQUE,
    masked_key TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'google_ai_studio',
    enabled INTEGER NOT NULL DEFAULT 1,
    requests_today INTEGER NOT NULL DEFAULT 0,
    requests_date TEXT NOT NULL DEFAULT '',
    last_used_at TEXT,
    last_error TEXT,
    cooldown_until TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS profile (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    headline TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    linkedin_url TEXT NOT NULL DEFAULT '',
    github_url TEXT NOT NULL DEFAULT '',
    portfolio_url TEXT NOT NULL DEFAULT '',
    target_roles_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS experiences (
    id TEXT PRIMARY KEY,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    is_current INTEGER NOT NULL DEFAULT 0,
    bullets_json TEXT NOT NULL DEFAULT '[]',
    tech_stack_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tagline TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    repo_url TEXT NOT NULL DEFAULT '',
    tech_stack_json TEXT NOT NULL DEFAULT '[]',
    bullets_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS skills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    level TEXT NOT NULL DEFAULT 'Intermediate',
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS education (
    id TEXT PRIMARY KEY,
    institution TEXT NOT NULL,
    degree TEXT NOT NULL,
    field TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    gpa TEXT NOT NULL DEFAULT '',
    highlights_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS qa_defaults (
    id TEXT PRIMARY KEY,
    question_key TEXT NOT NULL UNIQUE,
    question_label TEXT NOT NULL,
    answer TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS resumes (
    id TEXT PRIMARY KEY,
    job_title TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    job_url TEXT NOT NULL DEFAULT '',
    recruiter_email TEXT NOT NULL DEFAULT '',
    email_subject_hint TEXT NOT NULL DEFAULT '',
    jd_text TEXT NOT NULL,
    tailoring_mode TEXT NOT NULL DEFAULT 'strict',
    match_score INTEGER NOT NULL DEFAULT 0,
    jd_analysis_json TEXT NOT NULL,
    resume_json TEXT NOT NULL,
    pdf_filename TEXT NOT NULL DEFAULT '',
    pdf_path TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY,
    resume_id TEXT,
    company TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'web_form',
    target_url TEXT NOT NULL DEFAULT '',
    recruiter_email TEXT NOT NULL DEFAULT '',
    email_subject TEXT NOT NULL DEFAULT '',
    email_body TEXT NOT NULL DEFAULT '',
    screening_answers_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'saved',
    notes TEXT NOT NULL DEFAULT '',
    applied_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE SET NULL
  );
`);

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (s.length <= 8) return '****';
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret.trim()).digest('hex').slice(0, 16);
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function seedDefaults(): void {
  const now = new Date().toISOString();

  // Single personal profile row
  db.prepare(
    `INSERT OR IGNORE INTO profile (id, updated_at) VALUES ('default', ?)`
  ).run(now);

  // Common reusable screening Q&A defaults
  const defaultQa: Array<[string, string, string]> = [
    ['work_authorization', 'Are you legally authorized to work in this location?', 'Yes'],
    ['sponsorship', 'Will you now or in the future require visa sponsorship?', 'No'],
    ['notice_period', 'Notice period / Earliest start date', 'Immediate / 2 weeks'],
    ['relocation', 'Are you open to relocation or hybrid work?', 'Yes'],
    ['expected_salary', 'Expected compensation / salary', 'Negotiable based on total package'],
    ['years_experience', 'Total years of relevant experience', ''],
  ];

  const insertQa = db.prepare(
    `INSERT OR IGNORE INTO qa_defaults (id, question_key, question_label, answer, updated_at) VALUES (?, ?, ?, ?, ?)`
  );
  for (const [qKey, qLabel, qAnswer] of defaultQa) {
    insertQa.run(crypto.randomUUID(), qKey, qLabel, qAnswer, now);
  }

  // Bootstrap default settings from ENV if not set in DB yet
  const envDefaults: Array<[string, string]> = [
    ['gemini_model', ENV.GEMINI_MODEL],
    ['paper_size', 'A4'],
    ['smtp_host', ENV.SMTP_HOST],
    ['smtp_port', String(ENV.SMTP_PORT)],
    ['smtp_secure', String(ENV.SMTP_SECURE)],
    ['smtp_user', ENV.SMTP_USER],
    ['smtp_pass', ENV.SMTP_PASS],
    ['smtp_from_name', ENV.SMTP_FROM_NAME],
  ];
  const insertSetting = db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`);
  for (const [k, v] of envDefaults) {
    insertSetting.run(k, v);
  }
  db.prepare(
    `UPDATE settings SET value = 'gemini-3.5-flash-lite' WHERE key = 'gemini_model' AND value IN ('gemini-2.5-flash', 'gemini-2.0-flash')`
  ).run();

  // Seed keys from .env only once per key hash so user deletion in UI stays deleted
  const seenHashesRaw = getSetting('bootstrapped_key_hashes', '[]');
  let seenHashes: string[] = [];
  try {
    seenHashes = JSON.parse(seenHashesRaw) as string[];
  } catch {
    seenHashes = [];
  }
  const seenSet = new Set(seenHashes);
  let updatedSeen = false;

  const insertKey = db.prepare(
    `INSERT OR IGNORE INTO api_keys (id, label, api_key, masked_key, provider, enabled, requests_today, requests_date, created_at)
     VALUES (?, ?, ?, ?, 'google_ai_studio', 1, 0, ?, ?)`
  );
  const today = now.slice(0, 10);

  for (const item of getEnvBootstrapKeys()) {
    const h = hashSecret(item.apiKey);
    if (seenSet.has(h)) continue;
    insertKey.run(crypto.randomUUID(), item.label, item.apiKey, maskSecret(item.apiKey), today, now);
    seenSet.add(h);
    updatedSeen = true;
  }

  if (updatedSeen) {
    setSetting('bootstrapped_key_hashes', JSON.stringify(Array.from(seenSet)));
  }
}

seedDefaults();
