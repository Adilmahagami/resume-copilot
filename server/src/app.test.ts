import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { buildApp } from './index.js';
import { keyPool } from './services/keyPool.js';
import { exportResumeToPdf } from './services/pdfRenderer.js';
import { recomputeMatchScore } from './services/jdTailor.js';
import { webApplyCopilot } from './services/webApplyCopilot.js';
import type { JdAnalysis, TailoredResumeContent } from './types.js';

test('API keys CRUD masks secrets and never returns raw key', async () => {
  const app = await buildApp();
  const fakeKey = 'TEST_FAKE_SECRET_KEY_ABCDEF123456';

  const createRes = await app.inject({
    method: 'POST',
    url: '/api/keys',
    payload: { label: 'Unit Test Key', apiKey: fakeKey },
  });
  assert.equal(createRes.statusCode, 201);
  const created = createRes.json().key;
  assert.equal(created.label, 'Unit Test Key');
  assert.ok(!JSON.stringify(created).includes(fakeKey), 'Raw API key must never be returned');
  assert.equal(created.maskedKey, 'TEST_F...3456');

  const listRes = await app.inject({ method: 'GET', url: '/api/keys' });
  assert.equal(listRes.statusCode, 200);
  assert.ok(!listRes.body.includes(fakeKey), 'Raw API key must never appear in list response');

  const patchRes = await app.inject({
    method: 'PATCH',
    url: `/api/keys/${created.id}`,
    payload: { enabled: false, label: 'Disabled Test Key' },
  });
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.json().key.enabled, false);
  assert.equal(patchRes.json().key.label, 'Disabled Test Key');

  const delRes = await app.inject({ method: 'DELETE', url: `/api/keys/${created.id}` });
  assert.equal(delRes.statusCode, 200);
  await app.close();
});

test('KeyPoolManager distributes concurrent tasks across keys and fails over on 429', async () => {
  const existingKeys = keyPool.listMaskedKeys();
  const disabledEarlier: string[] = [];
  // Temporarily disable real keys so pool test uses only the two synthetic keys
  for (const k of existingKeys) {
    if (k.enabled) {
      keyPool.updateKey(k.id, { enabled: false });
      disabledEarlier.push(k.id);
    }
  }

  const k1 = keyPool.addKey('Pool Worker 1', 'SYNTHETIC_POOL_KEY_ONE_999999');
  const k2 = keyPool.addKey('Pool Worker 2', 'SYNTHETIC_POOL_KEY_TWO_888888');

  try {
    // 1. Concurrent distribution check
    const seenLabels = new Set<string>();
    await Promise.all([
      keyPool.runWithPool(async (_client, _model, _id, label) => {
        seenLabels.add(label);
        await new Promise((r) => setTimeout(r, 40));
        return 'ok1';
      }),
      keyPool.runWithPool(async (_client, _model, _id, label) => {
        seenLabels.add(label);
        await new Promise((r) => setTimeout(r, 40));
        return 'ok2';
      }),
    ]);
    assert.equal(seenLabels.size, 2, 'Concurrent calls should distribute across both active keys');

    // 2. Failover check when one key hits 429
    const failoverResult = await keyPool.runWithPool(async (_client, _model, id, label) => {
      if (id === k1.id) {
        throw new Error('429 RESOURCE_EXHAUSTED quota exceeded');
      }
      return label;
    });
    assert.equal(failoverResult.result, 'Pool Worker 2');

    const afterState = keyPool.listMaskedKeys().find((x) => x.id === k1.id);
    assert.equal(afterState?.status, 'cooldown');
  } finally {
    keyPool.deleteKey(k1.id);
    keyPool.deleteKey(k2.id);
    for (const id of disabledEarlier) {
      keyPool.updateKey(id, { enabled: true });
    }
  }
});

