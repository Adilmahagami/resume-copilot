import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/database.js';
import { loadMasterBank } from '../services/jdTailor.js';
import { PersonalProfileSchema } from '../types.js';

const ExperienceBody = z.object({
  company: z.string().min(1),
  role: z.string().min(1),
  location: z.string().default(''),
  startDate: z.string().default(''),
  endDate: z.string().default(''),
  isCurrent: z.boolean().default(false),
  bullets: z.array(z.string()).default([]),
  techStack: z.array(z.string()).default([]),
  sortOrder: z.number().default(0),
});

const ProjectBody = z.object({
  name: z.string().min(1),
  tagline: z.string().default(''),
  url: z.string().default(''),
  repoUrl: z.string().default(''),
  techStack: z.array(z.string()).default([]),
  bullets: z.array(z.string()).default([]),
  sortOrder: z.number().default(0),
});

const SkillBody = z.object({
  name: z.string().min(1),
  category: z.string().default('Other'),
  level: z.string().default('Intermediate'),
});

const BulkSkillsBody = z.object({
  items: z.array(SkillBody).min(1),
});

const EducationBody = z.object({
  institution: z.string().min(1),
  degree: z.string().min(1),
  field: z.string().default(''),
  location: z.string().default(''),
  startDate: z.string().default(''),
  endDate: z.string().default(''),
  gpa: z.string().default(''),
  highlights: z.array(z.string()).default([]),
});

const QaBody = z.object({
  questionKey: z.string().min(1).optional(),
  questionLabel: z.string().min(1),
  answer: z.string().default(''),
});

