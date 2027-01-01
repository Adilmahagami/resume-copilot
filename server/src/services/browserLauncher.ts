import fs from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { BROWSER_PROFILE_DIR } from '../env.js';

function findSystemBrowserExecutable(): string | undefined {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

export async function launchHeadlessBrowser(): Promise<Browser> {
  try {
    return await chromium.launch({ headless: true });
  } catch (err) {
    const exe = findSystemBrowserExecutable();
    if (exe) {
      return await chromium.launch({ headless: true, executablePath: exe });
    }
    throw new Error(
      `Could not launch Chromium for PDF export. Run "npx.cmd playwright install chromium" or install Edge/Chrome. Original error: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export async function launchPersistentCopilotContext(): Promise<BrowserContext> {
  const headless = process.env.COPILOT_HEADLESS === '1';
  const commonOpts = {
    headless,
    viewport: headless ? { width: 1280, height: 800 } : (null as null),
    args: headless ? [] : ['--start-maximized'],
  };

  try {
    return await chromium.launchPersistentContext(BROWSER_PROFILE_DIR, commonOpts);
  } catch (err) {
    const exe = findSystemBrowserExecutable();
    if (exe) {
      return await chromium.launchPersistentContext(BROWSER_PROFILE_DIR, {
        ...commonOpts,
        executablePath: exe,
      });
    }
    throw new Error(
      `Could not open Chromium browser window. Run "npx.cmd playwright install chromium". Original error: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
