import { z } from 'zod';
import { db } from '../db/database.js';
import { keyPool } from './keyPool.js';
import {
  JdAnalysisSchema,
  TailoredResumeContentSchema,
  type EducationItem,
  type ExperienceItem,
  type JdAnalysis,
  type PersonalProfile,
  type ProjectItem,
  type SkillItem,
  type TailoredResumeContent,
} from '../types.js';

export interface MasterBank {
  profile: PersonalProfile;
  experiences: ExperienceItem[];
  projects: ProjectItem[];
  skills: SkillItem[];
  education: EducationItem[];
}

export function loadMasterBank(): MasterBank {
  const pRow = db.prepare(`SELECT * FROM profile WHERE id = 'default'`).get() as Record<string, unknown> | undefined;
  const profile: PersonalProfile = {
    fullName: String(pRow?.full_name || ''),
    email: String(pRow?.email || ''),
    phone: String(pRow?.phone || ''),
    location: String(pRow?.location || ''),
    headline: String(pRow?.headline || ''),
    summary: String(pRow?.summary || ''),
    linkedinUrl: String(pRow?.linkedin_url || ''),
    githubUrl: String(pRow?.github_url || ''),
    portfolioUrl: String(pRow?.portfolio_url || ''),
    targetRoles: safeParseJson<string[]>(pRow?.target_roles_json, []),
  };

  const expRows = db.prepare(`SELECT * FROM experiences ORDER BY sort_order ASC, created_at DESC`).all() as Array<
    Record<string, unknown>
  >;
  const experiences: ExperienceItem[] = expRows.map((r) => ({
    id: String(r.id),
    company: String(r.company),
    role: String(r.role),
    location: String(r.location || ''),
    startDate: String(r.start_date || ''),
    endDate: String(r.end_date || ''),
    isCurrent: Boolean(r.is_current),
    bullets: safeParseJson<string[]>(r.bullets_json, []),
    techStack: safeParseJson<string[]>(r.tech_stack_json, []),
    sortOrder: Number(r.sort_order || 0),
  }));

  const projRows = db.prepare(`SELECT * FROM projects ORDER BY sort_order ASC, created_at DESC`).all() as Array<
    Record<string, unknown>
  >;
  const projects: ProjectItem[] = projRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    tagline: String(r.tagline || ''),
    url: String(r.url || ''),
    repoUrl: String(r.repo_url || ''),
    techStack: safeParseJson<string[]>(r.tech_stack_json, []),
    bullets: safeParseJson<string[]>(r.bullets_json, []),
    sortOrder: Number(r.sort_order || 0),
  }));

  const skillRows = db.prepare(`SELECT * FROM skills ORDER BY sort_order ASC, name ASC`).all() as Array<
    Record<string, unknown>
  >;
  const skills: SkillItem[] = skillRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    category: String(r.category || 'Other'),
    level: String(r.level || 'Intermediate'),
    sortOrder: Number(r.sort_order || 0),
  }));

  const eduRows = db.prepare(`SELECT * FROM education ORDER BY sort_order ASC`).all() as Array<Record<string, unknown>>;
  const education: EducationItem[] = eduRows.map((r) => ({
    id: String(r.id),
    institution: String(r.institution),
    degree: String(r.degree),
    field: String(r.field || ''),
    location: String(r.location || ''),
    startDate: String(r.start_date || ''),
    endDate: String(r.end_date || ''),
    gpa: String(r.gpa || ''),
    highlights: safeParseJson<string[]>(r.highlights_json, []),
    sortOrder: Number(r.sort_order || 0),
  }));

  return { profile, experiences, projects, skills, education };
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function extractEmailRegexFallback(jdText: string): string {
  const matches = jdText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  const filtered = matches.filter((m) => !m.toLowerCase().startsWith('noreply@'));
  return filtered[0] || matches[0] || '';
}

