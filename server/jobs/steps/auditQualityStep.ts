import type { JobStepContext, StepExecutionResult } from './researchSourcesStep.ts';
import type { DigitalProductProject, QualityIssue } from '../../../src/types/project.ts';
import { gateIssues } from '../../../src/utils/gatePolicy.ts';
import { buildReviewInbox } from '../../../src/utils/reviewInbox.ts';
import { isRetrievedSource } from '../../../src/utils/sourceEvidence.ts';
import { countManuscriptWords } from '../../../src/utils/textMetrics.ts';

export async function runAuditQualityStep(ctx: JobStepContext): Promise<StepExecutionResult> {
  const project = ctx.getProject();
  const inbox = buildReviewInbox(project);
  const blockers = gateIssues(project, 'gateC');

  const actualWordCount = project.outline.reduce(
    (sum, ch) => sum + countManuscriptWords(ch.contentMarkdown || ''),
    0
  );
  const verifiedReferenceCount = project.referenceLibrary.cards.filter(isRetrievedSource).length;
  const disclaimersVerified = (project.charter.explicitDisclaimers || []).some((d) => d.trim().length >= 20);

  const issues: QualityIssue[] = inbox.map((item) => ({
    id: item.id,
    severity: item.severity === 'BLOCKER' ? 'CRITICAL' : item.severity,
    category: 'EVIDENCE_GROUNDING',
    location: item.targetStage,
    description: item.whatHappened,
    suggestedFix: item.safeFixSuggestion,
    isResolved: false,
    autoFixAvailable: item.autoFixable,
  }));

  const blockerCount = inbox.filter((i) => i.severity === 'BLOCKER').length;
  const majorCount = inbox.filter((i) => i.severity === 'MAJOR').length;
  const minorCount = inbox.filter((i) => i.severity === 'MINOR').length;
  const overallScore = Math.max(15, Math.min(100, 100 - blockerCount * 18 - majorCount * 8 - minorCount * 3));

  const nextProject: DigitalProductProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    qualityReport: {
      overallStatus: blockers.length === 0 ? 'NEEDS_USER_REVIEW' : 'NEEDS_VERIFICATION',
      overallScore,
      issues,
      checksPassed: [
        `${project.outline.length} outline chapters evaluated`,
        `${actualWordCount} manuscript words counted`,
        `${project.resources.length} companion resource(s) audited`,
      ],
      disclaimersVerified,
      actualWordCount,
      verifiedReferenceCount,
      reviewedAt: new Date().toISOString(),
    },
    workflow: {
      ...project.workflow,
      stageStatuses: {
        ...project.workflow.stageStatuses,
        quality_assurance: blockers.length === 0 ? 'READY' : 'NEEDS_REVIEW',
        export_center: 'BLOCKED',
      },
      // NEVER auto-approve Gate C
      gates: {
        ...project.workflow.gates,
        gateC: { ...project.workflow.gates.gateC, isApproved: false, approvedAt: undefined },
      },
    },
  };

  await ctx.saveCheckpoint(nextProject, {
    checkpointRef: `audit_score_${overallScore}`,
  });

  return {
    checkpointRef: `audit_score_${overallScore}`,
    output: {
      overallScore,
      blockerCount,
      majorCount,
      minorCount,
      actualWordCount,
      verifiedReferenceCount,
      gateCBlockersCount: blockers.length,
    },
  };
}
