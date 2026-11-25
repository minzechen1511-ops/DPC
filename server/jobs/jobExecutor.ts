import crypto from 'node:crypto';
import type { DataStore, JobStepRecord, WorkflowJobRecord, WorkflowJobStatus } from '../db/store.ts';
import type { DigitalProductProject } from '../../src/types/project.ts';
import type { ServerAiExecutorFn } from '../ai/serverAiExecutor.ts';
import type { WorkerAdapter } from './workerAdapter.ts';
import { sanitizeProjectForExport, redactSecretStrings } from '../../src/utils/projectSanitizer.ts';
import { runResearchSourcesStep, type JobStepContext, type StepExecutionResult } from './steps/researchSourcesStep.ts';
import { runDraftPlanStep } from './steps/draftPlanStep.ts';
import { runGenerateChaptersStep } from './steps/generateChaptersStep.ts';
import { runGenerateResourcesStep } from './steps/generateResourcesStep.ts';
import { runDesignBrandStep } from './steps/designBrandStep.ts';
import { runPricingSalesStep } from './steps/pricingSalesStep.ts';
import { runAuditQualityStep } from './steps/auditQualityStep.ts';

export const AUTOPILOT_STEP_DEFS = [
  { stepOrder: 1, stepKey: 'research_sources', jobStatus: 'researching' as WorkflowJobStatus },
  { stepOrder: 2, stepKey: 'draft_plan', jobStatus: 'drafting_plan' as WorkflowJobStatus },
  { stepOrder: 3, stepKey: 'generate_chapters', jobStatus: 'generating_chapters' as WorkflowJobStatus },
  { stepOrder: 4, stepKey: 'generate_resources', jobStatus: 'generating_resources' as WorkflowJobStatus },
  { stepOrder: 5, stepKey: 'design_brand', jobStatus: 'designing' as WorkflowJobStatus },
  { stepOrder: 6, stepKey: 'pricing_sales', jobStatus: 'generating_sales_assets' as WorkflowJobStatus },
  { stepOrder: 7, stepKey: 'audit_quality', jobStatus: 'auditing' as WorkflowJobStatus },
] as const;

export type AutopilotStepKey = (typeof AUTOPILOT_STEP_DEFS)[number]['stepKey'];

function hashJson(val: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(val ?? {})).digest('hex').slice(0, 16);
}

export class AutopilotJobExecutor {
  constructor(
    private readonly deps: {
      store: DataStore;
      executeAi: ServerAiExecutorFn;
      worker: WorkerAdapter;
      allowNetworkResearch?: boolean;
      refinePlanWithAi?: boolean;
    }
  ) {}

  dispatch(userId: string, jobId: string): { accepted: boolean; reason?: string } {
    return this.deps.worker.enqueue(jobId, async () => {
      await this.runJob(userId, jobId);
    });
  }

  async waitForIdle(jobId: string): Promise<void> {
    await this.deps.worker.waitForJob(jobId);
  }

