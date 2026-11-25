import React, { useEffect, useMemo, useState } from 'react';
import {
  FileCheck2,
  ArrowRight,
  RotateCcw,
  SlidersHorizontal,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import type { DigitalProductProject, StageId } from '../../types/project.ts';
import type { JobBudgetEstimate } from '../../types/autopilot.ts';
import type { Language } from '../../utils/i18n.ts';
import { buildPlanSummary, synthesizeAutopilotPlanDraft } from '../../utils/autopilotPlanning.ts';
import { approveGate, gateIssues } from '../../utils/gatePolicy.ts';
import { verifyProjectReferences } from '../../services/referenceVerification.ts';

interface PlanPageProps {
  project: DigitalProductProject;
  lang: Language;
  budgetEstimate?: JobBudgetEstimate | null;
  onApplyProject: (nextProject: DigitalProductProject) => void;
  onApproveAndBuild: (plannedProject: DigitalProductProject) => Promise<void>;
  onChangeTopic: () => void;
  onOpenExpertStage: (stage: StageId) => void;
}

export const PlanPage: React.FC<PlanPageProps> = ({
  project,
  lang,
  budgetEstimate,
  onApplyProject,
  onApproveAndBuild,
  onChangeTopic,
  onOpenExpertStage,
}) => {
  const isZh = lang === 'zh';
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [startingBuild, setStartingBuild] = useState(false);
  const [planError, setPlanError] = useState('');

  // Auto-synthesize blueprint draft whenever upstream outline/charter is still empty
  useEffect(() => {
    const needsAutoPlan =
      project.outline.length < 5 ||
      !project.charter.productTitle?.trim() ||
      project.uvz.positioningOptions.length === 0;
    if (needsAutoPlan && (project.marketResearch.selectedTopicId || project.name)) {
      const { project: drafted } = synthesizeAutopilotPlanDraft(project, {
        preserveUserVerifiedFields: true,
      });
      onApplyProject(drafted);
    }
  }, [project.projectId]); // Run once per project entry if unpopulated

  const summary = useMemo(() => buildPlanSummary(project), [project]);
  const gateBBlockers = useMemo(() => gateIssues(project, 'gateB'), [project]);

  const handleRefreshBlueprint = () => {
    const { project: drafted } = synthesizeAutopilotPlanDraft(project, {
      preserveUserVerifiedFields: true,
    });
    onApplyProject(drafted);
  };

  const handleFieldEdit = (patch: Partial<DigitalProductProject['intake']>) => {
    const next: DigitalProductProject = {
      ...project,
      isBlankProject: false,
      updatedAt: new Date().toISOString(),
      intake: { ...project.intake, ...patch },
      workflow: {
        ...project.workflow,
        fieldProvenance: {
          ...(project.workflow.fieldProvenance || {}),
          ...(patch.targetAudience !== undefined ? { 'intake.targetAudience': 'user_verified' } : {}),
          ...(patch.problemsSolved !== undefined ? { 'intake.problemsSolved': 'user_verified' } : {}),
          ...(patch.desiredTransformation !== undefined ? { 'intake.desiredTransformation': 'user_verified' } : {}),
          ...(patch.relevantExperience !== undefined ? { 'intake.relevantExperience': 'user_verified' } : {}),
        },
      },
    };
    const { project: resynced } = synthesizeAutopilotPlanDraft(next, {
      preserveUserVerifiedFields: true,
    });
    onApplyProject(resynced);
  };

  const handleStartBuild = async () => {
    if (startingBuild) return;
    setStartingBuild(true);
    setPlanError('');
    try {
      const { project: drafted } = synthesizeAutopilotPlanDraft(project, {
        preserveUserVerifiedFields: true,
      });

      let readyProject = drafted;
      const blockers = gateIssues(readyProject, 'gateB');

      // Only approve Gate B when real Gate B requirements (incl. retrieved sources) actually pass
      if (blockers.length === 0) {
        const refCheck = await verifyProjectReferences(readyProject);
        if (refCheck.valid) {
          readyProject = approveGate(readyProject, 'gateB');
        } else {
          readyProject = {
            ...readyProject,
            workflow: { ...readyProject.workflow, researchDraftMode: true },
          };
        }
      } else {
        readyProject = {
          ...readyProject,
          workflow: { ...readyProject.workflow, researchDraftMode: true },
        };
      }

      await onApproveAndBuild(readyProject);
    } catch (err: any) {
      setPlanError(err?.message || (isZh ? '無法啟動自動生成任務。' : 'Failed to start Autopilot build.'));
    } finally {
      setStartingBuild(false);
    }
  };

  return (
    <div className="w-full space-y-5 pb-4">
      <section className="lab-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-wider font-semibold text-teal-800">
              <FileCheck2 className="w-4 h-4" />
              <span>{isZh ? '階段 2 · AI 產品企劃與藍圖確認' : 'Stage 2 · Auto Product Plan Summary'}</span>
              {summary.isResearchDraft && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300">
                  {isZh ? '研究草稿模式 (未通過商業 Gate B)' : 'Research Draft Mode'}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{summary.topicTitle}</h1>
            <p className="text-sm text-slate-600">
              {isZh
                ? '系統已依所選題材自動推導目標受眾、UVZ 定位、轉變地圖與章節骨架，不需逐頁填寫 13 欄位。'
                : 'Your Brief, UVZ positioning, Transformation Map, Charter, and chapter outline have been synthesized automatically.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onChangeTopic}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isZh ? '更換題目' : 'Change Topic'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-sm font-semibold flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>{isZh ? '進階微調' : 'Advanced Edit'}</span>
              {advancedOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleStartBuild}
              disabled={startingBuild}
              className="px-5 py-2.5 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-sm font-bold flex items-center gap-2 shadow-sm"
            >
              {startingBuild ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              <span>
                {startingBuild
                  ? isZh
                    ? '啟動全自動產線中…'
                    : 'Launching Autopilot…'
                  : isZh
                  ? '確認企劃並生成完整產品 →'
                  : 'Approve & Generate Full Product →'}
              </span>
            </button>
          </div>
        </div>

        {planError && (
          <p role="alert" className="p-3 rounded-lg bg-rose-50 text-rose-900 border border-rose-200 text-sm">
            {planError}
          </p>
        )}

        {/* Provenance & Risk Notices */}
        {summary.sourceRisks.length > 0 && (
          <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 space-y-1.5">
            <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
              <span>
                {isZh
                  ? '誠實風險與資料來源提示（可先生成草稿，商業買家套件匯出前再補齊）'
                  : 'Honest Source & Creator Disclosures (draft build allowed; resolve before commercial buyer export)'}
              </span>
            </div>
            <ul className="list-disc pl-5 text-xs text-amber-950 space-y-0.5">
              {summary.sourceRisks.map((risk, idx) => (
                <li key={idx}>{risk}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Concise Single-Page Blueprint Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="text-xs font-mono uppercase tracking-wider font-bold text-slate-600">
              {isZh ? '核心策略定位' : 'Strategy & Transformation'}
            </div>
            <div className="text-sm space-y-1.5">
              <p>
                <strong className="text-slate-900">{isZh ? '目標受眾：' : 'Audience: '}</strong>
                <span className="text-slate-700">{summary.audience}</span>
              </p>
              <p>
                <strong className="text-slate-900">{isZh ? '核心痛點：' : 'Problem: '}</strong>
                <span className="text-slate-700">{summary.problem}</span>
              </p>
              <p>
                <strong className="text-slate-900">{isZh ? '轉變承諾：' : 'Transformation: '}</strong>
                <span className="text-slate-700">{summary.transformation}</span>
              </p>
              <p>
                <strong className="text-slate-900">{isZh ? 'UVZ 差異定位：' : 'Selected UVZ: '}</strong>
                <span className="text-slate-700">{summary.selectedUvzHeadline}</span>
              </p>
              <p>
                <strong className="text-slate-900">{isZh ? '方法論架構：' : 'Framework: '}</strong>
                <span className="text-slate-700">{summary.signatureFramework}</span>
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="text-xs font-mono uppercase tracking-wider font-bold text-slate-600">
              {isZh ? '規格、伴隨工具與定價假設' : 'Deliverables & Pricing Hypothesis'}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-white border border-slate-200 p-2.5">
                <div className="text-xl font-bold font-mono text-slate-900">{summary.chapterCount}</div>
                <div className="text-[11px] text-slate-600">{isZh ? '章節數' : 'Chapters'}</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 p-2.5">
                <div className="text-xl font-bold font-mono text-slate-900">
                  {summary.totalTargetWords.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-600">{isZh ? '目標總字數' : 'Target Words'}</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 p-2.5">
                <div className="text-lg font-bold font-mono text-teal-800">
                  ${summary.pricingHypothesis.intro}/${summary.pricingHypothesis.regular}/${summary.pricingHypothesis.bundle}
                </div>
                <div className="text-[11px] text-slate-600">{isZh ? '測試價區間' : 'Price Ladder'}</div>
              </div>
            </div>

            <div className="text-xs text-slate-700 space-y-1">
              <p>
                <strong>{isZh ? '規劃伴隨工具：' : 'Companion Assets: '}</strong>
                {summary.companionAssets.join(', ')}
              </p>
              <p className="text-slate-600">{summary.pricingHypothesis.note}</p>
              {budgetEstimate && (
                <p className="font-mono text-teal-900">
                  {isZh ? '預估生成用量：' : 'Estimated Run: '}
                  {budgetEstimate.estimatedCallsMin}–{budgetEstimate.estimatedCallsMax} calls ·{' '}
                  {budgetEstimate.freeOnly ? 'FREE-ONLY' : `$${budgetEstimate.estimatedCostUsdMin.toFixed(3)}–$${budgetEstimate.estimatedCostUsdMax.toFixed(3)}`}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Chapter Outline Preview */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-teal-700" />
              <span>{isZh ? '自動編排章節大綱預覽' : 'Proposed Chapter Blueprint'}</span>
            </h2>
            <span className="text-xs font-mono text-slate-500">
              {gateBBlockers.length === 0
                ? isZh
                  ? 'Gate B 條件已滿足'
                  : 'Gate B checks ready'
                : `${gateBBlockers.length} ${isZh ? '項商業 Gate B 提醒' : 'Gate B notice(s)'}`}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {summary.chapterPreviews.map((ch) => (
              <div key={ch.order} className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1">
                <div className="flex items-center justify-between text-xs font-mono text-slate-500">
                  <span>CH {ch.order}</span>
                  <span>~{ch.targetWordCount} words</span>
                </div>
                <div className="text-sm font-bold text-slate-900 line-clamp-2">{ch.title}</div>
                <div className="text-xs text-teal-800">{ch.deliverable}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Collapsible Advanced Edit & Expert Stage Jump */}
      {advancedOpen && (
        <section className="lab-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">
              {isZh ? '進階編輯（選填：覆寫自動企劃或補充作者真實經歷）' : 'Advanced Plan Customization (Optional)'}
            </h2>
            <button
              type="button"
              onClick={handleRefreshBlueprint}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800"
            >
              {isZh ? '依目前設定重整草稿' : 'Re-sync Draft'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="text-xs font-semibold text-slate-700 space-y-1">
              <span>{isZh ? '目標受眾' : 'Target Audience'}</span>
              <input
                type="text"
                value={project.intake.targetAudience}
                onChange={(e) => handleFieldEdit({ targetAudience: e.target.value })}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm"
              />
            </label>

            <label className="text-xs font-semibold text-slate-700 space-y-1">
              <span>
                {isZh
                  ? '作者真實背景／資歷（選填；留空絕不編造）'
                  : 'Creator Experience / Credentials (Optional — never fabricated)'}
              </span>
              <input
                type="text"
                value={project.intake.relevantExperience}
                onChange={(e) => handleFieldEdit({ relevantExperience: e.target.value })}
                placeholder={isZh ? '僅填寫真實資歷，留空將保持誠實未填' : 'Leave blank if unverified'}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm"
              />
            </label>

            <label className="text-xs font-semibold text-slate-700 space-y-1">
              <span>{isZh ? '核心解決問題' : 'Core Problem Solved'}</span>
              <textarea
                value={project.intake.problemsSolved}
                onChange={(e) => handleFieldEdit({ problemsSolved: e.target.value })}
                className="w-full bg-white border border-slate-300 rounded-lg text-sm"
              />
            </label>

            <label className="text-xs font-semibold text-slate-700 space-y-1">
              <span>{isZh ? '預期轉變結果' : 'Desired Transformation'}</span>
              <textarea
                value={project.intake.desiredTransformation}
                onChange={(e) => handleFieldEdit({ desiredTransformation: e.target.value })}
                className="w-full bg-white border border-slate-300 rounded-lg text-sm"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="font-semibold text-slate-600 flex items-center gap-1">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              {isZh ? '開啟進階專家工作台：' : 'Open Expert Stage:'}
            </span>
            {(
              [
                ['project_brief', isZh ? '13 欄簡報' : 'Brief (13 Fields)'],
                ['uvz', 'UVZ'],
                ['transformation_map', isZh ? '轉變地圖' : 'Transformation Map'],
                ['reference_library', isZh ? '文獻庫 (ARCE)' : 'Reference Library'],
                ['product_charter', isZh ? '產品憲章 (Gate B)' : 'Charter (Gate B)'],
                ['outline_builder', isZh ? '大綱微調' : 'Outline Builder'],
              ] as Array<[StageId, string]>
            ).map(([stageId, label]) => (
              <button
                key={stageId}
                type="button"
                onClick={() => onOpenExpertStage(stageId)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-teal-600 font-semibold text-slate-800"
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
