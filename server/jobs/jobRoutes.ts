import express, { Request, Response, Router } from 'express';
import { AppConfig } from '../config.ts';
import { DataStore } from '../db/store.ts';
import { DigitalProductProject } from '../../src/types/project.ts';
import { sanitizeProjectForExport } from '../../src/utils/projectSanitizer.ts';
import { createServerAiExecutor, estimateJobBudget, type ServerAiExecutorFn } from '../ai/serverAiExecutor.ts';
import { resolveServerGeminiKey, resolveServerOpenAiKey } from '../ai/aiRoutes.ts';
import { resolveServerOpenRouterKey } from '../ai/openrouterAuth.ts';
import { createWorkerAdapter, type WorkerAdapter } from './workerAdapter.ts';
import {
  AUTOPILOT_STEP_DEFS,
  AutopilotJobExecutor,
  serializeSafeJobResponse,
} from './jobExecutor.ts';
import {
  AuthenticatedRequest,
  createRequireFirebaseAuth,
  FirebaseTokenVerifier,
} from '../security/firebaseToken.ts';

const DEFAULT_GUIDED_STEPS = [
  { stepOrder: 1, stepKey: 'market_research' },
  { stepOrder: 2, stepKey: 'topic_candidates_sync' },
  { stepOrder: 3, stepKey: 'project_brief_draft' },
  { stepOrder: 4, stepKey: 'uvz_and_transformation' },
  { stepOrder: 5, stepKey: 'reference_evidence_check' },
  { stepOrder: 6, stepKey: 'outline_architecture' },
  { stepOrder: 7, stepKey: 'chapter_drafts_unlocked_only' },
  { stepOrder: 8, stepKey: 'companion_resources' },
];

export interface JobRouterDeps {
  store: DataStore;
  config: AppConfig;
  verifyToken?: FirebaseTokenVerifier;
  customAiTransport?: ServerAiExecutorFn;
  workerAdapter?: WorkerAdapter;
  allowNetworkResearch?: boolean;
  refinePlanWithAi?: boolean;
}