test('Personal profile CRUD and ATS match score computation', async () => {
  const app = await buildApp();
  const profileBefore = (await app.inject({ method: 'GET', url: '/api/profile' })).json();

  const updateRes = await app.inject({
    method: 'PUT',
    url: '/api/profile/personal',
    payload: {
      fullName: 'Test Candidate',
      email: 'candidate@example.com',
      phone: '+1 555 0100',
      location: 'Remote',
      headline: 'React Developer',
      summary: 'Built scalable React apps.',
      linkedinUrl: 'https://linkedin.com/in/test',
      githubUrl: 'https://github.com/test',
      portfolioUrl: '',
      targetRoles: ['React Developer'],
    },
  });
  assert.equal(updateRes.statusCode, 200);

  const fetched = (await app.inject({ method: 'GET', url: '/api/profile' })).json();
  assert.equal(fetched.profile.fullName, 'Test Candidate');

  // Restore original profile so user starts clean
  await app.inject({
    method: 'PUT',
    url: '/api/profile/personal',
    payload: profileBefore.profile,
  });

  const sampleJd: JdAnalysis = {
    jobTitle: 'Frontend Engineer',
    company: 'Acme',
    recruiterEmail: '',
    emailSubjectHint: '',
    seniority: 'Mid',
    requiredSkills: ['React', 'TypeScript', 'Tailwind'],
    preferredSkills: [],
    atsKeywords: ['Playwright'],
    matchedKeywords: [],
    missingKeywords: [],
    matchScore: 0,
    keyResponsibilities: [],
  };
  const sampleResume: TailoredResumeContent = {
    header: {
      fullName: 'Test Candidate',
      email: 'candidate@example.com',
      phone: '',
      location: '',
      headline: 'React & TypeScript Engineer',
      linkedinUrl: '',
      githubUrl: '',
      portfolioUrl: '',
    },
    summary: 'Experienced in React and TypeScript.',
    summaryIsAiSuggested: false,
    skillGroups: [{ category: 'Frontend', items: [{ name: 'React', isAiSuggested: false }] }],
    experiences: [],
    projects: [],
    education: [],
    paperSize: 'A4',
  };
  const scored = recomputeMatchScore(sampleJd, sampleResume);
  assert.equal(scored.matchScore, 50);
  assert.deepEqual(scored.matchedKeywords, ['React', 'TypeScript']);
  assert.deepEqual(scored.missingKeywords, ['Tailwind', 'Playwright']);
  await app.close();
});

test('Playwright PDF export produces a valid PDF file', async () => {
  const sampleResume: TailoredResumeContent = {
    header: {
      fullName: 'Test Candidate',
      email: 'candidate@example.com',
      phone: '+1-555-0100',
      location: 'Remote',
      headline: 'Full Stack Engineer',
      linkedinUrl: 'https://linkedin.com/in/test',
      githubUrl: 'https://github.com/test',
      portfolioUrl: '',
    },
    summary: 'Full stack developer building React and Node.js applications.',
    summaryIsAiSuggested: false,
    skillGroups: [
      {
        category: 'Core',
        items: [
          { name: 'React', isAiSuggested: false },
          { name: 'TypeScript', isAiSuggested: false },
        ],
      },
    ],
    experiences: [
      {
        id: 'e1',
        company: 'Acme Corp',
        role: 'Software Engineer',
        location: 'Remote',
        startDate: '2024',
        endDate: '2025',
        isCurrent: false,
        isAiSuggested: false,
        bullets: [{ text: 'Built responsive React dashboards with TypeScript.', isAiSuggested: false }],
      },
    ],
    projects: [],
    education: [],
    paperSize: 'A4',
  };

  const exported = await exportResumeToPdf({
    resumeId: 'test-pdf-001',
    company: 'Acme',
    jobTitle: 'Frontend',
    resume: sampleResume,
  });

  try {
    assert.ok(fs.existsSync(exported.fullPath), 'PDF file should exist on disk');
    const bytes = fs.readFileSync(exported.fullPath);
    assert.ok(bytes.subarray(0, 5).toString('utf8') === '%PDF-', 'Output must have valid %PDF- signature');
    assert.ok(exported.sizeBytes > 2000, 'Exported PDF should not be empty');
  } finally {
    if (fs.existsSync(exported.fullPath)) {
      fs.unlinkSync(exported.fullPath);
    }
  }
});

