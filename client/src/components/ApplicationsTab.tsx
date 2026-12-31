import { useState } from 'react';
import { Download, ExternalLink, Globe, Mail, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { ApplicationRecord } from '../types';

interface ApplicationsTabProps {
  applications: ApplicationRecord[];
  onRefresh: () => Promise<void>;
}

const STATUS_LABELS: Record<ApplicationRecord['status'], string> = {
  saved: 'Saved',
  pdf_ready: 'PDF Ready',
  drafted: 'In Browser',
  applied: 'Applied',
  interview: 'Interview',
  rejected: 'Rejected',
};

export function ApplicationsTab({ applications, onRefresh }: ApplicationsTabProps) {
  const [filter, setFilter] = useState<'all' | ApplicationRecord['status']>('all');

  const filtered = filter === 'all' ? applications : applications.filter((a) => a.status === filter);

  async function updateStatus(id: string, status: ApplicationRecord['status']) {
    await api.patch(`/api/applications/${id}`, { status });
    await onRefresh();
  }

  async function removeApp(id: string) {
    await api.delete(`/api/applications/${id}`);
    await onRefresh();
  }

  return (
    <div className="space-y-5 adaptive-container">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Applications</h1>
          <p className="text-sm text-slate-600 mt-1">
            Track every resume PDF, browser form, and direct email application in one place.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="app-filter" className="text-xs font-medium text-slate-600">Filter:</label>
          <select
            id="app-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | ApplicationRecord['status'])}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="all">All ({applications.length})</option>
            {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No applications tracked yet. Generate a tailored resume in Resume Studio to get started.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filtered.map((app) => (
            <article
              key={app.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-slate-900">{app.jobTitle}</h2>
                  {app.company && <span className="text-sm text-slate-600">— {app.company}</span>}
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {app.channel === 'email' ? (
                      <>
                        <Mail className="size-3" aria-hidden={true} /> Email
                      </>
                    ) : (
                      <>
                        <Globe className="size-3" aria-hidden={true} /> Web
                      </>
                    )}
                  </span>
                  <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-xs font-medium text-blue-800">
                    {app.matchScore}% match
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  {app.recruiterEmail && <span>To: {app.recruiterEmail}</span>}
                  {app.targetUrl && (
                    <a
                      href={app.targetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 underline"
                    >
                      Job Link <ExternalLink className="size-3" aria-hidden={true} />
                    </a>
                  )}
                  {app.appliedAt && <span>Applied: {new Date(app.appliedAt).toLocaleDateString()}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {app.resumeId && app.pdfFilename && (
                  <a
                    href={`/api/resumes/${app.resumeId}/pdf?download=1`}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                  >
                    <Download className="size-3.5" aria-hidden={true} />
                    PDF
                  </a>
                )}

                <select
                  aria-label={`Application status for ${app.jobTitle}`}
                  value={app.status}
                  onChange={(e) => updateStatus(app.id, e.target.value as ApplicationRecord['status'])}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  aria-label={`Delete application ${app.jobTitle}`}
                  onClick={() => removeApp(app.id)}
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
