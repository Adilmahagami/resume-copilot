import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { db, getSetting, maskSecret } from '../db/database.js';
import type { MaskedApiKey } from '../types.js';

interface DbKeyRow {
  id: string;
  label: string;
  api_key: string;
  masked_key: string;
  provider: string;
  enabled: number;
  requests_today: number;
  requests_date: string;
  last_used_at: string | null;
  last_error: string | null;
  cooldown_until: string | null;
  created_at: string;
}

interface RuntimeKeyCounters {
  inFlight: number;
  windowStartMs: number;
  requestsInMinute: number;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function isRateLimitError(err: unknown): boolean {
  const msg = getErrorMessage(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests')
  );
}

function isTransientError(err: unknown): boolean {
  const msg = getErrorMessage(err).toLowerCase();
  return msg.includes('503') || msg.includes('502') || msg.includes('unavailable') || msg.includes('overloaded');
}

export function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Unknown AI error';
  }
}

export class KeyPoolManager {
  private runtime = new Map<string, RuntimeKeyCounters>();
  private clients = new Map<string, GoogleGenAI>();
  private rrIndex = 0;

  private getCounters(id: string): RuntimeKeyCounters {
    const now = Date.now();
    let entry = this.runtime.get(id);
    if (!entry) {
      entry = { inFlight: 0, windowStartMs: now, requestsInMinute: 0 };
      this.runtime.set(id, entry);
    } else if (now - entry.windowStartMs >= 60_000) {
      entry.windowStartMs = now;
      entry.requestsInMinute = 0;
    }
    return entry;
  }

  private getClient(id: string, apiKey: string): GoogleGenAI {
    let client = this.clients.get(id);
    if (!client) {
      client = new GoogleGenAI({ apiKey });
      this.clients.set(id, client);
    }
    return client;
  }

  private fetchAllRows(): DbKeyRow[] {
    const today = todayStr();
    // Reset daily counter cleanly if date rolled over
    db.prepare(`UPDATE api_keys SET requests_today = 0, requests_date = ? WHERE requests_date != ?`).run(
      today,
      today
    );
    return db.prepare(`SELECT * FROM api_keys ORDER BY created_at ASC`).all() as unknown as DbKeyRow[];
  }

  listMaskedKeys(): MaskedApiKey[] {
    const nowMs = Date.now();
    return this.fetchAllRows().map((row) => {
      const counters = this.getCounters(row.id);
      const cooldownMs = row.cooldown_until ? Date.parse(row.cooldown_until) : 0;
      const inCooldown = cooldownMs > nowMs;

      let status: MaskedApiKey['status'] = 'ready';
      if (!row.enabled) status = 'disabled';
      else if (inCooldown) status = 'cooldown';
      else if (row.last_error) status = 'error';

      return {
        id: row.id,
        label: row.label,
        maskedKey: row.masked_key,
        provider: row.provider,
        enabled: Boolean(row.enabled),
        requestsToday: row.requests_today,
        inFlight: counters.inFlight,
        lastUsedAt: row.last_used_at,
        lastError: row.last_error,
        cooldownUntil: inCooldown ? row.cooldown_until : null,
        status,
        createdAt: row.created_at,
      };
    });
  }

