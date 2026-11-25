import type { JobStepContext, StepExecutionResult } from './researchSourcesStep.ts';
import {
  buildWorkbookSuitePrompt,
  parseWorkbookSuiteResponse,
} from '../../../src/utils/stageSynthesis.ts';

export async function runGenerateResourcesStep(ctx: JobStepContext): Promise<StepExecutionResult> {
  const project = ctx.getProject();
  const hasSubstantiveResources =
    project.resources.length >= 2 &&
    project.resources.every((r) => r.contentMarkdown.trim().length >= 150 && r.instructions.trim().length > 0);

  if (hasSubstantiveResources) {
    return {
      checkpointRef: `resources_preserved_${project.resources.length}`,
      output: {
        status: 'preserved_existing',
        resourceCount: project.resources.length,
      },
    };
  }

  const isZh = /chinese|中文/i.test(project.preferences.language || '');
  const lang = isZh ? 'zh' : 'en';
  const prompt = buildWorkbookSuitePrompt(project, lang, {
    mode: 'suite',
    focusNote: project.preferences.optionalFocus,
  });

  const aiRes = await ctx.executeAi({
    userId: ctx.userId,
    projectId: project.projectId,
    aiSettings: project.aiSettings,
    systemInstruction: prompt.systemPrompt,
    userPrompt: prompt.userPrompt,
    wantsJson: true,
  });

  const generatedResources = parseWorkbookSuiteResponse(aiRes.content);
  const nextProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    resources: generatedResources,
    workflow: {
      ...project.workflow,
      stageStatuses: {
        ...project.workflow.stageStatuses,
        workbook_studio: 'COMPLETED' as const,
      },
    },
  };

  await ctx.saveCheckpoint(nextProject, {
    checkpointRef: `resources_${generatedResources.length}`,
    usageDelta: {
      calls: 1,
      promptTokens: aiRes.promptTokens,
      completionTokens: aiRes.completionTokens,
      totalTokens: aiRes.totalTokens,
      estimatedCostUsd: aiRes.estimatedCostUsd,
    },
  });

  return {
    checkpointRef: `resources_${generatedResources.length}`,
    output: {
      resourceCount: generatedResources.length,
      titles: generatedResources.map((r) => r.title),
    },
    provider: aiRes.provider,
    model: aiRes.model,
    usage: {
      promptTokens: aiRes.promptTokens,
      completionTokens: aiRes.completionTokens,
      totalTokens: aiRes.totalTokens,
      estimatedCostUsd: aiRes.estimatedCostUsd,
    },
  };
}
