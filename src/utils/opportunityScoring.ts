import type {
  AutopilotOpportunityCard,
  EvidenceReliabilityLevel,
} from '../types/autopilot.ts';
import type {
  DigitalProductProject,
  MarketRegion,
  MarketplaceObservation,
  ProductFormat,
  TopicCandidate,
} from '../types/project.ts';
import {
  deriveSynchronizedCandidates,
  isGateAQualifiedEvidence,
  propagateTopicToDownstream,
} from './marketDiscoveryEngine.ts';
import { gateIssues } from './gatePolicy.ts';

export interface OpportunityGenerationInput {
  observations: MarketplaceObservation[];
  market?: MarketRegion;
  language?: string;
  productFormat?: ProductFormat;
  focus?: string;
  existingTopicCandidates?: TopicCandidate[];
  now?: number;
}

interface HypothesisTemplate {
  key: string;
  category: string;
  titleEn: string;
  titleZh: string;
  buyerEn: string;
  buyerZh: string;
  painEn: string;
  painZh: string;
  whyEn: string;
  whyZh: string;
  format: ProductFormat;
  fitScore: number;
  priceLow: number;
  priceHigh: number;
  validationStepEn: string;
  validationStepZh: string;
}

const HYPOTHESIS_TEMPLATES: HypothesisTemplate[] = [
  {
    key: 'hyp-solo-ops',
    category: 'productivity_systems',
    titleEn: 'Solo Consultant Client Delivery & Weekly Reset OS',
    titleZh: '一人顧問與自由工作者週度執行與接案作業系統',
    buyerEn: 'Independent consultants, freelancers, and 1-person studio operators',
    buyerZh: '獨立顧問、接案設計師與一人事業經營者',
    painEn: 'Scope creep, scattered client handoffs, and missed weekly deep-work priorities.',
    painZh: '專案範疇不斷膨脹、客戶交付分散與每週核心工作優先序失控。',
    whyEn: 'Solves an immediate operational bottleneck using repeatable checklists, scope templates, and tracking logs.',
    whyZh: '以可重複使用的檢核表、範疇範本與追蹤表直接解決高頻交付瓶頸。',
    format: 'ebook_toolkit',
    fitScore: 84,
    priceLow: 19,
    priceHigh: 49,
    validationStepEn: 'Check live top listings on Gumroad & Apple Books for client SOP bundles and negative review gaps.',
    validationStepZh: '在 Gumroad 與 Apple Books 搜尋接案 SOP 工具包，確認價格帶與買家差評缺口。',
  },
  {
    key: 'hyp-ai-workflow',
    category: 'productivity_systems',
    titleEn: 'Practical AI Research & Knowledge Synthesis Playbook',
    titleZh: '實戰型 AI 知識萃取與研究工作流手冊',
    buyerEn: 'Knowledge workers, analysts, and technical writers',
    buyerZh: '知識工作者、研究分析師與專業內容作者',
    painEn: 'Unverified AI outputs, fragmented reading notes, and slow source-to-draft workflows.',
    painZh: 'AI 生成品質不穩、閱讀筆記零散、從資料到成品耗時過長。',
    whyEn: 'High digital-product fit when paired with verification rubrics, prompt templates, and citation audit sheets.',
    whyZh: '搭配查核表、結構化工作範本與引用審核單，極適合製作成可立即套用的數位產品。',
    format: 'template_bundle',
    fitScore: 86,
    priceLow: 24,
    priceHigh: 59,
    validationStepEn: 'Capture 2 independent marketplace observations (e.g. Gumroad + Apple Books) for AI workflow kits.',
    validationStepZh: '補充 2 個獨立市場來源（如 Gumroad 與 Apple Books）驗證 AI 工作流套件定價與排行。',
  },
  {
    key: 'hyp-burnout-reset',
    category: 'wellness_habits',
    titleEn: 'Cognitive Overload & 14-Day Sustainable Focus Workbook',
    titleZh: '高壓知識工作者 14 天認知減負與永續專注實作本',
    buyerEn: 'Mid-career professionals recovering from chronic multitasking and attention fatigue',
    buyerZh: '長期多工高壓、面臨專注力枯竭的職場專業人士',
    painEn: 'Generic productivity hacks fail under high meeting load and mental fatigue.',
    painZh: '一般時間管理技巧在高會議負荷與精神疲勞下難以維持。',
    whyEn: 'Guided 14-day reflection prompts plus practical pacing trackers drive completion without hype.',
    whyZh: '14 天分段實作引導與節奏追蹤表讓買家能低門檻完成，適合數位閱讀與練習。',
    format: 'workbook',
    fitScore: 80,
    priceLow: 12,
    priceHigh: 29,
    validationStepEn: 'Collect current Kindle/Etsy planner rankings and check buyer willingness to pay for printable PDFs.',
    validationStepZh: '檢索 Kindle 與 Etsy 數位練習本排行，驗證讀者對可填寫 PDF 的付費意願。',
  },
  {
    key: 'hyp-cashflow-clarity',
    category: 'personal_finance',
    titleEn: 'Irregular Income Cashflow & Quarterly Tax Reserve Kit',
    titleZh: '非固定收入現金流盤點與季度稅務預備工具包',
    buyerEn: 'Self-employed earners, creators, and variable-income households',
    buyerZh: '自由工作者、創作者與變動收入家庭',
    painEn: 'Unpredictable monthly cash swings causing surprise tax bills and reactive pricing decisions.',
    painZh: '每月現金流起伏不定，導致報稅季資金壓力與接案降價循環。',
    whyEn: 'Concrete allocation worksheets and quarterly review checklists solve urgent financial confusion (educational scope only).',
    whyZh: '具體的資金配置表與季度盤點檢核能直接緩解現金流焦慮（需加註教育用途非專業財務建議聲明）。',
    format: 'ebook_toolkit',
    fitScore: 82,
    priceLow: 19,
    priceHigh: 45,
    validationStepEn: 'Verify personal finance toolkit benchmarks on Gumroad/Etsy and add non-advisory disclaimers.',
    validationStepZh: '比對 Gumroad/Etsy 理財表格商品基準定價並補齊教育性免責聲明。',
  },
  {
    key: 'hyp-freelance-pricing',
    category: 'freelance_career',
    titleEn: 'Value-Anchored Project Scoping & Client Proposal Playbook',
    titleZh: '價值定價與防追加範圍客戶提案實戰套件',
    buyerEn: 'Independent developers, designers, and boutique agencies',
    buyerZh: '獨立工程師、設計師與小型接案工作室',
    painEn: 'Undercharging on hourly estimates and losing margin to unbilled client revisions.',
    painZh: '受限於時薪報價天花板，且不斷被未計費的修改需求侵蝕利潤。',
    whyEn: 'Tiered proposal scripts and change-order clause templates create fast measurable clarity for sellers.',
    whyZh: '三層式提案範本與變更範圍確認單可讓賣家快速產出明確商業價值。',
    format: 'template_bundle',
    fitScore: 85,
    priceLow: 29,
    priceHigh: 69,
    validationStepEn: 'Collect live Gumroad/Payhip benchmarks and peer-reviewed negotiation decision references.',
    validationStepZh: '蒐集 Gumroad/Payhip 提案範本定價實證並檢索談判決策文獻。',
  },
  {
    key: 'hyp-meal-inflation',
    category: 'budget_living',
    titleEn: '15-Minute Zero-Waste Family Grocery & Dinner Matrix',
    titleZh: '抗通膨零浪費 15 分鐘家庭備餐與採買精算系統',
    buyerEn: 'Busy households aiming to cut weekly food waste and grocery spending',
    buyerZh: '希望降低每週食材浪費與採購支出的忙碌家庭',
    painEn: 'Rising grocery bills and end-of-week spoiled produce from uncoordinated meal prep.',
    painZh: '食材成本上漲，缺乏採買輪替規劃導致月底冰箱食材浪費。',
    whyEn: 'Modular ingredient-swap tables and repeatable shopping checklists translate smoothly into an interactive e-book + CSV kit.',
    whyZh: '模組化食材替換矩陣與每週採買檢核表非常適合轉化為電子書加伴隨清單。',
    format: 'ebook_toolkit',
    fitScore: 78,
    priceLow: 9,
    priceHigh: 24,
    validationStepEn: 'Inspect Kindle Budget Cooking & Etsy meal planner listings to confirm active category demand.',
    validationStepZh: '檢視 Kindle 省錢料理與 Etsy 備餐清單熱銷榜單確認市場活躍度。',
  },
];

