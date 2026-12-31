export type NavTabId = 'studio' | 'history' | 'profile' | 'applications' | 'keys' | 'settings';

export interface PersonalProfile {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  summary: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  targetRoles: string[];
}

export interface ExperienceItem {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  bullets: string[];
  techStack: string[];
  sortOrder: number;
}

export interface ProjectItem {
  id: string;
  name: string;
  tagline: string;
  url: string;
  repoUrl: string;
  techStack: string[];
  bullets: string[];
  sortOrder: number;
}

export interface SkillItem {
  id: string;
  name: string;
  category: string;
  level: string;
  sortOrder: number;
}

export interface EducationItem {
  id: string;
  institution: string;
  degree: string;
  field: string;
  location: string;
  startDate: string;
  endDate: string;
  gpa: string;
  highlights: string[];
  sortOrder: number;
}

export interface QaDefault {
  id: string;
  questionKey: string;
  questionLabel: string;
  answer: string;
}

export interface MasterBankResponse {
  profile: PersonalProfile;
  experiences: ExperienceItem[];
  projects: ProjectItem[];
  skills: SkillItem[];
  education: EducationItem[];
  qaDefaults: QaDefault[];
}

export interface TailoredBullet {
  text: string;
  isAiSuggested: boolean;
}

export interface TailoredSkillGroup {
  category: string;
  items: Array<{ name: string; isAiSuggested: boolean }>;
}

export interface TailoredExperience {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  isAiSuggested: boolean;
  bullets: TailoredBullet[];
}

export interface TailoredProject {
  id: string;
  name: string;
  tagline: string;
  url: string;
  repoUrl: string;
  techStack: string[];
  isAiSuggested: boolean;
  bullets: TailoredBullet[];
}

export interface TailoredResumeContent {
  header: {
    fullName: string;
    email: string;
    phone: string;
    location: string;
    headline: string;
    linkedinUrl: string;
    githubUrl: string;
    portfolioUrl: string;
  };
  summary: string;
  summaryIsAiSuggested: boolean;
  skillGroups: TailoredSkillGroup[];
  experiences: TailoredExperience[];
  projects: TailoredProject[];
  education: Array<{
    institution: string;
    degree: string;
    field: string;
    location: string;
    startDate: string;
    endDate: string;
    gpa: string;
  }>;
  paperSize: 'A4' | 'Letter';
}

export interface JdAnalysis {
  jobTitle: string;
  company: string;
  recruiterEmail: string;
  emailSubjectHint: string;
  seniority: string;
  requiredSkills: string[];
  preferredSkills: string[];
  atsKeywords: string[];
  matchedKeywords: string[];
  missingKeywords: string[];
  matchScore: number;
  keyResponsibilities: string[];
}

export interface ResumeSummary {
  id: string;
  jobTitle: string;
  company: string;
  jobUrl: string;
  recruiterEmail: string;
  emailSubjectHint: string;
  tailoringMode: 'strict' | 'ai_suggested';
  matchScore: number;
  pdfFilename: string;
  hasPdf: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ResumeDetail extends ResumeSummary {
  jdText: string;
  jdAnalysis: JdAnalysis;
  resumeContent: TailoredResumeContent;
}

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

export interface ApplicationRecord {
  id: string;
  resumeId: string | null;
  company: string;
  jobTitle: string;
  channel: 'web_form' | 'email';
  targetUrl: string;
  recruiterEmail: string;
  emailSubject: string;
  emailBody: string;
  status: 'saved' | 'pdf_ready' | 'drafted' | 'applied' | 'interview' | 'rejected';
  notes: string;
  pdfFilename: string;
  matchScore: number;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  geminiModel: string;
  paperSize: 'A4' | 'Letter';
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpFromName: string;
  hasSmtpPass: boolean;
}

export interface FilledFieldReport {
  index: number;
  label: string;
  value: string;
  status: 'filled' | 'skipped' | 'uploaded';
}

export interface DetectedButton {
  index: number;
  text: string;
  kind: 'apply_trigger' | 'next' | 'submit';
}

export interface CopilotSessionInfo {
  id: string;
  applicationId: string;
  targetUrl: string;
  currentUrl: string;
  pageTitle: string;
  state:
    | 'launching'
    | 'navigating'
    | 'paused_auth_or_captcha'
    | 'filling'
    | 'awaiting_user_submit'
    | 'completed'
    | 'error'
    | 'closed';
  logs: Array<{ at: string; text: string }>;
  pauseReason: string | null;
  screenshotUpdatedAt: string | null;
  filledFields: FilledFieldReport[];
  detectedButtons: DetectedButton[];
}
