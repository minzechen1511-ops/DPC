import React, { useMemo, useState } from 'react';
import {
  Compass,
  Sparkles,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  Lightbulb,
} from 'lucide-react';
import type {
  DigitalProductProject,
  MarketRegion,
  MarketplaceObservation,
  ProductFormat,
} from '../../types/project.ts';
import type { AutopilotOpportunityCard } from '../../types/autopilot.ts';
import type { Language } from '../../utils/i18n.ts';
import {
  buildIdeaOpportunityCard,
  buildOpportunityCards,
  selectOpportunityForProject,
} from '../../utils/opportunityScoring.ts';
import { runMarketOpportunityScan } from '../../services/opportunityService.ts';
import { synthesizeAutopilotPlanDraft } from '../../utils/autopilotPlanning.ts';
import { MarketIntelligenceView } from '../views/MarketIntelligenceView.tsx';
import type { AiUsageMeta } from '../../services/aiService.ts';

interface DiscoverPageProps {
  project: DigitalProductProject;
  lang: Language;
  onApplyProject: (nextProject: DigitalProductProject) => void;
  onProceedToPlan: (nextProject: DigitalProductProject) => void;
  setActiveView: (view: any) => void;
  researchBusy?: boolean;
  directoryBusy?: boolean;
  researchError?: string;
  onRefreshResearch?: () => void | Promise<void>;
  onCheckResources?: () => void | Promise<void>;
  onAddManualObservation?: (obs: MarketplaceObservation) => void;
  onEditObservation?: (obs: MarketplaceObservation) => void;
  onImportObservations?: (obsList: MarketplaceObservation[]) => void;
  onReviewObservation?: (obs: MarketplaceObservation) => void;
  onDeleteObservation?: (obsId: string) => void;
  onSynchronizeToGateA?: (options?: any) => void;
  onSelectTopic?: (topicId: string, audienceId?: string) => void;
  onApproveGateA?: () => void;
  onRecordAiUsage?: (usage?: AiUsageMeta, model?: string) => void;
}

