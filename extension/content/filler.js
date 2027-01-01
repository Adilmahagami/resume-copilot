(() => {
  if (window.__resumeCopilotFillerInstalled) return;
  window.__resumeCopilotFillerInstalled = true;

  const PANEL_ID = 'resume-copilot-floating-panel';

  function isVisible(el) {
    if (!el) return false;
    const s = window.getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  function resolveLabel(el) {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const txt = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText?.trim() || '')
        .filter(Boolean)
        .join(' ');
      if (txt) return txt.replace(/\s+/g, ' ').trim();
    }

    if (el.id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl?.textContent?.trim()) return lbl.textContent.replace(/\s+/g, ' ').trim();
      } catch {
        // ignore invalid css id
      }
    }

    const parentLbl = el.closest('label');
    if (parentLbl?.textContent?.trim()) return parentLbl.textContent.replace(/\s+/g, ' ').trim();

    const ariaLabel = el.getAttribute('aria-label')?.trim();
    if (ariaLabel) return ariaLabel;

    const container = el.closest('[role="listitem"], fieldset, .form-group, .field, .question');
    if (container) {
      const heading = container.querySelector('[role="heading"], legend, .M7eMe, h2, h3, h4, label');
      if (heading?.textContent?.trim()) return heading.textContent.replace(/\s+/g, ' ').trim();
    }

    return (el.getAttribute('placeholder') || el.getAttribute('name') || '').replace(/\s+/g, ' ').trim();
  }

  function scanPageFieldsAndButtons() {
    const elementMap = new Map();
    const descriptors = [];
    let idx = 0;

    // Scan ALL file inputs (including display:none / opacity:0 inputs behind custom Upload dropzones!)
    const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));

    // 1. Radio groups
    const handledRadios = new Set();
    for (const rg of document.querySelectorAll('[role="radiogroup"]')) {
      if (!isVisible(rg)) continue;
      const radios = Array.from(rg.querySelectorAll('[role="radio"], input[type="radio"]'));
      if (radios.length === 0) continue;
      radios.forEach((r) => handledRadios.add(r));
      const options = radios
        .map((r) => (r.getAttribute('aria-label') || r.getAttribute('data-value') || r.parentElement?.innerText || '').trim())
        .filter(Boolean);
      const fieldId = `f_${idx++}`;
      elementMap.set(fieldId, { el: rg, kind: 'radio_group', radios });
      descriptors.push({
        fieldId,
        kind: 'radio_group',
        type: 'radio_group',
        label: resolveLabel(rg).slice(0, 180),
        required: rg.getAttribute('aria-required') === 'true',
        options: options.slice(0, 25),
      });
    }

    const nativeRadioGroups = new Map();
    for (const r of document.querySelectorAll('input[type="radio"]')) {
      if (handledRadios.has(r) || !isVisible(r)) continue;
      const key = r.getAttribute('name') || `anon_${idx}`;
      if (!nativeRadioGroups.has(key)) nativeRadioGroups.set(key, []);
      nativeRadioGroups.get(key).push(r);
    }
    for (const [groupName, radios] of nativeRadioGroups.entries()) {
      const options = radios
        .map((r) => (r.closest('label')?.innerText || r.getAttribute('aria-label') || r.value || '').trim())
        .filter(Boolean);
      const fieldId = `f_${idx++}`;
      const anchor = radios[0].closest('fieldset, [role="listitem"], .form-group') || radios[0];
      elementMap.set(fieldId, { el: anchor, kind: 'radio_group', radios });
      descriptors.push({
        fieldId,
        kind: 'radio_group',
        type: 'radio_group',
        label: resolveLabel(anchor).slice(0, 180) || groupName,
        options: options.slice(0, 25),
      });
    }

    // 2. ARIA Listboxes (Google Forms Dropdowns)
    for (const lb of document.querySelectorAll('[role="listbox"]')) {
      if (!isVisible(lb)) continue;
      const options = Array.from(lb.querySelectorAll('[role="option"]'))
        .map((o) => (o.textContent || o.getAttribute('data-value') || '').trim())
        .filter((t) => t && t.toLowerCase() !== 'choose');
      const fieldId = `f_${idx++}`;
      elementMap.set(fieldId, { el: lb, kind: 'listbox' });
      descriptors.push({
        fieldId,
        kind: 'listbox',
        type: 'listbox',
        label: resolveLabel(lb).slice(0, 180),
        required: lb.getAttribute('aria-required') === 'true',
        options: options.slice(0, 30),
      });
    }

    // 3. Checkbox groups
    const handledCheckboxes = new Set();
    for (const container of document.querySelectorAll('[role="listitem"], fieldset')) {
      if (!isVisible(container)) continue;
      const cbs = Array.from(container.querySelectorAll('[role="checkbox"], input[type="checkbox"]')).filter(
        (c) => !handledCheckboxes.has(c) && isVisible(c)
      );
      if (cbs.length >= 2) {
        cbs.forEach((c) => handledCheckboxes.add(c));
        const options = cbs
          .map((c) => (c.getAttribute('aria-label') || c.getAttribute('data-value') || c.closest('label')?.innerText || c.parentElement?.innerText || '').trim())
          .filter(Boolean);
        const fieldId = `f_${idx++}`;
        elementMap.set(fieldId, { el: container, kind: 'checkbox_group', checkboxes: cbs });
        descriptors.push({
          fieldId,
          kind: 'checkbox_group',
          type: 'checkbox_group',
          label: resolveLabel(container).slice(0, 180),
          options: options.slice(0, 25),
        });
      }
    }

    // 4. Text inputs, textareas, selects, single checkboxes, contenteditable
    for (const el of document.querySelectorAll('input, textarea, select, [role="checkbox"], [contenteditable="true"]')) {
      if (handledRadios.has(el) || handledCheckboxes.has(el) || !isVisible(el)) continue;
      const tag = el.tagName.toLowerCase();
      const rawType =
        el.getAttribute('role') === 'checkbox'
          ? 'checkbox'
          : el.getAttribute('contenteditable') === 'true'
          ? 'textarea'
          : tag === 'input'
          ? (el.type || 'text').toLowerCase()
          : tag;

      if (['hidden', 'submit', 'button', 'reset', 'file', 'image', 'radio'].includes(rawType)) continue;
      if (el.getAttribute('contenteditable') === 'true' && el.querySelector('input, textarea')) continue;

      const kind =
        tag === 'select'
          ? 'select'
          : tag === 'textarea' || el.getAttribute('contenteditable') === 'true'
          ? 'textarea'
          : rawType === 'checkbox'
          ? 'checkbox'
          : 'text';

      const options =
        tag === 'select'
          ? Array.from(el.options)
              .map((o) => o.text.trim())
              .filter(Boolean)
          : [];

      const fieldId = `f_${idx++}`;
      elementMap.set(fieldId, { el, kind });
      descriptors.push({
        fieldId,
        kind,
        type: rawType,
        label: resolveLabel(el).slice(0, 180) || `Field ${idx}`,
        placeholder: el.getAttribute('placeholder') || '',
        required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
        options: options.slice(0, 30),
      });
    }

    // 5. Scan Next / Submit / Add File buttons
    const buttons = [];
    const seenBtn = new Set();
    for (const el of document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"], a[href]')) {
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 18) continue;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const raw = el.tagName.toLowerCase() === 'input' ? el.value : el.innerText || el.getAttribute('aria-label') || '';
      const text = raw.replace(/\s+/g, ' ').trim();
      if (!text || text.length > 48) continue;
      const lower = text.toLowerCase();

      let kind = null;
      if (
        /^(submit|submit application|send|send application|complete application)$/.test(lower) ||
        /\b(submit application|submit form|send application)\b/.test(lower)
      ) {
        kind = 'submit';
      } else if (
        /^(next|continue|save & continue|save and continue|proceed|review)$/.test(lower) ||
        /\b(next step|continue to)\b/.test(lower)
      ) {
        kind = 'next';
      } else if (/\b(apply for this job|apply now|easy apply)\b/.test(lower)) {
        kind = 'apply_trigger';
      } else if (/^(add file|upload file|upload resume|attach resume|choose file)$/.test(lower)) {
        kind = 'add_file';
      }
      if (!kind) continue;
      const key = `${kind}:${lower}`;
      if (seenBtn.has(key)) continue;
      seenBtn.add(key);
      buttons.push({ el, text, kind });
    }

    return { descriptors, elementMap, fileInputs, buttons };
  }

  function setNativeValue(el, value) {
    el.focus();
    const tag = el.tagName.toLowerCase();
    if (el.getAttribute('contenteditable') === 'true') {
      el.innerText = value;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      return;
    }
    const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  async function applyFieldValue(entry, mapping) {
    const val = (mapping.value || '').trim();
    const vals = (mapping.values || []).map((v) => v.trim()).filter(Boolean);
    if (!val && vals.length === 0) return false;

    if (entry.kind === 'select') {
      const lower = val.toLowerCase();
      const opt = Array.from(entry.el.options).find(
        (o) => o.text.trim().toLowerCase() === lower || o.text.trim().toLowerCase().includes(lower)
      );
      if (!opt) return false;
      entry.el.value = opt.value;
      entry.el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    if (entry.kind === 'radio_group') {
      const lower = val.toLowerCase();
      for (const r of entry.radios) {
        const lbl = (
          r.getAttribute('aria-label') ||
          r.getAttribute('data-value') ||
          r.closest('label')?.innerText ||
          r.parentElement?.innerText ||
          ''
        )
          .trim()
          .toLowerCase();
        if (lbl === lower || lbl.includes(lower) || lower.includes(lbl)) {
          r.scrollIntoView({ block: 'center' });
          r.click();
          return true;
        }
      }
      return false;
    }

    if (entry.kind === 'checkbox_group') {
      const targets = (vals.length > 0 ? vals : [val]).map((v) => v.toLowerCase());
      let any = false;
      for (const b of entry.checkboxes) {
        const lbl = (
          b.getAttribute('aria-label') ||
          b.getAttribute('data-value') ||
          b.closest('label')?.innerText ||
          b.parentElement?.innerText ||
          ''
        )
          .trim()
          .toLowerCase();
        if (targets.some((t) => lbl === t || lbl.includes(t) || t.includes(lbl))) {
          const checked = b.checked || b.getAttribute('aria-checked') === 'true';
          if (!checked) b.click();
          any = true;
        }
      }
      return any;
    }

    if (entry.kind === 'checkbox') {
      const yes = ['yes', 'true', '1', 'agree', 'checked'].includes(val.toLowerCase());
      const checked = entry.el.checked || entry.el.getAttribute('aria-checked') === 'true';
      if (yes && !checked) entry.el.click();
      return true;
    }

    if (entry.kind === 'listbox') {
      entry.el.scrollIntoView({ block: 'center' });
      entry.el.click();
      await new Promise((r) => setTimeout(r, 250));
      const lower = val.toLowerCase();
      const opts = Array.from(document.querySelectorAll('[role="option"]'));
      for (const opt of opts) {
        if (!isVisible(opt)) continue;
        const txt = (opt.textContent || opt.getAttribute('data-value') || '').trim().toLowerCase();
        if (!txt || txt === 'choose') continue;
        if (txt === lower || txt.includes(lower) || lower.includes(txt)) {
          opt.click();
          return true;
        }
      }
      return false;
    }

    setNativeValue(entry.el, val);
    return true;
  }

  async function highlightBatch(elements) {
    const BATCH = 15;
    for (let i = 0; i < elements.length; i += BATCH) {
      const slice = elements.slice(i, i + BATCH);
      await new Promise((resolve) =>
        requestAnimationFrame(() => {
          slice.forEach((el) => {
            el.style.outline = '2px solid #2563eb';
            el.style.outlineOffset = '2px';
          });
          resolve();
        })
      );
      if (globalThis.scheduler?.yield) await scheduler.yield();
    }
  }

  function renderFloatingPanel(state) {
    let host = document.getElementById(PANEL_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = PANEL_ID;
      host.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;';
      document.body.appendChild(host);
    }
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });

    const nextBtn = state.buttons.find((b) => b.kind === 'next' || b.kind === 'apply_trigger');
    const addFileBtn = state.buttons.find((b) => b.kind === 'add_file');
    const submitBtn = state.buttons.find((b) => b.kind === 'submit');
    const pdfInfo = state.pdfInfo;

    shadow.innerHTML = `
      <style>
        .box {
          font-family: system-ui, -apple-system, sans-serif;
          background: #0f172a;
          color: #f8fafc;
          border: 1px solid #334155;
          border-radius: 14px;
          padding: 12px 14px;
          width: 330px;
          box-shadow: 0 12px 30px rgba(0,0,0,0.35);
          font-size: 13px;
        }
        .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
        .title { font-weight: 700; font-size: 13px; }
        .close { background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 16px; padding: 2px 6px; }
        .status { color: #cbd5e1; font-size: 12px; line-height: 1.4; margin-bottom: 8px; }
        .pdf-box { background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 8px 10px; margin-bottom: 10px; font-size: 11px; color: #e2e8f0; }
        .actions { display: flex; flex-wrap: wrap; gap: 6px; }
        button.btn {
          border: none; border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 600; cursor: pointer;
        }
        .btn-fill { background: #2563eb; color: #fff; }
        .btn-file { background: #7c3aed; color: #fff; }
        .btn-next { background: #d97706; color: #fff; }
        .btn-submit { background: #059669; color: #fff; }
        .btn-mark { background: #334155; color: #f8fafc; }
      </style>
      <div class="box">
        <div class="top">
          <span class="title">Resume Copilot</span>
          <button type="button" class="close" id="rc-close" aria-label="Hide panel">×</button>
        </div>
        <div class="status">${state.statusText}</div>
        ${
          addFileBtn && pdfInfo?.pdfPath
            ? `<div class="pdf-box">
                 <strong>PDF Upload Required:</strong> Click <em>Attach PDF</em> below (or paste copied path in Browse -> <code>Ctrl+V</code>):<br/>
                 <span style="color:#93c5fd;">${pdfInfo.filename}</span>
               </div>`
            : ''
        }
        <div class="actions">
          <button type="button" class="btn btn-fill" id="rc-rescan">Autofill Page</button>
          ${addFileBtn ? `<button type="button" class="btn btn-file" id="rc-addfile">Attach PDF (${addFileBtn.text})</button>` : ''}
          ${pdfInfo?.pdfPath ? `<button type="button" class="btn btn-mark" id="rc-copypath">Copy PDF Path</button>` : ''}
          ${nextBtn ? `<button type="button" class="btn btn-next" id="rc-next">Continue: ${nextBtn.text}</button>` : ''}
          ${submitBtn ? `<button type="button" class="btn btn-submit" id="rc-submit">Submit (${submitBtn.text})</button>` : ''}
          <button type="button" class="btn btn-mark" id="rc-applied">Mark Applied</button>
        </div>
      </div>
    `;

    shadow.getElementById('rc-close').addEventListener('click', () => host.remove());
    shadow.getElementById('rc-rescan').addEventListener('click', () => {
      void runAutofill(state.config);
    });

    if (addFileBtn) {
      shadow.getElementById('rc-addfile').addEventListener('click', async () => {
        if (pdfInfo?.pdfPath) {
          await navigator.clipboard?.writeText(pdfInfo.pdfPath).catch(() => {});
        }
        addFileBtn.el.click();
        renderFloatingPanel({
          ...state,
          statusText: pdfInfo?.pdfPath
            ? 'Opened picker & copied PDF path! If Browse opens, press Ctrl+V then Enter.'
            : 'Opened file upload picker!',
        });
      });
    }

    if (pdfInfo?.pdfPath) {
      shadow.getElementById('rc-copypath').addEventListener('click', async () => {
        await navigator.clipboard?.writeText(pdfInfo.pdfPath).catch(() => {});
        renderFloatingPanel({
          ...state,
          statusText: 'Copied exact PDF path to clipboard! Paste with Ctrl+V in Browse dialog.',
        });
      });
    }

    if (nextBtn) {
      shadow.getElementById('rc-next').addEventListener('click', async () => {
        nextBtn.el.click();
        renderFloatingPanel({ ...state, statusText: `Clicked "${nextBtn.text}" — waiting for next step...` });
        await new Promise((r) => setTimeout(r, 1500));
        await runAutofill(state.config);
      });
    }

    if (submitBtn) {
      shadow.getElementById('rc-submit').addEventListener('click', async () => {
        submitBtn.el.click();
        renderFloatingPanel({ ...state, statusText: `Clicked "${submitBtn.text}"! Logging application...` });
        await chrome.runtime.sendMessage({
          type: 'API_MARK_APPLIED',
          payload: {
            resumeId: state.config.resumeId || '',
            targetUrl: location.href,
            pageTitle: document.title,
          },
        });
      });
    }

    shadow.getElementById('rc-applied').addEventListener('click', async () => {
      await chrome.runtime.sendMessage({
        type: 'API_MARK_APPLIED',
        payload: {
          resumeId: state.config.resumeId || '',
          targetUrl: location.href,
          pageTitle: document.title,
        },
      });
      renderFloatingPanel({ ...state, statusText: 'Saved as Applied in My Applications!' });
    });
  }

  async function runAutofill(config) {
    const scan = scanPageFieldsAndButtons();
    renderFloatingPanel({
      config,
      buttons: scan.buttons,
      pdfInfo: null,
      statusText: `Preparing resume PDF & scanning ${scan.descriptors.length} form field(s)...`,
    });

    // Always resolve/export tailored PDF so it's ready for either direct <input type="file"> OR Google Picker/Copy Path
    let pdfInfo = null;
    try {
      const pdfRes = await chrome.runtime.sendMessage({
        type: 'API_GET_PDF',
        resumeId: config.resumeId || '',
      });
      if (pdfRes?.ok && pdfRes.pdf) {
        pdfInfo = pdfRes.pdf;
      }
    } catch {
      // ignore if user has no resume created yet
    }

    let attachedPdf = false;
    if (scan.fileInputs.length > 0 && pdfInfo?.base64) {
      try {
        const bin = atob(pdfInfo.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([bytes], pdfInfo.filename || 'resume.pdf', { type: 'application/pdf' });
        const dt = new DataTransfer();
        dt.items.add(file);
        for (const input of scan.fileInputs) {
          const idOrName = ((input.id || '') + ' ' + (input.name || '')).toLowerCase();
          if (idOrName.includes('cover')) continue;
          input.files = dt.files;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          attachedPdf = true;
          break;
        }
      } catch {
        // ignore if site blocks programmatic file assignment
      }
    }

    if (scan.descriptors.length === 0) {
      const applyTrigger = scan.buttons.find((b) => b.kind === 'apply_trigger');
      renderFloatingPanel({
        config,
        buttons: scan.buttons,
        pdfInfo,
        statusText: applyTrigger
          ? `No form inputs visible yet. Click "Continue: ${applyTrigger.text}" to open the form.`
          : 'No fillable form inputs found on this view. Scroll or click Next, then click Autofill Page.',
      });
      return;
    }

    const res = await chrome.runtime.sendMessage({
      type: 'API_MAP_FIELDS',
      payload: {
        resumeId: pdfInfo?.resumeId || config.resumeId || undefined,
        pageUrl: location.href,
        pageTitle: document.title,
        fields: scan.descriptors,
      },
    });

    if (!res?.ok) {
      renderFloatingPanel({
        config,
        buttons: scan.buttons,
        pdfInfo,
        statusText: `Error: ${res?.error || 'Could not reach http://127.0.0.1:4173'}`,
      });
      return;
    }

    let filled = 0;
    const highlighted = [];
    for (const mapping of res.mappings || []) {
      const entry = scan.elementMap.get(mapping.fieldId);
      if (!entry) continue;
      const ok = await applyFieldValue(entry, mapping);
      if (ok) {
        filled++;
        highlighted.push(entry.el);
      }
    }

    await highlightBatch(highlighted);

    const postScan = scanPageFieldsAndButtons();
    const hasAddFile = postScan.buttons.some((b) => b.kind === 'add_file');
    const msg = hasAddFile && !attachedPdf
      ? `Filled ${filled}/${scan.descriptors.length} fields! Click "Attach PDF" below to upload your resume.`
      : `Filled ${filled}/${scan.descriptors.length} fields${attachedPdf ? ' + attached PDF' : ''}. Review & click Continue/Submit!`;

    renderFloatingPanel({ config, buttons: postScan.buttons, pdfInfo, statusText: msg });

    // Only auto-submit when there is NO unresolved Add File upload button waiting!
    if (config.autoSubmit && !(hasAddFile && !attachedPdf)) {
      const submitBtn = postScan.buttons.find((b) => b.kind === 'submit');
      if (submitBtn && filled > 0) {
        submitBtn.el.click();
        await chrome.runtime.sendMessage({
          type: 'API_MARK_APPLIED',
          payload: {
            resumeId: pdfInfo?.resumeId || config.resumeId || '',
            targetUrl: location.href,
            pageTitle: document.title,
          },
        });
        renderFloatingPanel({
          config,
          buttons: [],
          pdfInfo,
          statusText: `Filled ${filled} fields and clicked "${submitBtn.text}"!`,
        });
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'RUN_AUTOFILL') {
      (async () => {
        try {
          await runAutofill(message.payload || {});
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      })();
      return true;
    }

    if (message.type === 'CLICK_DETECTED_BUTTON') {
      const scan = scanPageFieldsAndButtons();
      const btn = scan.buttons.find((b) => b.kind === message.kind);
      if (!btn) {
        sendResponse({ ok: false, error: `No "${message.kind}" button found on page.` });
        return;
      }
      btn.el.click();
      sendResponse({ ok: true, text: btn.text });
    }
  });
})();
