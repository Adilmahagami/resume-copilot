import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project root is two levels up from server/src/
export const PROJECT_ROOT = path.resolve(__dirname, '../..');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const EXPORTS_DIR = path.join(PROJECT_ROOT, 'exports');
export const BROWSER_PROFILE_DIR = path.join(DATA_DIR, 'browser-profile');
export const CLIENT_DIST_DIR = path.join(PROJECT_ROOT, 'client', 'dist');

const rootEnvPath = path.join(PROJECT_ROOT, '.env');
const serverEnvPath = path.join(PROJECT_ROOT, 'server', '.env');

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
} else if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath });
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(EXPORTS_DIR, { recursive: true });
fs.mkdirSync(BROWSER_PROFILE_DIR, { recursive: true });

export const ENV = {
  PORT: Number(process.env.PORT || 4173),
  HOST: process.env.HOST || '127.0.0.1',
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_SECURE: process.env.SMTP_SECURE === 'true',
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || '',
};

/**
 * Collects initial API keys from local environment variables without
 * ever hardcoding keys in source files.
 */
export function getEnvBootstrapKeys(): Array<{ label: string; apiKey: string }> {
  const collected: Array<{ label: string; apiKey: string }> = [];
  const seen = new Set<string>();

  const add = (label: string, raw?: string) => {
    const trimmed = (raw || '').trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    collected.push({ label, apiKey: trimmed });
  };

  if (process.env.GEMINI_API_KEYS) {
    process.env.GEMINI_API_KEYS.split(',')
      .map((k) => k.trim())
      .filter(Boolean)
      .forEach((k, idx) => add(`Env Key ${idx + 1}`, k));
  }

  add('Env Key (GEMINI_API_KEY)', process.env.GEMINI_API_KEY);
  for (let i = 1; i <= 10; i++) {
    add(`Env Key ${i}`, process.env[`GEMINI_API_KEY_${i}`]);
  }

  return collected;
}
