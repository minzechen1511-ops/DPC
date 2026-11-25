import type { JobStepContext, StepExecutionResult } from './researchSourcesStep.ts';
import {
  buildBrandDirectionPrompt,
  parseBrandDirectionResponse,
} from '../../../src/utils/stageSynthesis.ts';

export async function runDesignBrandStep(ctx: JobStepContext): Promise<StepExecutionResult> {
  const project = ctx.getProject();
  const isZh = /chinese|中文/i.test(project.preferences.language || '');
  const lang = isZh ? 'zh' : 'en';

  const prompt = buildBrandDirectionPrompt(project, lang, project.preferences.optionalFocus);
  const aiRes = await ctx.executeAi({
    userId: ctx.userId,
    projectId: project.projectId,
    aiSettings: project.aiSettings,
    systemInstruction: prompt.systemPrompt,
    userPrompt: prompt.userPrompt,
    wantsJson: true,
  });

  const nextBrand = parseBrandDirectionResponse(aiRes.content, project.brand);
  const nextProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    brand: nextBrand,
    workflow: {
      ...project.workflow,
      stageStatuses: {
        ...project.workflow.stageStatuses,
        brand_design: 'COMPLETED' as const,
      },
    },
  };

  await ctx.saveCheckpoint(nextProject, {
    checkpointRef: `brand_${nextBrand.primaryHex}`,
    usageDelta: {
      calls: 1,
      promptTokens: aiRes.promptTokens,
      completionTokens: aiRes.completionTokens,
      totalTokens: aiRes.totalTokens,
      estimatedCostUsd: aiRes.estimatedCostUsd,
    },
  });

  return {
    checkpointRef: `brand_${nextBrand.primaryHex}`,
    output: {
      profileName: nextBrand.profileName,
      primaryHex: nextBrand.primaryHex,
      fontDisplay: nextBrand.fontDisplay,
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
