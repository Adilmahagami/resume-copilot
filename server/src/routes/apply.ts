import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/database.js';
import { generateEmailApplicationDraft, sendApplicationEmail } from '../services/emailCopilot.js';
import { mapFieldsWithAi, type UniversalFieldDescriptor } from '../services/formMapper.js';
import { webApplyCopilot } from '../services/webApplyCopilot.js';
import { TailoredResumeContentSchema } from '../types.js';

const PatchAppBody = z.object({
  status: z.enum(['saved', 'pdf_ready', 'drafted', 'applied', 'interview', 'rejected']).optional(),
  notes: z.string().optional(),
  targetUrl: z.string().optional(),
  recruiterEmail: z.string().optional(),
  channel: z.enum(['web_form', 'email']).optional(),
});

const EmailDraftBody = z.object({
  resumeId: z.string().min(1),
  tone: z.enum(['concise', 'detailed', 'outreach']).default('concise'),
});

const EmailSendBody = z.object({
  resumeId: z.string().min(1),
  applicationId: z.string().optional(),
  to: z.string().email('Enter a valid recipient email address.'),
  subject: z.string().min(2, 'Email subject is required.'),
  body: z.string().min(10, 'Email body cannot be empty.'),
});

const WebStartBody = z.object({
  resumeId: z.string().min(1),
  applicationId: z.string().optional(),
  targetUrl: z.string().url('Enter a valid job application URL starting with https://'),
});

