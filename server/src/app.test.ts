import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildApp } from './index.js';
import { keyPool } from './services/keyPool.js';
import { exportResumeToPdf } from './services/pdfRenderer.js';
import { recomputeMatchScore } from './services/jdTailor.js';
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