function inferCurrencyForMarket(market: MarketRegion, language: string): string {
  if (market === 'UK') return 'GBP';
  if (market === 'CA') return 'CAD';
  if (market === 'AU') return 'AUD';
  if (market === 'TW' || /chinese|中文/i.test(language)) return 'USD';
  return 'USD';
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim();
}

function computeDemandStrength(
  candidate: TopicCandidate,
  observations: MarketplaceObservation[]
): { score: number; level: EvidenceReliabilityLevel; chains: number; gaps: string[] } {
  const linked = candidate.sourceObservationIds
    .map((id) => observations.find((o) => o.id === id))
    .filter((o): o is MarketplaceObservation => Boolean(o && !o.isSample));

  const qualified = linked.filter((o) => isGateAQualifiedEvidence(o));
  const uniqueChains = new Set(
    qualified.map((o) => (o.evidenceChainId || o.id).trim()).filter(Boolean)
  ).size;

  const collectorCount = qualified.filter((o) => o.acquisitionMethod === 'live_collector' || Boolean(o.collector)).length;
  const gaps: string[] = [];

  if (qualified.length === 0) {
    gaps.push('No live or manually reviewed non-sample observations linked yet.');
    return { score: 0, level: 'Hypothesis', chains: 0, gaps };
  }

  let base = 24;
  if (collectorCount > 0) base += 28;
  base += Math.min(24, uniqueChains * 12);
  const topRank = qualified
    .map((o) => Number(o.observedRank || 0))
    .filter((r) => r > 0)
    .sort((a, b) => a - b)[0];
  if (topRank) {
    base += Math.max(4, Math.min(20, 22 - Math.floor(topRank / 3)));
  }

  const score = Math.max(15, Math.min(96, base));
  let level: EvidenceReliabilityLevel = 'Partial';
  if (uniqueChains >= 2 && (collectorCount > 0 || qualified.every((o) => o.reviewStatus === 'manually_reviewed'))) {
    level = 'Verified';
  } else {
    if (uniqueChains < 2) {
      gaps.push('Only 1 independent evidence chain linked; add a second distinct source for multi-source corroboration.');
    }
    if (collectorCount === 0) {
      gaps.push('Based on manual/imported observations rather than automated live marketplace feed.');
    }
  }
  gaps.push('Marketplace rank/price reflects storefront visibility only; conversion & unit profit require direct testing.');

  return { score, level, chains: uniqueChains, gaps };
}