export function createJobRouter(deps: JobRouterDeps): Router {
  const router = express.Router();
  const { store } = deps;
  const requireAuth = createRequireFirebaseAuth(deps.verifyToken);
  const worker = deps.workerAdapter || createWorkerAdapter();
  const executeAi = createServerAiExecutor({
    store,
    config: deps.config,
    customTransport: deps.customAiTransport,
  });
  const executor = new AutopilotJobExecutor({
    store,
    executeAi,
    worker,
    allowNetworkResearch: deps.allowNetworkResearch,
    refinePlanWithAi: deps.refinePlanWithAi,
  });

  // Expose executor cleanly on router for deterministic integration tests
  (router as any).executor = executor;
  (router as any).worker = worker;

  router.use(requireAuth);

  // Must remain above /:id so 'capabilities' is not captured as a job ID
  router.get('/capabilities', async (_req: Request, res: Response) => {
    const workerStatus = worker.getDeploymentStatus();
    return res.json({
      orchestratorAvailable: true,
      worker: workerStatus,
      aiProviders: {
        geminiConfigured: Boolean(resolveServerGeminiKey()),
        openaiConfigured: Boolean(resolveServerOpenAiKey()),
        openrouterSecretConfigured: Boolean(resolveServerOpenRouterKey()),
      },
    });
  });

  router.get('/', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const jobs = await store.listJobs(uid, projectId);
    return res.json({
      jobs: jobs.map((j) => ({
        ...j,
        projectSnapshot: j.projectSnapshot ? sanitizeProjectForExport(j.projectSnapshot) : null,
      })),
    });
  });

  router.get('/:id', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const found = await store.getJobWithSteps(uid, String(req.params.id));
    if (!found) {
      return res.status(404).json({ error: 'Workflow job not found.' });
    }
    return res.json({
      ...serializeSafeJobResponse(found),
      worker: worker.getDeploymentStatus(),
    });
  });

  router.post('/', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const projectId = String(req.body?.projectId || '');
    const rawMode = String(req.body?.mode || '');
    const mode: 'manual_review' | 'guided_until_gate' | 'autopilot' =
      rawMode === 'autopilot'
        ? 'autopilot'
        : rawMode === 'guided_until_gate'
        ? 'guided_until_gate'
        : 'manual_review';

    const stopAtGate =
      req.body?.stopAtGate === 'gateA' || req.body?.stopAtGate === 'gateB' || req.body?.stopAtGate === 'gateC'
        ? req.body.stopAtGate
        : mode === 'autopilot'
        ? 'gateC'
        : 'gateA';

    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : null;

    if (idempotencyKey && projectId) {
      const existing = await store.findJobByIdempotencyKey(uid, projectId, idempotencyKey);
      if (existing) {
        return res.status(200).json({
          ...serializeSafeJobResponse(existing),
          idempotentHit: true,
          worker: worker.getDeploymentStatus(),
        });
      }
    }

    const incomingSnapshot = req.body?.project as DigitalProductProject | undefined;
    let projRow = await store.getProject(uid, projectId);

    if (!projRow && !incomingSnapshot?.projectId) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    // Preserve backward-compatible guided/manual metadata job creation when mode !== 'autopilot'
    if (mode !== 'autopilot') {
      const targetProj = projRow!;
      const lockedCount = (targetProj.data.outline || []).filter((c) => c.isLocked || c.isCompleted).length;
      const steps = DEFAULT_GUIDED_STEPS.map((s) => ({
        ...s,
        input:
          s.stepKey === 'chapter_drafts_unlocked_only'
            ? { preserveLockedChapters: true, lockedChapterCount: lockedCount }
            : { stopAtGate },
      }));

      const created = await store.createJob({
        userId: uid,
        projectId: targetProj.id,
        mode,
        kind: 'guided',
        stopAtGate,
        idempotencyKey,
        steps,
      });

      const gateStatus = mode === 'guided_until_gate' ? 'waiting_gate' : 'paused';
      const updatedJob = await store.updateJob(uid, created.job.id, {
        status: gateStatus,
        startedAt: new Date().toISOString(),
      });

      if (lockedCount > 0) {
        const draftStep = created.steps.find((s) => s.stepKey === 'chapter_drafts_unlocked_only');
        if (draftStep) {
          await store.updateJobStep(uid, draftStep.id, {
            status: 'skipped_locked',
            output: { reason: `Preserved ${lockedCount} locked/approved chapters without overwrite.` },
          });
        }
      }

      const refreshed = await store.getJobWithSteps(uid, created.job.id);
      return res.status(201).json(refreshed || { job: updatedJob, steps: created.steps });
    }

    // Autopilot durable execution pipeline
    const snapshot = sanitizeProjectForExport(incomingSnapshot || projRow!.data);
    const regenerateChapterIds = Array.isArray(req.body?.regenerateChapterIds)
      ? req.body.regenerateChapterIds.map((x: unknown) => String(x)).filter(Boolean)
      : undefined;
    const autoStart = req.body?.autoStart !== false;

    const steps = AUTOPILOT_STEP_DEFS.map((s) => ({
      stepOrder: s.stepOrder,
      stepKey: s.stepKey,
      input:
        s.stepKey === 'generate_chapters' && regenerateChapterIds
          ? { regenerateChapterIds }
          : { stopAtGate },
    }));

    const created = await store.createJob({
      userId: uid,
      projectId: snapshot.projectId,
      mode: 'autopilot',
      kind: 'autopilot',
      stopAtGate,
      idempotencyKey,
      projectSnapshot: snapshot,
      steps,
    });

    if (autoStart) {
      const dispatchRes = executor.dispatch(uid, created.job.id);
      if (!dispatchRes.accepted && dispatchRes.reason === 'BLOCKED_DEPLOYMENT_CONFIG') {
        await store.updateJob(uid, created.job.id, {
          status: 'failed',
          errorCode: 'BLOCKED_DEPLOYMENT_CONFIG',
          errorMessage: 'Worker dispatch blocked: Cloud Tasks queue configuration missing.',
          recoverable: false,
        });
        const failed = await store.getJobWithSteps(uid, created.job.id);
        return res.status(503).json({
          ...(failed ? serializeSafeJobResponse(failed) : created),
          worker: worker.getDeploymentStatus(),
        });
      }
    }

    const refreshed = await store.getJobWithSteps(uid, created.job.id);
    return res.status(201).json({
      ...(refreshed ? serializeSafeJobResponse(refreshed) : created),
      budgetEstimate: estimateJobBudget(snapshot),
      worker: worker.getDeploymentStatus(),
    });
  });

  router.post('/:id/start', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const found = await store.getJobWithSteps(uid, String(req.params.id));
    if (!found) return res.status(404).json({ error: 'Workflow job not found.' });
    if (found.job.status === 'cancelled' || found.job.status === 'completed') {
      return res.status(409).json({ error: `Cannot start a ${found.job.status} job.` });
    }
    if (req.body?.project) {
      await store.updateJob(uid, found.job.id, {
        projectSnapshot: sanitizeProjectForExport(req.body.project),
      });
    }
    const dispatchRes = executor.dispatch(uid, found.job.id);
    if (!dispatchRes.accepted && dispatchRes.reason === 'BLOCKED_DEPLOYMENT_CONFIG') {
      return res.status(503).json({ error: 'Cloud Tasks queue not configured.', code: 'BLOCKED_DEPLOYMENT_CONFIG' });
    }
    const refreshed = await store.getJobWithSteps(uid, found.job.id);
    return res.json({
      ...(refreshed ? serializeSafeJobResponse(refreshed) : found),
      worker: worker.getDeploymentStatus(),
    });
  });

  router.post('/:id/pause', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const found = await store.getJobWithSteps(uid, String(req.params.id));
    if (!found) return res.status(404).json({ error: 'Workflow job not found.' });
    if (found.job.status === 'cancelled' || found.job.status === 'completed') {
      return res.status(409).json({ error: `Cannot pause a ${found.job.status} job.` });
    }
    const job = await store.updateJob(uid, found.job.id, {
      status: 'paused',
      leaseOwner: null,
      leaseExpiresAt: null,
    });
    return res.json({ job });
  });

  router.post('/:id/resume', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const found = await store.getJobWithSteps(uid, String(req.params.id));
    if (!found) return res.status(404).json({ error: 'Workflow job not found.' });
    if (found.job.status === 'cancelled' || found.job.status === 'completed') {
      return res.status(409).json({ error: `Cannot resume a ${found.job.status} job.` });
    }

    // Legacy guided metadata jobs retain exact historical behavior
    if (found.job.mode !== 'autopilot' && found.job.kind !== 'autopilot') {
      const job = await store.updateJob(uid, found.job.id, {
        status: 'waiting_gate',
        errorMessage: null,
      });
      return res.json({ job, steps: found.steps });
    }

    // Merge optional updated snapshot / Gate B approval cleanly
    let nextSnapshot = found.job.projectSnapshot
      ? sanitizeProjectForExport(found.job.projectSnapshot)
      : undefined;
    if (req.body?.project) {
      nextSnapshot = sanitizeProjectForExport(req.body.project);
    }

    for (const s of found.steps) {
      if (s.status === 'failed' || s.status === 'running') {
        await store.updateJobStep(uid, s.id, {
          status: 'pending',
          errorMessage: null,
          errorCode: null,
        });
      }
    }

    await store.updateJob(uid, found.job.id, {
      status: 'queued',
      errorMessage: null,
      errorCode: null,
      retryAfterSeconds: null,
      ...(nextSnapshot ? { projectSnapshot: nextSnapshot } : {}),
    });

    executor.dispatch(uid, found.job.id);
    const refreshed = await store.getJobWithSteps(uid, found.job.id);
    return res.json({
      ...(refreshed ? serializeSafeJobResponse(refreshed) : found),
      worker: worker.getDeploymentStatus(),
    });
  });

  router.post('/:id/cancel', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const found = await store.getJobWithSteps(uid, String(req.params.id));
    if (!found) return res.status(404).json({ error: 'Workflow job not found.' });
    const job = await store.updateJob(uid, found.job.id, {
      status: 'cancelled',
      leaseOwner: null,
      leaseExpiresAt: null,
      completedAt: new Date().toISOString(),
    });
    for (const s of found.steps) {
      if (s.status === 'pending' || s.status === 'running') {
        await store.updateJobStep(uid, s.id, { status: 'cancelled' });
      }
    }
    return res.json({ job });
  });

  router.post('/:id/retry', async (req: Request, res: Response) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const found = await store.getJobWithSteps(uid, String(req.params.id));
    if (!found) return res.status(404).json({ error: 'Workflow job not found.' });
    if (found.job.status === 'cancelled' || found.job.status === 'completed') {
      return res.status(409).json({ error: `Cannot retry a ${found.job.status} job.` });
    }

    for (const s of found.steps) {
      if (s.status === 'failed' || s.status === 'running') {
        await store.updateJobStep(uid, s.id, {
          status: 'pending',
          errorMessage: null,
          errorCode: null,
          attempts: s.attempts + 1,
        });
      }
    }

    if (found.job.mode !== 'autopilot' && found.job.kind !== 'autopilot') {
      const job = await store.updateJob(uid, found.job.id, {
        status: 'waiting_gate',
        errorMessage: null,
      });
      return res.json({ job });
    }

    if (req.body?.project) {
      await store.updateJob(uid, found.job.id, {
        projectSnapshot: sanitizeProjectForExport(req.body.project),
      });
    }

    await store.updateJob(uid, found.job.id, {
      status: 'queued',
      errorMessage: null,
      errorCode: null,
      retryAfterSeconds: null,
    });

    executor.dispatch(uid, found.job.id);
    const refreshed = await store.getJobWithSteps(uid, found.job.id);
    return res.json({
      ...(refreshed ? serializeSafeJobResponse(refreshed) : found),
      worker: worker.getDeploymentStatus(),
    });
  });

  return router;
}
