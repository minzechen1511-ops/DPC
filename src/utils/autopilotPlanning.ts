import type {
  FieldProvenanceStatus,
  ProductPlanSummary,
} from '../types/autopilot.ts';
import type {
  ChapterOutlineItem,
  DigitalProductProject,
  TransformationMap,
  UVZAnalysis,
} from '../types/project.ts';

function isSensitiveDomain(text: string): boolean {
  return /health|medical|clinical|therapy|burnout|mental|diet|nutrition|finance|tax|invest|mortgage|legal|contract/i.test(
    text
  );
}

export function buildPlanSummary(project: DigitalProductProject): ProductPlanSummary {
  const provenance: Record<string, FieldProvenanceStatus> = {
    ...(project.workflow.fieldProvenance as Record<string, FieldProvenanceStatus> | undefined),
  };

  const selectedUvz =
    project.uvz.positioningOptions.find((o) => o.id === project.uvz.selectedOptionId) ||
    project.uvz.positioningOptions[0];

  const chapters = project.outline || [];
  const totalTargetWords = chapters.reduce((sum, ch) => sum + (ch.targetWordCount || 0), 0);

  const sourceRisks: string[] = [];
  if (project.workflow.researchDraftMode || !project.workflow.gates.gateA.isApproved) {
    sourceRisks.push('Research Draft mode: marketplace demand is a hypothesis until live observations are linked.');
  }
  if (!project.referenceLibrary.cards.some((c) => Boolean(c.retrieval?.excerpt))) {
    sourceRisks.push('Reference Library has no verified full-text/public-page excerpts yet; citations cannot be claimed until sourced.');
  }
  if (!project.intake.relevantExperience?.trim() && !project.intake.expertise?.trim()) {
    sourceRisks.push('Creator background/credentials left blank (never fabricated); keep practitioner claims general unless you supply verified bio details.');
  }

  return {
    topicTitle: project.charter.productTitle || project.intake.projectName || project.name,
    audience: project.intake.targetAudience || project.charter.targetAudience || 'Target learner awaiting confirmation',
    problem: project.intake.problemsSolved || project.charter.primaryProblemSolved || 'Core learner bottleneck',
    transformation: project.intake.desiredTransformation || project.charter.centralPromise || 'Practical implementation outcome',
    selectedUvzHeadline: selectedUvz?.angle || selectedUvz?.name || project.uvz.commercialFeasibility || 'Practical step-by-step toolkit positioning',
    signatureFramework:
      project.transformationMap.bridgeProcess.signatureFrameworkName ||
      project.charter.signatureFramework ||
      '3-Step Implementation Loop',
    chapterCount: chapters.length,
    totalTargetWords,
    chapterPreviews: chapters.map((ch) => ({
      order: ch.order,
      title: ch.title,
      targetWordCount: ch.targetWordCount,
      deliverable: ch.practicalDeliverable,
    })),
    companionAssets:
      project.resources.length > 0
        ? project.resources.map((r) => r.title)
        : ['Implementation Checklist', 'Progress & Decision Worksheet'],
    pricingHypothesis: {
      intro: project.pricingReport.introductoryPrice || 15,
      regular: project.pricingReport.regularPrice || 29,
      bundle: project.pricingReport.bundlePrice || 49,
      currency: project.pricingReport.currency || 'USD',
      note:
        project.pricingReport.rationale ||
        'Starter test range only; real willingness-to-pay requires storefront price testing.',
    },
    sourceRisks,
    provenance,
    isResearchDraft: Boolean(project.workflow.researchDraftMode || !project.workflow.gates.gateA.isApproved),
    generatedAt: project.updatedAt || new Date().toISOString(),
  };
}

/**
 * Automatically synthesizes upstream strategy (13-field Brief + UVZ + Transformation Map + Charter +
 * 6-chapter Outline + Pricing Hypothesis) directly from selected Topic/Market context WITHOUT
 * forcing manual form typing and WITHOUT fabricating unknown creator credentials.
 */
