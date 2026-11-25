import type { MarketRegion, ProductFormat, StageId } from './project.ts';

export type ExperienceMode = 'autopilot' | 'guided' | 'expert';

export type SimpleStageId = 'discover' | 'plan' | 'build' | 'review_export';

export type FieldProvenanceStatus =
  | 'user_verified'
  | 'AI_recommended'
  | 'derived_from_market'
  | 'unknown_requires_confirmation';

export type EvidenceReliabilityLevel = 'Verified' | 'Partial' | 'Hypothesis';

export interface AutopilotOpportunityCard {
  id: string;
  title: string;
  nicheCategory: string;
  targetBuyer: string;
  corePainPoint: string;
  recommendedFormat: ProductFormat;
  demandEvidenceStrength: number; // 0-100, strictly from verified/observed non-sample market evidence
  productOpportunityFit: number; // 0-100, digital deliverable suitability / actionability
  overallPriorityScore: number; // weighted blend when evidence exists, or fit-capped when hypothesis
  rank: number;
  reliabilityLevel: EvidenceReliabilityLevel;
  testPriceRange: {
    low: number;
    high: number;
    currency: string;
    basis: string;
  };
  whyItWorks: string;
  evidenceGaps: string[];
  nextValidationStep: string;
  isResearchDraftOnly: boolean;
  sourceObservationIds: string[];
  distinctChainCount: number;
  sourceTopicCandidateId?: string;
  market: MarketRegion;
  language: string;
}

export interface ProductPlanSummary {
  topicTitle: string;
  audience: string;
  problem: string;
  transformation: string;
  selectedUvzHeadline: string;
  signatureFramework: string;
  chapterCount: number;
  totalTargetWords: number;
  chapterPreviews: Array<{
    order: number;
    title: string;
    targetWordCount: number;
    deliverable: string;
  }>;
  companionAssets: string[];
  pricingHypothesis: {
    intro: number;
    regular: number;
    bundle: number;
    currency: string;
    note: string;
  };
  sourceRisks: string[];
  provenance: Record<string, FieldProvenanceStatus>;
  isResearchDraft: boolean;
  generatedAt: string;
}

export type AutopilotJobStatus =
  | 'queued'
  | 'researching'
  | 'drafting_plan'
  | 'waiting_gate_b'
  | 'generating_chapters'
  | 'generating_resources'
  | 'designing'
  | 'generating_sales_assets'
  | 'auditing'
  | 'waiting_gate_c'
  | 'completed'
  | 'paused'
  | 'retry_wait'
  | 'blocked_quota'
  | 'blocked_evidence'
  | 'failed'
  | 'cancelled';

export interface JobBudgetEstimate {
  provider: string;
  model: string;
  freeOnly: boolean;
  allowPaidFallback: boolean;
  estimatedCallsMin: number;
  estimatedCallsMax: number;
  estimatedTokensMin: number;
  estimatedTokensMax: number;
  estimatedCostUsdMin: number;
  estimatedCostUsdMax: number;
  note: string;
}

export interface WorkerDeploymentStatus {
  activeAdapter: 'local_background_worker' | 'cloud_tasks';
  cloudTasksConfigured: boolean;
  deploymentStatus: 'LOCAL_DEV_WORKER' | 'CLOUD_TASKS_READY' | 'BLOCKED_DEPLOYMENT_CONFIG';
  summary: string;
  limitations: string[];
}

export type ReviewSeverity = 'BLOCKER' | 'MAJOR' | 'MINOR';

export interface ReviewInboxItem {
  id: string;
  severity: ReviewSeverity;
  category: string;
  whatHappened: string;
  impact: string;
  safeFixSuggestion: string;
  autoFixable: boolean;
  requiresHumanDecision: boolean;
  affectedOutput: 'buyer_bundle' | 'manuscript' | 'resources' | 'strategy' | 'pricing';
  targetStage: StageId;
  targetItemId?: string;
  count?: number;
}
