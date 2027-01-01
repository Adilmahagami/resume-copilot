document.addEventListener('DOMContentLoaded', async () => {
  const select = document.getElementById('resume-select');
  const autoSubmitEl = document.getElementById('auto-submit');
  const fillBtn = document.getElementById('fill-btn');
  const nextBtn = document.getElementById('next-btn');
  const submitBtn = document.getElementById('submit-btn');
  const statusEl = document.getElementById('status');

  const stored = await chrome.storage.local.get(['selectedResumeId', 'autoSubmit']);
  autoSubmitEl.checked = Boolean(stored.autoSubmit);

  try {
    const res = await chrome.runtime.sendMessage({ type: 'API_GET_RESUMES' });
    if (res?.ok && Array.isArray(res.resumes)) {
      for (const r of res.resumes) {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `${r.company ? r.company + ' - ' : ''}${r.jobTitle} (${r.matchScore}%)`;
        select.appendChild(opt);
      }
      if (stored.selectedResumeId) {
        select.value = stored.selectedResumeId;
      } else if (res.resumes[0]) {
        select.value = res.resumes[0].id;
      }
    } else {
      statusEl.textContent = 'Start your local Resume Copilot server first.';
    }
  } catch {
    statusEl.textContent = 'Could not connect to http://127.0.0.1:4173';
  }

  select.addEventListener('change', async () => {
    await chrome.storage.local.set({ selectedResumeId: select.value });
  });

  autoSubmitEl.addEventListener('change', async () => {
    await chrome.storage.local.set({ autoSubmit: autoSubmitEl.checked });
  });

  fillBtn.addEventListener('click', async () => {
    statusEl.textContent = 'Scanning page and mapping fields...';
    const res = await chrome.runtime.sendMessage({
      type: 'FILL_ACTIVE_TAB',
      resumeId: select.value,
      autoSubmit: autoSubmitEl.checked,
    });
    statusEl.textContent = res?.ok ? 'Autofill triggered! Check the floating panel on the page.' : res?.error || 'Failed.';
  });

  nextBtn.addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TAB_TRIGGER_BUTTON', kind: 'next' });
    statusEl.textContent = res?.ok ? `Clicked "${res.text}"` : res?.error || 'No Next button found.';
  });

  submitBtn.addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TAB_TRIGGER_BUTTON', kind: 'submit' });
    statusEl.textContent = res?.ok ? `Clicked "${res.text}"` : res?.error || 'No Submit button found.';
  });
});
