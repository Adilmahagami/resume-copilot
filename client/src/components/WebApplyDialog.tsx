import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Globe, Play, RotateCw, X } from 'lucide-react';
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
  const [error, setError] = useState<string | null>(null);
  const eventSrcRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setTargetUrl(resume?.jobUrl || '');
      setSessionId(null);
      setSession(null);
      setError(null);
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
        // ignore malformed ping
      }
    };
    es.onerror = () => {
      es.close();
    };
    return () => {
      es.close();
    };
  }, [sessionId]);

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

  async function handleResume() {
    if (!sessionId) return;
    setError(null);
    try {
      await api.post(`/api/apply/web/${sessionId}/resume`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resume autofill.');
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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="web-apply-title"
      onClose={() => {
        eventSrcRef.current?.close();
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
    >
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 id="web-apply-title" className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Globe className="size-5 text-blue-700" aria-hidden={true} />
              Browser Apply Copilot
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Opens a visible browser window on your PC, fills fields &amp; attaches your PDF, then pauses for your final review &amp; Submit.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close browser apply dialog"
            onClick={() => handleFinish(false)}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="size-4" aria-hidden={true} />
          </button>
        </div>

        {!sessionId ? (
          <form onSubmit={handleLaunch} className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="web-apply-url" className="text-sm font-medium text-slate-700">
                Job Application URL *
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
                placeholder="https://boards.greenhouse.io/company/jobs/12345"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            {error && (
              <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={launching}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <Play className="size-4" aria-hidden={true} />
                {launching ? 'Launching Browser...' : 'Open & Autofill'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Status:</span>
                <span className="rounded-full bg-blue-100 text-blue-900 px-2.5 py-0.5 uppercase">
                  {session?.state.replace(/_/g, ' ') || 'starting'}
                </span>
              </div>
              {session?.pauseReason && (
                <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  {session.pauseReason}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-slate-900 text-slate-100 p-3 max-h-48 overflow-y-auto font-mono text-xs space-y-1">
              {(session?.logs || []).map((l, i) => (
                <div key={i}>
                  <span className="text-slate-400">[{l.at.slice(11, 19)}]</span> {l.text}
                </div>
              ))}
            </div>

            {error && (
              <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              {session?.state === 'paused_auth_or_captcha' && (
                <button
                  type="button"
                  onClick={handleResume}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  <RotateCw className="size-4" aria-hidden={true} />
                  Resume Autofill
                </button>
              )}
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
                Mark as Applied
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