export async function applyRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/applications', async () => {
    const rows = db
      .prepare(
        `SELECT a.*, r.pdf_filename, r.pdf_path, r.match_score
         FROM applications a
         LEFT JOIN resumes r ON a.resume_id = r.id
         ORDER BY a.updated_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return {
      applications: rows.map((r) => ({
        id: String(r.id),
        resumeId: r.resume_id ? String(r.resume_id) : null,
        company: String(r.company || ''),
        jobTitle: String(r.job_title),
        channel: String(r.channel || 'web_form'),
        targetUrl: String(r.target_url || ''),
        recruiterEmail: String(r.recruiter_email || ''),
        emailSubject: String(r.email_subject || ''),
        emailBody: String(r.email_body || ''),
        status: String(r.status || 'saved'),
        notes: String(r.notes || ''),
        pdfFilename: String(r.pdf_filename || ''),
        matchScore: Number(r.match_score || 0),
        appliedAt: r.applied_at ? String(r.applied_at) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      })),
    };
  });

  app.patch<{ Params: { id: string } }>('/api/applications/:id', async (req, reply) => {
    const parsed = PatchAppBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid application update.' });
    const existing = db.prepare(`SELECT * FROM applications WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return reply.code(404).send({ error: 'Application not found.' });

    const d = parsed.data;
    const now = new Date().toISOString();
    const nextStatus = d.status ?? String(existing.status);
    const existingAppliedAt = existing.applied_at ? String(existing.applied_at) : null;
    const appliedAt = nextStatus === 'applied' && !existingAppliedAt ? now : existingAppliedAt;

    db.prepare(
      `UPDATE applications
       SET status = ?, notes = ?, target_url = ?, recruiter_email = ?, channel = ?, applied_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextStatus,
      d.notes ?? String(existing.notes || ''),
      d.targetUrl ?? String(existing.target_url || ''),
      d.recruiterEmail ?? String(existing.recruiter_email || ''),
      d.channel ?? String(existing.channel || 'web_form'),
      appliedAt,
      now,
      req.params.id
    );
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/applications/:id', async (req) => {
    db.prepare(`DELETE FROM applications WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });

  // Direct Email Application: Draft + Send with PDF Attachment
  app.post('/api/apply/email/draft', async (req, reply) => {
    const parsed = EmailDraftBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid email draft request.' });

    const resumeRow = db.prepare(`SELECT * FROM resumes WHERE id = ?`).get(parsed.data.resumeId) as
      | Record<string, unknown>
      | undefined;
    if (!resumeRow) return reply.code(404).send({ error: 'Tailored resume not found.' });

    try {
      const resume = TailoredResumeContentSchema.parse(JSON.parse(String(resumeRow.resume_json)));
      const draft = await generateEmailApplicationDraft({
        jdText: String(resumeRow.jd_text),
        company: String(resumeRow.company || ''),
        jobTitle: String(resumeRow.job_title),
        subjectHint: String(resumeRow.email_subject_hint || ''),
        tone: parsed.data.tone,
        resume,
      });
      return draft;
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Failed to draft email.' });
    }
  });

  app.post('/api/apply/email/send', async (req, reply) => {
    const parsed = EmailSendBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid email details.' });
    }
    const d = parsed.data;
    const resumeRow = db.prepare(`SELECT * FROM resumes WHERE id = ?`).get(d.resumeId) as
      | Record<string, unknown>
      | undefined;
    if (!resumeRow) return reply.code(404).send({ error: 'Tailored resume not found.' });

    try {
      const sent = await sendApplicationEmail({
        to: d.to,
        subject: d.subject,
        body: d.body,
        pdfPath: String(resumeRow.pdf_path || ''),
      });

      const now = new Date().toISOString();
      if (d.applicationId) {
        db.prepare(
          `UPDATE applications
           SET channel = 'email', recruiter_email = ?, email_subject = ?, email_body = ?, status = 'applied', applied_at = ?, updated_at = ?
           WHERE id = ?`
        ).run(d.to, d.subject, d.body, now, now, d.applicationId);
      } else {
        const existingApp = db
          .prepare(`SELECT id FROM applications WHERE resume_id = ? LIMIT 1`)
          .get(d.resumeId) as { id: string } | undefined;
        if (existingApp) {
          db.prepare(
            `UPDATE applications
             SET channel = 'email', recruiter_email = ?, email_subject = ?, email_body = ?, status = 'applied', applied_at = ?, updated_at = ?
             WHERE id = ?`
          ).run(d.to, d.subject, d.body, now, now, existingApp.id);
        } else {
          db.prepare(
            `INSERT INTO applications (id, resume_id, company, job_title, channel, recruiter_email, email_subject, email_body, status, applied_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'email', ?, ?, ?, 'applied', ?, ?, ?)`
          ).run(
            crypto.randomUUID(),
            d.resumeId,
            String(resumeRow.company || ''),
            String(resumeRow.job_title),
            d.to,
            d.subject,
            d.body,
            now,
            now,
            now
          );
        }
      }

      return { ok: true, messageId: sent.messageId };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Failed to send email.' });
    }
  });

  // Playwright Browser Apply Copilot
  app.post('/api/apply/web/start', async (req, reply) => {
    const parsed = WebStartBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Valid job URL required.' });
    }
    const d = parsed.data;
    const resumeRow = db.prepare(`SELECT * FROM resumes WHERE id = ?`).get(d.resumeId) as
      | Record<string, unknown>
      | undefined;
    if (!resumeRow) return reply.code(404).send({ error: 'Tailored resume not found.' });

    const now = new Date().toISOString();
    let appId = d.applicationId;
    if (!appId) {
      const existingApp = db.prepare(`SELECT id FROM applications WHERE resume_id = ? LIMIT 1`).get(d.resumeId) as
        | { id: string }
        | undefined;
      if (existingApp) {
        appId = existingApp.id;
        db.prepare(`UPDATE applications SET channel = 'web_form', target_url = ?, status = 'drafted', updated_at = ? WHERE id = ?`).run(
          d.targetUrl,
          now,
          appId
        );
      } else {
        appId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO applications (id, resume_id, company, job_title, channel, target_url, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'web_form', ?, 'drafted', ?, ?)`
        ).run(appId, d.resumeId, String(resumeRow.company || ''), String(resumeRow.job_title), d.targetUrl, now, now);
      }
    }

    try {
      const sessionId = crypto.randomUUID();
      const session = await webApplyCopilot.startSession({
        sessionId,
        applicationId: appId,
        targetUrl: d.targetUrl,
        pdfPath: String(resumeRow.pdf_path || ''),
        jdText: String(resumeRow.jd_text),
      });
      return { sessionId, applicationId: appId, session };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Failed to start browser copilot.' });
    }
  });

  app.get<{ Params: { sessionId: string } }>('/api/apply/web/:sessionId', async (req, reply) => {
    const info = webApplyCopilot.getSessionInfo(req.params.sessionId);
    if (!info) return reply.code(404).send({ error: 'Session not found.' });
    return { session: info };
  });

  app.get<{ Params: { sessionId: string } }>('/api/apply/web/:sessionId/screenshot', async (req, reply) => {
    const buf = webApplyCopilot.getScreenshot(req.params.sessionId);
    if (!buf) return reply.code(404).send({ error: 'Screenshot not ready yet.' });
    reply.header('Content-Type', 'image/jpeg');
    reply.header('Cache-Control', 'no-store');
    return reply.send(buf);
  });

  app.get<{ Params: { sessionId: string } }>('/api/apply/web/:sessionId/events', async (req, reply) => {
    const info = webApplyCopilot.getSessionInfo(req.params.sessionId);
    if (!info) return reply.code(404).send({ error: 'Session not found.' });

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    const push = (payload: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    push(info);
    const unsub = webApplyCopilot.subscribe(req.params.sessionId, push);
    const keepalive = setInterval(() => {
      reply.raw.write(': keepalive\n\n');
    }, 10_000);

    req.raw.on('close', () => {
      clearInterval(keepalive);
      unsub();
    });
  });

  app.post<{ Params: { sessionId: string } }>('/api/apply/web/:sessionId/resume', async (req, reply) => {
    try {
      await webApplyCopilot.resumeAutofill(req.params.sessionId);
      return { ok: true, session: webApplyCopilot.getSessionInfo(req.params.sessionId) };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Unable to resume session.' });
    }
  });

  app.post<{ Params: { sessionId: string } }>('/api/apply/web/:sessionId/action', async (req, reply) => {
    const body = (req.body || {}) as {
      action: 'refresh_view' | 'bring_to_front' | 'click_button' | 'fill_field';
      buttonIndex?: number;
      isSubmit?: boolean;
      fieldIndex?: number;
      value?: string;
    };
    try {
      const session = await webApplyCopilot.performAction(req.params.sessionId, body);
      return { ok: true, session };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Action failed.' });
    }
  });

  app.post('/api/apply/map-fields', async (req, reply) => {
    const body = (req.body || {}) as {
      resumeId?: string;
      jdText?: string;
      pageUrl?: string;
      pageTitle?: string;
      fields?: UniversalFieldDescriptor[];
    };
    if (!Array.isArray(body.fields)) {
      return reply.code(400).send({ error: 'fields array is required.' });
    }
    try {
      const result = await mapFieldsWithAi({
        fields: body.fields,
        resumeId: body.resumeId,
        jdText: body.jdText,
        pageUrl: body.pageUrl,
        pageTitle: body.pageTitle,
      });
      return result;
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'AI field mapping failed.' });
    }
  });

  app.post('/api/apply/extension/mark-applied', async (req) => {
    const body = (req.body || {}) as { resumeId?: string; targetUrl?: string; pageTitle?: string };
    const now = new Date().toISOString();
    if (body.resumeId) {
      const existing = db.prepare(`SELECT id FROM applications WHERE resume_id = ? LIMIT 1`).get(body.resumeId) as
        | { id: string }
        | undefined;
      if (existing) {
        db.prepare(
          `UPDATE applications SET channel = 'web_form', target_url = COALESCE(NULLIF(?, ''), target_url), status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?`
        ).run(body.targetUrl || '', now, now, existing.id);
        return { ok: true, applicationId: existing.id };
      }
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO applications (id, resume_id, company, job_title, channel, target_url, status, applied_at, created_at, updated_at)
       VALUES (?, ?, '', ?, 'web_form', ?, 'applied', ?, ?, ?)`
    ).run(
      id,
      body.resumeId || null,
      (body.pageTitle || 'Web Application').slice(0, 120),
      body.targetUrl || '',
      now,
      now,
      now
    );
    return { ok: true, applicationId: id };
  });

  app.post<{ Params: { sessionId: string } }>('/api/apply/web/:sessionId/close', async (req) => {
    const body = (req.body || {}) as { markApplied?: boolean };
    await webApplyCopilot.closeSession(req.params.sessionId, Boolean(body.markApplied));
    return { ok: true };
  });
}
