import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { getSetting } from '../db/database.js';
import { keyPool } from './keyPool.js';
import type { TailoredResumeContent } from '../types.js';

const EmailDraftSchema = z.object({
  subject: z.string(),
  body: z.string(),
});

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
}

export function getSmtpConfig(): SmtpConfig {
  return {
    host: getSetting('smtp_host', 'smtp.gmail.com'),
    port: Number(getSetting('smtp_port', '587')) || 587,
    secure: getSetting('smtp_secure', 'false') === 'true',
    user: getSetting('smtp_user', ''),
    pass: getSetting('smtp_pass', ''),
    fromName: getSetting('smtp_from_name', ''),
  };
}

export async function generateEmailApplicationDraft(params: {
  jdText: string;
  company: string;
  jobTitle: string;
  subjectHint: string;
  tone: 'concise' | 'detailed' | 'outreach';
  resume: TailoredResumeContent;
}): Promise<{ subject: string; body: string; keyLabel: string }> {
  const toneGuide =
    params.tone === 'concise'
      ? 'Keep it crisp and direct (120-160 words, 2 short paragraphs + bullet highlights).'
      : params.tone === 'outreach'
      ? 'Warm, confident direct outreach to a founder or hiring manager (130-170 words).'
      : 'Thorough, articulate application note highlighting relevant project architectures and measurable outcomes (180-230 words).';

  const prompt = `Write a professional job application email to send with the candidate's tailored resume PDF attached.
${toneGuide}
${params.subjectHint ? `IMPORTANT: The job posting requested this subject format: "${params.subjectHint}". Follow it closely.` : ''}

Return valid JSON:
{
  "subject": "string",
  "body": "string (plain text email body including greeting, tailored pitch referencing 2-3 matching skills/projects from the resume, mention of attached resume PDF, and clean contact sign-off)"
}

TARGET ROLE: ${params.jobTitle}
COMPANY: ${params.company || 'Hiring Team'}
CANDIDATE:
${JSON.stringify({
  header: params.resume.header,
  summary: params.resume.summary,
  skills: params.resume.skillGroups.map((g) => g.items.map((i) => i.name)).flat().slice(0, 15),
  topProjects: params.resume.projects.slice(0, 3).map((p) => ({ name: p.name, tagline: p.tagline, tech: p.techStack })),
  topExperience: params.resume.experiences.slice(0, 2).map((e) => ({ role: e.role, company: e.company })),
})}

JOB DESCRIPTION EXCERPT:
${params.jdText.slice(0, 3500)}`;

  const { data, keyLabel } = await keyPool.generateJson(prompt, (parsed) => EmailDraftSchema.parse(parsed));
  return { subject: data.subject, body: data.body, keyLabel };
}

export async function testSmtpConnection(): Promise<{ ok: boolean; message: string }> {
  const cfg = getSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return {
      ok: false,
      message: 'SMTP is not configured yet. Add your email and App Password in Settings first.',
    };
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });
  await transporter.verify();
  return { ok: true, message: `Connected cleanly to ${cfg.host} as ${cfg.user}` };
}

export async function sendApplicationEmail(params: {
  to: string;
  subject: string;
  body: string;
  pdfPath: string;
}): Promise<{ messageId: string }> {
  const cfg = getSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    throw new Error('SMTP credentials missing. Configure your email & App Password in the Settings tab first.');
  }
  if (!params.pdfPath || !fs.existsSync(params.pdfPath)) {
    throw new Error('Tailored resume PDF not found on disk. Export the PDF first before sending.');
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });

  const fromLabel = cfg.fromName ? `"${cfg.fromName}" <${cfg.user}>` : cfg.user;
  const info = await transporter.sendMail({
    from: fromLabel,
    to: params.to.trim(),
    subject: params.subject.trim(),
    text: params.body,
    attachments: [
      {
        filename: path.basename(params.pdfPath),
        path: params.pdfPath,
        contentType: 'application/pdf',
      },
    ],
  });

  return { messageId: info.messageId || 'sent' };
}
