import fs from 'node:fs';
import path from 'node:path';
import { EXPORTS_DIR } from '../env.js';
import type { TailoredResumeContent } from '../types.js';
import { launchHeadlessBrowser } from './browserLauncher.js';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function renderResumeHtml(resume: TailoredResumeContent): string {
  const h = resume.header;
  const contactParts: string[] = [];
  if (h.email) contactParts.push(`<a href="mailto:${esc(h.email)}">${esc(h.email)}</a>`);
  if (h.phone) contactParts.push(`<span>${esc(h.phone)}</span>`);
  if (h.location) contactParts.push(`<span>${esc(h.location)}</span>`);
  if (h.linkedinUrl) {
    const u = normalizeUrl(h.linkedinUrl);
    contactParts.push(`<a href="${esc(u)}">LinkedIn</a>`);
  }
  if (h.githubUrl) {
    const u = normalizeUrl(h.githubUrl);
    contactParts.push(`<a href="${esc(u)}">GitHub</a>`);
  }
  if (h.portfolioUrl) {
    const u = normalizeUrl(h.portfolioUrl);
    contactParts.push(`<a href="${esc(u)}">Portfolio</a>`);
  }

  const skillsHtml =
    resume.skillGroups.length > 0
      ? `<section class="section">
           <h2>Technical Skills</h2>
           <ul class="skills-list">
             ${resume.skillGroups
               .filter((g) => g.items.length > 0)
               .map(
                 (g) =>
                   `<li><strong>${esc(g.category)}:</strong> ${g.items.map((i) => esc(i.name)).join(', ')}</li>`
               )
               .join('')}
           </ul>
         </section>`
      : '';

  const experienceHtml =
    resume.experiences.length > 0
      ? `<section class="section">
           <h2>Experience</h2>
           ${resume.experiences
             .map(
               (exp) => `
               <article class="entry">
                 <div class="entry-head">
                   <div>
                     <strong>${esc(exp.role)}</strong>${exp.company ? ` — <span class="muted">${esc(exp.company)}</span>` : ''}
                   </div>
                   <div class="date">${esc(exp.startDate)}${exp.startDate && (exp.endDate || exp.isCurrent) ? ' – ' : ''}${
                 exp.isCurrent ? 'Present' : esc(exp.endDate)
               }${exp.location ? ` · ${esc(exp.location)}` : ''}</div>
                 </div>
                 ${
                   exp.bullets.length > 0
                     ? `<ul class="bullets">${exp.bullets.map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul>`
                     : ''
                 }
               </article>`
             )
             .join('')}
         </section>`
      : '';

  const projectsHtml =
    resume.projects.length > 0
      ? `<section class="section">
           <h2>Projects</h2>
           ${resume.projects
             .map((proj) => {
               const links: string[] = [];
               if (proj.url) links.push(`<a href="${esc(normalizeUrl(proj.url))}">Live</a>`);
               if (proj.repoUrl) links.push(`<a href="${esc(normalizeUrl(proj.repoUrl))}">Code</a>`);
               return `
               <article class="entry">
                 <div class="entry-head">
                   <div>
                     <strong>${esc(proj.name)}</strong>${proj.tagline ? ` <span class="muted">— ${esc(proj.tagline)}</span>` : ''}
                   </div>
                   <div class="date">${links.join(' · ')}</div>
                 </div>
                 ${
                   proj.techStack.length > 0
                     ? `<div class="tech-line">Tech: ${proj.techStack.map(esc).join(', ')}</div>`
                     : ''
                 }
                 ${
                   proj.bullets.length > 0
                     ? `<ul class="bullets">${proj.bullets.map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul>`
                     : ''
                 }
               </article>`;
             })
             .join('')}
         </section>`
      : '';

  const educationHtml =
    resume.education.length > 0
      ? `<section class="section">
           <h2>Education</h2>
           ${resume.education
             .map(
               (edu) => `
               <article class="entry">
                 <div class="entry-head">
                   <div>
                     <strong>${esc(edu.degree)}${edu.field ? ` in ${esc(edu.field)}` : ''}</strong> — <span class="muted">${esc(edu.institution)}</span>
                   </div>
                   <div class="date">${esc(edu.startDate)}${edu.startDate && edu.endDate ? ' – ' : ''}${esc(edu.endDate)}${
                 edu.gpa ? ` · GPA: ${esc(edu.gpa)}` : ''
               }</div>
                 </div>
               </article>`
             )
             .join('')}
         </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(h.fullName)} - Resume</title>
  <style>
    @page {
      size: ${resume.paperSize === 'Letter' ? 'letter' : 'A4'};
      margin: 12mm 14mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #ffffff;
      font-family: "Segoe UI", "Inter", Arial, Helvetica, sans-serif;
      font-size: 9.8pt;
      line-height: 1.38;
    }
    a {
      color: #0f172a;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .header {
      border-bottom: 1.5px solid #0f172a;
      padding-bottom: 6pt;
      margin-bottom: 8pt;
    }
    h1 {
      margin: 0;
      font-size: 18pt;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .headline {
      margin-top: 2pt;
      font-size: 10pt;
      color: #334155;
      font-weight: 500;
    }
    .contacts {
      margin-top: 4pt;
      font-size: 8.8pt;
      color: #334155;
      display: flex;
      flex-wrap: wrap;
      gap: 4pt 10pt;
    }
    .section {
      margin-top: 8pt;
    }
    h2 {
      margin: 0 0 4pt 0;
      font-size: 10.2pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #0f172a;
      border-bottom: 0.75px solid #cbd5e1;
      padding-bottom: 2pt;
      break-after: avoid;
    }
    p.summary {
      margin: 0;
      color: #1e293b;
    }
    .skills-list {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .skills-list li {
      margin-bottom: 2pt;
    }
    .entry {
      margin-bottom: 6pt;
      break-inside: avoid;
    }
    .entry-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8pt;
      flex-wrap: wrap;
    }
    .date {
      font-size: 8.6pt;
      color: #475569;
      white-space: nowrap;
    }
    .muted {
      color: #334155;
    }
    .tech-line {
      font-size: 8.6pt;
      color: #475569;
      margin-top: 1pt;
    }
    .bullets {
      margin: 2.5pt 0 0 14pt;
      padding: 0;
    }
    .bullets li {
      margin-bottom: 1.5pt;
      color: #1e293b;
    }
  </style>
</head>
<body>
  <header class="header">
    <h1>${esc(h.fullName)}</h1>
    ${h.headline ? `<div class="headline">${esc(h.headline)}</div>` : ''}
    ${contactParts.length > 0 ? `<div class="contacts">${contactParts.join('')}</div>` : ''}
  </header>

  ${
    resume.summary
      ? `<section class="section">
           <h2>Summary</h2>
           <p class="summary">${esc(resume.summary)}</p>
         </section>`
      : ''
  }

  ${skillsHtml}
  ${experienceHtml}
  ${projectsHtml}
  ${educationHtml}
</body>
</html>`;
}

function sanitizeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'resume'
  );
}

export async function exportResumeToPdf(params: {
  resumeId: string;
  company: string;
  jobTitle: string;
  resume: TailoredResumeContent;
}): Promise<{ filename: string; fullPath: string; sizeBytes: number }> {
  const html = renderResumeHtml(params.resume);
  const stamp = new Date().toISOString().slice(0, 10);
  const namePart = sanitizeSlug(params.resume.header.fullName || 'resume');
  const companyPart = sanitizeSlug(params.company || 'company');
  const rolePart = sanitizeSlug(params.jobTitle || 'role');
  const filename = `${namePart}-${companyPart}-${rolePart}-${stamp}-${params.resumeId.slice(0, 6)}.pdf`;
  const fullPath = path.join(EXPORTS_DIR, filename);

  const browser = await launchHeadlessBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({
      path: fullPath,
      format: params.resume.paperSize === 'Letter' ? 'Letter' : 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close();
  }

  const stat = fs.statSync(fullPath);
  return { filename, fullPath, sizeBytes: stat.size };
}
