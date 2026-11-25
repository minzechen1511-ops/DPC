import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { loadConfig } from './config.ts';
import { LocalStore } from './db/localStore.ts';
import { createApiRouter } from './apiRouter.ts';
import { createServerAiExecutor, OrchestratorAiError } from './ai/serverAiExecutor.ts';
import { CloudTasksWorkerAdapter, LocalBackgroundWorkerAdapter } from './jobs/workerAdapter.ts';
import type { FirebaseTokenVerifier } from './security/firebaseToken.ts';
import { BLANK_PROJECT } from '../src/data/demoProject.ts';
import { synthesizeAutopilotPlanDraft } from '../src/utils/autopilotPlanning.ts';
import { buildIdeaOpportunityCard, selectOpportunityForProject } from '../src/utils/opportunityScoring.ts';
import { approveGate } from '../src/utils/gatePolicy.ts';
import { propagateTopicToDownstream } from '../src/utils/marketDiscoveryEngine.ts';
import { resourceEvidenceDocument } from '../src/utils/citationEvidence.ts';
import {
  retrievedCardFixture,
  relevanceFixture,
  reviewsFixture,
  sourceCheckFixture,
} from '../tests/evidenceFixtures.ts';
import type { ServerAiExecutorFn } from './ai/serverAiExecutor.ts';
import type { DigitalProductProject, MarketplaceObservation } from '../src/types/project.ts';

const testVerifier: FirebaseTokenVerifier = async (token: string) => {
  if (token === 'user-a') return { uid: 'uid_a', email: 'a@example.com', emailVerified: true };
  if (token === 'user-b') return { uid: 'uid_b', email: 'b@example.com', emailVerified: true };
  throw new Error('Unauthorized');
};

function makeMockTransport(options?: {
  failOnce429?: boolean;
  onChapterCall?: (chapterTitle: string) => Promise<void> | void;
}): ServerAiExecutorFn {
  let failedOnce = false;
  return async ({ userPrompt, userId }) => {
    if (options?.failOnce429 && !failedOnce) {
      failedOnce = true;
      throw new OrchestratorAiError('Rate limited test', 'RATE_LIMITED', 429, true, 0);
    }
    const cleanPrompt = String(userPrompt || '');
    if (cleanPrompt.includes('companion toolkit suite') || cleanPrompt.includes('companion worksheet resource')) {
      return {
        content: JSON.stringify({
          resources: [
            {
              id: 'res_1',
              title: 'Weekly Implementation Checklist',
              category: 'CHECKLIST',
              purpose: 'Standardize weekly operator priorities and execution checks.',
              instructions: 'Complete each check box every Friday afternoon before planning next week.',
              completionCriteria: 'All weekly review boxes checked.',
              sampleEntries: ['Logged baseline hours', 'Reviewed top 3 weekly deliverables'],
              contentMarkdown:
                '### Weekly Check\n- [ ] Baseline metric logged clearly\n- [ ] Core priorities capped at three active tracks\n- [ ] Next-week review calendar block scheduled\n- [ ] Evidence gaps recorded cleanly in operator workbook with concrete next action steps',
            },
            {
              id: 'res_2',
              title: 'Monthly Scope Guardrail Worksheet',
              category: 'WORKSHEET',
              purpose: 'Prevent unbilled client scope expansion.',
              instructions: 'Score incoming client changes before quoting.',
              completionCriteria: 'Scope risk column signed off.',
              sampleEntries: ['Added landing copy sprint (+4 hrs)'],
              contentMarkdown:
                '### Scope Audit Matrix\n| Change Request | Effort Hours | Impact | Decision |\n|---|---|---|---|\n| Extra revision round | 3h | Medium | Quote add-on |\n\nReview every line item before sending final client milestone confirmation notes.',
            },
          ],
        }),
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        promptTokens: 50,
        completionTokens: 120,
        totalTokens: 170,
        estimatedCostUsd: 0,
      };
    }
    if (cleanPrompt.includes('brand identity and cover art direction')) {
      return {
        content: JSON.stringify({
          profileName: 'Mineral Pragmatic Press',
          primaryHex: '#0F766E',
          secondaryHex: '#0284C7',
          accentHex: '#D97706',
          neutralBgHex: '#F8FAFC',
          fontDisplay: 'Fraunces',
          fontBody: 'Plus Jakarta Sans',
          coverBrief: 'Minimal geometric Swiss grid cover with clean typography and deep mineral teal accent.',
          manuscriptLayoutNotes: 'Generous whitespace, crisp numbered callouts, and structured checklists.',
        }),
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        promptTokens: 40,
        completionTokens: 60,
        totalTokens: 100,
        estimatedCostUsd: 0,
      };
    }
    if (cleanPrompt.includes('storefront sales copy')) {
      return {
        content: JSON.stringify({
          rationale: 'Price ladder tested for solo practitioners balancing utility and accessibility.',
          salesPageHeadline: 'Turn Scattered Advice into a Repeatable Weekly Operating System',
          salesPageSubheadline: 'Step-by-step field manual and reusable checklists for solo practitioners.',
          heroPitch: 'A grounded, practical guide with structured templates.',
          productDescriptionBullets: ['Repeatable baseline audit', 'Clear weekly reset checklist'],
          targetBuyerNotice: 'Solo consultants and operators managing recurring client work.',
          notForBuyerNotice: 'Not a replacement for licensed legal or accounting counsel.',
          faqList: [{ question: 'Who is this for?', answer: 'Practitioners wanting structured workflows.' }],
          socialPosts: [{ platform: 'LinkedIn', postText: 'Introducing our weekly operating checklist guide.' }],
        }),
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        promptTokens: 40,
        completionTokens: 70,
        totalTokens: 110,
        estimatedCostUsd: 0,
      };
    }

    if (options?.onChapterCall) {
      await options.onChapterCall(cleanPrompt.slice(0, 80));
    }

    // Default substantial chapter prose (> 150 words)
    const body = Array.from({ length: 18 }, (_, i) =>
      `Paragraph ${i + 1}: This operational module outlines concrete verification steps, clear decision rules, and measurable weekly checkpoints for user ${userId}. Readers apply the accompanying worksheet without relying on guesswork or unverified claims.`
    ).join('\n\n');

    return {
      content: body,
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      promptTokens: 80,
      completionTokens: 280,
      totalTokens: 360,
      estimatedCostUsd: 0,
    };
  };
}

