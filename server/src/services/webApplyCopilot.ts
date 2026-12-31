import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import type { BrowserContext, Page } from 'playwright';
import { z } from 'zod';
import { launchPersistentCopilotContext } from './browserLauncher.js';
import { loadMasterBank } from './jdTailor.js';
import { keyPool } from './keyPool.js';
import { db } from '../db/database.js';
import type { QaDefault } from '../types.js';

export type CopilotSessionState =
  | 'launching'
  | 'navigating'
  | 'paused_auth_or_captcha'
  | 'filling'
  | 'awaiting_user_submit'
  | 'completed'
  | 'error'
  | 'closed';

export interface CopilotSessionInfo {
  id: string;
  applicationId: string;
  targetUrl: string;
  state: CopilotSessionState;
  logs: Array<{ at: string; text: string }>;
  pauseReason: string | null;
}

interface InternalSession extends CopilotSessionInfo {
  context: BrowserContext | null;
  page: Page | null;
  pdfPath: string;
  jdText: string;
  emitter: EventEmitter;
}

interface DetectedField {
  index: number;
  tag: string;
  type: string;
  name: string;
  id: string;
  label: string;
  placeholder: string;
  required: boolean;
  options: string[];
}

const FieldMappingSchema = z.object({
  mappings: z
    .array(
      z.object({
        index: z.number(),
        value: z.string(),
        confidence: z.enum(['high', 'medium', 'low']).default('medium'),
      })
    )
    .default([]),
});

class WebApplyCopilotManager {
  private sessions = new Map<string, InternalSession>();

  getSessionInfo(sessionId: string): CopilotSessionInfo | null {
    const s = this.sessions.get(sessionId);
    if (!s) return null;
    return {
      id: s.id,
      applicationId: s.applicationId,
      targetUrl: s.targetUrl,
      state: s.state,
      logs: s.logs,
      pauseReason: s.pauseReason,
    };
  }

  subscribe(sessionId: string, onEvent: (info: CopilotSessionInfo) => void): () => void {
    const s = this.sessions.get(sessionId);
    if (!s) return () => {};
    const handler = () => {
      const info = this.getSessionInfo(sessionId);
      if (info) onEvent(info);
    };
    s.emitter.on('update', handler);
    return () => s.emitter.off('update', handler);
  }

  private emit(s: InternalSession, state?: CopilotSessionState, logText?: string, pauseReason?: string | null) {
    if (state) s.state = state;
    if (pauseReason !== undefined) s.pauseReason = pauseReason;
    if (logText) {
      s.logs.push({ at: new Date().toISOString(), text: logText });
    }
    s.emitter.emit('update');
  }

  async startSession(params: {
    sessionId: string;
    applicationId: string;
    targetUrl: string;
    pdfPath: string;
    jdText: string;
  }): Promise<CopilotSessionInfo> {
    if (!params.pdfPath || !fs.existsSync(params.pdfPath)) {
      throw new Error('Tailored resume PDF not found. Export the PDF first before launching browser apply.');
    }

    const session: InternalSession = {
      id: params.sessionId,
      applicationId: params.applicationId,
      targetUrl: params.targetUrl,
      state: 'launching',
      logs: [],
      pauseReason: null,
      context: null,
      page: null,
      pdfPath: params.pdfPath,
      jdText: params.jdText,
      emitter: new EventEmitter(),
    };
    this.sessions.set(session.id, session);
    this.emit(session, 'launching', 'Launching persistent personal browser window...');

    // Run async workflow without blocking HTTP response
    void this.runSessionFlow(session);
    return this.getSessionInfo(session.id)!;
  }