export async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/profile', async () => {
    const bank = loadMasterBank();
    const qaRows = db.prepare(`SELECT * FROM qa_defaults ORDER BY question_label ASC`).all() as Array<
      Record<string, unknown>
    >;
    const qaDefaults = qaRows.map((r) => ({
      id: String(r.id),
      questionKey: String(r.question_key),
      questionLabel: String(r.question_label),
      answer: String(r.answer || ''),
    }));
    return { ...bank, qaDefaults };
  });

  app.put('/api/profile/personal', async (req, reply) => {
    const parsed = PersonalProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid personal profile data.' });
    }
    const p = parsed.data;
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE profile
       SET full_name = ?, email = ?, phone = ?, location = ?, headline = ?, summary = ?,
           linkedin_url = ?, github_url = ?, portfolio_url = ?, target_roles_json = ?, updated_at = ?
       WHERE id = 'default'`
    ).run(
      p.fullName.trim(),
      p.email.trim(),
      p.phone.trim(),
      p.location.trim(),
      p.headline.trim(),
      p.summary.trim(),
      p.linkedinUrl.trim(),
      p.githubUrl.trim(),
      p.portfolioUrl.trim(),
      JSON.stringify(p.targetRoles),
      now
    );
    return { profile: p };
  });

  // Experiences
  app.post('/api/profile/experiences', async (req, reply) => {
    const parsed = ExperienceBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Company and role are required.' });
    const d = parsed.data;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO experiences (id, company, role, location, start_date, end_date, is_current, bullets_json, tech_stack_json, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      d.company.trim(),
      d.role.trim(),
      d.location.trim(),
      d.startDate.trim(),
      d.endDate.trim(),
      d.isCurrent ? 1 : 0,
      JSON.stringify(d.bullets.map((b) => b.trim()).filter(Boolean)),
      JSON.stringify(d.techStack.map((t) => t.trim()).filter(Boolean)),
      d.sortOrder,
      now
    );
    return reply.code(201).send({ id, ...d });
  });

  app.put<{ Params: { id: string } }>('/api/profile/experiences/:id', async (req, reply) => {
    const parsed = ExperienceBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Company and role are required.' });
    const d = parsed.data;
    db.prepare(
      `UPDATE experiences
       SET company = ?, role = ?, location = ?, start_date = ?, end_date = ?, is_current = ?,
           bullets_json = ?, tech_stack_json = ?, sort_order = ?
       WHERE id = ?`
    ).run(
      d.company.trim(),
      d.role.trim(),
      d.location.trim(),
      d.startDate.trim(),
      d.endDate.trim(),
      d.isCurrent ? 1 : 0,
      JSON.stringify(d.bullets.map((b) => b.trim()).filter(Boolean)),
      JSON.stringify(d.techStack.map((t) => t.trim()).filter(Boolean)),
      d.sortOrder,
      req.params.id
    );
    return { id: req.params.id, ...d };
  });

  app.delete<{ Params: { id: string } }>('/api/profile/experiences/:id', async (req) => {
    db.prepare(`DELETE FROM experiences WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });

  // Projects
  app.post('/api/profile/projects', async (req, reply) => {
    const parsed = ProjectBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Project name is required.' });
    const d = parsed.data;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO projects (id, name, tagline, url, repo_url, tech_stack_json, bullets_json, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      d.name.trim(),
      d.tagline.trim(),
      d.url.trim(),
      d.repoUrl.trim(),
      JSON.stringify(d.techStack.map((t) => t.trim()).filter(Boolean)),
      JSON.stringify(d.bullets.map((b) => b.trim()).filter(Boolean)),
      d.sortOrder,
      now
    );
    return reply.code(201).send({ id, ...d });
  });

  app.put<{ Params: { id: string } }>('/api/profile/projects/:id', async (req, reply) => {
    const parsed = ProjectBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Project name is required.' });
    const d = parsed.data;
    db.prepare(
      `UPDATE projects
       SET name = ?, tagline = ?, url = ?, repo_url = ?, tech_stack_json = ?, bullets_json = ?, sort_order = ?
       WHERE id = ?`
    ).run(
      d.name.trim(),
      d.tagline.trim(),
      d.url.trim(),
      d.repoUrl.trim(),
      JSON.stringify(d.techStack.map((t) => t.trim()).filter(Boolean)),
      JSON.stringify(d.bullets.map((b) => b.trim()).filter(Boolean)),
      d.sortOrder,
      req.params.id
    );
    return { id: req.params.id, ...d };
  });

  app.delete<{ Params: { id: string } }>('/api/profile/projects/:id', async (req) => {
    db.prepare(`DELETE FROM projects WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });

  // Skills
  app.post('/api/profile/skills', async (req, reply) => {
    const body = req.body as unknown;
    const bulk = BulkSkillsBody.safeParse(body);
    if (bulk.success) {
      const insert = db.prepare(
        `INSERT INTO skills (id, name, category, level, sort_order) VALUES (?, ?, ?, ?, 0)`
      );
      const created = bulk.data.items.map((item) => {
        const id = crypto.randomUUID();
        insert.run(id, item.name.trim(), item.category.trim() || 'Other', item.level.trim() || 'Intermediate');
        return { id, ...item };
      });
      return reply.code(201).send({ skills: created });
    }
    const single = SkillBody.safeParse(body);
    if (!single.success) return reply.code(400).send({ error: 'Skill name is required.' });
    const id = crypto.randomUUID();
    db.prepare(`INSERT INTO skills (id, name, category, level, sort_order) VALUES (?, ?, ?, ?, 0)`).run(
      id,
      single.data.name.trim(),
      single.data.category.trim() || 'Other',
      single.data.level.trim() || 'Intermediate'
    );
    return reply.code(201).send({ id, ...single.data });
  });

  app.delete<{ Params: { id: string } }>('/api/profile/skills/:id', async (req) => {
    db.prepare(`DELETE FROM skills WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });

  // Education
  app.post('/api/profile/education', async (req, reply) => {
    const parsed = EducationBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Institution and degree are required.' });
    const d = parsed.data;
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO education (id, institution, degree, field, location, start_date, end_date, gpa, highlights_json, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
      id,
      d.institution.trim(),
      d.degree.trim(),
      d.field.trim(),
      d.location.trim(),
      d.startDate.trim(),
      d.endDate.trim(),
      d.gpa.trim(),
      JSON.stringify(d.highlights)
    );
    return reply.code(201).send({ id, ...d });
  });

  app.put<{ Params: { id: string } }>('/api/profile/education/:id', async (req, reply) => {
    const parsed = EducationBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Institution and degree are required.' });
    const d = parsed.data;
    db.prepare(
      `UPDATE education
       SET institution = ?, degree = ?, field = ?, location = ?, start_date = ?, end_date = ?, gpa = ?, highlights_json = ?
       WHERE id = ?`
    ).run(
      d.institution.trim(),
      d.degree.trim(),
      d.field.trim(),
      d.location.trim(),
      d.startDate.trim(),
      d.endDate.trim(),
      d.gpa.trim(),
      JSON.stringify(d.highlights),
      req.params.id
    );
    return { id: req.params.id, ...d };
  });

  app.delete<{ Params: { id: string } }>('/api/profile/education/:id', async (req) => {
    db.prepare(`DELETE FROM education WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });

  // Reusable Screening Q&A
  app.post('/api/profile/qa', async (req, reply) => {
    const parsed = QaBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Question label is required.' });
    const id = crypto.randomUUID();
    const key =
      parsed.data.questionKey ||
      parsed.data.questionLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 40) +
        '_' +
        id.slice(0, 4);
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO qa_defaults (id, question_key, question_label, answer, updated_at) VALUES (?, ?, ?, ?, ?)`
    ).run(id, key, parsed.data.questionLabel.trim(), parsed.data.answer.trim(), now);
    return reply.code(201).send({
      id,
      questionKey: key,
      questionLabel: parsed.data.questionLabel.trim(),
      answer: parsed.data.answer.trim(),
    });
  });

  app.put<{ Params: { id: string } }>('/api/profile/qa/:id', async (req, reply) => {
    const parsed = QaBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Question label is required.' });
    const now = new Date().toISOString();
    db.prepare(`UPDATE qa_defaults SET question_label = ?, answer = ?, updated_at = ? WHERE id = ?`).run(
      parsed.data.questionLabel.trim(),
      parsed.data.answer.trim(),
      now,
      req.params.id
    );
    return { id: req.params.id, questionLabel: parsed.data.questionLabel.trim(), answer: parsed.data.answer.trim() };
  });

  app.delete<{ Params: { id: string } }>('/api/profile/qa/:id', async (req) => {
    db.prepare(`DELETE FROM qa_defaults WHERE id = ?`).run(req.params.id);
    return { ok: true };
  });
}