  async runJob(userId: string, jobId: string): Promise<WorkflowJobRecord | null> {
    const initial = await this.deps.store.getJobWithSteps(userId, jobId);
    if (!initial) return null;

    if (initial.job.status === 'cancelled' || initial.job.status === 'completed') {
      return initial.job;
    }

    const leaseOwner = `worker_${process.pid}`;
    const leaseExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

    let project: DigitalProductProject | null = initial.job.projectSnapshot
      ? sanitizeProjectForExport(initial.job.projectSnapshot)
      : null;

    if (!project) {
      const row = await this.deps.store.getProject(userId, initial.job.projectId);
      if (row) {
        project = sanitizeProjectForExport(row.data);
      }
    }

    if (!project) {
      return this.deps.store.updateJob(userId, jobId, {
        status: 'failed',
        errorCode: 'PROJECT_SNAPSHOT_MISSING',
        errorMessage: 'Project snapshot is missing; pass project payload or save project first.',
        recoverable: false,
      });
    }

    let usageTotals = initial.job.usageTotals || {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };

    await this.deps.store.updateJob(userId, jobId, {
      startedAt: initial.job.startedAt || new Date().toISOString(),
      leaseOwner,
      leaseExpiresAt,
      errorMessage: null,
      errorCode: null,
      retryAfterSeconds: null,
    });

    const saveCheckpoint: JobStepContext['saveCheckpoint'] = async (nextProject, opts) => {
      project = sanitizeProjectForExport(nextProject);
      if (opts?.usageDelta) {
        usageTotals = {
          calls: usageTotals.calls + (opts.usageDelta.calls || 0),
          promptTokens: usageTotals.promptTokens + (opts.usageDelta.promptTokens || 0),
          completionTokens: usageTotals.completionTokens + (opts.usageDelta.completionTokens || 0),
          totalTokens: usageTotals.totalTokens + (opts.usageDelta.totalTokens || 0),
          estimatedCostUsd: Number(
            (usageTotals.estimatedCostUsd + (opts.usageDelta.estimatedCostUsd || 0)).toFixed(6)
          ),
        };
      }
      await this.deps.store.updateJob(userId, jobId, {
        projectSnapshot: project,
        usageTotals,
        ...(opts?.checkpointRef ? { checkpointRef: opts.checkpointRef } : {}),
        ...(opts?.status ? { status: opts.status } : {}),
        ...(opts?.currentStep !== undefined ? { currentStep: opts.currentStep } : {}),
        leaseExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      });
    };

    const shouldAbort: JobStepContext['shouldAbort'] = async () => {
      const latest = await this.deps.store.getJobWithSteps(userId, jobId);
      if (!latest) return 'cancel';
      if (latest.job.status === 'cancelled') return 'cancel';
      if (latest.job.status === 'paused') return 'pause';
      return null;
    };

    const orderedSteps = [...initial.steps].sort((a, b) => a.stepOrder - b.stepOrder);

    for (const step of orderedSteps) {
      const abortBefore = await shouldAbort();
      if (abortBefore) {
        return (await this.deps.store.getJobWithSteps(userId, jobId))?.job || null;
      }

      if (step.status === 'completed' || step.status === 'skipped_locked') {
        continue;
      }

      const def = AUTOPILOT_STEP_DEFS.find((d) => d.stepKey === step.stepKey);
      const stepRunningStatus: WorkflowJobStatus = def?.jobStatus || 'running';

      await this.deps.store.updateJob(userId, jobId, {
        status: stepRunningStatus,
        currentStep: step.stepKey,
      });

      await this.deps.store.updateJobStep(userId, step.id, {
        status: 'running',
        startedAt: step.startedAt || new Date().toISOString(),
        errorMessage: null,
        errorCode: null,
      });

      const ctx: JobStepContext = {
        userId,
        jobId,
        store: this.deps.store,
        executeAi: this.deps.executeAi,
        getProject: () => project!,
        saveCheckpoint,
        shouldAbort,
      };

      try {
        let result: StepExecutionResult;
        switch (step.stepKey as AutopilotStepKey) {
          case 'research_sources':
            result = await runResearchSourcesStep(ctx, {
              allowNetworkLookup: this.deps.allowNetworkResearch,
            });
            break;
          case 'draft_plan':
            result = await runDraftPlanStep(ctx, {
              refineWithAi: this.deps.refinePlanWithAi,
            });
            break;
          case 'generate_chapters': {
            const regenIds = Array.isArray(step.input?.regenerateChapterIds)
              ? (step.input.regenerateChapterIds as string[])
              : undefined;
            result = await runGenerateChaptersStep(ctx, { regenerateChapterIds: regenIds });
            break;
          }
          case 'generate_resources':
            result = await runGenerateResourcesStep(ctx);
            break;
          case 'design_brand':
            result = await runDesignBrandStep(ctx);
            break;
          case 'pricing_sales':
            result = await runPricingSalesStep(ctx);
            break;
          case 'audit_quality':
            result = await runAuditQualityStep(ctx);
            break;
          default:
            result = { checkpointRef: `noop_${step.stepKey}`, output: { skipped: true } };
        }

        // Check if interrupted cleanly mid-step (e.g. chapter loop paused/cancelled)
        const abortDuring = await shouldAbort();
        if (abortDuring) {
          await this.deps.store.updateJobStep(userId, step.id, {
            status: abortDuring === 'cancel' ? 'cancelled' : 'pending',
            checkpointRef: result.checkpointRef,
            output: result.output,
          });
          return (await this.deps.store.getJobWithSteps(userId, jobId))?.job || null;
        }

        await this.deps.store.updateJobStep(userId, step.id, {
          status: 'completed',
          checkpointRef: result.checkpointRef,
          output: result.output,
          outputHash: hashJson(result.output),
          provider: result.provider ?? null,
          model: result.model ?? null,
          usage: result.usage
            ? {
                promptTokens: result.usage.promptTokens || 0,
                completionTokens: result.usage.completionTokens || 0,
                totalTokens: result.usage.totalTokens || 0,
                estimatedCostUsd: result.usage.estimatedCostUsd || 0,
              }
            : null,
          completedAt: new Date().toISOString(),
        });

        // Respect Gate B checkpoint if requested and neither approved nor Research Draft mode
        const latestJob = (await this.deps.store.getJobWithSteps(userId, jobId))?.job;
        if (
          step.stepKey === 'draft_plan' &&
          latestJob?.stopAtGate === 'gateB' &&
          !project!.workflow.gates.gateB.isApproved &&
          !project!.workflow.researchDraftMode
        ) {
          return this.deps.store.updateJob(userId, jobId, {
            status: 'waiting_gate_b',
            currentStep: 'generate_chapters',
            checkpointRef: result.checkpointRef,
            leaseOwner: null,
            leaseExpiresAt: null,
          });
        }
      } catch (err: any) {
        const code = String(err?.code || 'STEP_FAILED');
        const message = redactSecretStrings(err?.message || 'Workflow step failed.');
        const recoverable = err?.recoverable !== false;
        const retryAfterSeconds = typeof err?.retryAfterSeconds === 'number' ? err.retryAfterSeconds : null;

        await this.deps.store.updateJobStep(userId, step.id, {
          status: 'failed',
          errorCode: code,
          errorMessage: message,
          recoverable,
          attempts: (step.attempts || 0) + 1,
        });

        const nextStatus: WorkflowJobStatus =
          code === 'BLOCKED_QUOTA' || code === 'OPENROUTER_INSUFFICIENT_CREDITS'
            ? 'blocked_quota'
            : code === 'BLOCKED_EVIDENCE'
            ? 'blocked_evidence'
            : code === 'RATE_LIMITED'
            ? 'retry_wait'
            : 'failed';

        return this.deps.store.updateJob(userId, jobId, {
          status: nextStatus,
          errorCode: code,
          errorMessage: message,
          recoverable: true,
          retryAfterSeconds,
          leaseOwner: null,
          leaseExpiresAt: null,
        });
      }
    }

    // All pipeline steps complete -> STOP cleanly at waiting_gate_c (NEVER auto-approve Gate C)
    return this.deps.store.updateJob(userId, jobId, {
      status: 'waiting_gate_c',
      currentStep: null,
      checkpointRef: 'ready_for_human_gate_c',
      leaseOwner: null,
      leaseExpiresAt: null,
      completedAt: new Date().toISOString(),
    });
  }
}

export function serializeSafeJobResponse(found: { job: WorkflowJobRecord; steps: JobStepRecord[] }) {
  return {
    job: {
      ...found.job,
      projectSnapshot: found.job.projectSnapshot
        ? sanitizeProjectForExport(found.job.projectSnapshot)
        : null,
    },
    steps: found.steps,
  };
}