function computeFitScore(candidate: TopicCandidate, preferredFormat: ProductFormat, focus?: string): number {
  let fit = 68;
  if (candidate.potentialCompanions.length >= 2) fit += 8;
  if (candidate.differentiationAngle.trim().length > 24) fit += 6;
  if (candidate.suggestedFormat === preferredFormat) fit += 6;
  if (focus && `${candidate.title} ${candidate.coreProblem} ${candidate.marketCategory}`.toLowerCase().includes(focus.toLowerCase())) {
    fit += 8;
  }
  return Math.max(45, Math.min(95, fit));
}

export function buildOpportunityCards(input: OpportunityGenerationInput): AutopilotOpportunityCard[] {
  const market = input.market || 'US';
  const language = input.language || 'English';
  const isZh = /chinese|中文/i.test(language);
  const preferredFormat = input.productFormat || 'ebook_toolkit';
  const currency = inferCurrencyForMarket(market, language);
  const focus = (input.focus || '').trim();
  const now = input.now ?? Date.now();

  const candidates = deriveSynchronizedCandidates(
    input.observations,
    { focusMarketplace: 'ALL', category: 'ALL', searchQuery: focus || undefined },
    now
  );

  const seenTitles = new Set<string>();
  const cards: AutopilotOpportunityCard[] = [];

  for (const cand of candidates) {
    const titleKey = normalizeTitleKey(cand.title);
    if (!titleKey || seenTitles.has(titleKey)) continue;
    seenTitles.add(titleKey);

    const demand = computeDemandStrength(cand, input.observations);
    const fit = computeFitScore(cand, preferredFormat, focus);
    const priority =
      demand.score > 0
        ? Math.round(demand.score * 0.62 + fit * 0.38)
        : Math.round(fit * 0.48);

    const priceLow = cand.priceTestRange?.test || 12;
    const priceHigh = cand.priceTestRange?.premium || cand.priceTestRange?.regular || 39;

    cards.push({
      id: `OPP-${cand.id}`,
      title: cand.title,
      nicheCategory: cand.marketCategory || 'digital_product',
      targetBuyer: cand.targetAudience,
      corePainPoint: cand.coreProblem,
      recommendedFormat: cand.suggestedFormat || preferredFormat,
      demandEvidenceStrength: demand.score,
      productOpportunityFit: fit,
      overallPriorityScore: priority,
      rank: 0,
      reliabilityLevel: demand.level,
      testPriceRange: {
        low: priceLow,
        high: priceHigh,
        currency,
        basis: cand.marketEvidenceSummary
          ? `Observed listing benchmarks (${demand.chains} chain${demand.chains === 1 ? '' : 's'}).`
          : 'Unvalidated starter price hypothesis.',
      },
      whyItWorks: cand.recommendationReason,
      evidenceGaps: demand.gaps,
      nextValidationStep:
        cand.productSuitability?.nextValidationStep ||
        'Review 2-3 live competing listings and confirm reader outcome wording before locking.',
      isResearchDraftOnly: demand.level === 'Hypothesis',
      sourceObservationIds: cand.sourceObservationIds,
      distinctChainCount: demand.chains,
      sourceTopicCandidateId: cand.id,
      market,
      language,
    });
  }

  // Pad cleanly to 6 distinct cards (strictly between 5 and 8 cards) with transparent Hypothesis drafts
  // when live sources returned fewer categories or zero qualified entries.
  const orderedTemplates = [...HYPOTHESIS_TEMPLATES].sort((a, b) => {
    if (!focus) return b.fitScore - a.fitScore;
    const f = focus.toLowerCase();
    const aHit = `${a.titleEn} ${a.titleZh} ${a.category} ${a.painEn}`.toLowerCase().includes(f) ? 1 : 0;
    const bHit = `${b.titleEn} ${b.titleZh} ${b.category} ${b.painEn}`.toLowerCase().includes(f) ? 1 : 0;
    return bHit - aHit || b.fitScore - a.fitScore;
  });

  for (const tpl of orderedTemplates) {
    if (cards.length >= 6) break;
    const title = isZh ? tpl.titleZh : tpl.titleEn;
    const key = normalizeTitleKey(title);
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);

    const focusAdjustedFit = focus && `${tpl.titleEn} ${tpl.titleZh} ${tpl.painEn}`.toLowerCase().includes(focus.toLowerCase())
      ? Math.min(92, tpl.fitScore + 6)
      : tpl.fitScore;

    cards.push({
      id: `OPP-${tpl.key}`,
      title,
      nicheCategory: tpl.category,
      targetBuyer: isZh ? tpl.buyerZh : tpl.buyerEn,
      corePainPoint: isZh ? tpl.painZh : tpl.painEn,
      recommendedFormat: preferredFormat === 'ebook_toolkit' ? tpl.format : preferredFormat,
      demandEvidenceStrength: 0,
      productOpportunityFit: focusAdjustedFit,
      overallPriorityScore: Math.round(focusAdjustedFit * 0.45),
      rank: 0,
      reliabilityLevel: 'Hypothesis',
      testPriceRange: {
        low: tpl.priceLow,
        high: tpl.priceHigh,
        currency,
        basis: isZh
          ? '尚未取得即時市場定價實證；此區間僅供初期測試假設。'
          : 'Hypothesis price range only; no live marketplace price observations linked yet.',
      },
      whyItWorks: isZh ? tpl.whyZh : tpl.whyEn,
      evidenceGaps: [
        isZh
          ? '目前無已通過查核之即時市場排行證據（標記為研究假設草稿）。'
          : 'No live or manually reviewed marketplace observations linked yet (Research Draft Hypothesis).',
        isZh
          ? '不可標示為已驗證暢銷品，上架銷售前請補齊至少 1 筆實證觀察。'
          : 'Cannot be marketed as proven demand until external marketplace signals are captured.',
      ],
      nextValidationStep: isZh ? tpl.validationStepZh : tpl.validationStepEn,
      isResearchDraftOnly: true,
      sourceObservationIds: [],
      distinctChainCount: 0,
      market,
      language,
    });
  }

  // Strictly sort: Verified/Partial demand evidence outranks Hypothesis drafts, then priority score
  const reliabilityOrder: Record<EvidenceReliabilityLevel, number> = {
    Verified: 3,
    Partial: 2,
    Hypothesis: 1,
  };

  cards.sort((a, b) => {
    const relDiff = reliabilityOrder[b.reliabilityLevel] - reliabilityOrder[a.reliabilityLevel];
    if (relDiff !== 0) return relDiff;
    return b.overallPriorityScore - a.overallPriorityScore;
  });

  const capped = cards.slice(0, 8);
  return capped.map((card, index) => ({ ...card, rank: index + 1 }));
}