function makeLiveObservation(): MarketplaceObservation {
  const now = new Date().toISOString();
  return {
    id: 'obs_live_1',
    marketplace: 'Apple Books',
    collector: 'apple-chart-v1',
    sourceURL: 'https://rss.applemarketingtools.com/api/v2/us/books/top-paid/100/books.json',
    productURL: 'https://books.apple.com/us/book/solo-operator-weekly-os/id123456',
    productTitle: 'Solo Operator Weekly OS',
    sellerOrAuthor: 'Operator Press',
    currentPrice: 14.99,
    currency: 'USD',
    observedRank: 3,
    reviewCount: 30,
    rating: 4.9,
    category: 'productivity_systems',
    productFormat: 'ebook_toolkit',
    observedAt: now,
    dataAsOfDate: now,
    evidenceLevel: 'VERIFIED_RANKING',
    evidenceExcerpt: 'Ranked #3 in Apple Books US Top Paid Business chart snapshot.',
    acquisitionMethod: 'live_collector',
    dataLimitations: 'Rankings capture storefront visibility only.',
    isSample: false,
    evidenceChainId: 'chain-apple-1',
  };
}

function buildTestProject(): DigitalProductProject {
  const card = buildIdeaOpportunityCard({
    ideaText: 'Solo Operator Weekly Operating System',
    market: 'US',
    language: 'English',
    productFormat: 'ebook_toolkit',
  });
  let proj = selectOpportunityForProject(structuredClone(BLANK_PROJECT), card).project;
  proj.projectId = 'proj_autopilot_test';
  proj.marketResearch.platformEvidence = [makeLiveObservation()];
  proj = synthesizeAutopilotPlanDraft(proj).project;
  // Lock chapter 2 with custom manual draft to verify lock protection
  proj.outline[1] = {
    ...proj.outline[1],
    contentMarkdown: 'CUSTOM LOCKED CONTENT MUST NOT BE OVERWRITTEN.\n\n' + 'Word '.repeat(140),
    actualWordCount: 146,
    isCompleted: true,
    isLocked: true,
  };
  return proj;
}

