import type { ReviewInboxItem } from '../types/autopilot.ts';
import type { DigitalProductProject } from '../types/project.ts';
import { gateIssues } from './gatePolicy.ts';
import { auditChapter, resourceEvidenceDocument } from './citationEvidence.ts';
import { isRetrievedSource, chapterResearchFingerprint } from './sourceEvidence.ts';
import { countManuscriptWords } from './textMetrics.ts';

export interface SafeFixResult {
  project: DigitalProductProject;
  appliedFixes: Array<{ id: string; description: string }>;
  skippedReasons: string[];
}

function isSensitiveProject(project: DigitalProductProject): boolean {
  const hay = `${project.name} ${project.charter.productTitle} ${project.intake.problemsSolved} ${project.marketResearch.topicCandidates[0]?.marketCategory || ''}`;
  return /health|medical|clinical|therapy|burnout|mental|diet|nutrition|finance|tax|invest|mortgage|legal|contract/i.test(
    hay
  );
}

export function buildReviewInbox(project: DigitalProductProject): ReviewInboxItem[] {
  const items: ReviewInboxItem[] = [];
  const blockers = gateIssues(project, 'gateC');

  // 1. Upstream Gate A / Gate B blockers
  if (!project.workflow.gates.gateA.isApproved || project.workflow.researchDraftMode) {
    items.push({
      id: 'inbox-gate-a',
      severity: 'BLOCKER',
      category: 'Market Evidence & Gate A',
      whatHappened: 'Topic is running as a Research Draft or Gate A lacks live/manually reviewed market evidence.',
      impact: 'Commercial Buyer Learning Bundle export is blocked until Gate A is backed by qualified evidence.',
      safeFixSuggestion: 'Inspect Discover -> View Evidence and link at least 1 qualified observation, then approve Gate A.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'buyer_bundle',
      targetStage: 'topic_selection',
    });
  }

  if (!project.workflow.gates.gateB.isApproved || !project.charter.isApproved) {
    items.push({
      id: 'inbox-gate-b',
      severity: 'BLOCKER',
      category: 'Plan Approval (Gate B)',
      whatHappened: 'Product Plan & Reference baseline has not received explicit Gate B approval.',
      impact: 'Buyer bundle export requires explicit Gate B and Gate C approval.',
      safeFixSuggestion: 'Confirm verified Reference Library sources and approve the Product Plan on Plan.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'buyer_bundle',
      targetStage: 'product_charter',
    });
  }

  // 2. Retrieved Reference Cards check
  const retrievedCount = project.referenceLibrary.cards.filter(isRetrievedSource).length;
  if (retrievedCount === 0) {
    items.push({
      id: 'inbox-no-retrieved-refs',
      severity: 'BLOCKER',
      category: 'Source Verification',
      whatHappened: 'No verified Reference Card with a retrieved excerpt and locator is stored yet.',
      impact: 'External factual citations and Buyer Bundle publication checks fail without retrieved sources.',
      safeFixSuggestion: 'Retrieve sources via Reference Library search (Europe PMC / Crossref / OpenAlex) and review excerpts.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'buyer_bundle',
      targetStage: 'reference_library',
    });
  }

  // 3. Group chapter audit & relevance & length findings (prevent duplicate clutter)
  const unmappedRelevanceChapters: string[] = [];
  const citationReviewChapters: string[] = [];
  const shortChapters: string[] = [];
  const placeholderChapters: string[] = [];
  const imageRightsChapters: string[] = [];

  for (const ch of project.outline) {
    const relevant = project.referenceLibrary.cards.some(
      (card) =>
        ch.mappedReferenceIds.includes(card.id) &&
        isRetrievedSource(card) &&
        card.chapterRelevance?.some(
          (link) =>
            link.chapterId === ch.id &&
            link.rationale.trim().length >= 20 &&
            Boolean(link.reviewedAt) &&
            link.chapterFingerprint === chapterResearchFingerprint(ch)
        )
    );
    if (!relevant) unmappedRelevanceChapters.push(ch.id);

    const audit = auditChapter(ch, project.referenceLibrary.cards);
    if (!audit.passages || audit.needsReview || audit.unresolvedIds.length > 0) {
      citationReviewChapters.push(ch.id);
    }

    const words = countManuscriptWords(ch.contentMarkdown || '');
    if (!ch.isCompleted || words < Math.max(100, Math.floor((ch.targetWordCount || 200) / 2))) {
      shortChapters.push(ch.id);
    }

    if (/\[SOURCE NEEDED\]|draft generation in progress|TODO|placeholder/i.test(ch.contentMarkdown || '')) {
      placeholderChapters.push(ch.id);
    }

    for (const img of ch.illustrations || []) {
      const badImg =
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img.dataUri) ||
        !img.alt ||
        !img.caption ||
        !img.credit ||
        !img.license ||
        !img.paragraphAnchor ||
        !(ch.contentMarkdown || '').includes(img.paragraphAnchor);
      if (badImg) {
        imageRightsChapters.push(ch.id);
        break;
      }
    }
  }

  if (unmappedRelevanceChapters.length > 0) {
    items.push({
      id: 'inbox-chapter-relevance',
      severity: 'BLOCKER',
      category: 'Chapter Source Relevance',
      whatHappened: `${unmappedRelevanceChapters.length} chapter(s) lack reviewed source relevance tied to the current chapter fingerprint.`,
      impact: 'Gate C requires every chapter to explain how mapped sources support its current objective.',
      safeFixSuggestion: 'Inspect mapped Reference Cards in Advanced Editor / Reference Library and confirm chapter relevance.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'manuscript',
      targetStage: 'reference_library',
      targetItemId: unmappedRelevanceChapters[0],
      count: unmappedRelevanceChapters.length,
    });
  }

  if (citationReviewChapters.length > 0) {
    items.push({
      id: 'inbox-citation-reviews',
      severity: 'BLOCKER',
      category: 'Passage Citation Review',
      whatHappened: `${citationReviewChapters.length} chapter(s) have unreviewed passages, unverified citations, or unresolved REF tags.`,
      impact: 'Unreviewed claims cannot be cleared for Buyer Export.',
      safeFixSuggestion: 'Open Content Studio or Citation Review to explicitly mark passages as supported or original editorial practice.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'manuscript',
      targetStage: 'content_studio',
      targetItemId: citationReviewChapters[0],
      count: citationReviewChapters.length,
    });
  }

  if (placeholderChapters.length > 0) {
    items.push({
      id: 'inbox-placeholders',
      severity: 'BLOCKER',
      category: 'Unresolved Draft Placeholders',
      whatHappened: `${placeholderChapters.length} chapter(s) still contain placeholder markers (TODO / [SOURCE NEEDED] / draft notice).`,
      impact: 'Buyer bundle cannot ship unfinished placeholder tokens.',
      safeFixSuggestion: 'Replace placeholder notes with real prose or verified sources; Safe Auto-Fix can strip empty boilerplate lines.',
      autoFixable: true,
      requiresHumanDecision: false,
      affectedOutput: 'manuscript',
      targetStage: 'content_studio',
      targetItemId: placeholderChapters[0],
      count: placeholderChapters.length,
    });
  }

  if (shortChapters.length > 0) {
    items.push({
      id: 'inbox-short-chapters',
      severity: 'MAJOR',
      category: 'Chapter Completeness',
      whatHappened: `${shortChapters.length} chapter(s) are below half their target word count or unfinished.`,
      impact: 'Readers receive thin chapters and Gate C blocks commercial export.',
      safeFixSuggestion: 'Run Build -> Regenerate Section or expand the affected chapter in the inline editor.',
      autoFixable: false,
      requiresHumanDecision: false,
      affectedOutput: 'manuscript',
      targetStage: 'content_studio',
      targetItemId: shortChapters[0],
      count: shortChapters.length,
    });
  }

  if (imageRightsChapters.length > 0) {
    items.push({
      id: 'inbox-image-rights',
      severity: 'BLOCKER',
      category: 'Image Rights & Placement',
      whatHappened: `${imageRightsChapters.length} chapter(s) have figures missing license, credit, alt text, or paragraph anchor.`,
      impact: 'Unverified visual assets block commercial bundle generation.',
      safeFixSuggestion: 'Verify figure metadata and anchor placement in Content Studio.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'manuscript',
      targetStage: 'content_studio',
      targetItemId: imageRightsChapters[0],
      count: imageRightsChapters.length,
    });
  }

  // 4. Companion Resources check
  const missingSubstantiveResource = !project.resources.some(
    (r) => r.contentMarkdown.trim().length > 150 && r.instructions.trim().length > 0
  );
  const resourceNeedsReview = project.resources.filter(
    (r) => auditChapter(resourceEvidenceDocument(r), project.referenceLibrary.cards).needsReview
  );
  if (missingSubstantiveResource) {
    items.push({
      id: 'inbox-resources-thin',
      severity: 'MAJOR',
      category: 'Companion Resources',
      whatHappened: 'No substantive companion worksheet or checklist (>150 chars with instructions) is present.',
      impact: 'Reduces practical toolkit utility and fails Gate C deliverable completeness.',
      safeFixSuggestion: 'Run Build step or add instructions & templates in Workbook Studio.',
      autoFixable: false,
      requiresHumanDecision: false,
      affectedOutput: 'resources',
      targetStage: 'workbook_studio',
    });
  }
  if (resourceNeedsReview.length > 0) {
    items.push({
      id: 'inbox-resources-review',
      severity: 'BLOCKER',
      category: 'Companion Resource Review',
      whatHappened: `${resourceNeedsReview.length} companion asset(s) have unreviewed cited or editorial passages.`,
      impact: 'Gate C requires companion worksheets to be reviewed just like chapters.',
      safeFixSuggestion: 'Review resource citation classifications in Workbook Studio.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'resources',
      targetStage: 'workbook_studio',
      count: resourceNeedsReview.length,
    });
  }

  // 5. Safety Disclaimers & Pricing Hypothesis Disclosures
  const hasEducationalDisclaimer = (project.charter.explicitDisclaimers || []).some((d) => d.trim().length >= 20);
  if (!hasEducationalDisclaimer) {
    items.push({
      id: 'inbox-missing-disclaimer',
      severity: isSensitiveProject(project) ? 'MAJOR' : 'MINOR',
      category: 'Safety & Educational Disclaimer',
      whatHappened: 'Product charter lacks an explicit educational / non-guarantee disclaimer.',
      impact: 'Risk of implied professional advice or commercial outcome promises.',
      safeFixSuggestion: 'Accept Safe Auto-Fix to append a standard educational non-guarantee disclaimer.',
      autoFixable: true,
      requiresHumanDecision: false,
      affectedOutput: 'strategy',
      targetStage: 'product_charter',
    });
  }

  if (project.pricingReport.regularPrice > 0 && !project.pricingReport.marketComparisonSummary?.trim()) {
    items.push({
      id: 'inbox-pricing-basis',
      severity: 'MINOR',
      category: 'Pricing Hypothesis Note',
      whatHappened: 'Pricing proposal lacks an explicit benchmark/assumption disclosure note.',
      impact: 'Test price ranges may look like proven demand projections.',
      safeFixSuggestion: 'Accept Safe Auto-Fix to add a transparent hypothesis note.',
      autoFixable: true,
      requiresHumanDecision: false,
      affectedOutput: 'pricing',
      targetStage: 'pricing_launch',
    });
  }

  // 6. Check word count metadata sync
  const actualWordsComputed = project.outline.reduce(
    (sum, ch) => sum + countManuscriptWords(ch.contentMarkdown || ''),
    0
  );
  const storedWordDrift =
    project.qualityReport.actualWordCount !== actualWordsComputed ||
    project.outline.some((ch) => (ch.actualWordCount || 0) !== countManuscriptWords(ch.contentMarkdown || ''));
  if (storedWordDrift && project.outline.length > 0) {
    items.push({
      id: 'inbox-wordcount-sync',
      severity: 'MINOR',
      category: 'Word Count Telemetry Sync',
      whatHappened: 'Stored chapter/report word counts differ from actual manuscript text.',
      impact: 'Displays outdated progress numbers on dashboards.',
      safeFixSuggestion: 'Accept Safe Auto-Fix to recalculate exact word counts cleanly.',
      autoFixable: true,
      requiresHumanDecision: false,
      affectedOutput: 'manuscript',
      targetStage: 'quality_assurance',
    });
  }

  // 7. Gate C explicit sign-off check (only show if no other blockers or as final gate check)
  if (blockers.length === 0 && !project.workflow.gates.gateC.isApproved) {
    items.push({
      id: 'inbox-gate-c-signoff',
      severity: 'BLOCKER',
      category: 'Final Human Approval (Gate C)',
      whatHappened: 'All automated quality and citation checks pass, awaiting your explicit Gate C sign-off.',
      impact: 'Buyer Learning Bundle remains locked until a human approves Gate C.',
      safeFixSuggestion: 'Click "Approve for Buyer Export (Gate C)" after inspecting the Reader Preview.',
      autoFixable: false,
      requiresHumanDecision: true,
      affectedOutput: 'buyer_bundle',
      targetStage: 'quality_assurance',
    });
  }

  const weight = { BLOCKER: 3, MAJOR: 2, MINOR: 1 };
  return items.sort((a, b) => weight[b.severity] - weight[a.severity]);
}

