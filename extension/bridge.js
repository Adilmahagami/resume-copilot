// Bridge between localhost Resume Copilot React UI and Chrome Extension Service Worker
document.documentElement.dataset.resumeCopilotExt = '1.0.0';
window.dispatchEvent(new CustomEvent('resume-copilot-ext-ready'));

window.addEventListener('message', async (event) => {
  if (event.source !== window) return;
  const msg = event.data;
  if (!msg || msg.source !== 'resume-copilot-ui') return;

  if (msg.type === 'PING_EXTENSION') {
    window.postMessage({ source: 'resume-copilot-ext', type: 'PONG_EXTENSION', version: '1.0.0' }, '*');
    return;
  }

  if (msg.type === 'OPEN_AND_FILL') {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'OPEN_AND_FILL',
        payload: msg.payload,
      });
      window.postMessage(
        { source: 'resume-copilot-ext', type: 'OPEN_AND_FILL_RESULT', payload: response },
        '*'
      );
    } catch (err) {
      window.postMessage(
        {
          source: 'resume-copilot-ext',
          type: 'OPEN_AND_FILL_RESULT',
          payload: { ok: false, error: err instanceof Error ? err.message : String(err) },
        },
        '*'
      );
    }
  }
});