async function createTestServer(opts?: {
  customAiTransport?: ServerAiExecutorFn;
  workerAdapter?: LocalBackgroundWorkerAdapter | CloudTasksWorkerAdapter;
  verifySources?: typeof import('./referenceResearch.ts').verifyReferenceRecords;
}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    CREDENTIAL_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  const store = new LocalStore(':memory:');
  await store.init();
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(
    '/api',
    createApiRouter({
      store,
      config,
      verifyToken: testVerifier,
      customAiTransport: opts?.customAiTransport || makeMockTransport(),
      workerAdapter: opts?.workerAdapter || new LocalBackgroundWorkerAdapter(),
      allowNetworkResearch: false,
      refinePlanWithAi: false,
      verifySources: opts?.verifySources,
    })
  );
  const server = await new Promise<import('http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as import('net').AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    store,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('capabilities endpoint reports LOCAL_DEV_WORKER vs BLOCKED_DEPLOYMENT_CONFIG honestly', async () => {
  const localCtx = await createTestServer({
    workerAdapter: new LocalBackgroundWorkerAdapter(),
  });
  try {
    const res = await fetch(`${localCtx.baseUrl}/api/jobs/capabilities`, {
      headers: { Authorization: 'Bearer user-a' },
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.orchestratorAvailable, true);
    assert.equal(json.worker.deploymentStatus, 'LOCAL_DEV_WORKER');
  } finally {
    await localCtx.close();
  }

  const cloudBlockedCtx = await createTestServer({
    workerAdapter: new CloudTasksWorkerAdapter(),
  });
  try {
    const res = await fetch(`${cloudBlockedCtx.baseUrl}/api/jobs/capabilities`, {
      headers: { Authorization: 'Bearer user-a' },
    });
    const json = await res.json();
    assert.equal(json.worker.deploymentStatus, 'BLOCKED_DEPLOYMENT_CONFIG');
  } finally {
    await cloudBlockedCtx.close();
  }
});

test('autopilot job executes end-to-end, deduplicates idempotencyKey, protects locked chapters, enforces UID isolation, and stops at waiting_gate_c', async () => {
  const ctx = await createTestServer();
  const project = buildTestProject();

  try {
    const createRes = await fetch(`${ctx.baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({
        projectId: project.projectId,
        mode: 'autopilot',
        idempotencyKey: 'idem-key-1',
        project,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const jobId = created.job.id;
    assert.ok(created.budgetEstimate);

    // Idempotency retry returns same job cleanly
    const dupRes = await fetch(`${ctx.baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({
        projectId: project.projectId,
        mode: 'autopilot',
        idempotencyKey: 'idem-key-1',
        project,
      }),
    });
    assert.equal(dupRes.status, 200);
    const dupJson = await dupRes.json();
    assert.equal(dupJson.job.id, jobId);
    assert.equal(dupJson.idempotentHit, true);

    // User B cannot view or pause User A's job
    const isoGet = await fetch(`${ctx.baseUrl}/api/jobs/${jobId}`, {
      headers: { Authorization: 'Bearer user-b' },
    });
    assert.equal(isoGet.status, 404);

    // Wait for completion to waiting_gate_c
    let finalPayload: any = null;
    for (let i = 0; i < 60; i++) {
      const poll = await fetch(`${ctx.baseUrl}/api/jobs/${jobId}`, {
        headers: { Authorization: 'Bearer user-a' },
      });
      finalPayload = await poll.json();
      if (finalPayload.job.status === 'waiting_gate_c' || finalPayload.job.status === 'failed') {
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }

    assert.equal(finalPayload.job.status, 'waiting_gate_c');
    assert.equal(finalPayload.job.projectSnapshot.workflow.gates.gateC.isApproved, false);
    // Locked chapter 2 preserved untouched
    assert.ok(
      finalPayload.job.projectSnapshot.outline[1].contentMarkdown.startsWith(
        'CUSTOM LOCKED CONTENT MUST NOT BE OVERWRITTEN.'
      )
    );
    // Unlocked chapters generated
    assert.ok(finalPayload.job.projectSnapshot.outline[0].isCompleted);
    assert.ok(finalPayload.job.projectSnapshot.resources.length >= 1);
    assert.ok(finalPayload.job.projectSnapshot.salesAssets.salesPageHeadline.length > 10);

    // Author Review ZIP allowed before Gate C; Buyer Bundle blocked (422) before Gate C
    const authorRes = await fetch(`${ctx.baseUrl}/api/projects/export-bundle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({ project: finalPayload.job.projectSnapshot, mode: 'author_review' }),
    });
    assert.equal(authorRes.status, 200);

    const buyerBlockedRes = await fetch(`${ctx.baseUrl}/api/projects/export-bundle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({ project: finalPayload.job.projectSnapshot, mode: 'buyer_bundle' }),
    });
    assert.equal(buyerBlockedRes.status, 422);
  } finally {
    await ctx.close();
  }
});

test('autopilot job supports Pause & Resume from checkpoint without rerunning completed steps', async () => {
  let step2Calls = 0;
  let pausedOnce = false;
  const ctx = await createTestServer({
    customAiTransport: makeMockTransport({
      onChapterCall: async () => {
        step2Calls++;
        // Small delay so pause request lands mid-chapter-loop
        await new Promise((r) => setTimeout(r, 45));
      },
    }),
  });
  const project = buildTestProject();

  try {
    const createRes = await fetch(`${ctx.baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({
        projectId: project.projectId,
        mode: 'autopilot',
        project,
      }),
    });
    const created = await createRes.json();
    const jobId = created.job.id;

    // Wait briefly until chapter generation starts, then pause
    await new Promise((r) => setTimeout(r, 65));
    const pauseRes = await fetch(`${ctx.baseUrl}/api/jobs/${jobId}/pause`, {
      method: 'POST',
      headers: { Authorization: 'Bearer user-a' },
    });
    assert.equal(pauseRes.status, 200);
    pausedOnce = true;

    // Wait for worker loop to yield cleanly on pause
    await new Promise((r) => setTimeout(r, 140));
    const midRes = await fetch(`${ctx.baseUrl}/api/jobs/${jobId}`, {
      headers: { Authorization: 'Bearer user-a' },
    });
    const midPayload = await midRes.json();
    assert.equal(midPayload.job.status, 'paused');
    const callsBeforeResume = step2Calls;

    // Resume and wait for completion
    const resumeRes = await fetch(`${ctx.baseUrl}/api/jobs/${jobId}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({}),
    });
    assert.equal(resumeRes.status, 200);

    let donePayload: any = null;
    for (let i = 0; i < 60; i++) {
      const poll = await fetch(`${ctx.baseUrl}/api/jobs/${jobId}`, {
        headers: { Authorization: 'Bearer user-a' },
      });
      donePayload = await poll.json();
      if (donePayload.job.status === 'waiting_gate_c' || donePayload.job.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 35));
    }

    assert.equal(pausedOnce, true);
    assert.equal(donePayload.job.status, 'waiting_gate_c');
    assert.ok(step2Calls - callsBeforeResume < project.outline.length);
  } finally {
    await ctx.close();
  }
});