const WorkerAResponseSchema = z.object({
  jdAnalysis: z.object({
    jobTitle: z.string().default('Target Role'),
    company: z.string().default(''),
    recruiterEmail: z.string().default(''),
    emailSubjectHint: z.string().default(''),
    seniority: z.string().default(''),
    requiredSkills: z.array(z.string()).default([]),
    preferredSkills: z.array(z.string()).default([]),
    atsKeywords: z.array(z.string()).default([]),
    keyResponsibilities: z.array(z.string()).default([]),
  }),
  summary: z.string().default(''),
  summaryIsAiSuggested: z.boolean().default(false),
  skillGroups: z
    .array(
      z.object({
        category: z.string(),
        items: z.array(
          z.object({
            name: z.string(),
            isAiSuggested: z.boolean().default(false),
          })
        ),
      })
    )
    .default([]),
  experiences: z
    .array(
      z.object({
        id: z.string(),
        company: z.string(),
        role: z.string(),
        location: z.string().default(''),
        startDate: z.string().default(''),
        endDate: z.string().default(''),
        isCurrent: z.boolean().default(false),
        isAiSuggested: z.boolean().default(false),
        bullets: z.array(
          z.object({
            text: z.string(),
            isAiSuggested: z.boolean().default(false),
          })
        ),
      })
    )
    .default([]),
});

const WorkerBResponseSchema = z.object({
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        tagline: z.string().default(''),
        url: z.string().default(''),
        repoUrl: z.string().default(''),
        techStack: z.array(z.string()).default([]),
        isAiSuggested: z.boolean().default(false),
        bullets: z.array(
          z.object({
            text: z.string(),
            isAiSuggested: z.boolean().default(false),
          })
        ),
      })
    )
    .default([]),
});

export function recomputeMatchScore(jd: JdAnalysis, resume: TailoredResumeContent): JdAnalysis {
  const keywords = Array.from(
    new Set([...jd.requiredSkills, ...jd.atsKeywords].map((s) => s.trim()).filter(Boolean))
  );
  if (keywords.length === 0) {
    return { ...jd, matchedKeywords: [], missingKeywords: [], matchScore: 75 };
  }

  const corpus = [
    resume.summary,
    resume.header.headline,
    ...resume.skillGroups.flatMap((g) => g.items.map((i) => i.name)),
    ...resume.experiences.flatMap((e) => [e.role, e.company, ...e.bullets.map((b) => b.text)]),
    ...resume.projects.flatMap((p) => [p.name, p.tagline, ...p.techStack, ...p.bullets.map((b) => b.text)]),
  ]
    .join(' ')
    .toLowerCase();

  const matched: string[] = [];
  const missing: string[] = [];
  for (const kw of keywords) {
    const clean = kw.toLowerCase();
    if (corpus.includes(clean)) matched.push(kw);
    else missing.push(kw);
  }

  const score = Math.round((matched.length / keywords.length) * 100);
  return {
    ...jd,
    matchedKeywords: matched,
    missingKeywords: missing,
    matchScore: score,
  };
}

