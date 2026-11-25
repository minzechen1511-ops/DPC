import type { JobStepContext, StepExecutionResult } from './researchSourcesStep.ts';
import type { ChapterOutlineItem, DigitalProductProject } from '../../../src/types/project.ts';
import { isRetrievedSource } from '../../../src/utils/sourceEvidence.ts';
import { extractChapterContinuity } from '../../../src/utils/stageSynthesis.ts';
import { countManuscriptWords } from '../../../src/utils/textMetrics.ts';
import { chapterDraftReady } from '../../../src/utils/stageJourney.ts';

function buildChapterPrompt(
  project: DigitalProductProject,
  chapter: ChapterOutlineItem,
  lang: 'en' | 'zh'
): { systemPrompt: string; userPrompt: string } {
  const retrievedCards = project.referenceLibrary.cards.filter(
    (c) => isRetrievedSource(c) && chapter.mappedReferenceIds.includes(c.id)
  );
  const citationsContext =
    retrievedCards.length > 0
      ? retrievedCards
          .map(
            (c) =>
              `[${c.id}] ${c.sourceTitle} — Verified excerpt (${c.verificationLocator || c.retrieval?.locator || 'retrieved'}): "${(c.verificationQuote || c.retrieval?.excerpt || '').slice(0, 320)}"`
          )
          .join('\n')
      : 'None retrieved. Write purely practical practitioner guidance & worked workflows; NEVER invent fake citations or [REF-*] tags.';

  const continuity = (project.productBible.continuityHandoffNotes || []).slice(-3).join(' | ') || 'First chapter.';
  const targetWords = Math.max(250, chapter.targetWordCount || 650);
  const outputLang = lang === 'zh' ? 'Traditional Chinese (繁體中文)' : 'English';

  const systemPrompt =
    'You are a rigorous digital product author writing a substantive, practical chapter in Markdown. Maintain continuity with prior chapters. Never fabricate studies, statistics, credentials, or [REF-*] citation tags not supplied in context.';

  const userPrompt = `Write Chapter ${chapter.order}: "${chapter.title}" in ${outputLang}.

PRODUCT BIBLE & CONTINUITY:
- Product Title: ${project.charter.productTitle || project.name}
- Target Audience: ${project.charter.targetAudience || project.intake.targetAudience}
- Signature Framework: ${project.charter.signatureFramework || 'Structured Practice Loop'}
- Tone & Voice: ${project.charter.brandVoiceSummary || 'Pragmatic, clear, structured'}
- Prior Chapter Continuity: ${continuity}

CHAPTER BRIEF:
- Objective: ${chapter.objective}
- Key Subtopics: ${chapter.subtopics.join('; ')}
- Practical Deliverable: ${chapter.practicalDeliverable}
- Target Word Count: ~${targetWords} words (write at least ${Math.ceil(targetWords * 0.65)} words of concrete substance)

VERIFIED SOURCES AVAILABLE (cite ONLY these exact IDs if referencing their claim):
${citationsContext}

REQUIREMENTS:
1. Open with a crisp practical scenario relevant to the audience.
2. Teach the core steps clearly using structured headings (##), concise bulleted checklists, and a Markdown comparison/execution table.
3. End with an actionable Exercise connecting directly to "${chapter.practicalDeliverable}".
4. Output clean Markdown prose only (no wrapping JSON or markdown code fence around the whole response).`;

  return { systemPrompt, userPrompt };
}

export async function runGenerateChaptersStep(
  ctx: JobStepContext,
  options?: { regenerateChapterIds?: string[] }
): Promise<StepExecutionResult> {
  let project = ctx.getProject();
  const isZh = /chinese|中文/i.test(project.preferences.language || '');
  const lang = isZh ? 'zh' : 'en';
  const regenerateSet = new Set(options?.regenerateChapterIds || []);

  let calls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let usedProvider: string | null = null;
  let usedModel: string | null = null;
  const generatedIds: string[] = [];
  const skippedLockedIds: string[] = [];

  for (let i = 0; i < project.outline.length; i++) {
    const abortSignal = await ctx.shouldAbort();
    if (abortSignal === 'pause' || abortSignal === 'cancel') {
      return {
        checkpointRef: `chapters_interrupted_at_${i}`,
        output: {
          interruptedBy: abortSignal,
          generatedIds,
          skippedLockedIds,
        },
        provider: usedProvider,
        model: usedModel,
        usage: { promptTokens, completionTokens, totalTokens, estimatedCostUsd },
      };
    }

    const ch = project.outline[i];
    const shouldRegen = regenerateSet.has(ch.id);

    // Chapter Lock & Existing Completed Draft Guard (Prompt §6 & §10.2)
    if (ch.isLocked || (!shouldRegen && chapterDraftReady(ch))) {
      skippedLockedIds.push(ch.id);
      continue;
    }

    const prompt = buildChapterPrompt(project, ch, lang);
    const aiRes = await ctx.executeAi({
      userId: ctx.userId,
      projectId: project.projectId,
      aiSettings: project.aiSettings,
      systemInstruction: prompt.systemPrompt,
      userPrompt: prompt.userPrompt,
      wantsJson: false,
      currentJobSpendUsd: estimatedCostUsd,
    });

    usedProvider = aiRes.provider;
    usedModel = aiRes.model;
    calls++;
    promptTokens += aiRes.promptTokens;
    completionTokens += aiRes.completionTokens;
    totalTokens += aiRes.totalTokens;
    estimatedCostUsd += aiRes.estimatedCostUsd;

    const cleanMd = aiRes.content.replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const wordCount = countManuscriptWords(cleanMd);
    const updatedChapter: ChapterOutlineItem = {
      ...ch,
      contentMarkdown: cleanMd,
      actualWordCount: wordCount,
      isCompleted: wordCount >= Math.max(100, Math.floor((ch.targetWordCount || 200) / 2)),
      lastGeneratedAt: new Date().toISOString(),
      usedModel: aiRes.model,
    };

    const nextBible = extractChapterContinuity(updatedChapter, cleanMd, project.productBible);
    const nextOutline = project.outline.map((item) => (item.id === ch.id ? updatedChapter : item));
    const totalWords = nextOutline.reduce((sum, item) => sum + (item.actualWordCount || 0), 0);

    project = {
      ...project,
      updatedAt: new Date().toISOString(),
      outline: nextOutline,
      productBible: nextBible,
      qualityReport: {
        ...project.qualityReport,
        actualWordCount: totalWords,
      },
      workflow: {
        ...project.workflow,
        stageStatuses: {
          ...project.workflow.stageStatuses,
          content_studio: nextOutline.every(chapterDraftReady) ? 'COMPLETED' : 'PARTIAL',
        },
      },
    };

    generatedIds.push(ch.id);

    // Immediately checkpoint after each completed chapter so crash/pause never loses finished work
    await ctx.saveCheckpoint(project, {
      checkpointRef: `chapter_${ch.id}_done`,
      usageDelta: {
        calls: 1,
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
        totalTokens: aiRes.totalTokens,
        estimatedCostUsd: aiRes.estimatedCostUsd,
      },
    });
  }

  return {
    checkpointRef: `chapters_complete_${generatedIds.length}`,
    output: {
      generatedIds,
      skippedLockedIds,
      totalWords: project.qualityReport.actualWordCount,
      calls,
    },
    provider: usedProvider,
    model: usedModel,
    usage: { promptTokens, completionTokens, totalTokens, estimatedCostUsd },
  };
}