export function synthesizeAutopilotPlanDraft(
  project: DigitalProductProject,
  options?: { preserveUserVerifiedFields?: boolean }
): { project: DigitalProductProject; summary: ProductPlanSummary } {
  const preserveUser = options?.preserveUserVerifiedFields !== false;
  const selectedTopic =
    project.marketResearch.topicCandidates.find((c) => c.id === project.marketResearch.selectedTopicId) ||
    project.marketResearch.topicCandidates[0];

  const topicTitle =
    selectedTopic?.title ||
    project.intake.projectName ||
    project.marketResearch.ideaHypothesis ||
    project.name ||
    'Practical Digital Implementation Kit';
  const audience =
    (preserveUser && project.intake.targetAudience?.trim()) ||
    selectedTopic?.targetAudience ||
    'Self-directed practitioners seeking a repeatable workflow';
  const problem =
    (preserveUser && project.intake.problemsSolved?.trim()) ||
    selectedTopic?.coreProblem ||
    'Fragmented advice without structured checklists or clear execution milestones';
  const outcome =
    (preserveUser && project.intake.desiredTransformation?.trim()) ||
    selectedTopic?.bigPromise ||
    'Apply a clear, auditable workflow using practical worksheets and documented checks';
  const isZh = /chinese|中文/i.test(project.preferences.language || '');
  const sensitive = isSensitiveDomain(`${topicTitle} ${problem} ${selectedTopic?.marketCategory || ''}`);

  const existingProvenance: Record<string, FieldProvenanceStatus> = {
    ...((project.workflow.fieldProvenance as Record<string, FieldProvenanceStatus>) || {}),
  };

  const track = (key: string, hasUserValue: boolean, defaultStatus: FieldProvenanceStatus) => {
    if (hasUserValue && existingProvenance[key] === 'user_verified') return;
    existingProvenance[key] = defaultStatus;
  };

  const sourceDerived = !project.workflow.researchDraftMode && Boolean(selectedTopic?.sourceObservationIds?.length);
  track('intake.targetAudience', Boolean(project.intake.targetAudience?.trim()), sourceDerived ? 'derived_from_market' : 'AI_recommended');
  track('intake.problemsSolved', Boolean(project.intake.problemsSolved?.trim()), sourceDerived ? 'derived_from_market' : 'AI_recommended');
  track('intake.desiredTransformation', Boolean(project.intake.desiredTransformation?.trim()), 'AI_recommended');
  if (!project.intake.relevantExperience?.trim() && !project.intake.expertise?.trim()) {
    existingProvenance['intake.relevantExperience'] = 'unknown_requires_confirmation';
  } else if (!existingProvenance['intake.relevantExperience']) {
    existingProvenance['intake.relevantExperience'] = 'user_verified';
  }

  const introPrice = selectedTopic?.priceTestRange?.test || project.pricingReport.introductoryPrice || 15;
  const regularPrice = selectedTopic?.priceTestRange?.regular || project.pricingReport.regularPrice || 29;
  const bundlePrice = selectedTopic?.priceTestRange?.premium || project.pricingReport.bundlePrice || 49;

  const voiceStyle =
    project.intake.brandStyleAndVoice?.writingVoice?.trim() ||
    (isZh ? '務實、清晰、重視證據與可執行性' : 'Clear, pragmatic, evidence-respecting');

  const boundaryNote =
    project.intake.constraintsAndExclusions?.productBoundaries?.trim() ||
    (sensitive
      ? 'Educational self-help and workflow tooling only; not individualized medical, financial, or legal advice.'
      : 'Educational practitioner guide only; omit unverified guarantees or fabricated testimonials.');

  const nextIntake: DigitalProductProject['intake'] = {
    ...project.intake,
    projectName: topicTitle,
    creatorName: project.intake.creatorName || '',
    experienceLevel: project.intake.experienceLevel || '',
    relevantExperience: project.intake.relevantExperience || '',
    expertise: project.intake.expertise || '',
    interests: project.intake.interests || '',
    targetAudience: audience,
    problemsSolved: problem,
    productIdea:
      project.intake.productIdea?.trim() ||
      (isZh
        ? `一套結合實務拆解指南與可直接套用表格的數位工具套件，聚焦解決「${problem}」。`
        : `A concise ${project.preferences.productFormat.replaceAll('_', ' ')} pairing step-by-step frameworks with reusable templates to solve: ${problem}`),
    desiredTransformation: outcome,
    brandStyleAndVoice: {
      ...project.intake.brandStyleAndVoice,
      writingVoice: voiceStyle,
    },
    constraintsAndExclusions: {
      ...project.intake.constraintsAndExclusions,
      productBoundaries: boundaryNote,
    },
    recommendedPrice: {
      ...project.intake.recommendedPrice,
      introductoryTest: introPrice,
      regular: regularPrice,
      premiumBundle: bundlePrice,
      currency: project.intake.recommendedPrice?.currency || 'USD',
      rationale:
        project.intake.recommendedPrice?.rationale ||
        `Initial test range hypothesis (${introPrice}-${bundlePrice}) requiring direct buyer validation.`,
    },
  };

  const uvzOptions: UVZAnalysis['positioningOptions'] =
    project.uvz.positioningOptions.length >= 2
      ? project.uvz.positioningOptions
      : [
          {
            id: 'uvz-action-kit',
            name: isZh ? '實作工具套件定位' : 'Action-Kit Positioning',
            angle: isZh ? `不只是理論：內附即用檢核表與追蹤系統的「${topicTitle}」` : `Beyond Advice: Interactive Worksheets + Playbook for ${topicTitle}`,
            targetPersona: audience,
            promise: outcome,
            pros: 'High perceived utility from ready-to-use tables and decision rubrics.',
            risks: 'Requires clear instructions so buyers adopt templates quickly.',
            isRecommended: true,
          },
          {
            id: 'uvz-sprint',
            name: isZh ? '14 天快速衝刺定位' : '14-Day Guided Sprint Edition',
            angle: isZh ? `14 天快速上手：低摩擦啟動「${topicTitle}」` : `14-Day Guided Sprint Edition: ${topicTitle}`,
            targetPersona: audience,
            promise: 'Compressed sprint sequence focusing only on high-leverage weekly actions.',
            pros: 'Fast initial buyer momentum and clear milestone cadence.',
            risks: 'May feel brief for readers seeking deep theoretical background.',
            isRecommended: false,
          },
          {
            id: 'uvz-audit',
            name: isZh ? '自我診斷糾錯定位' : 'Diagnostic & Self-Audit System',
            angle: isZh ? `自我盤點與決策糾錯版「${topicTitle}」` : `Diagnostic & Self-Audit System: ${topicTitle}`,
            targetPersona: audience,
            promise: 'Built-in diagnostic scorecards and failure-mode playbooks.',
            pros: 'Addresses failure recovery directly rather than ideal-case theory.',
            risks: 'Needs clear worked examples to avoid abstract scoring.',
            isRecommended: false,
          },
        ];

  const selectedUvzId = project.uvz.selectedOptionId || uvzOptions[0].id;
  const chosenUvz = uvzOptions.find((u) => u.id === selectedUvzId) || uvzOptions[0];

  const frameworkName =
    project.transformationMap.bridgeProcess.signatureFrameworkName?.trim() ||
    (isZh ? '三階段拆解與落地循環 (Baseline → System → Review)' : 'Audit → Structure → Execute Method');

  const titleOptions: TransformationMap['titleOptions'] =
    project.transformationMap.titleOptions.length > 0
      ? project.transformationMap.titleOptions
      : [
          {
            id: 'title-1',
            title: topicTitle,
            subtitle: chosenUvz.angle,
            rationale: 'Direct problem-and-format alignment for clear buyer comprehension.',
            isRecommended: true,
          },
          {
            id: 'title-2',
            title: `${topicTitle}: Practical Field Kit`,
            subtitle: 'Step-by-Step Playbook & Reusable Worksheets',
            rationale: 'Emphasizes companion tools and practical workbook execution.',
            isRecommended: false,
          },
          {
            id: 'title-3',
            title: `${topicTitle} Implementation System`,
            subtitle: `${frameworkName} Edition`,
            rationale: 'Centers the signature framework for brand recall.',
            isRecommended: false,
          },
        ];

  const selectedTitleId = project.transformationMap.selectedTitleId || titleOptions[0].id;
  const selectedTitleObj = titleOptions.find((t) => t.id === selectedTitleId) || titleOptions[0];

  const nextTransformation: TransformationMap = {
    beforeState: {
      currentPains:
        project.transformationMap.beforeState.currentPains.length > 0
          ? project.transformationMap.beforeState.currentPains
          : [problem, 'Scattered notes and inconsistent execution'],
      anxietiesAndFrustrations:
        project.transformationMap.beforeState.anxietiesAndFrustrations.length > 0
          ? project.transformationMap.beforeState.anxietiesAndFrustrations
          : ['Decision fatigue from conflicting advice'],
      flawedAlternatives:
        project.transformationMap.beforeState.flawedAlternatives.length > 0
          ? project.transformationMap.beforeState.flawedAlternatives
          : ['Passive reading without checklists or progress tracking'],
      dailyDrainCost:
        project.transformationMap.beforeState.dailyDrainCost || 'Repeated rework and stalled weekly milestones',
    },
    bridgeProcess: {
      coreMethodology:
        project.transformationMap.bridgeProcess.coreMethodology ||
        'Stepwise baseline audit, structured execution blocks, and weekly evidence review.',
      signatureFrameworkName: frameworkName,
      keyMilestones:
        project.transformationMap.bridgeProcess.keyMilestones.length > 0
          ? project.transformationMap.bridgeProcess.keyMilestones
          : ['1. Baseline Audit', '2. Core Workflow Setup', '3. Weekly Review & Iteration'],
      practicalTools:
        project.transformationMap.bridgeProcess.practicalTools.length > 0
          ? project.transformationMap.bridgeProcess.practicalTools
          : ['Baseline Scorecard', 'Weekly Reset Checklist', 'Progress Tracker CSV'],
      obstacleBypasses:
        project.transformationMap.bridgeProcess.obstacleBypasses.length > 0
          ? project.transformationMap.bridgeProcess.obstacleBypasses
          : ['15-minute minimum viable reset when a week goes off track'],
    },
    afterState: {
      tangibleOutcomes:
        project.transformationMap.afterState.tangibleOutcomes.length > 0
          ? project.transformationMap.afterState.tangibleOutcomes
          : [outcome],
      acquiredCapabilities:
        project.transformationMap.afterState.acquiredCapabilities.length > 0
          ? project.transformationMap.afterState.acquiredCapabilities
          : ['Structured self-audit and consistent weekly execution'],
      completedDeliverables:
        project.transformationMap.afterState.completedDeliverables.length > 0
          ? project.transformationMap.afterState.completedDeliverables
          : ['Personal Workflow Playbook', 'Completed 30-Day Review Log'],
      measurableMetrics:
        project.transformationMap.afterState.measurableMetrics.length > 0
          ? project.transformationMap.afterState.measurableMetrics
          : ['Weekly milestone completion tracked in companion worksheet'],
    },
    titleOptions,
    selectedTitleId,
    bigPromise: project.transformationMap.bigPromise || outcome,
    uniqueSellingProposition: project.transformationMap.uniqueSellingProposition || chosenUvz.angle,
  };

  const explicitDisclaimers =
    project.charter.explicitDisclaimers.length > 0
      ? project.charter.explicitDisclaimers
      : sensitive
      ? [
          'Educational resource only: does not constitute individualized medical, legal, tax, or financial advice.',
          'Examples illustrate workflow mechanics only and do not guarantee specific commercial or health outcomes.',
        ]
      : ['Educational implementation guide only; results vary with user execution and context.'];

  const nextCharter = {
    ...project.charter,
    productTitle: selectedTitleObj.title || topicTitle,
    subtitle: selectedTitleObj.subtitle || chosenUvz.angle,
    targetAudience: nextIntake.targetAudience,
    primaryProblemSolved: nextIntake.problemsSolved,
    centralPromise: nextIntake.desiredTransformation,
    signatureFramework: frameworkName,
    deliveryFormat: project.preferences.productFormat,
    learningObjectives:
      project.charter.learningObjectives.length > 0
        ? project.charter.learningObjectives
        : [
            `Diagnose baseline bottlenecks related to ${topicTitle}`,
            `Build a working system using the ${frameworkName}`,
            'Measure progress and refine execution using companion worksheets',
          ],
    brandVoiceSummary: voiceStyle,
    explicitDisclaimers,
  };

  const retrievedCardIds = project.referenceLibrary.cards
    .filter((c) => Boolean(c.retrieval?.excerpt))
    .map((c) => c.id);

  // Build 6 coherent chapters (within 5-10 range) ONLY if outline currently has fewer than 5 chapters
  const nextOutline: ChapterOutlineItem[] =
    project.outline.length >= 5
      ? project.outline
      : [
          {
            id: 'ch_1',
            order: 1,
            title: isZh ? '現況診斷與核心瓶頸盤點' : 'Baseline Audit & Core Bottlenecks',
            objective: 'Establish a concrete starting baseline and uncover hidden friction points.',
            subtopics: ['Why conventional approaches stall', '5-minute baseline diagnostic', 'Defining realistic scope'],
            targetWordCount: 650,
            actualWordCount: 0,
            practicalDeliverable: 'Baseline Diagnostic Scorecard',
            mappedReferenceIds: retrievedCardIds.slice(0, 2),
            exampleScenarios: ['Independent operator auditing weekly bottlenecks'],
            completionMilestone: 'Completed baseline scorecard logged',
            contentMarkdown: '',
            citationReviews: [],
            isCompleted: false,
            isLocked: false,
          },
          {
            id: 'ch_2',
            order: 2,
            title: isZh ? `${frameworkName} 核心架構` : `Designing the ${frameworkName}`,
            objective: 'Set up the repeatable operating system around realistic weekly constraints.',
            subtopics: ['Core decision rules', 'Minimum viable workflow', 'Eliminating duplicate tracking'],
            targetWordCount: 750,
            actualWordCount: 0,
            practicalDeliverable: 'System Setup Blueprint',
            mappedReferenceIds: retrievedCardIds.slice(0, 2),
            exampleScenarios: ['Converting scattered checklists into one single-source workflow'],
            completionMilestone: 'Drafted primary system rules',
            contentMarkdown: '',
            citationReviews: [],
            isCompleted: false,
            isLocked: false,
          },
          {
            id: 'ch_3',
            order: 3,
            title: isZh ? '高槓桿執行模組與每日實作' : 'Daily Execution & High-Leverage Habits',
            objective: 'Translate strategy into protected execution blocks and clear handoffs.',
            subtopics: ['Daily kickoff protocol', 'Handling interruptions cleanly', 'Quality checkpoints'],
            targetWordCount: 800,
            actualWordCount: 0,
            practicalDeliverable: 'Daily Kickoff Checklist',
            mappedReferenceIds: retrievedCardIds.slice(0, 2),
            exampleScenarios: ['High-load sprint week execution'],
            completionMilestone: 'Run 3 consecutive execution blocks',
            contentMarkdown: '',
            citationReviews: [],
            isCompleted: false,
            isLocked: false,
          },
          {
            id: 'ch_4',
            order: 4,
            title: isZh ? '進階範本應用與實境演練' : 'Applied Scenarios & Template Walkthroughs',
            objective: 'Demonstrate worked examples so readers can adapt templates safely to their own context.',
            subtopics: ['Annotated walkthrough A', 'Annotated walkthrough B', 'Adapting templates for edge cases'],
            targetWordCount: 800,
            actualWordCount: 0,
            practicalDeliverable: 'Worked Case Matrix',
            mappedReferenceIds: retrievedCardIds.slice(0, 2),
            exampleScenarios: ['Adapting workflow templates under tight deadlines'],
            completionMilestone: 'Customized primary worksheet template',
            contentMarkdown: '',
            citationReviews: [],
            isCompleted: false,
            isLocked: false,
          },
          {
            id: 'ch_5',
            order: 5,
            title: isZh ? '常見盲點排解與修正劇本' : 'Troubleshooting & Course-Correction Playbook',
            objective: 'Identify early failure modes and recover momentum without restarting from zero.',
            subtopics: ['Recognizing stall signals', 'Scope triage protocol', 'Recovering after missed cycles'],
            targetWordCount: 700,
            actualWordCount: 0,
            practicalDeliverable: 'Recovery Decision Tree',
            mappedReferenceIds: retrievedCardIds.slice(0, 2),
            exampleScenarios: ['Mid-project scope creep reset'],
            completionMilestone: 'Completed failure-mode mitigation plan',
            contentMarkdown: '',
            citationReviews: [],
            isCompleted: false,
            isLocked: false,
          },
          {
            id: 'ch_6',
            order: 6,
            title: isZh ? '週度覆盤與長期維持系統' : 'Weekly Review Cadence & Long-Term Iteration',
            objective: 'Close each cycle with objective metrics and carry lessons cleanly forward.',
            subtopics: ['15-minute Friday review loop', 'Measuring completion vs outcomes', '30-day sustainability checklist'],
            targetWordCount: 650,
            actualWordCount: 0,
            practicalDeliverable: 'Weekly Review & Reflection Log',
            mappedReferenceIds: retrievedCardIds.slice(0, 2),
            exampleScenarios: ['End-of-month metric calibration'],
            completionMilestone: 'Completed first full review cycle log',
            contentMarkdown: '',
            citationReviews: [],
            isCompleted: false,
            isLocked: false,
          },
        ];

  const nextPricing = {
    ...project.pricingReport,
    introductoryPrice: introPrice,
    regularPrice,
    bundlePrice,
    currency: project.pricingReport.currency || 'USD',
    rationale:
      project.pricingReport.rationale?.trim() ||
      `Initial price test hypothesis anchored around ${introPrice}-${bundlePrice} (${project.preferences.productFormat}); conversion and unit economics remain untested hypotheses until launch.`,
    marketComparisonSummary:
      project.pricingReport.marketComparisonSummary?.trim() ||
      (selectedTopic?.marketEvidenceSummary
        ? `Compared against observed benchmarks: ${selectedTopic.marketEvidenceSummary.slice(0, 180)}`
        : 'Research Draft hypothesis: benchmark live storefront listings before public pricing.'),
  };

  const updatedProject: DigitalProductProject = {
    ...project,
    isBlankProject: false,
    name: nextCharter.productTitle,
    updatedAt: new Date().toISOString(),
    intake: nextIntake,
    uvz: {
      ...project.uvz,
      positioningOptions: uvzOptions,
      selectedOptionId: selectedUvzId,
      commercialFeasibility: chosenUvz.angle,
    },
    transformationMap: nextTransformation,
    charter: nextCharter,
    outline: nextOutline,
    pricingReport: nextPricing,
    workflow: {
      ...project.workflow,
      fieldProvenance: existingProvenance,
      stageStatuses: {
        ...project.workflow.stageStatuses,
        project_brief: 'COMPLETED',
        uvz: 'COMPLETED',
        transformation_map: 'COMPLETED',
        product_charter: project.workflow.gates.gateB.isApproved ? 'COMPLETED' : 'PARTIAL',
      },
    },
  };

  return {
    project: updatedProject,
    summary: buildPlanSummary(updatedProject),
  };
}
