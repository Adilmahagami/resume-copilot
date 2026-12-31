import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, KeyRound, PauseCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { MaskedApiKey } from '../types';

interface ApiKeysTabProps {
  keys: MaskedApiKey[];
  model: string;
  onRefresh: () => Promise<void>;
}

export function ApiKeysTab({ keys, model, onRefresh }: ApiKeysTabProps) {
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaskedApiKey | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  async function handleAddKey(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!apiKey.trim()) {
      setFeedback({ type: 'err', text: 'Paste a Google AI Studio key first.' });
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/keys', { label: label.trim(), apiKey: apiKey.trim() });
      setLabel('');
      setApiKey('');
      setShowKey(false);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'API key saved locally and added to the active pool.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save key.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(item: MaskedApiKey) {
    setFeedback(null);
    try {
      await api.patch(`/api/keys/${item.id}`, { enabled: !item.enabled });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update key.' });
    }
  }

  async function handleTest(item: MaskedApiKey) {
    setFeedback(null);
    setTestingId(item.id);
    try {
      const res = await api.post<{ ok: boolean; latencyMs: number; message: string }>(`/api/keys/${item.id}/test`);
      await onRefresh();
      setFeedback({
        type: res.ok ? 'ok' : 'err',
        text: `${item.label}: ${res.message} (${res.latencyMs} ms)`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Key test failed.' });
    } finally {
      setTestingId(null);
    }
  }

  function openDeleteConfirm(item: MaskedApiKey) {
    setDeleteTarget(item);
    deleteDialogRef.current?.showModal();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/keys/${deleteTarget.id}`);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Removed "${deleteTarget.label}".` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      if (deleteDialogRef.current) {
        deleteDialogRef.current.close();
        deleteDialogRef.current.returnValue = '';
      }
      setDeleteTarget(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Google AI Studio API Keys</h1>
          <p className="text-sm text-slate-600 mt-1">
            All enabled keys run simultaneously in parallel and automatically fail over on rate limits. Model:{' '}
            <code className="rounded bg-slate-200 px-1.5 py-0.5 text-xs">{model}</code>
          </p>
        </div>
      </div>

      {/* Quota notice */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-4 text-sm text-blue-950">
        <p className="font-semibold">Tip for Multi-Key Load Balancing</p>
        <p className="mt-1 text-blue-900">
          Google enforces Gemini rate limits per Google Cloud project, not per key. For separate quotas, generate each
          key from a <strong>different Google Cloud project</strong> in Google AI Studio. Keys are stored only on your
          PC inside SQLite — never hardcoded in source code.
        </p>
      </div>

      {/* Add Key Form */}
      <form
        onSubmit={handleAddKey}
        aria-labelledby="add-key-heading"
        className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4"
      >
        <h2 id="add-key-heading" className="text-base font-semibold text-slate-900 flex items-center gap-2">
          <Plus className="size-4 text-blue-700" aria-hidden={true} />
          Add New API Key
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="key-label" className="text-sm font-medium text-slate-700">
              Key Label
            </label>
            <input
              id="key-label"
              name="label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g., Project B Key"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="key-secret" className="text-sm font-medium text-slate-700">
              Google AI Studio Key <span aria-hidden="true">*</span>
            </label>
            <div className="flex gap-2">
              <input
                id="key-secret"
                name="apiKey"
                type={showKey ? 'text' : 'password'}
                required
                minLength={12}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Paste AQ... or AIza... key"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
              <button
                type="button"
                aria-pressed={showKey}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                onClick={() => setShowKey((s) => !s)}
                className="shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-300 bg-slate-50 px-3 text-slate-700 hover:bg-slate-100"
              >
                {showKey ? <EyeOff className="size-4" aria-hidden={true} /> : <Eye className="size-4" aria-hidden={true} />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            <KeyRound className="size-4" aria-hidden={true} />
            {saving ? 'Saving...' : 'Save API Key'}
          </button>

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`text-sm font-medium ${feedback.type === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </form>

      {/* Saved Keys List (responsive card grid) */}
      <section aria-labelledby="saved-keys-heading" className="space-y-3 adaptive-container">
        <h2 id="saved-keys-heading" className="text-base font-semibold text-slate-900">
          Saved Pool Keys ({keys.length})
        </h2>

        {keys.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            No API keys saved yet. Add your first Google AI Studio key above.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {keys.map((k) => {
              const statusConfig =
                k.status === 'ready'
                  ? { badge: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: CheckCircle2, text: 'Ready' }
                  : k.status === 'cooldown'
                  ? { badge: 'bg-amber-50 text-amber-800 border-amber-200', icon: AlertTriangle, text: 'Cooldown' }
                  : k.status === 'disabled'
                  ? { badge: 'bg-slate-100 text-slate-700 border-slate-200', icon: PauseCircle, text: 'Disabled' }
                  : { badge: 'bg-red-50 text-red-800 border-red-200', icon: AlertTriangle, text: 'Error' };
              const StatusIcon = statusConfig.icon;

              return (
                <article
                  key={k.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-slate-900 truncate">{k.label}</h3>
                        <p className="text-xs font-mono text-slate-500 mt-0.5">{k.maskedKey}</p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium shrink-0 ${statusConfig.badge}`}
                      >
                        <StatusIcon className="size-3.5" aria-hidden={true} />
                        {statusConfig.text}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>Requests today: <strong>{k.requestsToday}</strong></span>
                      <span>Active calls: <strong>{k.inFlight}</strong></span>
                    </div>

                    {k.lastError && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
                        {k.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => handleTest(k)}
                      disabled={testingId === k.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className={`size-3.5 ${testingId === k.id ? 'animate-spin' : ''}`} aria-hidden={true} />
                      {testingId === k.id ? 'Testing...' : 'Test Key'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggle(k)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {k.enabled ? 'Disable' : 'Enable'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openDeleteConfirm(k)}
                      className="ml-auto inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="size-3.5" aria-hidden={true} />
                      Remove
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Native <dialog> delete confirmation */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby="delete-key-title"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <h1 id="delete-key-title" className="text-lg font-bold text-slate-900">
          Remove API key?
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Remove <strong>{deleteTarget?.label}</strong> ({deleteTarget?.maskedKey}) from your local pool?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => {
              deleteDialogRef.current?.close();
              setDeleteTarget(null);
            }}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirmDelete}
            className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Remove Key
          </button>
        </div>
      </dialog>
    </div>
  );
}
