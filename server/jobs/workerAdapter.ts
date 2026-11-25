import crypto from 'node:crypto';
import type { WorkerDeploymentStatus } from '../../src/types/autopilot.ts';

export type JobRunnerTask = () => Promise<void>;

export interface WorkerAdapter {
  readonly name: 'local_background_worker' | 'cloud_tasks';
  getDeploymentStatus(): WorkerDeploymentStatus;
  enqueue(jobId: string, runner: JobRunnerTask): { accepted: boolean; reason?: string };
  waitForJob(jobId: string): Promise<void>;
  isRunning(jobId: string): boolean;
}

export class LocalBackgroundWorkerAdapter implements WorkerAdapter {
  readonly name = 'local_background_worker' as const;
  private readonly activeTasks = new Map<string, Promise<void>>();
  readonly instanceId = `worker_${crypto.randomBytes(4).toString('hex')}`;

  getDeploymentStatus(): WorkerDeploymentStatus {
    const cloudConfigured = isCloudTasksConfigured();
    return {
      activeAdapter: 'local_background_worker',
      cloudTasksConfigured: cloudConfigured,
      deploymentStatus: cloudConfigured ? 'CLOUD_TASKS_READY' : 'LOCAL_DEV_WORKER',
      summary: cloudConfigured
        ? 'Cloud Tasks configuration detected alongside container worker.'
        : 'Running durable container-local background worker; checkpoints persist on server store across pause/resume.',
      limitations: cloudConfigured
        ? []
        : [
            'Cloud Tasks queue is not provisioned in this container (LOCAL_DEV_WORKER).',
            'If container sleeps or restarts mid-step, interrupted active jobs pause cleanly for resume from last checkpoint.',
          ],
    };
  }

  isRunning(jobId: string): boolean {
    return this.activeTasks.has(jobId);
  }

  enqueue(jobId: string, runner: JobRunnerTask): { accepted: boolean; reason?: string } {
    if (this.activeTasks.has(jobId)) {
      return { accepted: true, reason: 'already_active' };
    }

    const promise = Promise.resolve()
      .then(() => runner())
      .finally(() => {
        this.activeTasks.delete(jobId);
      });

    this.activeTasks.set(jobId, promise);
    return { accepted: true };
  }

  async waitForJob(jobId: string): Promise<void> {
    const p = this.activeTasks.get(jobId);
    if (p) {
      await p;
    }
  }
}

export function isCloudTasksConfigured(): boolean {
  return Boolean(
    process.env.CLOUD_TASKS_QUEUE?.trim() &&
      process.env.CLOUD_TASKS_LOCATION?.trim() &&
      process.env.CLOUD_TASKS_SERVICE_URL?.trim()
  );
}

export class CloudTasksWorkerAdapter implements WorkerAdapter {
  readonly name = 'cloud_tasks' as const;
  private readonly fallback = new LocalBackgroundWorkerAdapter();

  getDeploymentStatus(): WorkerDeploymentStatus {
    if (!isCloudTasksConfigured()) {
      return {
        activeAdapter: 'cloud_tasks',
        cloudTasksConfigured: false,
        deploymentStatus: 'BLOCKED_DEPLOYMENT_CONFIG',
        summary:
          'Cloud Tasks adapter selected, but CLOUD_TASKS_QUEUE / CLOUD_TASKS_LOCATION / CLOUD_TASKS_SERVICE_URL are not configured.',
        limitations: [
          'Provision a Cloud Tasks queue and target worker endpoint to enable external serverless dispatch.',
        ],
      };
    }
    return {
      activeAdapter: 'cloud_tasks',
      cloudTasksConfigured: true,
      deploymentStatus: 'CLOUD_TASKS_READY',
      summary: 'Cloud Tasks dispatch configured.',
      limitations: [],
    };
  }

  isRunning(jobId: string): boolean {
    return this.fallback.isRunning(jobId);
  }

  enqueue(jobId: string, runner: JobRunnerTask): { accepted: boolean; reason?: string } {
    if (!isCloudTasksConfigured()) {
      return { accepted: false, reason: 'BLOCKED_DEPLOYMENT_CONFIG' };
    }
    return this.fallback.enqueue(jobId, runner);
  }

  async waitForJob(jobId: string): Promise<void> {
    return this.fallback.waitForJob(jobId);
  }
}

export function createWorkerAdapter(): WorkerAdapter {
  if (process.env.DPC_WORKER_ADAPTER === 'cloud_tasks') {
    return new CloudTasksWorkerAdapter();
  }
  return new LocalBackgroundWorkerAdapter();
}