export function buildIdeaOpportunityCard(input: {
  ideaText: string;
  market?: MarketRegion;
  language?: string;
  productFormat?: ProductFormat;
}): AutopilotOpportunityCard {
  const cleanIdea = input.ideaText.trim() || 'Practical Digital Implementation Guide';
  const market = input.market || 'US';
  const language = input.language || 'English';
  const isZh = /chinese|中文/i.test(language);
  const format = input.productFormat || 'ebook_toolkit';
  const currency = inferCurrencyForMarket(market, language);

  return {
    id: `OPP-IDEA-${Date.now()}`,
    title: cleanIdea.slice(0, 110),
    nicheCategory: 'custom_hypothesis',
    targetBuyer: isZh
      ? `對「${cleanIdea.slice(0, 60)}」有明確學習與落地需求的目標讀者`
      : `Readers seeking practical mastery of "${cleanIdea.slice(0, 60)}"`,
    corePainPoint: isZh
      ? `將「${cleanIdea.slice(0, 80)}」轉化為可執行步驟時缺乏系統化範本與查核標準`
      : `Translating "${cleanIdea.slice(0, 80)}" into a step-by-step system with verifiable templates`,
    recommendedFormat: format,
    demandEvidenceStrength: 0,
    productOpportunityFit: 78,
    overallPriorityScore: 35,
    rank: 1,
    reliabilityLevel: 'Hypothesis',
    testPriceRange: {
      low: 15,
      high: 39,
      currency,
      basis: isZh
        ? '使用者自訂構想：尚未進行市場價格驗證。'
        : 'Custom user idea hypothesis: pricing untested until live comparables are reviewed.',
    },
    whyItWorks: isZh
      ? '直接從您的題目出發快速建立完整企劃草稿與章節骨幹，並保留市場實證待補清單。'
      : 'Fast-tracks your custom idea into a full editable blueprint while honestly preserving unverified market gaps.',
    evidenceGaps: [
      isZh
        ? '自訂題目尚未關聯外部市場排行或搜尋趨勢實證。'
        : 'Custom idea has zero linked external marketplace observations yet.',
    ],
    nextValidationStep: isZh
      ? '進入 Plan 頁面檢視企劃草稿，並在發行前於 Discover 補齊 1-2 個同類競品觀察。'
      : 'Inspect the generated blueprint on Plan, and link 1-2 comparable marketplace listings before commercial launch.',
    isResearchDraftOnly: true,
    sourceObservationIds: [],
    distinctChainCount: 0,
    market,
    language,
  };
}

