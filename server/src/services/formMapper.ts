import { z } from 'zod';
import { db } from '../db/database.js';
import { loadMasterBank } from './jdTailor.js';
import { keyPool } from './keyPool.js';
import type { QaDefault } from '../types.js';

export interface UniversalFieldDescriptor {
  fieldId: string;
  kind: 'text' | 'textarea' | 'select' | 'radio_group' | 'checkbox_group' | 'checkbox' | 'listbox';
  type: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  options?: string[];
}

const MappingResponseSchema = z.object({
  mappings: z
    .array(
      z.object({
        fieldId: z.string(),
        value: z.string().default(''),
        values: z.array(z.string()).default([]),
        confidence: z.enum(['high', 'medium', 'low']).default('medium'),
      })
    )
    .default([]),
});

export type FieldMappingItem = z.infer<typeof MappingResponseSchema>['mappings'][number];

export async function mapFieldsWithAi(params: {
  fields: UniversalFieldDescriptor[];
  jdText?: string;
  resumeId?: string;
  pageUrl?: string;
  pageTitle?: string;
}): Promise<{ mappings: FieldMappingItem[]; keyLabel: string }> {
  if (params.fields.length === 0) {
    return { mappings: [], keyLabel: 'none' };
  }

  const bank = loadMasterBank();
  const qaRows = db.prepare(`SELECT * FROM qa_defaults`).all() as Array<Record<string, unknown>>;
  const qaDefaults: QaDefault[] = qaRows.map((r) => ({
    id: String(r.id),
    questionKey: String(r.question_key),
    questionLabel: String(r.question_label),
    answer: String(r.answer || ''),
  }));

  let resumeContext: Record<string, unknown> | null = null;
  let jdContext = params.jdText || '';

  if (params.resumeId) {
    const row = db.prepare(`SELECT jd_text, resume_json, job_title, company FROM resumes WHERE id = ?`).get(
      params.resumeId
    ) as Record<string, unknown> | undefined;
    if (row) {
      if (!jdContext) jdContext = String(row.jd_text || '');
      try {
        const parsedResume = JSON.parse(String(row.resume_json));
        resumeContext = {
          targetRole: row.job_title,
          targetCompany: row.company,
          summary: parsedResume.summary,
          skills: parsedResume.skillGroups,
          projects: (parsedResume.projects || []).slice(0, 3),
          experiences: (parsedResume.experiences || []).slice(0, 3),
        };
      } catch {
        // ignore invalid json
      }
    }
  }

  const prompt = `You are filling out a web form or job application on behalf of the user.
Match the user's saved Master Profile, Experience, Projects, Education, Skills, and Screening Q&A defaults to each detected form field.

Rules:
1. For "text", "textarea", "select", "radio_group", "listbox", and single "checkbox": set "value" to the exact answer string.
2. For "select", "radio_group", or "listbox" that provides an "options" list: pick an EXACT matching option string from "options".
3. For "checkbox_group" with multiple options: put all matching exact option strings into "values" (array), and optionally join them in "value".
4. For single agreement/boolean "checkbox" (e.g. "I agree", "Authorized to work"): use "Yes" or "No" in "value".
5. If a field asks a generic screening question (e.g. "Why do you want this role?", "Tell us about a project", "Skills"), write a concise, tailored response grounded in the user's real profile and the Job Description.
6. Only skip sensitive demographic/EEO fields (gender, race, veteran, disability) unless "Decline to self-identify" / "Prefer not to say" is an option, in which case pick that.

Return valid JSON:
{
  "mappings": [
    { "fieldId": "string", "value": "string", "values": ["string"], "confidence": "high" }
  ]
}

PAGE: ${params.pageTitle || ''} (${params.pageUrl || ''})

USER MASTER PROFILE:
${JSON.stringify({
  profile: bank.profile,
  skills: bank.skills.map((s) => s.name),
  education: bank.education,
  experiences: bank.experiences.slice(0, 4),
  projects: bank.projects.slice(0, 4),
  qaDefaults,
})}

${resumeContext ? `TAILORED RESUME CONTEXT:\n${JSON.stringify(resumeContext)}` : ''}

${jdContext ? `JOB DESCRIPTION EXCERPT:\n${jdContext.slice(0, 2200)}` : ''}

DETECTED FORM FIELDS:
${JSON.stringify(params.fields)}`;

  const { data, keyLabel } = await keyPool.generateJson(prompt, (parsed) => MappingResponseSchema.parse(parsed));
  return { mappings: data.mappings, keyLabel };
}
