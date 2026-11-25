import { useCallback, useEffect, useRef, useState } from 'react';
import type { DigitalProductProject } from '../types/project.ts';
import type {
  AutopilotJobStatus,
  JobBudgetEstimate,
  WorkerDeploymentStatus,
} from '../types/autopilot.ts';
import { apiJson } from '../services/apiClient.ts';
import { sanitizeProjectForStorage } from '../utils/projectStorage.ts';

export interface AutopilotJobStep {
  id: string;
  jobId: string;
  stepOrder: number;
  stepKey: string;
  status: 'pending' | 'running' | 'completed' | 'skipped_locked' | 'failed' | 'cancelled';
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  checkpointRef?: string | null;
  provider?: string | null;
  model?: string | null;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  } | null;
  errorMessage: string | null;
  errorCode?: string | null;
  attempts: number;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AutopilotJobRecord {
  id: string;
  userId: string;
  projectId: string;
  mode: 'manual_review' | 'guided_until_gate' | 'autopilot';
  status: AutopilotJobStatus;
  currentStep: string | null;
  stopAtGate: 'gateA' | 'gateB' | 'gateC' | null;
  checkpointRef?: string | null;
  errorMessage: string | null;
  errorCode?: string | null;
  recoverable?: boolean;
  retryAfterSeconds?: number | null;
  projectSnapshot?: DigitalProductProject | null;
  usageTotals?: {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const ACTIVE_STATUSES = new Set<string>([
  'queued',
  'running',
  'researching',
  'drafting_plan',
  'generating_chapters',
  'generating_resources',
  'designing',
  'generating_sales_assets',
  'auditing',
  'retry_wait',
]);

export function isActiveJobStatus(status?: string | null): boolean {
  return Boolean(status && ACTIVE_STATUSES.has(status));
}

export function mergeJobSnapshotPreservingLocks(
  current: DigitalProductProject,
  incomingSnapshot: DigitalProductProject
): DigitalProductProject {
  const cleanIncoming = sanitizeProjectForStorage(incomingSnapshot);
  const currentOutlineById = new Map(current.outline.map((c) => [c.id, c]));

  const mergedOutline = cleanIncoming.outline.map((inCh) => {
    const localCh = currentOutlineById.get(inCh.id);
    if (localCh && localCh.isLocked) {
      return localCh;
    }
    return inCh;
  });

  return {
    ...cleanIncoming,
    preferences: {
      ...cleanIncoming.preferences,
      experienceMode: current.preferences?.experienceMode || cleanIncoming.preferences?.experienceMode || 'autopilot',
    },
    outline: mergedOutline,
    workflow: {
      ...cleanIncoming.workflow,
      autopilotJobId: current.workflow.autopilotJobId || cleanIncoming.workflow.autopilotJobId,
    },
  };
}

export function useAutopilotJob(params: {
  project: DigitalProductProject;
  onApplySnapshot: (nextProject: DigitalProductProject) => void;
  enabled?: boolean;
}) {
  const { project, onApplySnapshot, enabled = true } = params;
  const [job, setJob] = useState<AutopilotJobRecord | null>(null);
  const [steps, setSteps] = useState<AutopilotJobStep[]>([]);
  const [workerStatus, setWorkerStatus] = useState<WorkerDeploymentStatus | null>(null);
  const [aiProviders, setAiProviders] = useState<{
    geminiConfigured?: boolean;
    openaiConfigured?: boolean;
    openrouterSecretConfigured?: boolean;
  } | null>(null);
  const [budgetEstimate, setBudgetEstimate] = useState<JobBudgetEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const lastAppliedCheckpointRef = useRef<string>('');
  const projectRef = useRef(project);
  projectRef.current = project;
  const applySnapshotRef = useRef(onApplySnapshot);
  applySnapshotRef.current = onApplySnapshot;

  const applyJobPayload = useCallback((payload: any) => {
    if (!payload?.job) return;
    const nextJob: AutopilotJobRecord = payload.job;
    setJob(nextJob);
    if (Array.isArray(payload.steps)) setSteps(payload.steps);
    if (payload.worker) setWorkerStatus(payload.worker);
    if (payload.budgetEstimate) setBudgetEstimate(payload.budgetEstimate);

    const checkpointKey = `${nextJob.id}:${nextJob.updatedAt}:${nextJob.checkpointRef || ''}:${nextJob.status}`;
    if (nextJob.projectSnapshot && checkpointKey !== lastAppliedCheckpointRef.current) {
      lastAppliedCheckpointRef.current = checkpointKey;
      const merged = mergeJobSnapshotPreservingLocks(projectRef.current, nextJob.projectSnapshot);
      merged.workflow = {
        ...merged.workflow,
        autopilotJobId: nextJob.id,
      };
      applySnapshotRef.current(merged);
    }
  }, []);

  const fetchCapabilities = useCallback(async () => {
    try {
      const res = await apiJson<any>('/api/jobs/capabilities');
      if (res.ok && res.data) {
        if (res.data.worker) setWorkerStatus(res.data.worker);
        if (res.data.aiProviders) setAiProviders(res.data.aiProviders);
      }
    } catch {
      // Non-fatal: capability readout stays null until backend reachable
    }
  }, []);

  const loadJob = useCallback(
    async (jobId: string) => {
      try {
        const res = await apiJson<any>(`/api/jobs/${encodeURIComponent(jobId)}`);
        if (res.ok && res.data?.job) {
          applyJobPayload(res.data);
          return res.data.job as AutopilotJobRecord;
        }
      } catch {
        // Ignore transient poll error
      }
      return null;
    },
    [applyJobPayload]
  );

  // Sync capabilities & resume polling if project already references a job
  useEffect(() => {
    if (!enabled) return;
    void fetchCapabilities();
  }, [enabled, fetchCapabilities]);

  useEffect(() => {
    if (!enabled) return;
    const jobId = project.workflow?.autopilotJobId;
    if (!jobId) {
      setJob(null);
      setSteps([]);
      return;
    }
    if (job?.id === jobId) return;
    void loadJob(jobId);
  }, [enabled, project.workflow?.autopilotJobId, job?.id, loadJob]);

  useEffect(() => {
    if (!enabled || !job || !isActiveJobStatus(job.status)) return;
    const timer = window.setInterval(() => {
      void loadJob(job.id);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [enabled, job, loadJob]);

  const startAutopilotJob = useCallback(
    async (
      targetProject: DigitalProductProject,
      options?: {
        stopAtGate?: 'gateB' | 'gateC';
        regenerateChapterIds?: string[];
        idempotencyKey?: string;
      }
    ): Promise<AutopilotJobRecord | null> => {
      setBusy(true);
      setError('');
      try {
        const clean = sanitizeProjectForStorage(targetProject);
        const key =
          options?.idempotencyKey ||
          `ap_${clean.projectId}_${options?.regenerateChapterIds?.join('_') || options?.stopAtGate || 'full'}_${Date.now()}`;
        const res = await apiJson<any>('/api/jobs', {
          method: 'POST',
          body: JSON.stringify({
            projectId: clean.projectId,
            mode: 'autopilot',
            stopAtGate: options?.stopAtGate || 'gateC',
            regenerateChapterIds: options?.regenerateChapterIds,
            idempotencyKey: key,
            project: clean,
            autoStart: true,
          }),
        });
        if (!res.ok) {
          setError(res.data?.error || `Failed to start Autopilot job (${res.status}).`);
          if (res.data?.job) applyJobPayload(res.data);
          return null;
        }
        applyJobPayload(res.data);
        return res.data.job || null;
      } catch (err: any) {
        setError(err?.message || 'Unable to start Autopilot job.');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [applyJobPayload]
  );

  const pauseJob = useCallback(async () => {
    if (!job) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiJson<any>(`/api/jobs/${encodeURIComponent(job.id)}/pause`, {
        method: 'POST',
      });
      if (!res.ok) {
        setError(res.data?.error || 'Could not pause job.');
        return;
      }
      if (res.data?.job) setJob(res.data.job);
    } catch (err: any) {
      setError(err?.message || 'Could not pause job.');
    } finally {
      setBusy(false);
    }
  }, [job]);

  const resumeJob = useCallback(
    async (updatedProject?: DigitalProductProject) => {
      if (!job) return;
      setBusy(true);
      setError('');
      try {
        const res = await apiJson<any>(`/api/jobs/${encodeURIComponent(job.id)}/resume`, {
          method: 'POST',
          body: JSON.stringify(
            updatedProject ? { project: sanitizeProjectForStorage(updatedProject) } : {}
          ),
        });
        if (!res.ok) {
          setError(res.data?.error || 'Could not resume job.');
          return;
        }
        applyJobPayload(res.data);
      } catch (err: any) {
        setError(err?.message || 'Could not resume job.');
      } finally {
        setBusy(false);
      }
    },
    [job, applyJobPayload]
  );

  const retryJob = useCallback(
    async (updatedProject?: DigitalProductProject) => {
      if (!job) return;
      setBusy(true);
      setError('');
      try {
        const res = await apiJson<any>(`/api/jobs/${encodeURIComponent(job.id)}/retry`, {
          method: 'POST',
          body: JSON.stringify(
            updatedProject ? { project: sanitizeProjectForStorage(updatedProject) } : {}
          ),
        });
        if (!res.ok) {
          setError(res.data?.error || 'Could not retry job.');
          return;
        }
        applyJobPayload(res.data);
      } catch (err: any) {
        setError(err?.message || 'Could not retry job.');
      } finally {
        setBusy(false);
      }
    },
    [job, applyJobPayload]
  );

  const cancelJob = useCallback(async () => {
    if (!job) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiJson<any>(`/api/jobs/${encodeURIComponent(job.id)}/cancel`, {
        method: 'POST',
      });
      if (!res.ok) {
        setError(res.data?.error || 'Could not cancel job.');
        return;
      }
      if (res.data?.job) setJob(res.data.job);
    } catch (err: any) {
      setError(err?.message || 'Could not cancel job.');
    } finally {
      setBusy(false);
    }
  }, [job]);

  return {
    job,
    steps,
    workerStatus,
    aiProviders,
    budgetEstimate,
    busy,
    error,
    isActive: isActiveJobStatus(job?.status),
    fetchCapabilities,
    loadJob,
    startAutopilotJob,
    pauseJob,
    resumeJob,
    retryJob,
    cancelJob,
  };
}
