const API_BASE = 'http://127.0.0.1:4173';

async function apiJson(path, options) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Backend HTTP ${res.status}`);
  }
  return data;
}

async function resolveResumeId(explicitId) {
  if (explicitId) return explicitId;
  const { selectedResumeId } = await chrome.storage.local.get('selectedResumeId');
  if (selectedResumeId) return selectedResumeId;
  const list = await apiJson('/api/resumes');
  return list.resumes?.[0]?.id || '';
}

async function fetchPdfBase64(explicitResumeId) {
  const resumeId = await resolveResumeId(explicitResumeId);
  if (!resumeId) return null;

  let detail = await apiJson(`/api/resumes/${encodeURIComponent(resumeId)}`);
  if (!detail.hasPdf) {
    const exported = await apiJson(`/api/resumes/${encodeURIComponent(resumeId)}/export-pdf`, {
      method: 'POST',
    });
    detail = {
      ...detail,
      hasPdf: true,
      pdfFilename: exported.filename,
      pdfPath: exported.pdfPath || '',
    };
  }

  const res = await fetch(`${API_BASE}/api/resumes/${encodeURIComponent(resumeId)}/pdf`);
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return {
    resumeId,
    filename: detail.pdfFilename || 'resume.pdf',
    pdfPath: detail.pdfPath || '',
    base64: btoa(binary),
  };
}

async function injectAndRunFiller(tabId, config) {
  const resumeId = await resolveResumeId(config.resumeId);
  await chrome.storage.session.set({
    activeResumeSession: { resumeId, updatedAt: Date.now() },
  });
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/filler.js'],
  });
  await chrome.tabs.sendMessage(tabId, {
    type: 'RUN_AUTOFILL',
    payload: { ...config, resumeId },
  });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  const { pendingJob } = await chrome.storage.session.get('pendingJob');
  if (!pendingJob || pendingJob.tabId !== tabId) return;

  await chrome.storage.session.remove('pendingJob');
  try {
    await injectAndRunFiller(tabId, pendingJob);
  } catch (err) {
    console.error('Autofill injection error:', err);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === 'OPEN_AND_FILL') {
        const { targetUrl, resumeId, autoSubmit } = message.payload || {};
        if (!targetUrl) throw new Error('Target URL is required.');
        const resolvedId = await resolveResumeId(resumeId);
        await chrome.storage.local.set({ selectedResumeId: resolvedId });

        const tab = await chrome.tabs.create({ url: targetUrl, active: true });
        await chrome.storage.session.set({
          pendingJob: {
            tabId: tab.id,
            resumeId: resolvedId,
            targetUrl,
            autoSubmit: Boolean(autoSubmit),
          },
          activeResumeSession: { resumeId: resolvedId, updatedAt: Date.now() },
        });
        sendResponse({ ok: true, tabId: tab.id });
        return;
      }

      if (message.type === 'FILL_ACTIVE_TAB') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) throw new Error('No active browser tab found.');
        const resolvedId = await resolveResumeId(message.resumeId);
        await chrome.storage.local.set({ selectedResumeId: resolvedId });
        await injectAndRunFiller(tab.id, {
          resumeId: resolvedId,
          autoSubmit: Boolean(message.autoSubmit),
        });
        sendResponse({ ok: true, tabId: tab.id });
        return;
      }

      if (message.type === 'TAB_TRIGGER_BUTTON') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) throw new Error('No active browser tab found.');
        const res = await chrome.tabs.sendMessage(tab.id, {
          type: 'CLICK_DETECTED_BUTTON',
          kind: message.kind,
        });
        sendResponse(res || { ok: true });
        return;
      }

      if (message.type === 'API_GET_RESUMES') {
        const data = await apiJson('/api/resumes');
        sendResponse({ ok: true, resumes: data.resumes || [] });
        return;
      }

      if (message.type === 'API_MAP_FIELDS') {
        const result = await apiJson('/api/apply/map-fields', {
          method: 'POST',
          body: JSON.stringify(message.payload),
        });
        sendResponse({ ok: true, ...result });
        return;
      }

      if (message.type === 'API_GET_PDF') {
        const pdf = await fetchPdfBase64(message.resumeId);
        sendResponse({ ok: true, pdf });
        return;
      }

      if (message.type === 'API_MARK_APPLIED') {
        const res = await apiJson('/api/apply/extension/mark-applied', {
          method: 'POST',
          body: JSON.stringify(message.payload),
        });
        sendResponse({ ok: true, ...res });
        return;
      }

      sendResponse({ ok: false, error: 'Unknown message type' });
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  })();

  return true;
});