test('serverAiExecutor strictly blocks paid models when freeOnly=true without silent substitution, and retries 429 cleanly', async () => {
  const store = new LocalStore(':memory:');
  await store.init();
  const config = loadConfig({ NODE_ENV: 'test' });

  let attempts = 0;
  const executor = createServerAiExecutor({
    store,
    config,
    baseBackoffMs: 5,
    sleepFn: async () => {},
    customTransport: async ({ aiSettings }) => {
      attempts++;
      if (attempts === 1) {
        throw new OrchestratorAiError('Too many requests', 'RATE_LIMITED', 429, true, 0);
      }
      return {
        content: `ok:${aiSettings.defaultModel}`,
        provider: 'openrouter',
        model: aiSettings.defaultModel,
        promptTokens: 10,
        completionTokens: 10,
        totalTokens: 20,
        estimatedCostUsd: 0,
      };
    },
  });

  const projFree = buildTestProject();
  projFree.aiSettings = {
    ...projFree.aiSettings,
    provider: 'openrouter',
    defaultModel: 'openai/gpt-4o', // Paid model!
    freeOnly: true,
    allowPaidFallback: false,
  };

  await assert.rejects(
    () =>
      executor({
        userId: 'uid_a',
        projectId: projFree.projectId,
        aiSettings: projFree.aiSettings,
        systemInstruction: 'sys',
        userPrompt: 'test',
      }),
    (err: any) => err?.code === 'BLOCKED_QUOTA'
  );

  // Free model retries 429 and succeeds
  projFree.aiSettings.defaultModel = 'meta-llama/llama-3.3-70b-instruct:free';
  const res = await executor({
    userId: 'uid_a',
    projectId: projFree.projectId,
    aiSettings: projFree.aiSettings,
    systemInstruction: 'sys',
    userPrompt: 'test',
  });
  assert.equal(res.content, 'ok:meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(attempts, 2);
});

test('buyer_bundle returns 200 after real verified sources + Gate A/B/C approvals', async () => {
  const ctx = await createTestServer({
    verifySources: async (cards) => sourceCheckFixture(cards),
  });
  try {
    let proj = buildTestProject();
    const obs = makeLiveObservation();
    proj.marketResearch.platformEvidence = [obs];
    proj.marketResearch.topicCandidates = [
      {
        ...proj.marketResearch.topicCandidates[0],
        id: 'topic_live_verified',
        sourceObservationIds: [obs.id],
      },
    ];
    proj.marketResearch.selectedTopicId = 'topic_live_verified';
    proj = propagateTopicToDownstream(proj, 'topic_live_verified');

    const card = relevanceFixture(retrievedCardFixture('REF-verified-1'), proj.outline);
    proj.referenceLibrary.cards = [card];
    proj.workflow.researchDraftMode = false;

    proj = approveGate(proj, 'gateA');
    assert.equal(proj.workflow.gates.gateA.isApproved, true);

    proj = approveGate(proj, 'gateB');
    assert.equal(proj.workflow.gates.gateB.isApproved, true);

    proj.outline = proj.outline.map((ch) => {
      const contentMarkdown =
        `Verified operational guidance with structured baseline metrics [REF-verified-1].\n\n` +
        'Weekly checklists ensure repeatable execution across independent client sprints. '.repeat(22);
      const updated = {
        ...ch,
        mappedReferenceIds: [card.id],
        contentMarkdown,
        actualWordCount: 220,
        targetWordCount: 300,
        isCompleted: true,
      };
      const citationReviews = reviewsFixture(
        { contentMarkdown },
        [card],
        true
      );
      return { ...updated, citationReviews };
    });
    // Refresh relevance fingerprints after outline mutation
    card.chapterRelevance = proj.outline.map((ch) => ({
      chapterId: ch.id,
      rationale: 'Synthetic test author reviewed relevance to this chapter objective.',
      reviewedAt: new Date().toISOString(),
      chapterFingerprint: relevanceFixture(card, [ch]).chapterRelevance![0].chapterFingerprint,
    }));

    const resText =
      '- [ ] Audit weekly time blocks\n- [ ] Cap concurrent projects\n' +
      'Detailed operational step-by-step instructions for weekly execution sprint. '.repeat(8);
    const baseResource = {
      id: 'res_verified_1',
      title: 'Weekly Checklist',
      category: 'CHECKLIST' as const,
      purpose: 'Standardize weekly operator priorities.',
      instructions: 'Follow every item weekly before Monday kickoff.',
      fieldsOrColumns: ['Task', 'Done'],
      sampleEntries: ['Completed baseline sprint review'],
      completionCriteria: 'All checkboxes checked.',
      contentMarkdown: resText,
    };
    const resReviews = reviewsFixture(
      resourceEvidenceDocument(baseResource),
      [card],
      true
    );

    proj.resources = [{ ...baseResource, citationReviews: resReviews }];
    proj.salesAssets = {
      ...proj.salesAssets,
      salesPageHeadline: 'Solo Operator Weekly Operating System',
      heroPitch: 'Structured checklists and repeatable weekly workflows.',
    };

    proj = approveGate(proj, 'gateC');
    assert.equal(proj.workflow.gates.gateC.isApproved, true);

    const okRes = await fetch(`${ctx.baseUrl}/api/projects/export-bundle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-a' },
      body: JSON.stringify({ project: proj, mode: 'buyer_bundle' }),
    });
    assert.equal(okRes.status, 200);
  } finally {
    await ctx.close();
  }
});
