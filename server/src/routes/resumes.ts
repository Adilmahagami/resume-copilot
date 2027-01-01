import crypto from 'node:crypto';
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, getSetting } from '../db/database.js';
import { generateTailoredResume, recomputeMatchScore } from '../services/jdTailor.js';
import { exportResumeToPdf, renderResumeHtml } from '../services/pdfRenderer.js';
import { JdAnalysisSchema, TailoredResumeContentSchema } from '../types.js';

const GenerateBody = z.object({
  jdText: z.string().min(30, 'Paste at least a short job description (30+ characters).'),
  jobUrl: z.string().default(''),
  tailoringMode: z.enum(['strict', 'ai_suggested']).default('strict'),
  paperSize: z.enum(['A4', 'Letter']).optional(),
});

const UpdateResumeBody = z.object({
  jobTitle: z.string().optional(),
  company: z.string().optional(),
  jobUrl: z.string().optional(),
  recruiterEmail: z.string().optional(),
  emailSubjectHint: z.string().optional(),
  resumeContent: TailoredResumeContentSchema,
});

function rowToResumeSummary(r: Record<string, unknown>) {
  const rawPath = String(r.pdf_path || '');
  const hasPdf = Boolean(rawPath && fs.existsSync(rawPath));
  return {
    id: String(r.id),
    jobTitle: String(r.job_title),
    company: String(r.company || ''),
    jobUrl: String(r.job_url || ''),
    recruiterEmail: String(r.recruiter_email || ''),
    emailSubjectHint: String(r.email_subject_hint || ''),
    tailoringMode: String(r.tailoring_mode),
    matchScore: Number(r.match_score || 0),
    pdfFilename: String(r.pdf_filename || ''),
    pdfPath: hasPdf ? rawPath : '',
    hasPdf,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function resumesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/resumes', async () => {
    const rows = db.prepare(`SELECT * FROM resumes ORDER BY updated_at DESC`).all() as Array<Record<string, unknown>>;
    return { resumes: rows.map(rowToResumeSummary) };
  });

  app.get<{ Params: { id: string } }>('/api/resumes/:id', async (req, reply) => {
    const row = db.prepare(`SELECT * FROM resumes WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return reply.code(404).send({ error: 'Resume not found.' });
    return {
      ...rowToResumeSummary(row),
      jdText: String(row.jd_text),
      jdAnalysis: JSON.parse(String(row.jd_analysis_json)),
      resumeContent: JSON.parse(String(row.resume_json)),
    };
  });

  app.post('/api/resumes/generate', async (req, reply) => {
    const parsed = GenerateBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid JD payload.' });
    }
    const defaultPaper = (getSetting('paper_size', 'A4') as 'A4' | 'Letter') || 'A4';
    const paperSize = parsed.data.paperSize || defaultPaper;

    try {
      const { jdAnalysis, resumeContent, workersUsed } = await generateTailoredResume({
        jdText: parsed.data.jdText,
        tailoringMode: parsed.data.tailoringMode,
        paperSize,
      });

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO resumes (id, job_title, company, job_url, recruiter_email, email_subject_hint, jd_text, tailoring_mode, match_score, jd_analysis_json, resume_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        jdAnalysis.jobTitle,
        jdAnalysis.company,
        parsed.data.jobUrl.trim(),
        jdAnalysis.recruiterEmail,
        jdAnalysis.emailSubjectHint,
        parsed.data.jdText,
        parsed.data.tailoringMode,
        jdAnalysis.matchScore,
        JSON.stringify(jdAnalysis),
        JSON.stringify(resumeContent),
        now,
        now
      );

      // Automatically create an application tracker card so user can apply via Web or Email seamlessly
      const appId = crypto.randomUUID();
      const defaultChannel = jdAnalysis.recruiterEmail && !parsed.data.jobUrl.trim() ? 'email' : 'web_form';
      db.prepare(
        `INSERT INTO applications (id, resume_id, company, job_title, channel, target_url, recruiter_email, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'saved', ?, ?)`
      ).run(
        appId,
        id,
        jdAnalysis.company,
        jdAnalysis.jobTitle,
        defaultChannel,
        parsed.data.jobUrl.trim(),
        jdAnalysis.recruiterEmail,
        now,
        now
      );

      return reply.code(201).send({
        resume: {
          id,
          jobTitle: jdAnalysis.jobTitle,
          company: jdAnalysis.company,
          jobUrl: parsed.data.jobUrl.trim(),
          recruiterEmail: jdAnalysis.recruiterEmail,
          emailSubjectHint: jdAnalysis.emailSubjectHint,
          tailoringMode: parsed.data.tailoringMode,
          matchScore: jdAnalysis.matchScore,
          pdfFilename: '',
          hasPdf: false,
          jdText: parsed.data.jdText,
          jdAnalysis,
          resumeContent,
          createdAt: now,
          updatedAt: now,
        },
        applicationId: appId,
        workersUsed,
      });
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Failed to generate resume.' });
    }
  });

  app.put<{ Params: { id: string } }>('/api/resumes/:id', async (req, reply) => {
    const existing = db.prepare(`SELECT * FROM resumes WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return reply.code(404).send({ error: 'Resume not found.' });

    const parsed = UpdateResumeBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid resume content structure.' });
    }

    const oldJd = JdAnalysisSchema.parse(JSON.parse(String(existing.jd_analysis_json)));
    const nextJd = recomputeMatchScore(oldJd, parsed.data.resumeContent);
    const now = new Date().toISOString();

    const jobTitle = parsed.data.jobTitle ?? String(existing.job_title);
    const company = parsed.data.company ?? String(existing.company || '');
    const jobUrl = parsed.data.jobUrl ?? String(existing.job_url || '');
    const recruiterEmail = parsed.data.recruiterEmail ?? String(existing.recruiter_email || '');
    const emailSubjectHint = parsed.data.emailSubjectHint ?? String(existing.email_subject_hint || '');

    db.prepare(
      `UPDATE resumes
       SET job_title = ?, company = ?, job_url = ?, recruiter_email = ?, email_subject_hint = ?,
           match_score = ?, jd_analysis_json = ?, resume_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      jobTitle,
      company,
      jobUrl,
      recruiterEmail,
      emailSubjectHint,
      nextJd.matchScore,
      JSON.stringify(nextJd),
      JSON.stringify(parsed.data.resumeContent),
      now,
      req.params.id
    );

    db.prepare(
      `UPDATE applications SET company = ?, job_title = ?, target_url = ?, recruiter_email = ?, updated_at = ? WHERE resume_id = ?`
    ).run(company, jobTitle, jobUrl, recruiterEmail, now, req.params.id);

    return {
      id: req.params.id,
      jobTitle,
      company,
      jobUrl,
      recruiterEmail,
      emailSubjectHint,
      matchScore: nextJd.matchScore,
      jdAnalysis: nextJd,
      resumeContent: parsed.data.resumeContent,
      updatedAt: now,
    };
  });

  app.post<{ Params: { id: string } }>('/api/resumes/:id/export-pdf', async (req, reply) => {
    const row = db.prepare(`SELECT * FROM resumes WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return reply.code(404).send({ error: 'Resume not found.' });

    try {
      const resumeContent = TailoredResumeContentSchema.parse(JSON.parse(String(row.resume_json)));
      const exported = await exportResumeToPdf({
        resumeId: String(row.id),
        company: String(row.company || ''),
        jobTitle: String(row.job_title || 'role'),
        resume: resumeContent,
      });

      const now = new Date().toISOString();
      db.prepare(`UPDATE resumes SET pdf_filename = ?, pdf_path = ?, updated_at = ? WHERE id = ?`).run(
        exported.filename,
        exported.fullPath,
        now,
        req.params.id
      );

      db.prepare(
        `UPDATE applications SET status = 'pdf_ready', updated_at = ? WHERE resume_id = ? AND status = 'saved'`
      ).run(now, req.params.id);

      return {
        filename: exported.filename,
        pdfPath: exported.fullPath,
        sizeBytes: exported.sizeBytes,
        downloadUrl: `/api/resumes/${req.params.id}/pdf?download=1`,
        viewUrl: `/api/resumes/${req.params.id}/pdf`,
      };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'PDF export failed.' });
    }
  });

  app.get<{ Params: { id: string }; Querystring: { download?: string } }>(
    '/api/resumes/:id/pdf',
    async (req, reply) => {
      const row = db.prepare(`SELECT pdf_filename, pdf_path FROM resumes WHERE id = ?`).get(req.params.id) as
        | { pdf_filename: string; pdf_path: string }
        | undefined;
      if (!row || !row.pdf_path || !fs.existsSync(row.pdf_path)) {
        return reply.code(404).send({ error: 'PDF not generated yet.' });
      }
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      reply.header('Content-Type', 'application/pdf');
      reply.header('Content-Disposition', `${disposition}; filename="${row.pdf_filename || 'resume.pdf'}"`);
      return reply.send(fs.createReadStream(row.pdf_path));
    }
  );

  app.get<{ Params: { id: string } }>('/api/resumes/:id/preview-html', async (req, reply) => {
    const row = db.prepare(`SELECT resume_json FROM resumes WHERE id = ?`).get(req.params.id) as
      | { resume_json: string }
      | undefined;
    if (!row) return reply.code(404).send({ error: 'Resume not found.' });
    const resumeContent = TailoredResumeContentSchema.parse(JSON.parse(row.resume_json));
    reply.type('text/html; charset=utf-8');
    return renderResumeHtml(resumeContent);
  });

  app.delete<{ Params: { id: string } }>('/api/resumes/:id', async (req) => {
    const row = db.prepare(`SELECT pdf_path FROM resumes WHERE id = ?`).get(req.params.id) as
      | { pdf_path?: string }
      | undefined;
    if (row?.pdf_path && fs.existsSync(row.pdf_path)) {
      fs.unlinkSync(row.pdf_path);
    }
    db.prepare(`DELETE FROM resumes WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });
}
