import React, { useMemo, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Square,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Lock,
  Unlock,
  RefreshCw,
  ArrowRight,
  Cpu,
  Server,
  Edit3,
  Save,
} from 'lucide-react';
import type { ChapterOutlineItem, DigitalProductProject } from '../../types/project.ts';
import type { JobBudgetEstimate, WorkerDeploymentStatus } from '../../types/autopilot.ts';
import type { AutopilotJobRecord, AutopilotJobStep } from '../../hooks/useAutopilotJob.ts';
import type { Language } from '../../utils/i18n.ts';
import { countManuscriptWords } from '../../utils/textMetrics.ts';
import { updateChapterDraft } from '../../utils/stageJourney.ts';

interface BuildPageProps {
  project: DigitalProductProject;
  lang: Language;
  job: AutopilotJobRecord | null;
  steps: AutopilotJobStep[];
  workerStatus: WorkerDeploymentStatus | null;
  budgetEstimate: JobBudgetEstimate | null;
  jobBusy: boolean;
  jobError: string;
  isActive: boolean;
  onApplyProject: (nextProject: DigitalProductProject) => void;
  onStartJob: (opts?: { regenerateChapterIds?: string[]; stopAtGate?: 'gateB' | 'gateC' }) => Promise<void>;
  onPauseJob: () => Promise<void>;
  onResumeJob: () => Promise<void>;
  onRetryJob: () => Promise<void>;
  onCancelJob: () => Promise<void>;
  onOpenReviewExport: () => void;
  onOpenPlan: () => void;
}

const STEP_LABELS: Record<string, { en: string; zh: string }> = {
  research_sources: { en: '1. Research & Verify Sources', zh: '1. 來源研究與真實文獻擷取' },
  draft_plan: { en: '2. Synthesize & Confirm Plan', zh: '2. 產品藍圖與大綱定稿' },
  generate_chapters: { en: '3. Write Manuscript Chapters', zh: '3. 逐章撰寫電子書正文' },
  generate_resources: { en: '4. Build Companion Toolkits', zh: '4. 生成伴隨實作工具與工作表' },
  design_brand: { en: '5. Brand & Visual Styling', zh: '5. 品牌色票與出版視覺風格' },
  pricing_sales: { en: '6. Pricing & Sales Copy', zh: '6. 定價假設與銷售文案套件' },
  audit_quality: { en: '7. Quality & Gate C Audit', zh: '7. 品質檢查與 Gate C 待審彙整' },
};