  addKey(label: string, rawApiKey: string): MaskedApiKey {
    const cleanKey = rawApiKey.trim();
    if (cleanKey.length < 12) {
      throw new Error('API key looks too short. Please paste the full key from Google AI Studio.');
    }

    const existing = db.prepare(`SELECT id FROM api_keys WHERE api_key = ?`).get(cleanKey) as
      | { id: string }
      | undefined;
    if (existing) {
      throw new Error('This API key is already saved in your pool.');
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const cleanLabel = label.trim() || `Google AI Key ${this.fetchAllRows().length + 1}`;
    const masked = maskSecret(cleanKey);

    db.prepare(
      `INSERT INTO api_keys (id, label, api_key, masked_key, provider, enabled, requests_today, requests_date, created_at)
       VALUES (?, ?, ?, ?, 'google_ai_studio', 1, 0, ?, ?)`
    ).run(id, cleanLabel, cleanKey, masked, now.slice(0, 10), now);

    return this.listMaskedKeys().find((k) => k.id === id)!;
  }

  updateKey(id: string, patch: { label?: string; enabled?: boolean }): MaskedApiKey {
    const row = db.prepare(`SELECT * FROM api_keys WHERE id = ?`).get(id) as DbKeyRow | undefined;
    if (!row) {
      throw new Error('API key not found.');
    }
    const nextLabel = patch.label !== undefined ? patch.label.trim() || row.label : row.label;
    const nextEnabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled;
    db.prepare(`UPDATE api_keys SET label = ?, enabled = ?, last_error = NULL, cooldown_until = NULL WHERE id = ?`).run(
      nextLabel,
      nextEnabled,
      id
    );
    return this.listMaskedKeys().find((k) => k.id === id)!;
  }

  deleteKey(id: string): void {
    this.clients.delete(id);
    this.runtime.delete(id);
    db.prepare(`DELETE FROM api_keys WHERE id = ?`).run(id);
  }

  private pickNextKey(excludeIds: Set<string>): DbKeyRow | null {
    const nowMs = Date.now();
    const allEnabled = this.fetchAllRows().filter((r) => r.enabled === 1 && !excludeIds.has(r.id));
    if (allEnabled.length === 0) return null;

    const healthy = allEnabled.filter((r) => {
      if (!r.cooldown_until) return true;
      return Date.parse(r.cooldown_until) <= nowMs;
    });

    const candidates = healthy.length > 0 ? healthy : allEnabled;

    // Sort by: fewest concurrent in-flight calls -> fewest RPM -> round-robin rotation
    const scored = candidates.map((row, idx) => {
      const counters = this.getCounters(row.id);
      const rotatedRank = (idx - (this.rrIndex % candidates.length) + candidates.length) % candidates.length;
      return { row, counters, rotatedRank };
    });

    scored.sort((a, b) => {
      if (a.counters.inFlight !== b.counters.inFlight) {
        return a.counters.inFlight - b.counters.inFlight;
      }
      if (a.counters.requestsInMinute !== b.counters.requestsInMinute) {
        return a.counters.requestsInMinute - b.counters.requestsInMinute;
      }
      return a.rotatedRank - b.rotatedRank;
    });

    this.rrIndex = (this.rrIndex + 1) % Math.max(1, candidates.length);
    return scored[0].row;
  }

  async runWithPool<T>(
    executor: (client: GoogleGenAI, model: string, keyId: string, label: string) => Promise<T>
  ): Promise<{ result: T; keyId: string; keyLabel: string }> {
    const enabledRows = this.fetchAllRows().filter((r) => r.enabled === 1);
    if (enabledRows.length === 0) {
      throw new Error('No enabled API keys found. Add and enable a Google AI Studio key in the API Keys tab.');
    }

    const model = getSetting('gemini_model', 'gemini-3.5-flash-lite');
    const tried = new Set<string>();
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < enabledRows.length; attempt++) {
      const picked = this.pickNextKey(tried);
      if (!picked) break;
      tried.add(picked.id);

      const counters = this.getCounters(picked.id);
      counters.inFlight += 1;
      counters.requestsInMinute += 1;

      try {
        const client = this.getClient(picked.id, picked.api_key);
        const result = await executor(client, model, picked.id, picked.label);
        const now = new Date().toISOString();
        db.prepare(
          `UPDATE api_keys
           SET requests_today = requests_today + 1, requests_date = ?, last_used_at = ?, last_error = NULL, cooldown_until = NULL
           WHERE id = ?`
        ).run(todayStr(), now, picked.id);

        return { result, keyId: picked.id, keyLabel: picked.label };
      } catch (err) {
        lastErr = err;
        const msg = getErrorMessage(err).slice(0, 400);
        if (isRateLimitError(err)) {
          const cooldownUntil = new Date(Date.now() + 60_000).toISOString();
          db.prepare(`UPDATE api_keys SET cooldown_until = ?, last_error = ? WHERE id = ?`).run(
            cooldownUntil,
            `Rate limited (auto-cooldown 60s): ${msg}`,
            picked.id
          );
          continue;
        }
        if (isTransientError(err)) {
          const cooldownUntil = new Date(Date.now() + 15_000).toISOString();
          db.prepare(`UPDATE api_keys SET cooldown_until = ?, last_error = ? WHERE id = ?`).run(
            cooldownUntil,
            `Temporary error (cooldown 15s): ${msg}`,
            picked.id
          );
          continue;
        }
        db.prepare(`UPDATE api_keys SET last_error = ? WHERE id = ?`).run(msg, picked.id);
        // If multiple keys exist and one fails auth/config, try remaining keys before surfacing error
        continue;
      } finally {
        counters.inFlight = Math.max(0, counters.inFlight - 1);
      }
    }

    throw new Error(`All enabled API keys failed. Last error: ${getErrorMessage(lastErr)}`);
  }

  async generateText(prompt: string, systemInstruction?: string): Promise<{ text: string; keyLabel: string }> {
    const { result, keyLabel } = await this.runWithPool(async (client, model) => {
      const response = await client.models.generateContent({
        model,
        contents: prompt,
        config: systemInstruction ? { systemInstruction } : undefined,
      });
      return response.text || '';
    });
    return { text: result, keyLabel };
  }

  async generateJson<T>(
    prompt: string,
    schemaValidate: (parsed: unknown) => T,
    systemInstruction?: string
  ): Promise<{ data: T; keyLabel: string }> {
    const { result, keyLabel } = await this.runWithPool(async (client, model) => {
      const response = await client.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          ...(systemInstruction ? { systemInstruction } : {}),
        },
      });
      const rawText = (response.text || '').trim();
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      return schemaValidate(parsed);
    });
    return { data: result, keyLabel };
  }

  async testKeyById(id: string): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
    const row = db.prepare(`SELECT * FROM api_keys WHERE id = ?`).get(id) as DbKeyRow | undefined;
    if (!row) {
      throw new Error('API key not found.');
    }
    const model = getSetting('gemini_model', 'gemini-3.5-flash-lite');
    const started = Date.now();
    try {
      const client = new GoogleGenAI({ apiKey: row.api_key });
      const res = await client.models.generateContent({
        model,
        contents: 'Respond with exactly: OK',
      });
      const latencyMs = Date.now() - started;
      const reply = (res.text || '').trim();
      db.prepare(`UPDATE api_keys SET last_error = NULL, cooldown_until = NULL, last_used_at = ? WHERE id = ?`).run(
        new Date().toISOString(),
        id
      );
      return { ok: true, latencyMs, model, message: `Verified (${reply.slice(0, 32)})` };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = getErrorMessage(err);
      db.prepare(`UPDATE api_keys SET last_error = ? WHERE id = ?`).run(msg.slice(0, 400), id);
      return { ok: false, latencyMs, model, message: msg };
    }
  }
}

export const keyPool = new KeyPoolManager();