/**
 * Deterministic, safe auto-fix engine.
 * NEVER fabricates citations, NEVER adds fake reference cards, NEVER sets citation reviews to supported,
 * and NEVER approves Gate A, B, or C automatically.
 */
export function applySafeFixes(project: DigitalProductProject): SafeFixResult {
  let next = structuredClone(project);
  const appliedFixes: Array<{ id: string; description: string }> = [];
  const skippedReasons: string[] = [];

  // 1. Add standard non-guarantee educational disclaimer if missing
  if (!(next.charter.explicitDisclaimers || []).some((d) => d.trim().length >= 20)) {
    const standard = isSensitiveProject(next)
      ? 'Educational resource only: this toolkit does not provide individualized medical, legal, tax, or financial advice and makes no outcome guarantees.'
      : 'Educational implementation guide only: outcomes depend on reader context and real-world testing.';
    next.charter.explicitDisclaimers = [...(next.charter.explicitDisclaimers || []).filter((d) => d.trim()), standard];
    appliedFixes.push({
      id: 'fix-disclaimer',
      description: 'Added standard educational non-guarantee disclaimer to Product Charter.',
    });
  }

  // 2. Add pricing hypothesis disclosure if regular price exists without basis note
  if (next.pricingReport.regularPrice > 0 && !next.pricingReport.marketComparisonSummary?.trim()) {
    next.pricingReport.marketComparisonSummary =
      'Pricing figures represent an initial test hypothesis; validate willingness-to-pay directly with target buyers.';
    appliedFixes.push({
      id: 'fix-pricing-note',
      description: 'Added transparent pricing-hypothesis note without altering price numbers.',
    });
  }

  // 3. Strip pure trailing placeholder lines cleanly & recalculate true word counts (without rewriting substance)
  let trimmedPlaceholders = 0;
  let syncedCounts = 0;
  next.outline = next.outline.map((ch) => {
    let md = ch.contentMarkdown || '';
    const cleaned = md
      .replace(/^\s*(?:TODO:|draft generation in progress\.?|placeholder)\s*$/gim, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (cleaned !== md.trim() && cleaned.length >= 40) {
      md = cleaned;
      trimmedPlaceholders++;
    }
    const trueWords = countManuscriptWords(md);
    if (trueWords !== (ch.actualWordCount || 0) || md !== (ch.contentMarkdown || '')) {
      if (trueWords !== (ch.actualWordCount || 0)) syncedCounts++;
      return { ...ch, contentMarkdown: md, actualWordCount: trueWords };
    }
    return ch;
  });

  if (trimmedPlaceholders > 0) {
    appliedFixes.push({
      id: 'fix-placeholders',
      description: `Removed standalone boilerplate placeholder lines in ${trimmedPlaceholders} chapter(s) while leaving [SOURCE NEEDED] warnings untouched for manual sourcing.`,
    });
  }

  const totalActualWords = next.outline.reduce((sum, ch) => sum + (ch.actualWordCount || 0), 0);
  if (syncedCounts > 0 || next.qualityReport.actualWordCount !== totalActualWords) {
    next.qualityReport.actualWordCount = totalActualWords;
    appliedFixes.push({
      id: 'fix-wordcounts',
      description: `Synchronized manuscript word counts across chapters (${totalActualWords} words).`,
    });
  }

  // Explain explicitly why evidence/gate items were NOT auto-fixed
  if (!next.workflow.gates.gateA.isApproved || !next.workflow.gates.gateB.isApproved || !next.workflow.gates.gateC.isApproved) {
    skippedReasons.push('Human gate approvals (Gate A/B/C) are never auto-approved.');
  }
  if (next.referenceLibrary.cards.filter(isRetrievedSource).length === 0) {
    skippedReasons.push('Missing reference sources & citations are never fabricated; add retrieved sources in Reference Library.');
  }

  if (appliedFixes.length > 0) {
    next.updatedAt = new Date().toISOString();
  }

  return { project: next, appliedFixes, skippedReasons };
}