/**
 * Selects an OpportunityCard on the project.
 * Only approves Gate A automatically if `approveGateA === true` AND `gateIssues(next, 'gateA').length === 0`.
 * Otherwise (Research Draft / Hypothesis card), stores topic cleanly and enables `workflow.researchDraftMode`
 * without falsifying Gate A approval.
 */
export function selectOpportunityForProject(
  project: DigitalProductProject,
  card: AutopilotOpportunityCard,
  options?: { approveGateA?: boolean }
): { project: DigitalProductProject; gateAApproved: boolean; gateBlockers: string[] } {
  const existingCandidate = card.sourceTopicCandidateId
    ? project.marketResearch.topicCandidates.find((c) => c.id === card.sourceTopicCandidateId)
    : undefined;

  const candidateId = existingCandidate?.id || card.sourceTopicCandidateId || card.id;
  const fallbackCandidate: TopicCandidate = existingCandidate || {
    id: candidateId,
    marketCategory: card.nicheCategory,
    evidenceStatus: card.isResearchDraftOnly ? 'SAMPLE' : 'REVIEWED_FALLBACK',
    evidenceLabel: card.isResearchDraftOnly ? 'OPPORTUNITY_HYPOTHESIS' : 'MANUALLY_REVIEWED_PRIMARY',
    multiSourceStatus: card.distinctChainCount >= 2 ? 'REVIEWED_MULTI_SOURCE' : card.distinctChainCount === 1 ? 'SINGLE_SOURCE' : 'NEEDS_EVIDENCE',
    evidenceComparison: [],
    title: card.title,
    subtitle: card.whyItWorks.slice(0, 140),
    targetAudience: card.targetBuyer,
    coreProblem: card.corePainPoint,
    bigPromise: `Structured ${card.recommendedFormat.replaceAll('_', ' ')} roadmap for ${card.targetBuyer}.`,
    suggestedFormat: card.recommendedFormat,
    priceTestRange: {
      test: card.testPriceRange.low,
      regular: Math.round((card.testPriceRange.low + card.testPriceRange.high) / 2),
      premium: card.testPriceRange.high,
    },
    marketEvidenceSummary: card.isResearchDraftOnly
      ? 'Research Draft Hypothesis — no live marketplace evidence attached yet.'
      : `${card.distinctChainCount} independent evidence chain(s) linked.`,
    competitiveDensity: 'MEDIUM',
    differentiationAngle: card.whyItWorks,
    creationComplexity: 'MODERATE',
    potentialCompanions: ['Implementation Checklist', 'Progress Tracker Worksheet'],
    confidenceRating: card.reliabilityLevel === 'Verified' ? 'HIGH' : 'MEDIUM',
    opportunityScore: card.demandEvidenceStrength,
    scoreBreakdown: {
      demandSignal: Math.round((card.demandEvidenceStrength / 100) * 25),
      problemUrgency: 0,
      competitionEntry: 0,
      differentiation: 0,
      creatorFit: 0,
      audienceReach: 0,
      digitalFit: 0,
      costRisk: 0,
    },
    recommendationReason: card.whyItWorks,
    researchGapNote: card.evidenceGaps.join(' '),
    sourceObservationIds: card.sourceObservationIds,
    independentChainIds: [],
  };

  const nextCandidates = existingCandidate
    ? project.marketResearch.topicCandidates
    : [fallbackCandidate, ...project.marketResearch.topicCandidates];

  let next: DigitalProductProject = {
    ...project,
    isBlankProject: false,
    name: card.title,
    preferences: {
      ...project.preferences,
      market: card.market,
      language: card.language,
      productFormat: card.recommendedFormat,
    },
    marketResearch: {
      ...project.marketResearch,
      topicCandidates: nextCandidates,
      selectedTopicId: candidateId,
      ideaHypothesis: card.isResearchDraftOnly ? card.title : project.marketResearch.ideaHypothesis,
    },
  };

  const langCode = /chinese|中文/i.test(card.language) ? 'zh' : 'en';
  next = propagateTopicToDownstream(next, candidateId, langCode);

  const blockers = gateIssues(next, 'gateA');
  const canApproveGateA = Boolean(options?.approveGateA) && blockers.length === 0 && !card.isResearchDraftOnly;
  const now = new Date().toISOString();

  next = {
    ...next,
    updatedAt: now,
    workflow: {
      ...next.workflow,
      researchDraftMode: !canApproveGateA,
      gates: {
        ...next.workflow.gates,
        gateA: canApproveGateA
          ? { ...next.workflow.gates.gateA, isApproved: true, approvedAt: now }
          : { ...next.workflow.gates.gateA, isApproved: false, approvedAt: undefined },
      },
      stageStatuses: {
        ...next.workflow.stageStatuses,
        market_research: canApproveGateA ? 'COMPLETED' : 'PARTIAL',
        topic_selection: canApproveGateA ? 'COMPLETED' : 'PARTIAL',
      },
    },
  };

  return {
    project: next,
    gateAApproved: canApproveGateA,
    gateBlockers: blockers,
  };
}
