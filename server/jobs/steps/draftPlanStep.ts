import type { JobStepContext, StepExecutionResult } from './researchSourcesStep.ts';
import { synthesizeAutopilotPlanDraft } from '../../../src/utils/autopilotPlanning.ts';
import {
  buildCharterSynthesisPrompt,
  buildOutlineSynthesisPrompt,
  parseCharterSynthesisResponse,
  parseOutlineSynthesisResponse,
} from '../../../src/utils/stageSynthesis.ts';
import { isRetrievedSource } from '../../../src/utils/sourceEvidence.ts';
import { preserveChapterDraftsOnOutlineEdit } from '../../../src/utils/stageJourney.ts';

export async function runDraftPlanStep(
  ctx: JobStepContext,
  options?: { refineWithAi?: boolean }
): Promise<StepExecutionResult> {
  const initialProject = ctx.getProject();
  const isZh = /chinese|中文/i.test(initialProject.preferences.language || '');
  const lang = isZh ? 'zh' : 'en';

  // 1. Always produce coherent structured plan baseline synchronously first
  const drafted = synthesizeAutopilotPlanDraft(initialProject, { preserveUserVerifiedFields: true });
  let nextProject = drafted.project;

  let calls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let usedProvider: string | null = null;
  let usedModel: string | null = null;

  const shouldRefine = options?.refineWithAi !== false;
  if (shouldRefine) {
    // Refine Charter + Outline via AI only when outline has no substantive completed chapters locked/written yet
    const hasCompletedChapters = nextProject.outline.some((ch) => ch.isCompleted || ch.isLocked);
    if (!hasCompletedChapters) {
      try {
        const charterPrompt = buildCharterSynthesisPrompt(nextProject, lang, nextProject.preferences.optionalFocus);
        const charterRes = await ctx.executeAi({
          userId: ctx.userId,
          projectId: nextProject.projectId,
          aiSettings: nextProject.aiSettings,
          systemInstruction: charterPrompt.systemPrompt,
          userPrompt: charterPrompt.userPrompt,
          wantsJson: true,
        });
        usedProvider = charterRes.provider;
        usedModel = charterRes.model;
        calls++;
        promptTokens += charterRes.promptTokens;
        completionTokens += charterRes.completionTokens;
        totalTokens += charterRes.totalTokens;
        estimatedCostUsd += charterRes.estimatedCostUsd;

        const refinedCharter = parseCharterSynthesisResponse(charterRes.content, nextProject.charter);
        // Preserve existing Gate B approval status if already approved by user before run
        nextProject = {
          ...nextProject,
          name: refinedCharter.productTitle || nextProject.name,
          charter: {
            ...refinedCharter,
            isApproved: nextProject.charter.isApproved,
            approvedAt: nextProject.charter.approvedAt,
          },
        };

        const outlinePrompt = buildOutlineSynthesisPrompt(nextProject, lang, nextProject.preferences.optionalFocus);
        const outlineRes = await ctx.executeAi({
          userId: ctx.userId,
          projectId: nextProject.projectId,
          aiSettings: nextProject.aiSettings,
          systemInstruction: outlinePrompt.systemPrompt,
          userPrompt: outlinePrompt.userPrompt,
          wantsJson: true,
          currentJobSpendUsd: estimatedCostUsd,
        });
        usedProvider = outlineRes.provider;
        usedModel = outlineRes.model;
        calls++;
        promptTokens += outlineRes.promptTokens;
        completionTokens += outlineRes.completionTokens;
        totalTokens += outlineRes.totalTokens;
        estimatedCostUsd += outlineRes.estimatedCostUsd;

        const retrievedIds = nextProject.referenceLibrary.cards.filter(isRetrievedSource).map((c) => c.id);
        const parsedOutline = parseOutlineSynthesisResponse(outlineRes.content, retrievedIds);
        if (parsedOutline.length >= 5) {
          const mergedOutline = preserveChapterDraftsOnOutlineEdit(nextProject.outline, parsedOutline);
          nextProject = {
            ...nextProject,
            outline: mergedOutline.slice(0, 10),
          };
        }
      } catch (err: any) {
        // Re-throw fatal quota/auth errors so caller transitions cleanly to blocked_quota / failed;
        // fallback cleanly on parse issues so deterministic blueprint stays usable.
        if (err?.code === 'BLOCKED_QUOTA' || err?.code === 'OPENROUTER_NOT_CONNECTED' || err?.code === 'MISSING_SERVER_GEMINI_KEY') {
          throw err;
        }
      }
    }
  }

  await ctx.saveCheckpoint(nextProject, {
    checkpointRef: `plan_${nextProject.outline.length}_chapters`,
    usageDelta: { calls, promptTokens, completionTokens, totalTokens, estimatedCostUsd },
  });

  return {
    checkpointRef: `plan_${nextProject.outline.length}_chapters`,
    output: {
      chapterCount: nextProject.outline.length,
      productTitle: nextProject.charter.productTitle,
      aiRefined: calls > 0,
    },
    provider: usedProvider,
    model: usedModel,
    usage: { promptTokens, completionTokens, totalTokens, estimatedCostUsd },
  };
}