export async function generateTailoredResume(params: {
  jdText: string;
  tailoringMode: 'strict' | 'ai_suggested';
  paperSize: 'A4' | 'A4' | 'Letter';
}): Promise<{
  jdAnalysis: JdAnalysis;
  resumeContent: TailoredResumeContent;
  workersUsed: string[];
}> {
  const bank = loadMasterBank();
  const modeGuidance =
    params.tailoringMode === 'strict'
      ? `STRICT MODE: Use ONLY the candidate's real skills, real projects, and real work experiences from the Master Profile. You may reorder, prioritize, and rephrase bullets for JD clarity/ATS alignment, and MUST set "isAiSuggested": false everywhere. Never invent companies, job titles, projects, or unowned skills.`
      : `AI-SUGGESTED ADDITIONS MODE: Prioritize real Master Profile items first ("isAiSuggested": false). Where the JD asks for relevant skills, project angles, or experience bullets missing from the Master Profile, you MAY generate helpful JD-aligned additions (up to 4 missing skills, 1-2 JD-relevant project enhancements or drafted projects, and 1-2 JD-relevant experience bullet drafts or freelance/project-experience entries) — AND YOU MUST mark every newly generated/added skill, bullet, project, or experience entry with "isAiSuggested": true so the user explicitly reviews it before export.`;

  const profileJson = JSON.stringify({
    headline: bank.profile.headline,
    summary: bank.profile.summary,
    skills: bank.skills,
    experiences: bank.experiences,
  });

  const projectsJson = JSON.stringify({
    headline: bank.profile.headline,
    skills: bank.skills.map((s) => s.name),
    projects: bank.projects,
  });

  const promptA = `You are an expert ATS Resume Architect. Analyze the Job Description and tailor the candidate's Summary, Skills, and Experience sections.
${modeGuidance}

Return valid JSON matching this exact shape:
{
  "jdAnalysis": {
    "jobTitle": "string",
    "company": "string",
    "recruiterEmail": "string (extract any application/HR email in JD or empty string)",
    "emailSubjectHint": "string (extract any requested email subject format or empty string)",
    "seniority": "string",
    "requiredSkills": ["string"],
    "preferredSkills": ["string"],
    "atsKeywords": ["string (top 10-15 technical & domain ATS keywords)"],
    "keyResponsibilities": ["string (top 4-6 responsibilities)"]
  },
  "summary": "string (2-3 crisp lines tailored to JD)",
  "summaryIsAiSuggested": false,
  "skillGroups": [
    { "category": "string", "items": [{ "name": "string", "isAiSuggested": false }] }
  ],
  "experiences": [
    {
      "id": "string",
      "company": "string",
      "role": "string",
      "location": "string",
      "startDate": "string",
      "endDate": "string",
      "isCurrent": false,
      "isAiSuggested": false,
      "bullets": [{ "text": "string (strong action-verb impact bullet)", "isAiSuggested": false }]
    }
  ]
}

CANDIDATE MASTER DATA:
${profileJson}

JOB DESCRIPTION:
${params.jdText}`;

  const promptB = `You are an expert Technical Portfolio & Resume Strategist. Select and tailor the top 2 to 4 projects from the candidate's Master Projects that best fit this Job Description.
${modeGuidance}

Return valid JSON matching this exact shape:
{
  "projects": [
    {
      "id": "string",
      "name": "string",
      "tagline": "string",
      "url": "string",
      "repoUrl": "string",
      "techStack": ["string"],
      "isAiSuggested": false,
      "bullets": [{ "text": "string (2-3 concise ATS impact bullets per project)", "isAiSuggested": false }]
    }
  ]
}

CANDIDATE PROJECTS & SKILLS:
${projectsJson}

JOB DESCRIPTION:
${params.jdText}`;

  // Dispatch Worker A and Worker B simultaneously so multiple API keys share the load concurrently
  const [resA, resB] = await Promise.all([
    keyPool.generateJson(promptA, (parsed) => WorkerAResponseSchema.parse(parsed)),
    keyPool.generateJson(promptB, (parsed) => WorkerBResponseSchema.parse(parsed)),
  ]);

  const fallbackEmail = extractEmailRegexFallback(params.jdText);
  const baseJd: JdAnalysis = JdAnalysisSchema.parse({
    ...resA.data.jdAnalysis,
    recruiterEmail: resA.data.jdAnalysis.recruiterEmail || fallbackEmail,
    matchedKeywords: [],
    missingKeywords: [],
    matchScore: 0,
  });

  const resumeContent: TailoredResumeContent = TailoredResumeContentSchema.parse({
    header: {
      fullName: bank.profile.fullName || 'Your Name',
      email: bank.profile.email,
      phone: bank.profile.phone,
      location: bank.profile.location,
      headline: bank.profile.headline || baseJd.jobTitle,
      linkedinUrl: bank.profile.linkedinUrl,
      githubUrl: bank.profile.githubUrl,
      portfolioUrl: bank.profile.portfolioUrl,
    },
    summary: resA.data.summary,
    summaryIsAiSuggested: resA.data.summaryIsAiSuggested,
    skillGroups: resA.data.skillGroups,
    experiences: resA.data.experiences,
    projects: resB.data.projects,
    education: bank.education.map((e) => ({
      institution: e.institution,
      degree: e.degree,
      field: e.field,
      location: e.location,
      startDate: e.startDate,
      endDate: e.endDate,
      gpa: e.gpa,
    })),
    paperSize: params.paperSize,
  });

  const jdAnalysis = recomputeMatchScore(baseJd, resumeContent);
  return {
    jdAnalysis,
    resumeContent,
    workersUsed: [resA.keyLabel, resB.keyLabel],
  };
}