test('WebApplyCopilot captures live screenshots, detects Next/Submit buttons, and supports manual Continue/Submit', async () => {
  process.env.COPILOT_HEADLESS = '1';

  const html = `<!doctype html><html><head><title>Demo Job Application</title></head><body>
    <h1>Apply for Frontend Engineer</h1>
    <div id="step1">
      <label for="full_name">Full Name</label>
      <input id="full_name" name="full_name" type="text" required />
      <label for="resume_file">Resume PDF</label>
      <input id="resume_file" name="resume_file" type="file" accept=".pdf" />
      <button type="button" onclick="document.getElementById('step1').style.display='none'; document.getElementById('step2').style.display='block';">Next</button>
    </div>
    <div id="step2" style="display:none">
      <label for="why_us">Why do you want to join?</label>
      <input id="why_us" name="why_us" type="text" required />
      <button type="button" onclick="document.getElementById('step2').style.display='none'; document.getElementById('done').style.display='block';">Submit Application</button>
    </div>
    <div id="done" style="display:none"><h2>Thank you for applying!</h2></div>
  </body></html>`;

  const mockServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = mockServer.address() as { port: number };
  const targetUrl = `http://127.0.0.1:${addr.port}/`;

  const pdf = await exportResumeToPdf({
    resumeId: 'test-web-apply',
    company: 'DemoCo',
    jobTitle: 'Frontend',
    resume: {
      header: {
        fullName: 'Adil Demo',
        email: 'adil@example.com',
        phone: '',
        location: '',
        headline: 'Frontend',
        linkedinUrl: '',
        githubUrl: '',
        portfolioUrl: '',
      },
      summary: 'React dev',
      summaryIsAiSuggested: false,
      skillGroups: [],
      experiences: [],
      projects: [],
      education: [],
      paperSize: 'A4',
    },
  });

  // Disable real keys temporarily & mock keyPool.generateJson cleanly
  const origGenerateJson = keyPool.generateJson.bind(keyPool);
  keyPool.generateJson = async () => ({
    data: { mappings: [{ fieldId: 'f_0', value: 'Adil Demo', values: [], confidence: 'high' }] } as never,
    keyLabel: 'Mock',
  });

  const sessionId = 'test-session-1';
  try {
    await webApplyCopilot.startSession({
      sessionId,
      applicationId: 'non-existent-app-id',
      targetUrl,
      pdfPath: pdf.fullPath,
      jdText: 'Frontend Engineer React TypeScript',
    });

    // Wait for step 1 pause
    let info = webApplyCopilot.getSessionInfo(sessionId);
    const deadline = Date.now() + 15000;
    while (info && info.state !== 'awaiting_user_submit' && info.state !== 'error' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
      info = webApplyCopilot.getSessionInfo(sessionId);
    }

    assert.ok(info, 'Session should exist');
    assert.equal(info.state, 'awaiting_user_submit', JSON.stringify(info.logs));
    assert.ok(info.screenshotUpdatedAt, 'Live screenshot should be captured');
    assert.ok(webApplyCopilot.getScreenshot(sessionId)!.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'Screenshot should be JPEG');
    assert.ok(info.filledFields.some((f) => f.status === 'uploaded'), 'Resume PDF should be uploaded');
    const nextBtn = info.detectedButtons.find((b) => b.kind === 'next');
    assert.ok(nextBtn, 'Next button should be detected on Step 1');

    // Click Continue -> Next Step
    const step2Info = await webApplyCopilot.performAction(sessionId, {
      action: 'click_button',
      buttonIndex: nextBtn.index,
      isSubmit: false,
    });
    assert.equal(step2Info.state, 'awaiting_user_submit');
    const submitBtn = step2Info.detectedButtons.find((b) => b.kind === 'submit');
    assert.ok(submitBtn, 'Submit Application button should be detected on Step 2');

    // Click Confirm & Submit
    const finalInfo = await webApplyCopilot.performAction(sessionId, {
      action: 'click_button',
      buttonIndex: submitBtn.index,
      isSubmit: true,
    });
    assert.equal(finalInfo.state, 'completed');
  } finally {
    keyPool.generateJson = origGenerateJson;
    await webApplyCopilot.closeSession(sessionId, false);
    mockServer.close();
    if (fs.existsSync(pdf.fullPath)) fs.unlinkSync(pdf.fullPath);
    delete process.env.COPILOT_HEADLESS;
  }
});

