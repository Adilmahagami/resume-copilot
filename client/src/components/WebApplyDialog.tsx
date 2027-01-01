import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Eye,
  Globe,
  Monitor,
  Play,
  Puzzle,
  RefreshCw,
  RotateCw,
  Send,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { CopilotSessionInfo, ResumeDetail } from '../types';

interface WebApplyDialogProps {
  open: boolean;
  resume: ResumeDetail | null;
  onClose: () => void;
  onExportPdfFirst: () => Promise<string | null>;
  onUpdated: () => Promise<void>;
}

export function WebApplyDialog({ open, resume, onClose, onExportPdfFirst, onUpdated }: WebApplyDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [targetUrl, setTargetUrl] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [session, setSession] = useState<CopilotSessionInfo | null>(null);
  const [launching, setLaunching] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extNotice, setExtNotice] = useState<string | null>(null);
  const [extInstalled, setExtInstalled] = useState(() => Boolean(document.documentElement.dataset.resumeCopilotExt));
  const [autoSubmitExt, setAutoSubmitExt] = useState(false);
  const [copiedExtPath, setCopiedExtPath] = useState(false);
  const [fieldEdits, setFieldEdits] = useState<Record<number, string>>({});
  const eventSrcRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const onReady = () => setExtInstalled(true);
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== window || ev.data?.source !== 'resume-copilot-ext') return;
      if (ev.data.type === 'PONG_EXTENSION') {
        setExtInstalled(true);
      } else if (ev.data.type === 'OPEN_AND_FILL_RESULT') {
        if (ev.data.payload?.ok) {
          setExtNotice('Opened in your Chrome browser tab! Watch the floating Resume Copilot panel fill the form.');
        } else {
          setError(ev.data.payload?.error || 'Extension could not open the tab.');
        }
      }
    };
    window.addEventListener('resume-copilot-ext-ready', onReady);
    window.addEventListener('message', onMsg);
    window.postMessage({ source: 'resume-copilot-ui', type: 'PING_EXTENSION' }, '*');
    return () => {
      window.removeEventListener('resume-copilot-ext-ready', onReady);
      window.removeEventListener('message', onMsg);
    };
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setTargetUrl(resume?.jobUrl || '');
      setSessionId(null);
      setSession(null);
      setError(null);
      setExtNotice(null);
      setFieldEdits({});
      setExtInstalled(Boolean(document.documentElement.dataset.resumeCopilotExt));
      window.postMessage({ source: 'resume-copilot-ui', type: 'PING_EXTENSION' }, '*');
      dlg.showModal();
    } else if (!open && dlg.open) {
      eventSrcRef.current?.close();
      dlg.close();
      dlg.returnValue = '';
    }
  }, [open, resume]);

  useEffect(() => {
    if (!sessionId) return;

    const es = new EventSource(`/api/apply/web/${sessionId}/events`);
    eventSrcRef.current = es;
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as CopilotSessionInfo;
        setSession(data);
      } catch {
        // ignore keepalive / non-json
      }
    };

    // Lightweight polling fallback in case SSE buffers or user manually acts in Chromium
    const poll = setInterval(() => {
      api
        .get<{ session: CopilotSessionInfo }>(`/api/apply/web/${sessionId}`)
        .then((res) => setSession(res.session))
        .catch(() => {});
    }, 3000);

    return () => {
      clearInterval(poll);
      es.close();
    };
  }, [sessionId]);

  async function handleOpenInMyChrome() {
    if (!resume) return;
    setError(null);
    setExtNotice(null);
    if (!targetUrl.trim()) {
      setError('Enter the Google Form or job URL first.');
      return;
    }
    setLaunching(true);
    try {
      if (!resume.hasPdf) {
        const exported = await onExportPdfFirst();
        if (!exported) throw new Error('Could not export resume PDF first.');
      }
      window.postMessage(
        {
          source: 'resume-copilot-ui',
          type: 'OPEN_AND_FILL',
          payload: {
            targetUrl: targetUrl.trim(),
            resumeId: resume.id,
            autoSubmit: autoSubmitExt,
          },
        },
        window.location.origin
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to launch in Chrome.');
    } finally {
      setLaunching(false);
    }
  }

  async function handleLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (!resume) return;
    setError(null);
    setLaunching(true);
    try {
      if (!resume.hasPdf) {
        const exported = await onExportPdfFirst();
        if (!exported) throw new Error('Please export the resume PDF first.');
      }
      const res = await api.post<{ sessionId: string; session: CopilotSessionInfo }>('/api/apply/web/start', {
        resumeId: resume.id,
        targetUrl: targetUrl.trim(),
      });
      setSessionId(res.sessionId);
      setSession(res.session);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start browser copilot.');
    } finally {
      setLaunching(false);
    }
  }

  async function handleResumeScan() {
    if (!sessionId) return;
    setError(null);
    setActing(true);
    try {
      const res = await api.post<{ session: CopilotSessionInfo | null }>(`/api/apply/web/${sessionId}/resume`);
      if (res.session) setSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan/autofill page.');
    } finally {
      setActing(false);
    }
  }

  async function handleAction(payload: {
    action: 'refresh_view' | 'bring_to_front' | 'click_button' | 'fill_field';
    buttonIndex?: number;
    isSubmit?: boolean;
    fieldIndex?: number;
    value?: string;
  }) {
    if (!sessionId) return;
    setError(null);
    setActing(true);
    try {
      const res = await api.post<{ session: CopilotSessionInfo }>(`/api/apply/web/${sessionId}/action`, payload);
      setSession(res.session);
      if (res.session.state === 'completed') {
        await onUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActing(false);
    }
  }

  async function handleFinish(markApplied: boolean) {
    if (!sessionId) {
      onClose();
      return;
    }
    try {
      await api.post(`/api/apply/web/${sessionId}/close`, { markApplied });
      await onUpdated();
    } finally {
      eventSrcRef.current?.close();
      setSessionId(null);
      onClose();
    }
  }

  const isClosed = session?.state === 'closed';
  const nextButtons = (session?.detectedButtons || []).filter((b) => b.kind === 'next' || b.kind === 'apply_trigger');
  const submitButtons = (session?.detectedButtons || []).filter((b) => b.kind === 'submit');
  const screenshotSrc =
    sessionId && session?.screenshotUpdatedAt
      ? `/api/apply/web/${sessionId}/screenshot?t=${encodeURIComponent(session.screenshotUpdatedAt)}`
      : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="web-apply-title"
      onClose={() => {
        eventSrcRef.current?.close();
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="copilot-dialog rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
    >
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h1 id="web-apply-title" className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Globe className="size-5 text-blue-700 shrink-0" aria-hidden={true} />
              Browser Apply Copilot
            </h1>
            <p className="text-xs text-slate-600 mt-0.5 truncate">
              {session ? session.currentUrl : 'Watch live browser progress, autofill fields, continue steps, and confirm submission.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close browser apply dialog"
            onClick={() => handleFinish(false)}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="size-4" aria-hidden={true} />
          </button>
        </div>

        {!sessionId ? (
          <form onSubmit={handleLaunch} className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="web-apply-url" className="text-sm font-medium text-slate-700">
                Form or Job Application URL (Google Form, Greenhouse, LinkedIn, Any URL) *
              </label>
              <input
                id="web-apply-url"
                type="url"
                required
                autoFocus
                autoCorrect="off"
                autoCapitalize="none"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://docs.google.com/forms/... or https://boards.greenhouse.io/..."
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            {/* Mode 1: Real Signed-In Chrome Browser Extension */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-blue-950">
                  <Puzzle className="size-4 text-blue-700" aria-hidden={true} />
                  Option 1: Your Real Signed-In Chrome Browser (Recommended)
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    extInstalled ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {extInstalled ? 'Extension Connected' : '1-Time Setup Needed'}
                </span>
              </div>

              {extInstalled ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-blue-900">
                    Opens in your current Chrome browser with all your existing Google/LinkedIn logins—watch it fill every field live and click Next/Submit right on the page.
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-blue-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSubmitExt}
                      onChange={(e) => setAutoSubmitExt(e.target.checked)}
                      className="size-4 accent-blue-700"
                    />
                    Auto-click Submit right after filling fields
                  </label>
                </div>
              ) : (
                <div className="text-xs text-blue-950 space-y-1.5">
                  <p>Load the companion Chrome Extension once so autofill runs directly inside your signed-in Chrome:</p>
                  <ol className="list-decimal pl-5 space-y-0.5">
                    <li>Open <code>chrome://extensions</code> in Chrome and turn on <strong>Developer mode</strong>.</li>
                    <li>Click <strong>Load unpacked</strong> and select:</li>
                  </ol>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <code className="rounded bg-white border border-blue-200 px-2 py-1 text-[11px]">
                      C:\Users\HP\Documents\ai-resume-copilot\extension
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText('C:\\Users\\HP\\Documents\\ai-resume-copilot\\extension');
                        setCopiedExtPath(true);
                        setTimeout(() => setCopiedExtPath(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-blue-300 px-2.5 py-1 text-[11px] font-semibold text-blue-900"
                    >
                      <Copy className="size-3" aria-hidden={true} />
                      {copiedExtPath ? 'Copied!' : 'Copy Path'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {extNotice && (
              <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                {extNotice}
              </div>
            )}

            {error && (
              <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              {extInstalled && (
                <button
                  type="button"
                  disabled={launching}
                  onClick={handleOpenInMyChrome}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <Puzzle className="size-4" aria-hidden={true} />
                  {launching ? 'Opening...' : 'Open in My Chrome & Autofill'}
                </button>
              )}
              <button
                type="submit"
                disabled={launching}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <Play className="size-4" aria-hidden={true} />
                {launching ? 'Launching...' : 'Run in Playwright Window'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Status & Pause Banner */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                <div className="flex items-center gap-2">
                  <span>State:</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 uppercase ${
                      session?.state === 'completed'
                        ? 'bg-emerald-100 text-emerald-900'
                        : session?.state === 'error'
                        ? 'bg-red-100 text-red-900'
                        : session?.state === 'paused_auth_or_captcha'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-blue-100 text-blue-900'
                    }`}
                  >
                    {session?.state.replace(/_/g, ' ') || 'starting'}
                  </span>
                </div>

                {!isClosed && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleAction({ action: 'refresh_view' })}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Eye className="size-3.5" aria-hidden={true} />
                      Refresh View
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleAction({ action: 'bring_to_front' })}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Monitor className="size-3.5" aria-hidden={true} />
                      Focus Browser Window
                    </button>
                  </div>
                )}
              </div>

              {session?.pauseReason && (
                <p className="text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  {session.pauseReason}
                </p>
              )}
            </div>

            {/* Split Live Browser Preview + Filled Fields & Logs */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left: Live Screenshot Preview */}
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-semibold">Live Browser View</span>
                  {session?.pageTitle && <span className="truncate max-w-[65%]">{session.pageTitle}</span>}
                </div>
                <div className="rounded-xl border border-slate-300 bg-slate-100 overflow-hidden aspect-video flex items-center justify-center">
                  {screenshotSrc ? (
                    <img
                      src={screenshotSrc}
                      alt="Live browser application screen"
                      className="w-full h-full object-contain bg-white"
                    />
                  ) : (
                    <span className="text-xs text-slate-500 p-6 text-center">
                      Capturing initial browser view...
                    </span>
                  )}
                </div>

                {/* Action Bar directly beneath live view for user Continue / Submit */}
                {!isClosed && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2">
                    <p className="text-xs font-semibold text-blue-950">Continue / Submit Controls</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={acting}
                        onClick={handleResumeScan}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                      >
                        <RotateCw className={`size-3.5 ${acting ? 'animate-spin' : ''}`} aria-hidden={true} />
                        Scan &amp; Autofill This Page
                      </button>

                      {nextButtons.map((btn) => (
                        <button
                          key={`next-${btn.index}`}
                          type="button"
                          disabled={acting}
                          onClick={() => handleAction({ action: 'click_button', buttonIndex: btn.index, isSubmit: false })}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                        >
                          <ArrowRight className="size-3.5" aria-hidden={true} />
                          Continue: {btn.text}
                        </button>
                      ))}

                      {submitButtons.map((btn) => (
                        <button
                          key={`sub-${btn.index}`}
                          type="button"
                          disabled={acting}
                          onClick={() => handleAction({ action: 'click_button', buttonIndex: btn.index, isSubmit: true })}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          <Send className="size-3.5" aria-hidden={true} />
                          Confirm &amp; Submit ({btn.text})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Filled Fields + Activity Logs */}
              <div className="lg:col-span-5 space-y-3">
                {/* Detected & Filled Fields */}
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-slate-800">
                      Detected Form Fields ({session?.filledFields?.length || 0})
                    </h2>
                    <button
                      type="button"
                      disabled={acting || isClosed}
                      onClick={() => handleAction({ action: 'refresh_view' })}
                      className="text-[11px] font-medium text-blue-700 inline-flex items-center gap-1"
                    >
                      <RefreshCw className="size-3" aria-hidden={true} /> Sync
                    </button>
                  </div>

                  {!session?.filledFields || session.filledFields.length === 0 ? (
                    <p className="text-xs text-slate-500">No form fields scanned yet on this screen.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                      {session.filledFields.map((f, idx) => (
                        <div key={`${f.index}-${idx}`} className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800 truncate">{f.label}</span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                f.status === 'uploaded'
                                  ? 'bg-blue-100 text-blue-800'
                                  : f.status === 'filled'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {f.status}
                            </span>
                          </div>
                          {f.value && <p className="text-slate-600 truncate">{f.value}</p>}
                          {f.index >= 0 && !isClosed && (
                            <div className="flex gap-1.5 pt-0.5">
                              <input
                                type="text"
                                aria-label={`Value for ${f.label}`}
                                value={fieldEdits[f.index] ?? f.value}
                                onChange={(e) => setFieldEdits({ ...fieldEdits, [f.index]: e.target.value })}
                                placeholder="Type custom answer..."
                                className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                disabled={acting}
                                onClick={() =>
                                  handleAction({
                                    action: 'fill_field',
                                    fieldIndex: f.index,
                                    value: fieldEdits[f.index] ?? f.value,
                                  })
                                }
                                className="rounded-md bg-slate-800 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-900"
                              >
                                Fill
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Activity Logs */}
                <div className="space-y-1">
                  <h2 className="text-xs font-semibold text-slate-700">Live Activity Log</h2>
                  <div className="rounded-xl bg-slate-900 text-slate-100 p-3 max-h-40 overflow-y-auto font-mono text-[11px] space-y-1">
                    {(session?.logs || []).map((l, i) => (
                      <div key={i}>
                        <span className="text-slate-400">[{l.at.slice(11, 19)}]</span> {l.text}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {error && (
              <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleFinish(false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Close Browser
              </button>
              <button
                type="button"
                onClick={() => handleFinish(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <CheckCircle2 className="size-4" aria-hidden={true} />
                Mark as Applied &amp; Close
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