export const BuildPage: React.FC<BuildPageProps> = ({
  project,
  lang,
  job,
  steps,
  workerStatus,
  budgetEstimate,
  jobBusy,
  jobError,
  isActive,
  onApplyProject,
  onStartJob,
  onPauseJob,
  onResumeJob,
  onRetryJob,
  onCancelJob,
  onOpenReviewExport,
  onOpenPlan,
}) => {
  const isZh = lang === 'zh';
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    project.outline[0]?.id || ''
  );
  const [draftText, setDraftText] = useState<string>('');
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);

  const completedChapters = project.outline.filter((c) => c.isCompleted).length;
  const totalChapters = project.outline.length;
  const totalWords = useMemo(
    () =>
      project.outline.reduce(
        (sum, ch) => sum + countManuscriptWords(ch.contentMarkdown || ''),
        0
      ),
    [project.outline]
  );

  const selectedChapter: ChapterOutlineItem | undefined =
    project.outline.find((c) => c.id === selectedChapterId) || project.outline[0];

  const handleToggleLock = (ch: ChapterOutlineItem) => {
    const updatedOutline = project.outline.map((item) =>
      item.id === ch.id ? { ...item, isLocked: !item.isLocked } : item
    );
    onApplyProject({
      ...project,
      updatedAt: new Date().toISOString(),
      outline: updatedOutline,
    });
  };

  const handleBeginEdit = (ch: ChapterOutlineItem) => {
    setSelectedChapterId(ch.id);
    setEditingChapterId(ch.id);
    setDraftText(ch.contentMarkdown || '');
  };

  const handleSaveChapterEdit = (lockAfterSave: boolean) => {
    if (!editingChapterId) return;
    const words = countManuscriptWords(draftText);
    let next = updateChapterDraft(project, editingChapterId, draftText, words);
    if (lockAfterSave) {
      next = {
        ...next,
        outline: next.outline.map((ch) =>
          ch.id === editingChapterId ? { ...ch, isLocked: true } : ch
        ),
      };
    }
    onApplyProject(next);
    setEditingChapterId(null);
  };

  const workerBadgeText = workerStatus
    ? workerStatus.deploymentStatus === 'LOCAL_DEV_WORKER'
      ? isZh
        ? '本機開發背景 Worker (LOCAL_DEV_WORKER)'
        : 'Local Dev Background Worker (LOCAL_DEV_WORKER)'
      : workerStatus.deploymentStatus === 'CLOUD_TASKS_READY'
      ? 'Cloud Tasks Queue Ready'
      : 'BLOCKED_DEPLOYMENT_CONFIG (Missing Cloud Tasks)'
    : isZh
    ? '檢查背景 Worker 狀態中…'
    : 'Checking Worker Adapter…';

  const statusText = (s?: string | null) => {
    if (!s) return isZh ? '尚未啟動產線任務' : 'Ready to run Autopilot pipeline';
    const map: Record<string, { en: string; zh: string }> = {
      queued: { en: 'Queued for background execution…', zh: '排隊啟動中…' },
      researching: { en: 'Researching verified sources…', zh: '檢索真實學術與公開來源中…' },
      drafting_plan: { en: 'Confirming product blueprint…', zh: '定稿產品企劃藍圖中…' },
      waiting_gate_b: { en: 'Paused at Gate B review', zh: '等待 Gate B 策略覆核' },
      generating_chapters: {
        en: `Writing chapters (${completedChapters}/${totalChapters} finished)…`,
        zh: `撰寫章節正文中（已完成 ${completedChapters}/${totalChapters} 章）…`,
      },
      generating_resources: { en: 'Building companion worksheets…', zh: '製作伴隨實作工具與表格中…' },
      designing: { en: 'Configuring brand typography & palette…', zh: '配置品牌排版與色票中…' },
      generating_sales_assets: { en: 'Drafting pricing & sales assets…', zh: '撰寫定價與上市文案中…' },
      auditing: { en: 'Running quality & citation audit…', zh: '執行品質與引用風險稽核中…' },
      waiting_gate_c: { en: 'Build complete — ready for Gate C review', zh: '全自動生成完畢 — 待進入 Gate C 審查' },
      completed: { en: 'Build complete', zh: '已全部完成' },
      paused: { en: 'Paused at durable checkpoint', zh: '已暫停（保留檢查點進度）' },
      retry_wait: { en: 'Rate-limited · retrying automatically', zh: '遭遇速率限制，等待安全重試' },
      blocked_quota: {
        en: 'Blocked: Free-tier quota / budget limit reached (no silent paid upgrade)',
        zh: '已阻擋：免費模型額度或預算上限已達（絕不私自切換付費模型）',
      },
      blocked_evidence: { en: 'Blocked: Source verification required', zh: '已阻擋：須補充來源驗證' },
      failed: { en: 'Stopped with recoverable step error', zh: '步驟失敗（可從檢查點重試）' },
      cancelled: { en: 'Cancelled by user', zh: '使用者已取消任務' },
    };
    return (map[s] ? (isZh ? map[s].zh : map[s].en) : s);
  };

  const canPause = isActive;
  const canResume =
    job &&
    (job.status === 'paused' ||
      job.status === 'waiting_gate_b' ||
      job.status === 'retry_wait' ||
      job.status === 'blocked_quota' ||
      job.status === 'blocked_evidence');
  const canRetry = job && (job.status === 'failed' || job.status === 'blocked_quota' || job.status === 'retry_wait');
  const canCancel = job && (isActive || job.status === 'paused' || job.status === 'waiting_gate_b');

  return (
    <div className="w-full space-y-5 pb-4">
      {/* Job Control & Telemetry Deck */}
      <section className="lab-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-wider font-semibold text-teal-800">
              <Server className="w-4 h-4" />
              <span>{isZh ? '階段 3 · 耐用型自動產線執行引擎' : 'Stage 3 · Durable Autopilot Builder'}</span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300">
                {workerBadgeText}
              </span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{statusText(job?.status)}</h1>
            <p className="text-xs font-mono text-slate-600">
              {isZh ? '章節進度：' : 'Chapters: '}
              {completedChapters}/{totalChapters} · {totalWords.toLocaleString()}{' '}
              {isZh ? '字' : 'words'} ·{' '}
              {(project.aiSettings.provider || 'gemini').toUpperCase()}:{' '}
              {project.aiSettings.defaultModel}
              {project.aiSettings.freeOnly ? ' · FREE-ONLY' : ''}
              {job?.usageTotals ? ` · ${job.usageTotals.totalTokens.toLocaleString()} tokens ($${job.usageTotals.estimatedCostUsd.toFixed(4)})` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {(!job || job.status === 'cancelled' || job.status === 'completed' || job.status === 'waiting_gate_c') && (
              <button
                type="button"
                disabled={jobBusy}
                onClick={() => void onStartJob({ stopAtGate: 'gateC' })}
                className="px-4 py-2.5 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-sm font-bold flex items-center gap-2"
              >
                {jobBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                <span>
                  {job
                    ? isZh
                      ? '接續生成未鎖定項目'
                      : 'Build Remaining Unlocked'
                    : isZh
                    ? '立即啟動全自動生成'
                    : 'Start Full Autopilot Build'}
                </span>
              </button>
            )}

            {canPause && (
              <button
                type="button"
                disabled={jobBusy}
                onClick={() => void onPauseJob()}
                className="px-4 py-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-sm font-semibold flex items-center gap-1.5"
              >
                <Pause className="w-4 h-4" />
                <span>{isZh ? '暫停任務' : 'Pause'}</span>
              </button>
            )}

            {canResume && (
              <button
                type="button"
                disabled={jobBusy}
                onClick={() => void onResumeJob()}
                className="px-4 py-2.5 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-sm font-semibold flex items-center gap-1.5"
              >
                <Play className="w-4 h-4" />
                <span>{isZh ? '從檢查點續跑' : 'Resume'}</span>
              </button>
            )}

            {canRetry && (
              <button
                type="button"
                disabled={jobBusy}
                onClick={() => void onRetryJob()}
                className="px-4 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{isZh ? '重試失敗步驟' : 'Retry Failed Step'}</span>
              </button>
            )}

            {canCancel && (
              <button
                type="button"
                disabled={jobBusy}
                onClick={() => void onCancelJob()}
                className="px-3.5 py-2.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-900 text-sm font-semibold flex items-center gap-1.5"
              >
                <Square className="w-4 h-4" />
                <span>{isZh ? '取消' : 'Cancel'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenReviewExport}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center gap-1.5"
            >
              <span>{isZh ? '前往審查與匯出 →' : 'Review & Export →'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(jobError || job?.errorMessage) && (
          <div role="alert" className="rounded-lg bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-950 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{job?.errorCode || 'Notice'}</p>
                <p>{jobError || job?.errorMessage}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPlan}
              className="text-xs font-semibold underline"
            >
              {isZh ? '返回 Plan 檢查設定' : 'Inspect Plan'}
            </button>
          </div>
        )}

        {budgetEstimate && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Cpu className="w-3.5 h-3.5 text-teal-700" />
              {budgetEstimate.note}
            </span>
            <span className="font-mono">
              {budgetEstimate.estimatedCallsMin}–{budgetEstimate.estimatedCallsMax} requests
            </span>
          </div>
        )}

        {/* 7 Durable Server Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 pt-1">
          {Object.entries(STEP_LABELS).map(([key, label]) => {
            const stepRecord = steps.find((s) => s.stepKey === key);
            const st = stepRecord?.status || 'pending';
            const tone =
              st === 'completed' || st === 'skipped_locked'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : st === 'running'
                ? 'bg-sky-50 border-sky-400 text-sky-950'
                : st === 'failed'
                ? 'bg-rose-50 border-rose-300 text-rose-950'
                : 'bg-white border-slate-200 text-slate-700';

            return (
              <div key={key} className={`rounded-lg border p-3 space-y-1 ${tone}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-mono uppercase font-semibold">{st}</span>
                  {st === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  ) : st === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 text-sky-700 animate-spin shrink-0" />
                  ) : st === 'failed' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                  ) : null}
                </div>
                <div className="text-xs font-bold leading-snug">{isZh ? label.zh : label.en}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Non-blocking Chapter Progress, Lock Protection & Inline Editor */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 lab-panel p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h2 className="text-base font-bold text-slate-900">
              {isZh ? '章節即時產出與鎖定保護' : 'Chapter Output & Lock Protection'}
            </h2>
            <span className="text-xs text-slate-500">
              {isZh ? '鎖定章節不會被覆寫' : 'Locked chapters are preserved'}
            </span>
          </div>

          <div className="space-y-2.5">
            {project.outline.map((ch) => {
              const words = countManuscriptWords(ch.contentMarkdown || '');
              const selected = selectedChapter?.id === ch.id;
              return (
                <div
                  key={ch.id}
                  className={`rounded-xl border p-3.5 space-y-2 ${
                    selected ? 'border-teal-500 bg-teal-50/30' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChapterId(ch.id);
                        setEditingChapterId(null);
                      }}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-xs font-mono text-slate-500">
                        CH {ch.order} · {words}/{ch.targetWordCount} words
                      </div>
                      <div className="text-sm font-bold text-slate-900 truncate">{ch.title}</div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLock(ch)}
                        title={ch.isLocked ? 'Unlock chapter' : 'Lock chapter'}
                        aria-label={`${ch.isLocked ? 'Unlock' : 'Lock'} ${ch.title}`}
                        className={`p-1.5 rounded-lg border text-xs ${
                          ch.isLocked
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {ch.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBeginEdit(ch)}
                        aria-label={`Edit ${ch.title}`}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={jobBusy || ch.isLocked || isActive}
                        onClick={() => void onStartJob({ regenerateChapterIds: [ch.id] })}
                        title={ch.isLocked ? 'Unlock to regenerate' : 'Regenerate this chapter'}
                        aria-label={`Regenerate ${ch.title}`}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-teal-800 disabled:opacity-40"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="xl:col-span-7 lab-panel p-5 space-y-3">
          {selectedChapter ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs font-mono text-slate-500">
                    {isZh ? `第 ${selectedChapter.order} 章` : `Chapter ${selectedChapter.order}`} ·{' '}
                    {selectedChapter.isLocked ? (isZh ? '已鎖定' : 'Locked') : isZh ? '未鎖定' : 'Editable'}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">{selectedChapter.title}</h2>
                </div>
                {editingChapterId === selectedChapter.id ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveChapterEdit(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800"
                    >
                      {isZh ? '儲存草稿' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveChapterEdit(true)}
                      className="px-3 py-1.5 rounded-lg bg-teal-800 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isZh ? '儲存並鎖定章節' : 'Save & Lock'}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleBeginEdit(selectedChapter)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{isZh ? '即時編輯本章' : 'Edit Chapter'}</span>
                  </button>
                )}
              </div>

              {editingChapterId === selectedChapter.id ? (
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  rows={16}
                  className="w-full bg-white border border-slate-300 rounded-lg font-mono text-sm leading-relaxed"
                />
              ) : selectedChapter.contentMarkdown?.trim() ? (
                <article className="prose prose-slate max-w-none text-sm whitespace-pre-wrap leading-relaxed bg-slate-50/60 border border-slate-200 rounded-xl p-4 max-h-[540px] overflow-y-auto">
                  {selectedChapter.contentMarkdown}
                </article>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600">
                  {isZh
                    ? '本章尚未生成內容。啟動 Autopilot 產線或直接點擊上方「即時編輯本章」開始撰寫。'
                    : 'This chapter has no generated prose yet. Start Autopilot or click Edit Chapter to write manually.'}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-600">
              {isZh ? '尚未建立章節大綱。' : 'No chapters configured yet.'}
            </p>
          )}
        </div>
      </section>
    </div>
  );
};
