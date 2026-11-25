import type { DataStore, WorkflowJobStatus } from '../../db/store.ts';
import type { ServerAiExecutorFn } from '../../ai/serverAiExecutor.ts';
import type { DigitalProductProject, ReferenceCard } from '../../../src/types/project.ts';
import { retrieveReference, searchReferences } from '../../referenceResearch.ts';
import { isRetrievedSource, normalizeEvidenceText } from '../../../src/utils/sourceEvidence.ts';
import { buildPlanSummary } from '../../../src/utils/autopilotPlanning.ts';

export interface StepUsageDelta {
  calls?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
}

export interface JobStepContext {
  userId: string;
  jobId: string;
  store: DataStore;
  executeAi: ServerAiExecutorFn;
  getProject: () => DigitalProductProject;
  saveCheckpoint: (
    nextProject: DigitalProductProject,
    options?: {
      status?: WorkflowJobStatus;
      currentStep?: string | null;
      checkpointRef?: string;
      usageDelta?: StepUsageDelta;
    }
  ) => Promise<void>;
  shouldAbort: () => Promise<'pause' | 'cancel' | null>;
}

export interface StepExecutionResult {
  checkpointRef: string;
  output: Record<string, unknown>;
  usage?: StepUsageDelta;
  provider?: string | null;
  model?: string | null;
}

/**
 * Searches public academic repositories (Europe PMC / Crossref) for the selected topic
 * and retrieves real full-text excerpts when available. Never fabricates cards if unreachable.
 */
export async function runResearchSourcesStep(
  ctx: JobStepContext,
  options?: { allowNetworkLookup?: boolean }
): Promise<StepExecutionResult> {
  const project = ctx.getProject();
  const existingCards = project.referenceLibrary.cards || [];
  const existingRetrieved = existingCards.filter(isRetrievedSource);

  // If project already has reviewed/retrieved sources, keep them intact
  if (existingRetrieved.length >= 2) {
    return {
      checkpointRef: `research_existing_${existingRetrieved.length}`,
      output: {
        status: 'preserved_existing',
        retrievedCount: existingRetrieved.length,
        totalCards: existingCards.length,
      },
    };
  }

  if (options?.allowNetworkLookup === false) {
    return {
      checkpointRef: 'research_skipped_offline',
      output: {
        status: 'offline_or_disabled',
        retrievedCount: existingRetrieved.length,
        note: 'Network source lookup skipped; no synthetic citations were fabricated.',
      },
    };
  }

  const query = normalizeEvidenceText(
    project.charter.productTitle ||
      project.intake.projectName ||
      project.name ||
      'adult learning productivity habit workbook'
  ).slice(0, 120);

  const newlyRetrieved: ReferenceCard[] = [];
  const sourceStatusNotes: string[] = [];

  try {
    const searchRes = await searchReferences(query);
    if (Array.isArray(searchRes.sources)) {
      for (const s of searchRes.sources) {
        sourceStatusNotes.push(`${s.provider}: ${s.state} (${s.message})`);
      }
    }

    const candidatesWithPmc = (searchRes.results || [])
      .filter((r: any) => !r.isRetracted && r.pmcid)
      .slice(0, 3);

    for (let i = 0; i < candidatesWithPmc.length; i++) {
      const abort = await ctx.shouldAbort();
      if (abort) break;

      const cand = candidatesWithPmc[i];
      try {
        const doc = await retrieveReference({ pmcid: cand.pmcid });
        const topParagraph = doc.paragraphs[0];
        if (!topParagraph) continue;
        const cardId = `REF-${String(existingCards.length + newlyRetrieved.length + 1).padStart(2, '0')}`;
        newlyRetrieved.push({
          id: cardId,
          title: doc.title,
          description: cand.abstract ? cand.abstract.slice(0, 260) : topParagraph.text.slice(0, 240),
          contentOutline: doc.paragraphs.slice(0, 3).map((p) => p.locator),
          practicalFramework: {
            name: `${doc.title.slice(0, 48)} Practice Principle`,
            editorialOrigin: 'Retrieved from Europe PMC full-text XML',
            actionSteps: [topParagraph.text.slice(0, 180)],
          },
          researchSummary: topParagraph.text.slice(0, 320),
          editorialNotes: {
            targetChapters: [],
            exerciseSuggestions: [],
            worksheetIntegration: 'Verify applicability before citing in buyer bundle.',
            verificationNotes: `Auto-retrieved excerpt from ${doc.provider} (${doc.documentId}); human review required before Gate C.`,
          },
          brandGuidelines: {
            toneApplication: 'Measured evidence reporting',
            visualDirection: 'Table or citation callout',
            audienceFraming: project.intake.targetAudience || 'Practitioner',
          },
          sourceTitle: doc.title,
          publisherOrOrg: doc.publisher,
          author: doc.authors.join(', '),
          sourceURL: doc.canonicalUrl,
          publicationDate: doc.publicationDate,
          doi: doc.doi,
          retrievedAt: doc.retrievedAt,
          verifiedAt: doc.retrievedAt,
          verificationQuote: topParagraph.text.slice(0, 500),
          verificationLocator: topParagraph.locator,
          status: 'VERIFIED_FULL_TEXT',
          qualityScore: 85,
          pillars: [],
          supportedClaims: [],
          rightsNotes: doc.license || 'Public full-text excerpt attribution check required.',
          retrieval: {
            kind: 'full_text',
            provider: doc.provider,
            documentId: doc.documentId,
            canonicalUrl: doc.canonicalUrl,
            title: doc.title,
            authors: doc.authors,
            publisher: doc.publisher,
            publicationDate: doc.publicationDate,
            doi: doc.doi,
            excerpt: topParagraph.text.slice(0, 800),
            locator: topParagraph.locator,
            contentHash: doc.contentHash,
            retrievedAt: doc.retrievedAt,
          },
          chapterRelevance: [],
        });
      } catch {
        // Skip single failed retrieval cleanly without breaking job
      }
    }
  } catch (err: any) {
    sourceStatusNotes.push(err?.message || 'Public reference search unavailable.');
  }

  const mergedCards = [...existingCards, ...newlyRetrieved];
  const retrievedCount = mergedCards.filter(isRetrievedSource).length;
  const nextProject: DigitalProductProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    referenceLibrary: {
      ...project.referenceLibrary,
      cards: mergedCards,
      verifiedCount: retrievedCount,
      status: retrievedCount > 0 ? 'PARTIAL' : project.referenceLibrary.status,
    },
  };

  // Refresh outline mapped reference IDs safely if outline exists and cards were found
  if (newlyRetrieved.length > 0 && nextProject.outline.length > 0) {
    const newIds = newlyRetrieved.map((c) => c.id);
    nextProject.outline = nextProject.outline.map((ch) => ({
      ...ch,
      mappedReferenceIds: ch.mappedReferenceIds.length > 0 ? ch.mappedReferenceIds : newIds.slice(0, 2),
    }));
  }

  await ctx.saveCheckpoint(nextProject, {
    checkpointRef: `research_retrieved_${retrievedCount}`,
  });

  // Ensure summary computation imports stay cleanly verified
  void buildPlanSummary(nextProject);

  return {
    checkpointRef: `research_retrieved_${retrievedCount}`,
    output: {
      newlyRetrievedCount: newlyRetrieved.length,
      totalRetrievedCount: retrievedCount,
      sourceStatusNotes,
    },
  };
}