export const DiscoverPage: React.FC<DiscoverPageProps> = ({
  project,
  lang,
  onApplyProject,
  onProceedToPlan,
  setActiveView,
  researchBusy = false,
  directoryBusy = false,
  researchError = '',
  onRefreshResearch,
  onCheckResources,
  onAddManualObservation,
  onEditObservation,
  onImportObservations,
  onReviewObservation,
  onDeleteObservation,
  onSynchronizeToGateA,
  onSelectTopic,
  onApproveGateA,
  onRecordAiUsage,
}) => {
  const isZh = lang === 'zh';
  const [market, setMarket] = useState<MarketRegion>(project.preferences.market || 'US');
  const [language, setLanguage] = useState<string>(project.preferences.language || (isZh ? 'Traditional Chinese' : 'English'));
  const [productFormat, setProductFormat] = useState<ProductFormat>(
    project.preferences.productFormat || 'ebook_toolkit'
  );
  const [focus, setFocus] = useState<string>(project.preferences.optionalFocus || '');
  const [ideaInput, setIdeaInput] = useState<string>(project.marketResearch.ideaHypothesis || '');
  const [scanning, setScanning] = useState(false);
  const [scanWarnings, setScanWarnings] = useState<string[]>([]);
  const [sourceReports, setSourceReports] = useState(project.marketResearch.sourceReports || []);
  const [showRemaining, setShowRemaining] = useState(false);
  const [showEvidenceDrawer, setShowEvidenceDrawer] = useState(false);

  const cards = useMemo(
    () =>
      buildOpportunityCards({
        observations: project.marketResearch.platformEvidence || [],
        market,
        language,
        productFormat,
        focus,
      }),
    [project.marketResearch.platformEvidence, market, language, productFormat, focus]
  );

  const topThree = cards.slice(0, 3);
  const remainingCards = cards.slice(3);

  const handleFindOpportunities = async () => {
    if (scanning) return;
    setScanning(true);
    setScanWarnings([]);
    try {
      const result = await runMarketOpportunityScan(project, {
        market,
        language,
        productFormat,
        focus,
      });
      setScanWarnings(result.warnings);
      setSourceReports(result.sourceReports);
      onApplyProject(result.project);
    } finally {
      setScanning(false);
    }
  };

  const handleSelectCard = (card: AutopilotOpportunityCard) => {
    const selected = selectOpportunityForProject(project, card, { approveGateA: true });
    const planned = synthesizeAutopilotPlanDraft(selected.project, {
      preserveUserVerifiedFields: true,
    });
    onProceedToPlan(planned.project);
  };

  const handleBuildFromIdea = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ideaInput.trim()) return;
    const ideaCard = buildIdeaOpportunityCard({
      ideaText: ideaInput,
      market,
      language,
      productFormat,
    });
    const selected = selectOpportunityForProject(project, ideaCard, { approveGateA: false });
    const planned = synthesizeAutopilotPlanDraft(selected.project, {
      preserveUserVerifiedFields: true,
    });
    onProceedToPlan(planned.project);
  };

  const reliabilityLabel = (level: AutopilotOpportunityCard['reliabilityLevel']) => {
    if (level === 'Verified') return isZh ? '多來源實證' : 'Verified';
    if (level === 'Partial') return isZh ? '部分實證' : 'Partial';
    return isZh ? '研究假設草稿' : 'Hypothesis';
  };

  const reliabilityTone = (level: AutopilotOpportunityCard['reliabilityLevel']) => {
    if (level === 'Verified') return 'bg-emerald-50 text-emerald-900 border-emerald-300';
    if (level === 'Partial') return 'bg-amber-50 text-amber-900 border-amber-300';
    return 'bg-slate-100 text-slate-800 border-slate-300';
  };

  const renderCard = (card: AutopilotOpportunityCard, prominent: boolean) => {
    const isCurrentlySelected =
      project.marketResearch.selectedTopicId &&
      (project.marketResearch.selectedTopicId === card.sourceTopicCandidateId ||
        project.marketResearch.selectedTopicId === card.id);

    return (
      <article
        key={card.id}
        data-testid={`opportunity-card-${card.rank}`}
        className={`lab-panel p-5 flex flex-col justify-between gap-4 transition-all ${
          prominent ? 'border-teal-300/90' : ''
        } ${isCurrentlySelected ? 'ring-2 ring-teal-600' : ''}`}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-600">
              <span className="px-2 py-0.5 rounded bg-slate-900 text-white">#{card.rank}</span>
              <span>{card.recommendedFormat.replaceAll('_', ' ')}</span>
            </div>
            <span className={`px-2.5 py-0.5 rounded border text-xs font-semibold ${reliabilityTone(card.reliabilityLevel)}`}>
              {reliabilityLabel(card.reliabilityLevel)}
            </span>
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900 leading-snug">{card.title}</h3>
            <p className="text-sm text-slate-600 mt-1">{card.targetBuyer}</p>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed">{card.corePainPoint}</p>

          {/* Separated Demand Evidence vs Product Opportunity Fit */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>{isZh ? '需求實證強度' : 'Demand Evidence'}</span>
                <span className="font-mono font-bold text-slate-900">{card.demandEvidenceStrength}/100</span>
              </div>
              <div className="mt-1.5 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-teal-600"
                  style={{ width: `${card.demandEvidenceStrength}%` }}
                />
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>{isZh ? '數位產品適配' : 'Opportunity Fit'}</span>
                <span className="font-mono font-bold text-slate-900">{card.productOpportunityFit}/100</span>
              </div>
              <div className="mt-1.5 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-600"
                  style={{ width: `${card.productOpportunityFit}%` }}
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-teal-50/50 border border-teal-200/80 p-3 text-xs space-y-1">
            <div className="font-semibold text-teal-950">
              {isZh ? '測試定價區間' : 'Test Price Range'}: {card.testPriceRange.currency} $
              {card.testPriceRange.low}–${card.testPriceRange.high}
            </div>
            <div className="text-slate-600">{card.testPriceRange.basis}</div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            <strong className="text-slate-800">{isZh ? '切入優勢：' : 'Why it works: '}</strong>
            {card.whyItWorks}
          </p>

          {card.evidenceGaps.length > 0 && (
            <div className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
              <span className="font-semibold">{isZh ? '實證缺口：' : 'Evidence gap: '}</span>
              {card.evidenceGaps[0]}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => handleSelectCard(card)}
          className="w-full px-4 py-2.5 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2"
        >
          <span>{isZh ? '選擇此題材並生成企劃 →' : 'Select & Build Plan →'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </article>
    );
  };

  return (
    <div className="w-full space-y-5 pb-4">
      {/* Header & Zero-Form Scan Controls */}
      <section className="lab-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider font-semibold text-teal-800 mb-1">
              <Compass className="w-4 h-4" />
              <span>{isZh ? '階段 1 · 市場題材探索' : 'Stage 1 · Market-First Discovery'}</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              {isZh ? '從市場機會開始，不必手寫複雜表單' : 'Discover High-Fit Digital Product Opportunities'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {isZh
                ? '系統嚴格區分「市場需求實證強度」與「產品適配度」，找不到即時榜單時會透明標記為研究假設草稿。'
                : 'Demand Evidence Strength is strictly separated from Product Opportunity Fit. Unverified directions are labeled cleanly as Research Draft hypotheses.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleFindOpportunities}
            disabled={scanning}
            className="px-5 py-3 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm shrink-0"
          >
            {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <TrendingUp className="w-4 h-4" />}
            <span>
              {scanning
                ? isZh
                  ? '掃描公開市場來源中…'
                  : 'Scanning Live Sources…'
                : isZh
                ? '一鍵探勘市場機會'
                : 'Find Opportunities'}
            </span>
          </button>
        </div>

        {/* Minimal optional controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <label className="text-xs font-semibold text-slate-700 space-y-1">
            <span>{isZh ? '目標市場 (選填)' : 'Market (Optional)'}</span>
            <select
              value={market}
              onChange={(e) => setMarket(e.target.value as MarketRegion)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm"
            >
              <option value="US">US</option>
              <option value="GLOBAL_EN">Global English</option>
              <option value="UK">UK</option>
              <option value="TW">Taiwan / 台灣</option>
            </select>
          </label>

          <label className="text-xs font-semibold text-slate-700 space-y-1">
            <span>{isZh ? '產品語言' : 'Product Language'}</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm"
            >
              <option value="English">English</option>
              <option value="Traditional Chinese">繁體中文</option>
            </select>
          </label>

          <label className="text-xs font-semibold text-slate-700 space-y-1">
            <span>{isZh ? '產品形式' : 'Format'}</span>
            <select
              value={productFormat}
              onChange={(e) => setProductFormat(e.target.value as ProductFormat)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm"
            >
              <option value="ebook_toolkit">{isZh ? '電子書 + 工具包' : 'E-Book + Toolkit'}</option>
              <option value="workbook">{isZh ? '實作練習本' : 'Interactive Workbook'}</option>
              <option value="template_bundle">{isZh ? '範本作業系統套件' : 'Template Bundle'}</option>
              <option value="ebook">{isZh ? '深度指南電子書' : 'Executive E-Book'}</option>
            </select>
          </label>

          <label className="text-xs font-semibold text-slate-700 space-y-1">
            <span>{isZh ? '領域關鍵字 (選填)' : 'Optional Niche Focus'}</span>
            <input
              type="text"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder={isZh ? '例如：AI 工作流、接案報價…' : 'e.g. solo consulting, AI workflow…'}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm"
            />
          </label>
        </div>

        {(scanWarnings.length > 0 || sourceReports.length > 0) && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
            <div className="font-semibold flex items-center gap-1.5 text-slate-900">
              {scanWarnings.length > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>{isZh ? '來源探勘透明度報告' : 'Source Transparency Report'}</span>
            </div>
            {scanWarnings.map((w, idx) => (
              <p key={idx} className="text-amber-900">
                {w}
              </p>
            ))}
            {sourceReports.length > 0 && (
              <p className="text-slate-600 font-mono">
                {sourceReports.map((s) => `${s.marketplace}:${s.status}(${s.count})`).join(' · ')}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Top 3 Ranked Opportunities */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-700" />
            <span>
              {isZh
                ? `精選前 3 名機會題材（共 ${cards.length} 個候選）`
                : `Top 3 Recommended Opportunities (${cards.length} Ranked)`}
            </span>
          </h2>
          {remainingCards.length > 0 && (
            <button
              type="button"
              onClick={() => setShowRemaining((v) => !v)}
              className="text-xs font-semibold text-teal-800 hover:text-teal-950 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200"
            >
              {showRemaining ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              <span>
                {showRemaining
                  ? isZh
                    ? '收合其餘候選題材'
                    : 'Hide remaining opportunities'
                  : isZh
                  ? `展開其餘 ${remainingCards.length} 個題材`
                  : `View remaining ${remainingCards.length} opportunities`}
              </span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {topThree.map((card) => renderCard(card, true))}
        </div>

        {showRemaining && remainingCards.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
            {remainingCards.map((card) => renderCard(card, false))}
          </div>
        )}
      </section>

      {/* Quick Build From My Idea */}
      <section className="lab-panel p-5 sm:p-6">
        <form onSubmit={handleBuildFromIdea} className="flex flex-col lg:flex-row lg:items-end gap-4">
          <label className="flex-1 space-y-1.5">
            <span className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-amber-600" />
              <span>{isZh ? '已有自訂題目？輸入一句構想直接建立藍圖' : 'Have your own topic? Build directly from one idea'}</span>
            </span>
            <input
              type="text"
              value={ideaInput}
              onChange={(e) => setIdeaInput(e.target.value)}
              placeholder={
                isZh
                  ? '輸入想做的數位產品方向（會先以研究假設草稿建立，不會偽造市場需求分數）'
                  : 'Describe your product idea (starts honestly as an unvalidated Research Draft)'
              }
              className="w-full bg-white border border-slate-300 rounded-lg px-3.5 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={!ideaInput.trim()}
            className="px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            {isZh ? '從我的題目開始企劃 →' : 'Build from My Idea →'}
          </button>
        </form>
      </section>

      {/* Expandable Evidence & Sources Inspector (mounts existing MTRE/Manual Evidence tools) */}
      <section className="lab-panel p-4 sm:p-5">
        <button
          type="button"
          onClick={() => setShowEvidenceDrawer((v) => !v)}
          aria-expanded={showEvidenceDrawer}
          className="w-full flex items-center justify-between gap-3 text-left font-bold text-slate-900 text-sm"
        >
          <span className="flex items-center gap-2">
            <Database className="w-4 h-4 text-sky-700" />
            <span>
              {isZh
                ? `檢視市場證據、手動補錄觀察與來源清單 (${project.marketResearch.platformEvidence.length} 筆)`
                : `View Evidence & Sources / Manual Observations (${project.marketResearch.platformEvidence.length} logged)`}
            </span>
          </span>
          {showEvidenceDrawer ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showEvidenceDrawer && (
          <div className="mt-4 pt-4 border-t border-slate-200">
            <MarketIntelligenceView
              project={project}
              setActiveView={setActiveView}
              researchBusy={researchBusy}
              directoryBusy={directoryBusy}
              researchError={researchError}
              onRefreshResearch={onRefreshResearch}
              onCheckResources={onCheckResources}
              onAddManualObservation={onAddManualObservation}
              onEditObservation={onEditObservation}
              onImportObservations={onImportObservations}
              onReviewObservation={onReviewObservation}
              onDeleteObservation={onDeleteObservation}
              onSynchronizeToGateA={onSynchronizeToGateA}
              onSelectTopic={onSelectTopic}
              onApproveGateA={onApproveGateA}
              onRecordAiUsage={onRecordAiUsage}
              initialTab="signals"
              lang={lang}
            />
          </div>
        )}
      </section>
    </div>
  );
};
