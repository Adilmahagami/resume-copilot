import type { TailoredResumeContent } from '../types';

interface ResumePreviewProps {
  resume: TailoredResumeContent;
}

function normalizeUrl(url: string): string {
  const t = url.trim();
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

export function ResumePreview({ resume }: ResumePreviewProps) {
  const h = resume.header;
  return (
    <div className="w-full overflow-x-auto rounded-2xl border border-slate-300 bg-slate-200/70 p-2 sm:p-4">
      <div
        className="mx-auto bg-white text-slate-900 shadow-md border border-slate-200 px-6 py-6 sm:px-8 sm:py-8"
        style={{
          maxWidth: '794px',
          minWidth: '300px',
          fontFamily: '"Segoe UI", Inter, Arial, sans-serif',
          fontSize: '13px',
          lineHeight: 1.42,
        }}
      >
        <header className="border-b-2 border-slate-900 pb-2.5 mb-3">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">{h.fullName || 'Your Name'}</h2>
          {h.headline && <p className="text-sm font-medium text-slate-700 mt-0.5">{h.headline}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 mt-1.5">
            {h.email && <span className="underline">{h.email}</span>}
            {h.phone && <span>{h.phone}</span>}
            {h.location && <span>{h.location}</span>}
            {h.linkedinUrl && <a href={normalizeUrl(h.linkedinUrl)} target="_blank" rel="noreferrer" className="underline">LinkedIn</a>}
            {h.githubUrl && <a href={normalizeUrl(h.githubUrl)} target="_blank" rel="noreferrer" className="underline">GitHub</a>}
            {h.portfolioUrl && <a href={normalizeUrl(h.portfolioUrl)} target="_blank" rel="noreferrer" className="underline">Portfolio</a>}
          </div>
        </header>

        {resume.summary && (
          <section className="mt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-0.5 mb-1.5">
              Summary
            </h3>
            <p className="text-slate-800">{resume.summary}</p>
          </section>
        )}

        {resume.skillGroups.some((g) => g.items.length > 0) && (
          <section className="mt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-0.5 mb-1.5">
              Technical Skills
            </h3>
            <ul className="space-y-0.5 m-0 p-0 list-none">
              {resume.skillGroups
                .filter((g) => g.items.length > 0)
                .map((g, idx) => (
                  <li key={idx}>
                    <strong>{g.category}:</strong> {g.items.map((i) => i.name).join(', ')}
                  </li>
                ))}
            </ul>
          </section>
        )}

        {resume.experiences.length > 0 && (
          <section className="mt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-0.5 mb-1.5">
              Experience
            </h3>
            <div className="space-y-2.5">
              {resume.experiences.map((exp) => (
                <article key={exp.id}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <strong>{exp.role}</strong>
                      {exp.company ? <span className="text-slate-700"> — {exp.company}</span> : null}
                    </div>
                    <span className="text-xs text-slate-500">
                      {exp.startDate}
                      {exp.startDate && (exp.endDate || exp.isCurrent) ? ' – ' : ''}
                      {exp.isCurrent ? 'Present' : exp.endDate}
                      {exp.location ? ` · ${exp.location}` : ''}
                    </span>
                  </div>
                  {exp.bullets.length > 0 && (
                    <ul className="list-disc pl-5 mt-1 space-y-0.5 text-slate-800">
                      {exp.bullets.map((b, i) => (
                        <li key={i}>{b.text}</li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {resume.projects.length > 0 && (
          <section className="mt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-0.5 mb-1.5">
              Projects
            </h3>
            <div className="space-y-2.5">
              {resume.projects.map((proj) => (
                <article key={proj.id}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <strong>{proj.name}</strong>
                      {proj.tagline ? <span className="text-slate-700"> — {proj.tagline}</span> : null}
                    </div>
                    <span className="text-xs text-slate-600">
                      {[proj.url ? 'Live' : '', proj.repoUrl ? 'Code' : ''].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  {proj.techStack.length > 0 && (
                    <p className="text-xs text-slate-500 mt-0.5">Tech: {proj.techStack.join(', ')}</p>
                  )}
                  {proj.bullets.length > 0 && (
                    <ul className="list-disc pl-5 mt-1 space-y-0.5 text-slate-800">
                      {proj.bullets.map((b, i) => (
                        <li key={i}>{b.text}</li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {resume.education.length > 0 && (
          <section className="mt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-0.5 mb-1.5">
              Education
            </h3>
            <div className="space-y-1.5">
              {resume.education.map((edu, idx) => (
                <div key={idx} className="flex flex-wrap justify-between gap-2">
                  <div>
                    <strong>{edu.degree}{edu.field ? ` in ${edu.field}` : ''}</strong> — {edu.institution}
                  </div>
                  <span className="text-xs text-slate-500">
                    {edu.startDate}{edu.startDate && edu.endDate ? ' – ' : ''}{edu.endDate}
                    {edu.gpa ? ` · GPA: ${edu.gpa}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