test('Universal scanner handles Google Forms ARIA DOM (aria-labelledby, radiogroup, listbox, div[role=button] Submit)', async () => {
  process.env.COPILOT_HEADLESS = '1';

  const gformHtml = `<!doctype html><html><head><title>Google Form Test</title></head><body>
    <form>
      <div role="listitem">
        <div role="heading" id="q_name">Full Name</div>
        <input type="text" name="entry.1001" aria-labelledby="q_name" />
      </div>
      <div role="listitem">
        <div role="heading" id="q_mode">Work Mode</div>
        <div role="radiogroup" aria-labelledby="q_mode">
          <div role="radio" aria-label="Remote" onclick="window.__mode='Remote'; this.setAttribute('aria-checked','true')">Remote</div>
          <div role="radio" aria-label="Onsite" onclick="window.__mode='Onsite'; this.setAttribute('aria-checked','true')">Onsite</div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading" id="q_stack">Primary Stack</div>
        <div role="listbox" aria-labelledby="q_stack" onclick="document.getElementById('opts').style.display='block'">
          <span>Choose</span>
          <div id="opts" style="display:none">
            <div role="option" data-value="React" onclick="window.__stack='React'; document.getElementById('opts').style.display='none'">React</div>
            <div role="option" data-value="Python" onclick="window.__stack='Python'; document.getElementById('opts').style.display='none'">Python</div>
          </div>
        </div>
      </div>
      <div role="button" tabindex="0" onclick="document.body.innerHTML='<h1>Your response has been recorded.</h1>'"><span>Submit</span></div>
    </form>
  </body></html>`;

  const mockServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(gformHtml);
  });
  await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = mockServer.address() as { port: number };
  const targetUrl = `http://127.0.0.1:${addr.port}/`;

  const pdf = await exportResumeToPdf({
    resumeId: 'test-gform',
    company: 'GForm',
    jobTitle: 'Tester',
    resume: {
      header: {
        fullName: 'Adil Test',
        email: 'adil@example.com',
        phone: '',
        location: '',
        headline: 'Dev',
        linkedinUrl: '',
        githubUrl: '',
        portfolioUrl: '',
      },
      summary: 'React dev',
      summaryIsAiSuggested: false,
      skillGroups: [],
      experiences: [],
      projects: [],
      education: [],
      paperSize: 'A4',
    },
  });

  const origGenerateJson = keyPool.generateJson.bind(keyPool);
  let capturedFieldLabels: string[] = [];
  keyPool.generateJson = async (prompt) => {
    const match = prompt.match(/DETECTED FORM FIELDS:\n([\s\S]+)$/);
    if (match) {
      const parsed = JSON.parse(match[1]) as Array<{ fieldId: string; label: string }>;
      capturedFieldLabels = parsed.map((f) => f.label);
    }
    return {
      data: {
        mappings: [
          { fieldId: 'f_0', value: 'Remote', values: [], confidence: 'high' },
          { fieldId: 'f_1', value: 'React', values: [], confidence: 'high' },
          { fieldId: 'f_2', value: 'Adil Test', values: [], confidence: 'high' },
        ],
      } as never,
      keyLabel: 'Mock',
    };
  };

  const sessionId = 'test-gform-session';
  try {
    await webApplyCopilot.startSession({
      sessionId,
      applicationId: 'non-existent-app-id',
      targetUrl,
      pdfPath: pdf.fullPath,
      jdText: 'React Frontend Developer Remote',
    });

    let info = webApplyCopilot.getSessionInfo(sessionId);
    const deadline = Date.now() + 15000;
    while (info && info.state !== 'awaiting_user_submit' && info.state !== 'error' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
      info = webApplyCopilot.getSessionInfo(sessionId);
    }

    assert.ok(info);
    assert.equal(info.state, 'awaiting_user_submit', JSON.stringify(info.logs));
    assert.ok(capturedFieldLabels.includes('Work Mode'), 'Should resolve radiogroup label via aria-labelledby');
    assert.ok(capturedFieldLabels.includes('Primary Stack'), 'Should resolve listbox label via aria-labelledby');
    assert.ok(capturedFieldLabels.includes('Full Name'), 'Should resolve opaque entry.1001 label via aria-labelledby');
    assert.equal(info.filledFields.filter((f) => f.status === 'filled').length, 3, 'All 3 Google Form fields should fill');

    const submitBtn = info.detectedButtons.find((b) => b.kind === 'submit');
    assert.ok(submitBtn && submitBtn.text === 'Submit', 'Google Forms div[role=button] Submit should be detected');

    const submitted = await webApplyCopilot.performAction(sessionId, {
      action: 'click_button',
      buttonIndex: submitBtn.index,
      isSubmit: true,
    });
    assert.equal(submitted.state, 'completed');
  } finally {
    keyPool.generateJson = origGenerateJson;
    await webApplyCopilot.closeSession(sessionId, false);
    mockServer.close();
    if (fs.existsSync(pdf.fullPath)) fs.unlinkSync(pdf.fullPath);
    delete process.env.COPILOT_HEADLESS;
  }
});
