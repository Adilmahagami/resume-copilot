import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  FileDown,
  Globe,
  Mail,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { ResumeDetail, ResumeSummary, TailoredResumeContent } from '../types';
import { EmailApplyDialog } from './EmailApplyDialog';
import { ResumePreview } from './ResumePreview';
import { WebApplyDialog } from './WebApplyDialog';

interface ResumeStudioTabProps {
  readyKeysCount: number;
  hasPersonalName: boolean;
  onGoToTab: (tab: 'profile' | 'keys' | 'applications') => void;
  onApplicationChanged: () => Promise<void>;
}

export function ResumeStudioTab({
  readyKeysCount,
  hasPersonalName,
  onGoToTab,
  onApplicationChanged,
}: ResumeStudioTabProps) {
  const [savedList, setSavedList] = useState<ResumeSummary[]>([]);
  const [activeResume, setActiveResume] = useState<ResumeDetail | null>(null);
  const [jdText, setJdText] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [tailoringMode, setTailoringMode] = useState<'strict' | 'ai_suggested'>('ai_suggested');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [workersUsed, setWorkersUsed] = useState<string[]>([]);
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [webModalOpen, setWebModalOpen] = useState(false);

  async function loadResumesList(selectId?: string) {
    const res = await api.get<{ resumes: ResumeSummary[] }>('/api/resumes');
    setSavedList(res.resumes);
    if (selectId) {
      const detail = await api.get<ResumeDetail>(`/api/resumes/${selectId}`);
      setActiveResume(detail);
    }
  }

  useEffect(() => {
    loadResumesList().catch(() => {});
  }, []);

  async function openSavedResume(id: string) {
    setFeedback(null);
    setWorkersUsed([]);
    const detail = await api.get<ResumeDetail>(`/api/resumes/${id}`);
    setActiveResume(detail);
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setGenerating(true);
    try {
      const res = await api.post<{ resume: ResumeDetail; workersUsed: string[] }>('/api/resumes/generate', {
        jdText,
        jobUrl,
        tailoringMode,
      });
      setActiveResume(res.resume);
      setWorkersUsed(res.workersUsed);
      await loadResumesList();
      await onApplicationChanged();
      setFeedback({
        ok: true,
        text: `Tailored resume ready (${res.resume.jdAnalysis.matchScore}% ATS keyword match). Review any highlighted AI additions before exporting.`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Generation failed.' });
    } finally {
      setGenerating(false);
    }
  }

  function updateContent(updater: (prev: TailoredResumeContent) => TailoredResumeContent) {
    if (!activeResume) return;
    setActiveResume({
      ...activeResume,
      resumeContent: updater(activeResume.resumeContent),
    });
  }

  async function handleSaveEdits(): Promise<boolean> {
    if (!activeResume) return false;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await api.put<{
        matchScore: number;
        jdAnalysis: ResumeDetail['jdAnalysis'];
        resumeContent: TailoredResumeContent;
      }>(`/api/resumes/${activeResume.id}`, {
        jobTitle: activeResume.jobTitle,
        company: activeResume.company,
        jobUrl: activeResume.jobUrl,
        recruiterEmail: activeResume.recruiterEmail,
        resumeContent: activeResume.resumeContent,
      });
      setActiveResume({
        ...activeResume,
        matchScore: res.matchScore,
        jdAnalysis: res.jdAnalysis,
        resumeContent: res.resumeContent,
      });
      await loadResumesList();
      setFeedback({ ok: true, text: 'Edits saved.' });
      return true;
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Save failed.' });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleExportPdf(): Promise<string | null> {
    if (!activeResume) return null;
    setExporting(true);
    setFeedback(null);
    try {
      const saved = await handleSaveEdits();
      if (!saved) return null;
      const res = await api.post<{ filename: string; sizeBytes: number; downloadUrl: string }>(
        `/api/resumes/${activeResume.id}/export-pdf`
      );
      setActiveResume((prev) => (prev ? { ...prev, pdfFilename: res.filename, hasPdf: true } : prev));
      await loadResumesList();
      await onApplicationChanged();
      setFeedback({ ok: true, text: `Exported PDF: ${res.filename}` });
      return res.filename;
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'PDF export failed.' });
      return null;
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Resume Studio</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Paste a job description to tailor skills, projects, and experience using your saved personal profile.
          </p>
        </div>

        {activeResume && (
          <button
            type="button"
            onClick={() => {
              setActiveResume(null);
              setFeedback(null);
              setWorkersUsed([]);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 self-start"
          >
            <Plus className="size-4" aria-hidden={true} />
            New JD
          </button>
        )}
      </div>

      {/* Helpful setup nudges */}
      {(readyKeysCount === 0 || !hasPersonalName) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <span>
            {readyKeysCount === 0
              ? 'No active Gemini API key ready in your pool.'
              : 'Your Personal Info name is still empty — fill it once so every resume reuses it automatically.'}
          </span>
          <div className="flex gap-2">
            {!hasPersonalName && (
              <button
                type="button"
                onClick={() => onGoToTab('profile')}
                className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Fill My Profile
              </button>
            )}
            {readyKeysCount === 0 && (
              <button
                type="button"
                onClick={() => onGoToTab('keys')}
                className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Open API Keys
              </button>
            )}
          </div>
        </div>
      )}

      {/* Saved Resumes Picker */}
      {savedList.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-xs font-semibold text-slate-500 shrink-0">Recent:</span>
          {savedList.slice(0, 8).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openSavedResume(r.id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                activeResume?.id === r.id
                  ? 'border-blue-700 bg-blue-50 text-blue-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {r.company ? `${r.company} · ` : ''}
              {r.jobTitle} ({r.matchScore}%)
            </button>
          ))}
        </div>
      )}

      {/* Step 1: JD Input Form when no active resume */}
      {!activeResume ? (
        <form
          onSubmit={handleGenerate}
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-5"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="jd-text" className="text-sm font-semibold text-slate-800">
              Job Description *
            </label>
            <textarea
              id="jd-text"
              required
              minLength={30}
              rows={8}
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              placeholder="Paste the full job description (skills, requirements, responsibilities, and any recruiter email address)..."
              className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="jd-url" className="text-sm font-medium text-slate-700">
                Job Application URL (optional — for Browser Copilot)
              </label>
              <input
                id="jd-url"
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                value={jobUrl}
                onChange={(e) => setJobUrl(e.target.value)}
                placeholder="https://boards.greenhouse.io/..."
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">AI Tailoring Mode</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-2.5 text-xs cursor-pointer has-[:checked]:border-blue-700 has-[:checked]:bg-blue-50">
                  <input
                    type="radio"
                    name="tailoringMode"
                    value="ai_suggested"
                    checked={tailoringMode === 'ai_suggested'}
                    onChange={() => setTailoringMode('ai_suggested')}
                    className="mt-0.5 accent-blue-700"
                  />
                  <span>
                    <strong className="block text-slate-900">AI-Suggested Additions</strong>
                    Tailors profile + suggests JD skills/projects/bullets flagged for review
                  </span>
                </label>

                <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-2.5 text-xs cursor-pointer has-[:checked]:border-blue-700 has-[:checked]:bg-blue-50">
                  <input
                    type="radio"
                    name="tailoringMode"
                    value="strict"
                    checked={tailoringMode === 'strict'}
                    onChange={() => setTailoringMode('strict')}
                    className="mt-0.5 accent-blue-700"
                  />
                  <span>
                    <strong className="block text-slate-900">Strict Profile Only</strong>
                    Uses only your saved projects, skills, and experiences
                  </span>
                </label>
              </div>
            </fieldset>
          </div>

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-4 py-2.5 text-sm font-medium ${
                feedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={generating}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            <Sparkles className="size-4" aria-hidden={true} />
            {generating ? 'Tailoring Resume with AI Pool...' : 'Generate Tailored Resume'}
          </button>
        </form>
      ) : (
        /* Step 2: Active Resume Editor + Live Preview + Export + Apply */
        <div className="space-y-5">
          {/* Action & Match Toolbar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900">
                    {activeResume.jobTitle} {activeResume.company ? `— ${activeResume.company}` : ''}
                  </h2>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    {activeResume.matchScore}% ATS Match
                  </span>
                  {workersUsed.length > 0 && (
                    <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs text-slate-600">
                      AI Keys: {workersUsed.join(' + ')}
                    </span>
                  )}
                </div>
                {activeResume.jdAnalysis.missingKeywords.length > 0 && (
                  <p className="text-xs text-slate-500 mt-1">
                    Missing JD keywords: {activeResume.jdAnalysis.missingKeywords.slice(0, 8).join(', ')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveEdits}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Save className="size-3.5" aria-hidden={true} />
                  {saving ? 'Saving...' : 'Save'}
                </button>

                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <FileDown className="size-3.5" aria-hidden={true} />
                  {exporting ? 'Exporting PDF...' : 'Save & Export PDF'}
                </button>

                {activeResume.hasPdf && (
                  <a
                    href={`/api/resumes/${activeResume.id}/pdf?download=1`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Download className="size-3.5" aria-hidden={true} />
                    Download PDF
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setEmailModalOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                    activeResume.recruiterEmail
                      ? 'bg-blue-700 text-white hover:bg-blue-800'
                      : 'border border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100'
                  }`}
                >
                  <Mail className="size-3.5" aria-hidden={true} />
                  Apply via Email
                </button>

                <button
                  type="button"
                  onClick={() => setWebModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Globe className="size-3.5" aria-hidden={true} />
                  Apply in Browser
                </button>
              </div>
            </div>

            {feedback && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                  feedback.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>

          {/* Mobile Edit vs Preview Switcher */}
          <div role="tablist" aria-label="Resume view" className="tabs-scroller border-b border-slate-200 lg:hidden">
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'edit'}
              onClick={() => setMobilePane('edit')}
              className="px-4 py-2.5 text-sm font-semibold text-slate-800"
            >
              Edit Resume
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'preview'}
              onClick={() => setMobilePane('preview')}
              className="px-4 py-2.5 text-sm font-semibold text-slate-800"
            >
              Live PDF Preview
            </button>
          </div>

          {/* Responsive Split Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Editor Column */}
            <div className={`space-y-4 ${mobilePane === 'preview' ? 'hidden lg:block' : ''}`}>
              {/* Paper Size & Target Meta */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ed-role" className="text-xs font-medium text-slate-600">Target Role</label>
                    <input
                      id="ed-role"
                      value={activeResume.jobTitle}
                      onChange={(e) => setActiveResume({ ...activeResume, jobTitle: e.target.value })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ed-company" className="text-xs font-medium text-slate-600">Company</label>
                    <input
                      id="ed-company"
                      value={activeResume.company}
                      onChange={(e) => setActiveResume({ ...activeResume, company: e.target.value })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ed-paper" className="text-xs font-medium text-slate-600">Paper Size</label>
                    <select
                      id="ed-paper"
                      value={activeResume.resumeContent.paperSize}
                      onChange={(e) =>
                        updateContent((prev) => ({ ...prev, paperSize: e.target.value as 'A4' | 'Letter' }))
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    >
                      <option value="A4">A4</option>
                      <option value="Letter">Letter</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Summary Editor */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="ed-summary" className="text-sm font-semibold text-slate-900">Summary</label>
                  {activeResume.resumeContent.summaryIsAiSuggested && (
                    <button
                      type="button"
                      onClick={() => updateContent((p) => ({ ...p, summaryIsAiSuggested: false }))}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-medium text-amber-900"
                    >
                      AI-Added · Approve <Check className="size-3" aria-hidden={true} />
                    </button>
                  )}
                </div>
                <textarea
                  id="ed-summary"
                  rows={3}
                  value={activeResume.resumeContent.summary}
                  onChange={(e) => updateContent((p) => ({ ...p, summary: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Skills Editor */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Tailored Skills</h3>
                {activeResume.resumeContent.skillGroups.map((group, gIdx) => (
                  <div key={gIdx} className="space-y-1.5 border-b border-slate-100 pb-2 last:border-0">
                    <p className="text-xs font-semibold text-slate-600">{group.category}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {group.items.map((item, iIdx) => (
                        <span
                          key={iIdx}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${
                            item.isAiSuggested
                              ? 'border-amber-300 bg-amber-50 text-amber-900'
                              : 'border-slate-200 bg-slate-50 text-slate-800'
                          }`}
                        >
                          <span>{item.name}</span>
                          {item.isAiSuggested && (
                            <button
                              type="button"
                              title="Approve AI-added skill"
                              aria-label={`Approve ${item.name}`}
                              onClick={() =>
                                updateContent((p) => ({
                                  ...p,
                                  skillGroups: p.skillGroups.map((g, gi) =>
                                    gi !== gIdx
                                      ? g
                                      : {
                                          ...g,
                                          items: g.items.map((it, ii) =>
                                            ii === iIdx ? { ...it, isAiSuggested: false } : it
                                          ),
                                        }
                                  ),
                                }))
                              }
                              className="text-amber-800 hover:text-emerald-700"
                            >
                              <Check className="size-3" aria-hidden={true} />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={() =>
                              updateContent((p) => ({
                                ...p,
                                skillGroups: p.skillGroups.map((g, gi) =>
                                  gi !== gIdx ? g : { ...g, items: g.items.filter((_, ii) => ii !== iIdx) }
                                ),
                              }))
                            }
                            className="text-slate-400 hover:text-red-600"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Experience Editor */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Experience</h3>
                {activeResume.resumeContent.experiences.map((exp, eIdx) => (
                  <div
                    key={exp.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      exp.isAiSuggested ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-slate-900">
                        {exp.role} — {exp.company}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove experience ${exp.role}`}
                        onClick={() =>
                          updateContent((p) => ({
                            ...p,
                            experiences: p.experiences.filter((_, idx) => idx !== eIdx),
                          }))
                        }
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="size-3.5" aria-hidden={true} />
                      </button>
                    </div>
                    {exp.bullets.map((b, bIdx) => (
                      <div key={bIdx} className="flex gap-2 items-start">
                        <textarea
                          rows={2}
                          value={b.text}
                          onChange={(e) =>
                            updateContent((p) => ({
                              ...p,
                              experiences: p.experiences.map((ex, idx) =>
                                idx !== eIdx
                                  ? ex
                                  : {
                                      ...ex,
                                      bullets: ex.bullets.map((bl, bi) =>
                                        bi === bIdx ? { ...bl, text: e.target.value } : bl
                                      ),
                                    }
                              ),
                            }))
                          }
                          className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs ${
                            b.isAiSuggested ? 'border-amber-300 bg-amber-50' : 'border-slate-300'
                          }`}
                        />
                        {b.isAiSuggested && (
                          <button
                            type="button"
                            aria-label="Approve AI bullet"
                            onClick={() =>
                              updateContent((p) => ({
                                ...p,
                                experiences: p.experiences.map((ex, idx) =>
                                  idx !== eIdx
                                    ? ex
                                    : {
                                        ...ex,
                                        bullets: ex.bullets.map((bl, bi) =>
                                          bi === bIdx ? { ...bl, isAiSuggested: false } : bl
                                        ),
                                      }
                                ),
                              }))
                            }
                            className="rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-900"
                          >
                            Approve
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Projects Editor */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Tailored Projects</h3>
                {activeResume.resumeContent.projects.map((proj, pIdx) => (
                  <div
                    key={proj.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      proj.isAiSuggested ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-slate-900">
                        {proj.name}
                        {proj.isAiSuggested && (
                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                            AI-Suggested
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove project ${proj.name}`}
                        onClick={() =>
                          updateContent((p) => ({
                            ...p,
                            projects: p.projects.filter((_, idx) => idx !== pIdx),
                          }))
                        }
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="size-3.5" aria-hidden={true} />
                      </button>
                    </div>
                    {proj.bullets.map((b, bIdx) => (
                      <div key={bIdx} className="flex gap-2 items-start">
                        <textarea
                          rows={2}
                          value={b.text}
                          onChange={(e) =>
                            updateContent((p) => ({
                              ...p,
                              projects: p.projects.map((pr, idx) =>
                                idx !== pIdx
                                  ? pr
                                  : {
                                      ...pr,
                                      bullets: pr.bullets.map((bl, bi) =>
                                        bi === bIdx ? { ...bl, text: e.target.value } : bl
                                      ),
                                    }
                              ),
                            }))
                          }
                          className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs ${
                            b.isAiSuggested ? 'border-amber-300 bg-amber-50' : 'border-slate-300'
                          }`}
                        />
                        {b.isAiSuggested && (
                          <button
                            type="button"
                            aria-label="Approve AI bullet"
                            onClick={() =>
                              updateContent((p) => ({
                                ...p,
                                projects: p.projects.map((pr, idx) =>
                                  idx !== pIdx
                                    ? pr
                                    : {
                                        ...pr,
                                        bullets: pr.bullets.map((bl, bi) =>
                                          bi === bIdx ? { ...bl, isAiSuggested: false } : bl
                                        ),
                                      }
                                ),
                              }))
                            }
                            className="rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-900"
                          >
                            Approve
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* Live Preview Column */}
            <div className={`${mobilePane === 'edit' ? 'hidden lg:block' : ''} lg:sticky lg:top-4`}>
              <ResumePreview resume={activeResume.resumeContent} />
            </div>
          </div>
        </div>
      )}

      <EmailApplyDialog
        open={emailModalOpen}
        resume={activeResume}
        onClose={() => setEmailModalOpen(false)}
        onExportPdfFirst={handleExportPdf}
        onSent={onApplicationChanged}
      />

      <WebApplyDialog
        open={webModalOpen}
        resume={activeResume}
        onClose={() => setWebModalOpen(false)}
        onExportPdfFirst={handleExportPdf}
        onUpdated={onApplicationChanged}
      />
    </div>
  );
}
