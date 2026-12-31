import { z } from 'zod';

export const PersonalProfileSchema = z.object({
  fullName: z.string().default(''),
  email: z.string().default(''),
  phone: z.string().default(''),
  location: z.string().default(''),
  headline: z.string().default(''),
  summary: z.string().default(''),
  linkedinUrl: z.string().default(''),
  githubUrl: z.string().default(''),
  portfolioUrl: z.string().default(''),
  targetRoles: z.array(z.string()).default([]),
});
export type PersonalProfile = z.infer<typeof PersonalProfileSchema>;

export const ExperienceItemSchema = z.object({
  id: z.string(),
  company: z.string(),
  role: z.string(),
  location: z.string().default(''),
  startDate: z.string().default(''),
  endDate: z.string().default(''),
  isCurrent: z.boolean().default(false),
  bullets: z.array(z.string()).default([]),
  techStack: z.array(z.string()).default([]),
  sortOrder: z.number().default(0),
});
export type ExperienceItem = z.infer<typeof ExperienceItemSchema>;

export const ProjectItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string().default(''),
  url: z.string().default(''),
  repoUrl: z.string().default(''),
  techStack: z.array(z.string()).default([]),
  bullets: z.array(z.string()).default([]),
  sortOrder: z.number().default(0),
});
export type ProjectItem = z.infer<typeof ProjectItemSchema>;

export const SkillItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string().default('Other'),
  level: z.string().default('Intermediate'),
  sortOrder: z.number().default(0),
});
export type SkillItem = z.infer<typeof SkillItemSchema>;

export const EducationItemSchema = z.object({
  id: z.string(),
  institution: z.string(),
  degree: z.string(),
  field: z.string().default(''),
  location: z.string().default(''),
  startDate: z.string().default(''),
  endDate: z.string().default(''),
  gpa: z.string().default(''),
  highlights: z.array(z.string()).default([]),
  sortOrder: z.number().default(0),
});
export type EducationItem = z.infer<typeof EducationItemSchema>;

export const QaDefaultSchema = z.object({
  id: z.string(),
  questionKey: z.string(),
  questionLabel: z.string(),
  answer: z.string(),
});
export type QaDefault = z.infer<typeof QaDefaultSchema>;

export const TailoredBulletSchema = z.object({
  text: z.string(),
  isAiSuggested: z.boolean().default(false),
});

export const TailoredSkillGroupSchema = z.object({
  category: z.string(),
  items: z.array(
    z.object({
      name: z.string(),
      isAiSuggested: z.boolean().default(false),
    })
  ),
});

export const TailoredExperienceSchema = z.object({
  id: z.string(),
  company: z.string(),
  role: z.string(),
  location: z.string().default(''),
  startDate: z.string().default(''),
  endDate: z.string().default(''),
  isCurrent: z.boolean().default(false),
  isAiSuggested: z.boolean().default(false),
  bullets: z.array(TailoredBulletSchema).default([]),
});

export const TailoredProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string().default(''),
  url: z.string().default(''),
  repoUrl: z.string().default(''),
  techStack: z.array(z.string()).default([]),
  isAiSuggested: z.boolean().default(false),
  bullets: z.array(TailoredBulletSchema).default([]),
});

export const TailoredResumeContentSchema = z.object({
  header: z.object({
    fullName: z.string(),
    email: z.string().default(''),
    phone: z.string().default(''),
    location: z.string().default(''),
    headline: z.string().default(''),
    linkedinUrl: z.string().default(''),
    githubUrl: z.string().default(''),
    portfolioUrl: z.string().default(''),
  }),
  summary: z.string().default(''),
  summaryIsAiSuggested: z.boolean().default(false),
  skillGroups: z.array(TailoredSkillGroupSchema).default([]),
  experiences: z.array(TailoredExperienceSchema).default([]),
  projects: z.array(TailoredProjectSchema).default([]),
  education: z.array(
    z.object({
      institution: z.string(),
      degree: z.string(),
      field: z.string().default(''),
      location: z.string().default(''),
      startDate: z.string().default(''),
      endDate: z.string().default(''),
      gpa: z.string().default(''),
    })
  ).default([]),
  paperSize: z.enum(['Letter', 'A4']).default('A4'),
});
export type TailoredResumeContent = z.infer<typeof TailoredResumeContentSchema>;

export const JdAnalysisSchema = z.object({
  jobTitle: z.string(),
  company: z.string().default(''),
  recruiterEmail: z.string().default(''),
  emailSubjectHint: z.string().default(''),
  seniority: z.string().default(''),
  requiredSkills: z.array(z.string()).default([]),
  preferredSkills: z.array(z.string()).default([]),
  atsKeywords: z.array(z.string()).default([]),
  matchedKeywords: z.array(z.string()).default([]),
  missingKeywords: z.array(z.string()).default([]),
  matchScore: z.number().min(0).max(100).default(0),
  keyResponsibilities: z.array(z.string()).default([]),
});
export type JdAnalysis = z.infer<typeof JdAnalysisSchema>;

export interface MaskedApiKey {
  id: string;
  label: string;
  maskedKey: string;
  provider: string;
  enabled: boolean;
  requestsToday: number;
  inFlight: number;
  lastUsedAt: string | null;
  lastError: string | null;
  cooldownUntil: string | null;
  status: 'ready' | 'cooldown' | 'disabled' | 'error';
  createdAt: string;
}
