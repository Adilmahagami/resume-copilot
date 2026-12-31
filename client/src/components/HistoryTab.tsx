import { useState } from 'react';
import { Download, FileEdit, FileText, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { ResumeSummary } from '../types';

interface HistoryTabProps {
  resumes: ResumeSummary[];
  onOpenInStudio: (resumeId: string) => void;
  onRefresh: () => Promise<void>;
}

export function HistoryTab({ resumes, onOpenInStudio, onRefresh }: HistoryTabProps) {
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const filtered = q
    ? resumes.filter(
        (r) =>
          r.jobTitle.toLowerCase().includes(q) ||
          r.company.toLowerCase().includes(q) ||
          r.recruiterEmail.toLowerCase().includes(q)
      )
    : resumes;

  async function handleDelete(id: string) {
    await api.delete(`/api/resumes/${id}`);
    await onRefresh();
  }

  return (
    <div className="space-y-5 adaptive-container">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Resume History</h1>
          <p className="text-sm text-slate-600 mt-1">
            All previously generated tailored resumes and exported PDFs. Open any version in Studio to edit or apply.
          </p>
        </div>

        <search className="w-full sm:w-72">
          <label htmlFor="history-search" className="sr-only-focusable">
            Search resume history
          </label>
          <div className="relative flex items-center">
            <Search className="size-4 text-slate-400 absolute left-3 pointer-events-none" aria-hidden={true} />
            <input
              id="history-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search role or company..."
              className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm"
            />
          </div>
        </search>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          {resumes.length === 0
            ? 'No tailored resumes saved yet. Generate your first one in Resume Studio.'
            : 'No saved resumes match your search.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filtered.map((r) => (
            <article
              key={r.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <FileText className="size-4 text-blue-700 shrink-0" aria-hidden={true} />
                  <h2 className="font-semibold text-slate-900">{r.jobTitle}</h2>
                  {r.company && <span className="text-sm text-slate-600">— {r.company}</span>}
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    {r.matchScore}% match
                  </span>
                  <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs text-slate-700">
                    {r.tailoringMode === 'ai_suggested' ? 'AI-Assisted' : 'Strict Profile'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>Updated: {new Date(r.updatedAt).toLocaleString()}</span>
                  {r.pdfFilename && <span>PDF: {r.pdfFilename}</span>}
                  {r.recruiterEmail && <span>HR Email: {r.recruiterEmail}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenInStudio(r.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <FileEdit className="size-3.5" aria-hidden={true} />
                  Open in Studio
                </button>

                {r.hasPdf && (
                  <a
                    href={`/api/resumes/${r.id}/pdf?download=1`}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Download className="size-3.5" aria-hidden={true} />
                    PDF
                  </a>
                )}

                <button
                  type="button"
                  aria-label={`Delete resume ${r.jobTitle}`}
                  onClick={() => handleDelete(r.id)}
                  className="rounded-xl border border-red-200 bg-red-50 p-2 text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="size-3.5" aria-hidden={true} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
