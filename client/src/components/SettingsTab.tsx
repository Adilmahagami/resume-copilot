import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Mail, Save } from 'lucide-react';
import { api } from '../api';
import type { AppSettings } from '../types';

export function SettingsTab() {
  const [settings, setSettings] = useState<AppSettings>({
    geminiModel: 'gemini-3.5-flash-lite',
    paperSize: 'A4',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: '',
    smtpFromName: '',
    hasSmtpPass: false,
  });
  const [smtpPass, setSmtpPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.get<AppSettings>('/api/settings').then(setSettings).catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await api.put('/api/settings', {
        geminiModel: settings.geminiModel,
        paperSize: settings.paperSize,
        smtpHost: settings.smtpHost,
        smtpPort: Number(settings.smtpPort),
        smtpSecure: settings.smtpSecure,
        smtpUser: settings.smtpUser,
        smtpFromName: settings.smtpFromName,
        ...(smtpPass.trim() ? { smtpPass: smtpPass.trim() } : {}),
      });
      setSmtpPass('');
      const refreshed = await api.get<AppSettings>('/api/settings');
      setSettings(refreshed);
      setMsg({ ok: true, text: 'Settings saved locally.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestSmtp() {
    setTesting(true);
    setMsg(null);
    try {
      const res = await api.post<{ ok: boolean; message: string }>('/api/settings/test-smtp');
      setMsg({ ok: res.ok, text: res.message });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'SMTP verification failed.' });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Settings</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure your Gemini model, default PDF paper size, and personal SMTP email for direct email applications.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
          <h2 className="text-base font-semibold text-slate-900">AI &amp; Resume Export</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="s-model" className="text-sm font-medium text-slate-700">Gemini Model</label>
              <select
                id="s-model"
                value={settings.geminiModel}
                onChange={(e) => setSettings({ ...settings, geminiModel: e.target.value })}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2"
              >
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fast &amp; Recommended)</option>
                <option value="gemini-3.5-flash">gemini-3.5-flash (Higher Quality)</option>
                <option value="gemini-flash-latest">gemini-flash-latest</option>
                <option value="gemini-3.1-pro-preview">gemini-3.1-pro-preview (Complex Reasoning)</option>
                <option value="gemini-pro-latest">gemini-pro-latest</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="s-paper" className="text-sm font-medium text-slate-700">Default PDF Paper Size</label>
              <select
                id="s-paper"
                value={settings.paperSize}
                onChange={(e) => setSettings({ ...settings, paperSize: e.target.value as 'A4' | 'Letter' })}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2"
              >
                <option value="A4">A4 (International)</option>
                <option value="Letter">US Letter</option>
              </select>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Mail className="size-4 text-blue-700" aria-hidden={true} />
              Direct Email Application (SMTP)
            </h2>
            <button
              type="button"
              onClick={() => setSettings({ ...settings, smtpHost: 'smtp.gmail.com', smtpPort: 587, smtpSecure: false })}
              className="text-xs font-medium text-blue-700 underline"
            >
              Use Gmail Preset
            </button>
          </div>

          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
            For Gmail: turn on 2-Step Verification in your Google Account, generate a 16-character <strong>App Password</strong>,
            and paste it below. Your password is stored only in your local SQLite database.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="smtp-host" className="text-sm font-medium text-slate-700">SMTP Host</label>
              <input
                id="smtp-host"
                value={settings.smtpHost}
                onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })}
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="smtp-port" className="text-sm font-medium text-slate-700">SMTP Port</label>
              <input
                id="smtp-port"
                type="text"
                inputMode="numeric"
                value={String(settings.smtpPort)}
                onChange={(e) => setSettings({ ...settings, smtpPort: Number(e.target.value) || 587 })}
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="smtp-user" className="text-sm font-medium text-slate-700">Your Email Address</label>
              <input
                id="smtp-user"
                type="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                value={settings.smtpUser}
                onChange={(e) => setSettings({ ...settings, smtpUser: e.target.value })}
                placeholder="you@gmail.com"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="smtp-name" className="text-sm font-medium text-slate-700">Display Name</label>
              <input
                id="smtp-name"
                value={settings.smtpFromName}
                onChange={(e) => setSettings({ ...settings, smtpFromName: e.target.value })}
                placeholder="Your Full Name"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="smtp-pass" className="text-sm font-medium text-slate-700">
                App Password {settings.hasSmtpPass ? '(Saved — leave blank to keep current)' : ''}
              </label>
              <div className="flex gap-2">
                <input
                  id="smtp-pass"
                  type={showPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder={settings.hasSmtpPass ? '••••••••••••••••' : '16-character App Password'}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2"
                />
                <button
                  type="button"
                  aria-pressed={showPass}
                  aria-label={showPass ? 'Hide App Password' : 'Show App Password'}
                  onClick={() => setShowPass((v) => !v)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 text-slate-700"
                >
                  {showPass ? <EyeOff className="size-4" aria-hidden={true} /> : <Eye className="size-4" aria-hidden={true} />}
                </button>
              </div>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            <Save className="size-4" aria-hidden={true} />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>

          <button
            type="button"
            disabled={testing}
            onClick={handleTestSmtp}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CheckCircle2 className="size-4" aria-hidden={true} />
            {testing ? 'Testing SMTP...' : 'Test Email Connection'}
          </button>
        </div>

        {msg && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-4 py-2.5 text-sm font-medium ${
              msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {msg.text}
          </div>
        )}
      </form>
    </div>
  );
}
