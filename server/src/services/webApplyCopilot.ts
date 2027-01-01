import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { BrowserContext, Page } from 'playwright';
import { launchPersistentCopilotContext } from './browserLauncher.js';
import { mapFieldsWithAi, type UniversalFieldDescriptor } from './formMapper.js';
import { db } from '../db/database.js';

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

interface ScannedDomField extends UniversalFieldDescriptor {
  index: number;
  optionIds?: string[];
}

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
        // Includes [role="button"] so Google Forms <div role="button"><span>Submit</span></div> works cleanly!
        const els = Array.from(
          document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"], a[href]')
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
          if ((htmlEl as HTMLButtonElement).disabled || htmlEl.getAttribute('aria-disabled') === 'true') continue;

          const rawText =
            htmlEl.tagName.toLowerCase() === 'input'
              ? (htmlEl as HTMLInputElement).value
              : htmlEl.innerText || htmlEl.getAttribute('aria-label') || '';
          const text = rawText.replace(/\s+/g, ' ').trim();
          if (!text || text.length > 48) continue;

          const lower = text.toLowerCase();
          let kind: DetectedButton['kind'] | null = null;
          if (
            /^(submit|submit application|send|send application|complete application|apply and submit)$/.test(lower) ||
            /\b(submit application|submit form|send application)\b/.test(lower)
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
    this.emit(session, 'launching', 'Launching browser window...');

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
      this.emit(session, undefined, 'Brought browser window to front.');
      return this.getSessionInfo(sessionId)!;
    }

    if (payload.action === 'refresh_view') {
      await this.captureView(session);
      this.emit(session);
      return this.getSessionInfo(sessionId)!;
    }

    if (payload.action === 'fill_field' && payload.fieldIndex !== undefined) {
      const value = payload.value ?? '';
      await this.applyValueToTarget(page, payload.fieldIndex, value, [value]);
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

        const postCheck = await page.evaluate(() => {
          const text = (document.body?.innerText || '').toLowerCase();
          const hasCaptcha = Boolean(
            document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"]')
          );
          const hasErrors = Boolean(
            document.querySelector('[aria-invalid="true"], .field-error, .error-message, [role="alert"]')
          );
          const looksConfirmed =
            text.includes('thank you for applying') ||
            text.includes('application has been submitted') ||
            text.includes('application received') ||
            text.includes('successfully submitted') ||
            text.includes('your response has been recorded') ||
            text.includes('submit another response');
          return { hasCaptcha, hasErrors, looksConfirmed };
        });

        if (postCheck.hasCaptcha || (postCheck.hasErrors && !postCheck.looksConfirmed)) {
          const reason = postCheck.hasCaptcha
            ? 'CAPTCHA appeared after clicking Submit. Solve it in the browser, then click Submit or Refresh View.'
            : 'The form showed validation errors after clicking Submit. Check the live screenshot/fields for missing required questions.';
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
            `Clicked "${btnText}". Application status updated to Applied! Verify the confirmation screenshot.`,
            null
          );
        }
        return this.getSessionInfo(sessionId)!;
      }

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
      await context.addInitScript('window.__name = window.__name || function(t) { return t; };');
      session.context = context;
      const page = context.pages()[0] || (await context.newPage());
      session.page = page;

      context.on('close', () => {
        if (session.state !== 'completed' && session.state !== 'closed') {
          this.emit(session, 'closed', 'Browser window closed by user.');
        }
      });

      this.emit(session, 'navigating', `Opening URL: ${session.targetUrl}`);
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

  private async applyValueToTarget(page: Page, index: number, value: string, values: string[]): Promise<boolean> {
    const locator = page.locator(`[data-copilot-idx="${index}"]`).first();
    const kind = await locator.getAttribute('data-copilot-kind').catch(() => 'text');

    if (kind === 'select') {
      await locator.selectOption({ label: value }).catch(async () => locator.selectOption(value));
      return true;
    }

    if (kind === 'radio_group') {
      const lowerVal = value.toLowerCase();
      const clicked = await page.evaluate(
        ({ idx, target }) => {
          const group = document.querySelector(`[data-copilot-idx="${idx}"]`);
          if (!group) return false;
          const radios = Array.from(group.querySelectorAll('input[type="radio"], [role="radio"]')) as HTMLElement[];
          for (const r of radios) {
            const lbl = (
              r.getAttribute('aria-label') ||
              r.getAttribute('data-value') ||
              r.closest('label')?.innerText ||
              r.parentElement?.innerText ||
              ''
            )
              .trim()
              .toLowerCase();
            if (lbl === target || lbl.includes(target) || target.includes(lbl)) {
              r.click();
              return true;
            }
          }
          return false;
        },
        { idx: index, target: lowerVal }
      );
      return clicked;
    }

    if (kind === 'checkbox_group' || kind === 'checkbox') {
      const targets = (values.length > 0 ? values : [value]).map((v) => v.trim().toLowerCase()).filter(Boolean);
      const clicked = await page.evaluate(
        ({ idx, targets: tgtList, singleKind }) => {
          const container = document.querySelector(`[data-copilot-idx="${idx}"]`) as HTMLElement | null;
          if (!container) return false;
          if (singleKind === 'checkbox' && container.matches('input[type="checkbox"], [role="checkbox"]')) {
            const wantYes = tgtList.some((v) => ['yes', 'true', '1', 'agree', 'checked'].includes(v));
            if (wantYes) {
              const checked =
                (container as HTMLInputElement).checked || container.getAttribute('aria-checked') === 'true';
              if (!checked) container.click();
            }
            return true;
          }
          const boxes = Array.from(container.querySelectorAll('input[type="checkbox"], [role="checkbox"]')) as HTMLElement[];
          let any = false;
          for (const b of boxes) {
            const lbl = (
              b.getAttribute('aria-label') ||
              b.getAttribute('data-value') ||
              b.closest('label')?.innerText ||
              b.parentElement?.innerText ||
              ''
            )
              .trim()
              .toLowerCase();
            if (tgtList.some((t) => lbl === t || lbl.includes(t) || t.includes(lbl))) {
              const checked = (b as HTMLInputElement).checked || b.getAttribute('aria-checked') === 'true';
              if (!checked) b.click();
              any = true;
            }
          }
          return any;
        },
        { idx: index, targets, singleKind: kind }
      );
      return clicked;
    }

    if (kind === 'listbox') {
      await locator.click({ timeout: 5000 });
      await page.waitForTimeout(250);
      const lowerVal = value.toLowerCase();
      const clicked = await page.evaluate((target) => {
        const opts = Array.from(document.querySelectorAll('[role="option"]')) as HTMLElement[];
        for (const opt of opts) {
          const rect = opt.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          const txt = (opt.innerText || opt.getAttribute('data-value') || '').trim().toLowerCase();
          if (!txt || txt === 'choose') continue;
          if (txt === target || txt.includes(target) || target.includes(txt)) {
            opt.click();
            return true;
          }
        }
        return false;
      }, lowerVal);
      return clicked;
    }

    // Standard text / textarea / contenteditable
    await locator.focus().catch(() => {});
    await locator.fill(value);
    await locator
      .evaluate((el, v) => {
        const tag = el.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea') {
          const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, v);
          else (el as HTMLInputElement).value = v;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
      }, value)
      .catch(() => {});
    return true;
  }

  private async detectAndFillCurrentPage(session: InternalSession): Promise<void> {
    const page = session.page;
    if (!page || page.isClosed()) return;

    await page.evaluate('window.__name = window.__name || function(t) { return t; };').catch(() => {});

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
        bodyText.includes('log in to apply') ||
        (bodyText.includes('sign in to continue') && bodyText.includes('google'));
      return { visiblePassword, visibleCaptcha, looksLikeVerification };
    });

    if (gateCheck.visibleCaptcha || gateCheck.visiblePassword || gateCheck.looksLikeVerification) {
      await this.captureView(session);
      const reason = gateCheck.visibleCaptcha
        ? 'CAPTCHA / human verification detected. Complete it in the browser, then click "Scan & Autofill This Page".'
        : 'Sign-in gate detected. Tip: Use the Chrome Extension ("My Chrome" tab) to run inside your already-signed-in browser, or sign in here and click "Scan & Autofill This Page".';
      this.emit(session, 'paused_auth_or_captcha', reason, reason);
      return;
    }

    this.emit(session, 'filling', 'Scanning application form fields and widgets...');

    // Click initial "Apply" trigger button on job overview pages if no form inputs are visible yet
    const hasFormInputs = await page.evaluate(() => {
      return (
        document.querySelectorAll(
          'input:not([type="hidden"]), textarea, select, [role="radiogroup"], [role="listbox"], [role="textbox"]'
        ).length > 0
      );
    });
    if (!hasFormInputs) {
      const applyTrigger = page
        .locator(
          'a:has-text("Apply for this job"), button:has-text("Apply for this job"), a:has-text("Apply now"), button:has-text("Apply now")'
        )
        .first();
      if ((await applyTrigger.count()) > 0) {
        this.emit(session, 'filling', 'Clicking job Apply button to reveal form...');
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

    // Universal DOM Scanner: supports Google Forms, ARIA widgets, React inputs, and standard HTML forms
    const fields = await page.evaluate<ScannedDomField[]>(() => {
      document.querySelectorAll('[data-copilot-idx]').forEach((el) => {
        el.removeAttribute('data-copilot-idx');
        el.removeAttribute('data-copilot-kind');
      });

      const results: ScannedDomField[] = [];
      let idx = 0;

      const isVisible = (el: Element): boolean => {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && (r.width > 0 || r.height > 0);
      };

      const resolveLabel = (el: Element): string => {
        const ariaLabelledBy = el.getAttribute('aria-labelledby');
        if (ariaLabelledBy) {
          const text = ariaLabelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.innerText?.trim() || '')
            .filter(Boolean)
            .join(' ');
          if (text) return text.replace(/\s+/g, ' ').trim();
        }
        if ((el as HTMLElement).id) {
          const lbl = document.querySelector(`label[for="${CSS.escape((el as HTMLElement).id)}"]`);
          if (lbl?.textContent?.trim()) return lbl.textContent.trim();
        }
        const parentLbl = el.closest('label');
        if (parentLbl?.textContent?.trim()) return parentLbl.textContent.trim();

        const ariaLabel = el.getAttribute('aria-label')?.trim();
        if (ariaLabel) return ariaLabel;

        // Google Forms & modern card containers
        const listItem = el.closest('[role="listitem"], fieldset, .form-group, .field');
        if (listItem) {
          const heading = listItem.querySelector('[role="heading"], legend, .M7eMe, h2, h3, h4, label');
          if (heading?.textContent?.trim()) return heading.textContent.replace(/\s+/g, ' ').trim();
        }
        return (
          el.getAttribute('placeholder') ||
          el.getAttribute('name') ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim();
      };

      // 1. Google Forms / ARIA Radio Groups
      const radioGroups = Array.from(document.querySelectorAll('[role="radiogroup"]'));
      const handledRadios = new Set<Element>();
      for (const rg of radioGroups) {
        if (!isVisible(rg)) continue;
        const radios = Array.from(rg.querySelectorAll('[role="radio"], input[type="radio"]'));
        if (radios.length === 0) continue;
        radios.forEach((r) => handledRadios.add(r));
        const options = radios
          .map((r) =>
            (r.getAttribute('aria-label') || r.getAttribute('data-value') || r.parentElement?.innerText || '').trim()
          )
          .filter(Boolean);
        rg.setAttribute('data-copilot-idx', String(idx));
        rg.setAttribute('data-copilot-kind', 'radio_group');
        results.push({
          index: idx,
          fieldId: `f_${idx}`,
          kind: 'radio_group',
          type: 'radio_group',
          label: resolveLabel(rg).slice(0, 180),
          required: rg.getAttribute('aria-required') === 'true',
          options: options.slice(0, 25),
        });
        idx++;
      }

      // 2. Google Forms / ARIA Listboxes (Dropdowns)
      const listboxes = Array.from(document.querySelectorAll('[role="listbox"]'));
      for (const lb of listboxes) {
        if (!isVisible(lb)) continue;
        const optTexts = Array.from(lb.querySelectorAll('[role="option"]'))
          .map((o) => (o.textContent || o.getAttribute('data-value') || '').trim())
          .filter((t) => t && t.toLowerCase() !== 'choose');
        lb.setAttribute('data-copilot-idx', String(idx));
        lb.setAttribute('data-copilot-kind', 'listbox');
        results.push({
          index: idx,
          fieldId: `f_${idx}`,
          kind: 'listbox',
          type: 'listbox',
          label: resolveLabel(lb).slice(0, 180),
          required: lb.getAttribute('aria-required') === 'true',
          options: optTexts.slice(0, 30),
        });
        idx++;
      }

      // 3. Google Forms Checkbox Groups inside [role="listitem"] (multiple [role="checkbox"])
      const handledCheckboxes = new Set<Element>();
      const listItems = Array.from(document.querySelectorAll('[role="listitem"], fieldset'));
      for (const item of listItems) {
        if (!isVisible(item)) continue;
        const cbs = Array.from(item.querySelectorAll('[role="checkbox"], input[type="checkbox"]')).filter(
          (c) => !handledCheckboxes.has(c)
        );
        if (cbs.length >= 2) {
          cbs.forEach((c) => handledCheckboxes.add(c));
          const options = cbs
            .map((c) =>
              (c.getAttribute('aria-label') || c.getAttribute('data-value') || c.parentElement?.innerText || '').trim()
            )
            .filter(Boolean);
          item.setAttribute('data-copilot-idx', String(idx));
          item.setAttribute('data-copilot-kind', 'checkbox_group');
          results.push({
            index: idx,
            fieldId: `f_${idx}`,
            kind: 'checkbox_group',
            type: 'checkbox_group',
            label: resolveLabel(item).slice(0, 180),
            options: options.slice(0, 25),
          });
          idx++;
        }
      }

      // 4. Native inputs, textareas, selects, single checkboxes
      const nativeEls = Array.from(document.querySelectorAll('input, textarea, select, [role="checkbox"]'));
      for (const el of nativeEls) {
        if (handledRadios.has(el) || handledCheckboxes.has(el) || !isVisible(el)) continue;
        const tag = el.tagName.toLowerCase();
        const rawType =
          el.getAttribute('role') === 'checkbox'
            ? 'checkbox'
            : tag === 'input'
            ? (el as HTMLInputElement).type.toLowerCase()
            : tag;
        if (['hidden', 'submit', 'button', 'reset', 'file', 'image', 'radio'].includes(rawType)) continue;

        const kind: ScannedDomField['kind'] =
          tag === 'select'
            ? 'select'
            : tag === 'textarea'
            ? 'textarea'
            : rawType === 'checkbox'
            ? 'checkbox'
            : 'text';

        const options =
          tag === 'select'
            ? Array.from((el as HTMLSelectElement).options)
                .map((o) => o.text.trim())
                .filter(Boolean)
            : [];

        el.setAttribute('data-copilot-idx', String(idx));
        el.setAttribute('data-copilot-kind', kind);
        results.push({
          index: idx,
          fieldId: `f_${idx}`,
          kind,
          type: rawType,
          label: resolveLabel(el).slice(0, 180) || `Field #${idx + 1}`,
          placeholder: el.getAttribute('placeholder') || '',
          required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
          options: options.slice(0, 25),
        });
        idx++;
      }

      return results;
    });

    if (fields.length > 0) {
      const descriptors: UniversalFieldDescriptor[] = fields.map((f) => ({
        fieldId: f.fieldId,
        kind: f.kind,
        type: f.type,
        label: f.label,
        placeholder: f.placeholder,
        required: f.required,
        options: f.options,
      }));

      const { mappings } = await mapFieldsWithAi({
        fields: descriptors,
        jdText: session.jdText,
        pageUrl: session.currentUrl,
        pageTitle: session.pageTitle,
      });

      const mapById = new Map(mappings.map((m) => [m.fieldId, m]));
      let filledCount = 0;

      for (const fieldMeta of fields) {
        const mapped = mapById.get(fieldMeta.fieldId);
        const val = (mapped?.value || '').trim();
        const vals = mapped?.values || [];
        if (!val && vals.length === 0) {
          report.push({
            index: fieldMeta.index,
            label: fieldMeta.label,
            value: '',
            status: 'skipped',
          });
          continue;
        }
        try {
          const ok = await this.applyValueToTarget(page, fieldMeta.index, val, vals);
          if (ok) {
            filledCount++;
            report.push({
              index: fieldMeta.index,
              label: fieldMeta.label,
              value: vals.length > 0 ? vals.join(', ') : val,
              status: 'filled',
            });
          } else {
            report.push({
              index: fieldMeta.index,
              label: fieldMeta.label,
              value: '',
              status: 'skipped',
            });
          }
        } catch {
          report.push({
            index: fieldMeta.index,
            label: fieldMeta.label,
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
        `No fillable inputs detected on this screen${uploadedResume ? ' (PDF attached)' : ''}. Check the live preview below.`
      );
    }

    const pauseMsg =
      'Paused for your review. Check the live screenshot & filled fields below, then click Continue / Submit.';
    this.emit(session, 'awaiting_user_submit', pauseMsg, pauseMsg);
  }
}

export const webApplyCopilot = new WebApplyCopilotManager();
