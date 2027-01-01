(() => {
  if (window.__resumeCopilotPickerInstalled) return;
  window.__resumeCopilotPickerInstalled = true;

  let attemptedUpload = false;

  async function tryAttachIntoPicker() {
    if (attemptedUpload) return;
    const { activeResumeSession } = await chrome.storage.session.get('activeResumeSession');
    if (!activeResumeSession || Date.now() - activeResumeSession.updatedAt > 15 * 60 * 1000) {
      return;
    }

    const fileInput = document.querySelector('input[type="file"]');
    if (!fileInput) return;

    attemptedUpload = true;
    try {
      const pdfRes = await chrome.runtime.sendMessage({
        type: 'API_GET_PDF',
        resumeId: activeResumeSession.resumeId || '',
      });
      if (!pdfRes?.ok || !pdfRes.pdf?.base64) return;

      const bin = atob(pdfRes.pdf.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], pdfRes.pdf.filename || 'resume.pdf', { type: 'application/pdf' });
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));

      // Show a crisp helper hint at the top of the Google Picker iframe in case user clicks Browse manually
      if (pdfRes.pdf.pdfPath && !document.getElementById('rc-picker-banner')) {
        const banner = document.createElement('div');
        banner.id = 'rc-picker-banner';
        banner.style.cssText =
          'position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0f172a;color:#fff;padding:6px 12px;border-radius:8px;font:600 12px system-ui;box-shadow:0 4px 12px rgba(0,0,0,.25);display:flex;align-items:center;gap:8px;';
        banner.textContent = `Resume ready: ${pdfRes.pdf.filename}`;
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.textContent = 'Copy File Path';
        copyBtn.style.cssText =
          'background:#2563eb;color:#fff;border:none;border-radius:6px;padding:4px 8px;font:600 11px system-ui;cursor:pointer;';
        copyBtn.addEventListener('click', () => {
          navigator.clipboard?.writeText(pdfRes.pdf.pdfPath);
          copyBtn.textContent = 'Copied! Press Ctrl+V in Browse';
        });
        banner.appendChild(copyBtn);
        document.body?.appendChild(banner);
      }
    } catch {
      attemptedUpload = false;
    }
  }

  const observer = new MutationObserver(() => {
    void tryAttachIntoPicker();
  });
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }
  void tryAttachIntoPicker();
})();
