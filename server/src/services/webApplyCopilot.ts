import fs from 'node:fs';
import path from 'node:path';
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
  state: CopilotSessionState;
  logs: Array<{ at: string; text: string }>;
  pauseReason: string | null;
  screenshotUpdatedAt: string | null;
  filledFields: FilledFieldReport[];
  detectedButtons: DetectedButton[];
}

interface InternalSession extends CopilotSessionInfo {
  context: BrowserContext | null;
  page: Page | null;
  pdfPath: string;
  jdText: string;
  screenshotBuffer: Buffer | null;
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
      currentUrl: s.currentUrl,
      pageTitle: s.pageTitle,
      state: s.state,
      logs: s.logs,
      pauseReason: s.pauseReason,
      screenshotUpdatedAt: s.screenshotUpdatedAt,
      filledFields: s.filledFields,
      detectedButtons: s.detectedButtons,
    };
  }

  getScreenshot(sessionId: string): Buffer | null {
    return this.sessions.get(sessionId)?.screenshotBuffer || null;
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

  private async captureView(s: InternalSession): Promise<void> {
    const page = s.page;
    if (!page || page.isClosed()) return;
    try {
      s.currentUrl = page.url() || s.currentUrl;
      s.pageTitle = (await page.title().catch(() => '')) || '';
      s.detectedButtons = await this.scanButtons(page);
      s.screenshotBuffer = await page.screenshot({ type: 'jpeg', quality: 65 });
      s.screenshotUpdatedAt = new Date().toISOString();
    } catch {
      // ignore transient screenshot capture issues during navigation
    }
  }

  private async scanButtons(page: Page): Promise<DetectedButton[]> {
    try {
      return await page.evaluate<DetectedButton[]>(() => {
        document.querySelectorAll('[data-copilot-btn-idx]').forEach((el) => el.removeAttribute('data-copilot-btn-idx'));
        const els = Array.from(
          document.querySelectorAll('button, input[type="submit"], input[type="button"], a[role="button"], a[href]')
        );
        const found: DetectedButton[] = [];
        const seenText = new Set<string>();
        let idx = 0;

        for (const el of els) {
          const htmlEl = el as HTMLElement;
          const style = window.getComputedStyle(htmlEl);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const rect = htmlEl.getBoundingClientRect();
          if (rect.width < 20 || rect.height < 16) continue;
          if ((htmlEl as HTMLButtonElement).disabled) continue;

          const rawText =
            htmlEl.tagName.toLowerCase() === 'input'
              ? (htmlEl as HTMLInputElement).value
              : htmlEl.innerText || htmlEl.getAttribute('aria-label') || '';
          const text = rawText.replace(/\s+/g, ' ').trim();
          if (!text || text.length > 48) continue;

          const lower = text.toLowerCase();
          let kind: DetectedButton['kind'] | null = null;
          if (
            /\b(submit application|submit|send application|complete application|apply and submit)\b/.test(lower)
          ) {
            kind = 'submit';
          } else if (
            /^(next|continue|save & continue|save and continue|proceed|review application|review)$/.test(lower) ||
            /\b(next step|continue to)\b/.test(lower)
          ) {
            kind = 'next';
          } else if (/\b(apply for this job|apply now|easy apply|start application)\b/.test(lower)) {
            kind = 'apply_trigger';
          }

          if (!kind) continue;
          const key = `${kind}:${lower}`;
          if (seenText.has(key)) continue;
          seenText.add(key);

          htmlEl.setAttribute('data-copilot-btn-idx', String(idx));
          found.push({ index: idx, text, kind });
          idx++;
        }
        return found.slice(0, 6);
      });
    } catch {
      return [];
    }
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
      currentUrl: params.targetUrl,
      pageTitle: '',
      state: 'launching',
      logs: [],
      pauseReason: null,
      screenshotUpdatedAt: null,
      filledFields: [],
      detectedButtons: [],
      context: null,
      page: null,
      pdfPath: params.pdfPath,
      jdText: params.jdText,
      screenshotBuffer: null,
      emitter: new EventEmitter(),
    };
    this.sessions.set(session.id, session);
    this.emit(session, 'launching', 'Launching persistent personal browser window...');

    void this.runSessionFlow(session);
    return this.getSessionInfo(session.id)!;
  }

  async resumeAutofill(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session || !session.page || session.page.isClosed()) {
      throw new Error('Browser session is no longer active.');
    }
    this.emit(session, 'filling', 'Scanning active browser screen & autofilling fields...', null);
    await this.detectAndFillCurrentPage(session);
  }

  async performAction(
    sessionId: string,
    payload: {
      action: 'refresh_view' | 'bring_to_front' | 'click_button' | 'fill_field';
      buttonIndex?: number;
      isSubmit?: boolean;
      fieldIndex?: number;
      value?: string;
    }
  ): Promise<CopilotSessionInfo> {
    const session = this.sessions.get(sessionId);
    if (!session || !session.page || session.page.isClosed()) {
      throw new Error('Browser session is no longer active.');
    }
    const page = session.page;

    if (payload.action === 'bring_to_front') {
      await page.bringToFront();
      await this.captureView(session);
      this.emit(session, undefined, 'Brought Chromium window to front.');
      return this.getSessionInfo(sessionId)!;
    }

    if (payload.action === 'refresh_view') {
      await this.captureView(session);
      this.emit(session);
      return this.getSessionInfo(sessionId)!;
    }

    if (payload.action === 'fill_field' && payload.fieldIndex !== undefined) {
      const value = payload.value ?? '';
      const locator = page.locator(`[data-copilot-idx="${payload.fieldIndex}"]`).first();
      const tag = await locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => 'input');
      const type = await locator.getAttribute('type').catch(() => 'text');

      if (tag === 'select') {
        await locator.selectOption({ label: value }).catch(async () => locator.selectOption(value));
      } else if (type === 'checkbox' || type === 'radio') {
        if (['yes', 'true', '1', 'checked'].includes(value.toLowerCase())) await locator.check();
      } else {
        await locator.fill(value);
      }

      const existing = session.filledFields.find((f) => f.index === payload.fieldIndex);
      if (existing) {
        existing.value = value;
        existing.status = value ? 'filled' : 'skipped';
      }
      await this.captureView(session);
      this.emit(session, undefined, `Updated "${existing?.label || `Field #${payload.fieldIndex}`}" to "${value}".`);
      return this.getSessionInfo(sessionId)!;
    }

    if (payload.action === 'click_button' && payload.buttonIndex !== undefined) {
      const btnMeta = session.detectedButtons.find((b) => b.index === payload.buttonIndex);
      const locator = page.locator(`[data-copilot-btn-idx="${payload.buttonIndex}"]`).first();
      const btnText = btnMeta?.text || 'Button';
      await locator.scrollIntoViewIfNeeded().catch(() => {});

      if (payload.isSubmit) {
        this.emit(session, 'filling', `Clicking Submit button ("${btnText}")...`, null);
        await locator.click({ timeout: 10_000 });
        await page.waitForTimeout(2500);
        await this.captureView(session);

        // Check whether confirmation appeared or validation/CAPTCHA remained on screen
        const postCheck = await page.evaluate(() => {
          const text = (document.body?.innerText || '').toLowerCase();
          const hasCaptcha = Boolean(
            document.querySelector(
              'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"]'
            )
          );
          const hasErrors = Boolean(
            document.querySelector('[aria-invalid="true"], .field-error, .error-message')
          );
          const looksConfirmed =
            text.includes('thank you for applying') ||
            text.includes('application has been submitted') ||
            text.includes('application received') ||
            text.includes('successfully submitted');
          return { hasCaptcha, hasErrors, looksConfirmed };
        });

        if (postCheck.hasCaptcha || (postCheck.hasErrors && !postCheck.looksConfirmed)) {
          const reason = postCheck.hasCaptcha
            ? 'CAPTCHA appeared after clicking Submit. Please solve it in the browser window, then click Submit or Refresh View.'
            : 'The form highlighted validation errors after clicking Submit. Check the live preview/filled fields and fix missing values.';
          this.emit(session, 'awaiting_user_submit', reason, reason);
        } else {
          const now = new Date().toISOString();
          db.prepare(`UPDATE applications SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?`).run(
            now,
            now,
            session.applicationId
          );
          this.emit(
            session,
            'completed',
            `Clicked "${btnText}". Application status updated to Applied! Verify the confirmation screenshot above.`,
            null
          );
        }
        return this.getSessionInfo(sessionId)!;
      }

      // Next / Continue / Apply trigger click -> scan next step automatically
      this.emit(session, 'filling', `Clicking "${btnText}" and scanning next step...`, null);
      await locator.click({ timeout: 10_000 });
      await page.waitForTimeout(1800);
      await this.detectAndFillCurrentPage(session);
      return this.getSessionInfo(sessionId)!;
    }

    return this.getSessionInfo(sessionId)!;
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
      this.emit(session, 'completed', 'Marked application as Applied.', null);
    } else {
      this.emit(session, 'closed', 'Browser copilot session closed.', null);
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
      await this.captureView(session);
      this.emit(session, 'navigating', `Loaded page: ${session.pageTitle || session.currentUrl}`);

      await this.detectAndFillCurrentPage(session);
    } catch (err) {
      await this.captureView(session);
      this.emit(
        session,
        'error',
        `Copilot error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async detectAndFillCurrentPage(session: InternalSession): Promise<void> {
    const page = session.page;
    if (!page || page.isClosed()) return;

    // Only treat *visible* password inputs or active CAPTCHAs as a pause gate
    const gateCheck = await page.evaluate(() => {
      const bodyText = (document.body?.innerText || '').toLowerCase();
      const visiblePassword = Array.from(document.querySelectorAll('input[type="password"]')).some((el) => {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      const visibleCaptcha = Array.from(
        document.querySelectorAll(
          'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], [class*="g-recaptcha"], [class*="h-captcha"]'
        )
      ).some((el) => {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      const looksLikeVerification =
        bodyText.includes('verify you are human') ||
        bodyText.includes('checking your browser') ||
        bodyText.includes('sign in to apply') ||
        bodyText.includes('log in to apply');
      return { visiblePassword, visibleCaptcha, looksLikeVerification };
    });

    if (gateCheck.visibleCaptcha || gateCheck.visiblePassword || gateCheck.looksLikeVerification) {
      await this.captureView(session);
      const reason = gateCheck.visibleCaptcha
        ? 'CAPTCHA / human verification detected. Complete it in the Chromium browser window, then click "Scan & Autofill This Page".'
        : 'Login / Sign-in gate detected. Sign in inside the Chromium window until the application form opens, then click "Scan & Autofill This Page".';
      this.emit(session, 'paused_auth_or_captcha', reason, reason);
      return;
    }

    this.emit(session, 'filling', 'Scanning application form fields and resume upload inputs...');

    // Click initial "Apply" trigger button on job overview pages if no form inputs are visible yet
    const hasFormInputs = await page.evaluate(() => {
      return (
        document.querySelectorAll('form input:not([type="hidden"]), form textarea, input[type="file"]').length > 1
      );
    });
    if (!hasFormInputs) {
      const applyTrigger = page
        .locator(
          'a:has-text("Apply for this job"), button:has-text("Apply for this job"), a:has-text("Apply now"), button:has-text("Apply now")'
        )
        .first();
      if ((await applyTrigger.count()) > 0) {
        this.emit(session, 'filling', 'Clicking job Apply button to reveal application form...');
        await applyTrigger.click().catch(() => {});
        await page.waitForTimeout(1500);
        await this.captureView(session);
      }
    }

    const report: FilledFieldReport[] = [];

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
        report.push({
          index: -1,
          label: 'Resume / CV File Upload',
          value: path.basename(session.pdfPath),
          status: 'uploaded',
        });
        this.emit(session, 'filling', `Attached tailored PDF (${path.basename(session.pdfPath)}).`);
        break;
      }
    }

    // Extract visible inputs
    const fields = await page.evaluate<DetectedField[]>(() => {
      document.querySelectorAll('[data-copilot-idx]').forEach((el) => el.removeAttribute('data-copilot-idx'));
      const results: DetectedField[] = [];
      const els = Array.from(document.querySelectorAll('input, textarea, select'));
      let idx = 0;
      for (const el of els) {
        const htmlEl = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const style = window.getComputedStyle(htmlEl);
        const rect = htmlEl.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || (rect.width === 0 && rect.height === 0)) {
          continue;
        }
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
          label = htmlEl.getAttribute('aria-label') || htmlEl.getAttribute('placeholder') || htmlEl.getAttribute('name') || '';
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
          label: label.replace(/\s+/g, ' ').trim().slice(0, 140),
          placeholder: htmlEl.getAttribute('placeholder') || '',
          required: htmlEl.hasAttribute('required') || htmlEl.getAttribute('aria-required') === 'true',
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

      const mapByIndex = new Map(data.mappings.map((m) => [m.index, m.value]));
      let filledCount = 0;

      for (const fieldMeta of fields) {
        const val = (mapByIndex.get(fieldMeta.index) || '').trim();
        if (!val) {
          report.push({
            index: fieldMeta.index,
            label: fieldMeta.label || fieldMeta.name || `Field #${fieldMeta.index + 1}`,
            value: '',
            status: 'skipped',
          });
          continue;
        }
        const locator = page.locator(`[data-copilot-idx="${fieldMeta.index}"]`).first();
        try {
          if (fieldMeta.tag === 'select') {
            await locator.selectOption({ label: val }).catch(async () => locator.selectOption(val));
            filledCount++;
          } else if (fieldMeta.type === 'checkbox' || fieldMeta.type === 'radio') {
            if (['yes', 'true', '1', 'checked'].includes(val.toLowerCase())) {
              await locator.check();
              filledCount++;
            }
          } else {
            await locator.fill(val);
            filledCount++;
          }
          report.push({
            index: fieldMeta.index,
            label: fieldMeta.label || fieldMeta.name || `Field #${fieldMeta.index + 1}`,
            value: val,
            status: 'filled',
          });
        } catch {
          report.push({
            index: fieldMeta.index,
            label: fieldMeta.label || fieldMeta.name || `Field #${fieldMeta.index + 1}`,
            value: '',
            status: 'skipped',
          });
        }
      }

      session.filledFields = report;
      await this.captureView(session);
      this.emit(
        session,
        'filling',
        `Autofilled ${filledCount} of ${fields.length} detected fields${uploadedResume ? ' + attached PDF' : ''}.`
      );
    } else {
      session.filledFields = report;
      await this.captureView(session);
      this.emit(
        session,
        'filling',
        `No text inputs detected on this screen${uploadedResume ? ' (PDF attached)' : ''}. Check the live preview below.`
      );
    }

    const pauseMsg =
      'Paused for your review. Check the live screenshot & filled fields below, fill any skipped fields if needed, then click Continue / Submit (or click Submit inside the browser).';
    this.emit(session, 'awaiting_user_submit', pauseMsg, pauseMsg);
  }
}

export const webApplyCopilot = new WebApplyCopilotManager();
