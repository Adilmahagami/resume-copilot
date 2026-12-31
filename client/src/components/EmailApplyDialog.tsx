import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, FileText, Mail, Send, Sparkles, X } from 'lucide-react';
import { api } from '../api';
import type { ResumeDetail } from '../types';

interface EmailApplyDialogProps {
  open: boolean;
  resume: ResumeDetail | null;
  onClose: () => void;
  onExportPdfFirst: () => Promise<string | null>;
  onSent: () => Promise<void>;
}

export function EmailApplyDialog({ open, resume, onClose, onExportPdfFirst, onSent }: EmailApplyDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [tone, setTone] = useState<'concise' | 'detailed' | 'outreach'>('concise');
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const [pdfReady, setPdfReady] = useState(false);
  const [pdfFilename, setPdfFilename] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setTo(resume?.recruiterEmail || '');
      setSubject(resume ? `Application for ${resume.jobTitle} - ${resume.resumeContent.header.fullName}` : '');
      setBody('');
      setStatus(null);
      setPdfReady(Boolean(resume?.hasPdf));
      setPdfFilename(resume?.pdfFilename || '');
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
      dlg.returnValue = '';
    }
  }, [open, resume]);

  async function handleGenerateDraft() {
    if (!resume) return;
    setDrafting(true);
    setStatus(null);
    try {
      const res = await api.post<{ subject: string; body: string; keyLabel: string }>('/api/apply/email/draft', {
        resumeId: resume.id,
        tone,
      });
      setSubject(res.subject);
      setBody(res.body);
      setStatus({ ok: true, text: `Drafted email context using ${res.keyLabel}.` });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : 'Failed to generate email.' });
    } finally {
      setDrafting(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!resume) return;
    setSending(true);
    setStatus(null);
    try {
      if (!pdfReady) {
        const exportedName = await onExportPdfFirst();
        if (!exportedName) {
          throw new Error('Could not export resume PDF before sending.');
        }
        setPdfReady(true);
        setPdfFilename(exportedName);
      }

      await api.post('/api/apply/email/send', {
        resumeId: resume.id,
        to: to.trim(),
        subject: subject.trim(),
        body,
      });
      await onSent();
      setStatus({ ok: true, text: `Sent application email with ${pdfFilename || 'resume PDF'} to ${to}!` });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : 'Send failed.' });
    } finally {
      setSending(false);
    }
  }

  const looksLikeNoReply = to.trim().toLowerCase().startsWith('noreply@');

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="email-apply-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
    >
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 id="email-apply-title" className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Mail className="size-5 text-blue-700" aria-hidden={true} />
              Apply via Email
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              AI writes the email context, attaches your tailored PDF, and sends via your configured SMTP.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close email dialog"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="size-4" aria-hidden={true} />
          </button>
        </div>

        <form onSubmit={handleSend} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email-to" className="text-sm font-medium text-slate-700">
              Recipient Email (HR / Company) *
            </label>
            <input
              id="email-to"
              type="email"
              required
              autoFocus
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="careers@company.com"
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
            {looksLikeNoReply && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden={true} />
                This looks like a no-reply address. Double check the job post for an HR/recruiter email.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="flex items-center gap-2">
              <label htmlFor="email-tone" className="text-xs font-medium text-slate-700">Tone:</label>
              <select
                id="email-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value as 'concise' | 'detailed' | 'outreach')}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="concise">Concise &amp; Direct</option>
                <option value="detailed">Detailed Pitch</option>
                <option value="outreach">Warm Founder Outreach</option>
              </select>
            </div>

            <button
              type="button"
              disabled={drafting}
              onClick={handleGenerateDraft}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Sparkles className="size-3.5" aria-hidden={true} />
              {drafting ? 'Writing Context...' : 'AI Write Email Context'}
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="email-subject" className="text-sm font-medium text-slate-700">Subject *</label>
            <input
              id="email-subject"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="email-body" className="text-sm font-medium text-slate-700">Email Message *</label>
            <textarea
              id="email-body"
              required
              rows={7}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Click 'AI Write Email Context' above or write your message..."
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <span className="inline-flex items-center gap-1.5 truncate">
              <FileText className="size-4 text-blue-700 shrink-0" aria-hidden={true} />
              {pdfReady ? `Attachment: ${pdfFilename}` : 'Attachment: Tailored PDF will be exported automatically on send'}
            </span>
          </div>

          {status && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                status.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {status.text}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Send className="size-4" aria-hidden={true} />
              {sending ? 'Sending...' : 'Send Email with PDF'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