  async resumeAutofill(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session || !session.page) {
      throw new Error('Browser session is no longer active.');
    }
    this.emit(session, 'filling', 'Resuming form detection & autofill...', null);
    await this.detectAndFillCurrentPage(session);
  }

  async closeSession(sessionId: string, markApplied = false): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (markApplied) {
      const now = new Date().toISOString();
      db.prepare(`UPDATE applications SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?`).run(
        now,
        now,
        session.applicationId
      );
      this.emit(session, 'completed', 'Marked application as Applied.');
    } else {
      this.emit(session, 'closed', 'Browser copilot session closed.');
    }
    try {
      await session.context?.close();
    } catch {
      // ignore close errors if user already closed browser window
    }
  }

  private async runSessionFlow(session: InternalSession): Promise<void> {
    try {
      const context = await launchPersistentCopilotContext();
      session.context = context;
      const page = context.pages()[0] || (await context.newPage());
      session.page = page;

      context.on('close', () => {
        if (session.state !== 'completed' && session.state !== 'closed') {
          this.emit(session, 'closed', 'Browser window closed by user.');
        }
      });

      this.emit(session, 'navigating', `Opening job URL: ${session.targetUrl}`);
      await page.goto(session.targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForTimeout(1500);

      await this.detectAndFillCurrentPage(session);
    } catch (err) {
      this.emit(
        session,
        'error',
        `Copilot error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async detectAndFillCurrentPage(session: InternalSession): Promise<void> {
    const page = session.page;
    if (!page) return;

    // Check if the page currently requires login or human verification / CAPTCHA
    const gateCheck = await page.evaluate(() => {
      const bodyText = (document.body?.innerText || '').toLowerCase();
      const hasPasswordInput = Boolean(document.querySelector('input[type="password"]'));
      const hasCaptchaFrame = Boolean(
        document.querySelector(
          'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], [class*="g-recaptcha"], [class*="h-captcha"]'
        )
      );
      const looksLikeVerification =
        bodyText.includes('verify you are human') ||
        bodyText.includes('checking your browser') ||
        bodyText.includes('sign in to apply') ||
        bodyText.includes('log in to apply');
      return { hasPasswordInput, hasCaptchaFrame, looksLikeVerification };
    });

    if (gateCheck.hasCaptchaFrame || gateCheck.hasPasswordInput || gateCheck.looksLikeVerification) {
      const reason = gateCheck.hasCaptchaFrame
        ? 'CAPTCHA or human verification detected in the browser. Please complete it manually in Chromium, then click "Resume Autofill".'
        : 'Login / Sign-in gate detected. Please sign in manually in the Chromium window, open the application form, then click "Resume Autofill".';
      this.emit(session, 'paused_auth_or_captcha', reason, reason);
      return;
    }

    this.emit(session, 'filling', 'Scanning application form fields and resume upload inputs...');

    // Click common "Apply" trigger button on job overview pages (Greenhouse / Lever / Ashby) if no form inputs are visible yet
    const hasFormInputs = await page.evaluate(() => {
      return (
        document.querySelectorAll('form input:not([type="hidden"]), form textarea, input[type="file"]').length > 1
      );
    });
    if (!hasFormInputs) {
      const applyTrigger = page
        .locator('a:has-text("Apply for this job"), button:has-text("Apply for this job"), a:has-text("Apply now"), button:has-text("Apply now")')
        .first();
      if ((await applyTrigger.count()) > 0) {
        this.emit(session, 'filling', 'Clicking job Apply button to reveal application form...');
        await applyTrigger.click().catch(() => {});
        await page.waitForTimeout(1500);
      }
    }

    // Upload tailored PDF into file input(s)
    const fileInputs = page.locator('input[type="file"]');
    const fileCount = await fileInputs.count();
    let uploadedResume = false;
    for (let i = 0; i < fileCount; i++) {
      const input = fileInputs.nth(i);
      const accept = (await input.getAttribute('accept')) || '';
      const idOrName = ((await input.getAttribute('id')) || '') + ' ' + ((await input.getAttribute('name')) || '');
      const isCoverLetter = idOrName.toLowerCase().includes('cover');
      if (!isCoverLetter && (!accept || accept.toLowerCase().includes('pdf') || accept.includes('*'))) {
        await input.setInputFiles(session.pdfPath);
        uploadedResume = true;
        this.emit(session, 'filling', 'Attached tailored resume PDF automatically.');
        break;
      }
    }

    // Extract visible text/email/tel/url/textarea/select fields
    const fields = await page.evaluate<DetectedField[]>(() => {
      const results: DetectedField[] = [];
      const els = Array.from(document.querySelectorAll('input, textarea, select'));
      let idx = 0;
      for (const el of els) {
        const htmlEl = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const style = window.getComputedStyle(htmlEl);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const tag = htmlEl.tagName.toLowerCase();
        const type = tag === 'input' ? (htmlEl as HTMLInputElement).type.toLowerCase() : tag;
        if (['hidden', 'submit', 'button', 'reset', 'file', 'image'].includes(type)) continue;

        let label = '';
        if (htmlEl.id) {
          const lbl = document.querySelector(`label[for="${CSS.escape(htmlEl.id)}"]`);
          if (lbl) label = lbl.textContent?.trim() || '';
        }
        if (!label) {
          const parentLabel = htmlEl.closest('label');
          if (parentLabel) label = parentLabel.textContent?.trim() || '';
        }
        if (!label) {
          label = htmlEl.getAttribute('aria-label') || '';
        }
        const options =
          tag === 'select'
            ? Array.from((htmlEl as HTMLSelectElement).options)
                .map((o) => o.text.trim())
                .filter(Boolean)
            : [];

        htmlEl.setAttribute('data-copilot-idx', String(idx));
        results.push({
          index: idx,
          tag,
          type,
          name: htmlEl.getAttribute('name') || '',
          id: htmlEl.id || '',
          label: label.slice(0, 180),
          placeholder: htmlEl.getAttribute('placeholder') || '',
          required: htmlEl.hasAttribute('required'),
          options: options.slice(0, 25),
        });
        idx++;
      }
      return results;
    });

    if (fields.length > 0) {
      const bank = loadMasterBank();
      const qaRows = db.prepare(`SELECT * FROM qa_defaults`).all() as Array<Record<string, unknown>>;
      const qaDefaults: QaDefault[] = qaRows.map((r) => ({
        id: String(r.id),
        questionKey: String(r.question_key),
        questionLabel: String(r.question_label),
        answer: String(r.answer || ''),
      }));

      const prompt = `Map the candidate's saved profile and Q&A defaults to these web job application form fields.
Only output values for fields you can confidently fill from the candidate's real info or reasonable short screening answers grounded in the profile and JD. Skip uncertain demographic/EEO fields unless a default applies. For <select> fields, pick an exact string from "options".

Return valid JSON:
{
  "mappings": [
    { "index": 0, "value": "string", "confidence": "high" }
  ]
}

CANDIDATE PROFILE:
${JSON.stringify({
  profile: bank.profile,
  topSkills: bank.skills.slice(0, 20).map((s) => s.name),
  qaDefaults,
})}

FORM FIELDS:
${JSON.stringify(fields)}

JOB DESCRIPTION EXCERPT:
${session.jdText.slice(0, 2000)}`;

      const { data } = await keyPool.generateJson(prompt, (parsed) => FieldMappingSchema.parse(parsed));

      let filledCount = 0;
      for (const mapping of data.mappings) {
        if (!mapping.value) continue;
        const fieldMeta = fields.find((f) => f.index === mapping.index);
        if (!fieldMeta) continue;
        const locator = page.locator(`[data-copilot-idx="${mapping.index}"]`).first();
        try {
          if (fieldMeta.tag === 'select') {
            await locator.selectOption({ label: mapping.value }).catch(async () => {
              await locator.selectOption(mapping.value);
            });
            filledCount++;
          } else if (fieldMeta.type === 'checkbox' || fieldMeta.type === 'radio') {
            if (['yes', 'true', '1', 'checked'].includes(mapping.value.toLowerCase())) {
              await locator.check();
              filledCount++;
            }
          } else {
            await locator.fill(mapping.value);
            filledCount++;
          }
        } catch {
          // Skip individual non-interactable controls smoothly
        }
      }
      this.emit(
        session,
        'filling',
        `Autofilled ${filledCount} of ${fields.length} detected form fields${uploadedResume ? ' + attached PDF' : ''}.`
      );
    } else {
      this.emit(
        session,
        'filling',
        `No standard form inputs detected on current screen${uploadedResume ? ' (PDF attached)' : ''}.`
      );
    }

    const pauseMsg =
      'Form autofill paused before Submit. Review the filled fields in the Chromium browser window, complete any remaining dropdowns/CAPTCHAs, and click Submit yourself — then click "Mark as Applied" here.';
    this.emit(session, 'awaiting_user_submit', pauseMsg, pauseMsg);
  }
}

export const webApplyCopilot = new WebApplyCopilotManager();
