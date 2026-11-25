import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Download,
  Archive,
  Wrench,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Lock,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import type { DigitalProductProject, StageId } from '../../types/project.ts';
import type { Language } from '../../utils/i18n.ts';
import { buildReviewInbox, applySafeFixes } from '../../utils/reviewInbox.ts';
import { approveGate, gateIssues } from '../../utils/gatePolicy.ts';
import { verifyProjectReferences } from '../../services/referenceVerification.ts';
import { sanitizeProjectForStorage } from '../../utils/projectStorage.ts';
import { compileStyledHtml, compileManuscriptMarkdown } from '../../utils/markdownCompiler.ts';
import { apiFetch } from '../../services/apiClient.ts';

interface ReviewExportPageProps {
  project: DigitalProductProject;
  lang: Language;
  onApplyProject: (nextProject: DigitalProductProject) => void;
  onOpenExpertStage: (stage: StageId | 'export_center') => void;
}

export const ReviewExportPage: React.FC<ReviewExportPageProps> = ({
  project,
  lang,
  onApplyProject,
  onOpenExpertStage,
}) => {
  const isZh = lang === 'zh';
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    project.outline[0]?.id || ''
  );
  const [previewMode, setPreviewMode] = useState<'chapter' | 'html'>('chapter');
  const [fixSummary, setFixSummary] = useState<{
    applied: string[];
    skipped: string[];
  } | null>(null);
  const [verifyingGateC, setVerifyingGateC] = useState(false);
  const [gateError, setGateError] = useState('');
  const [exportingMode, setExportingMode] = useState<'buyer_bundle' | 'author_review' | null>(null);
  const [exportStatus, setExportStatus] = useState('');

  const inboxItems = useMemo(() => buildReviewInbox(project), [project]);
  const blockersCount = inboxItems.filter((i) => i.severity === 'BLOCKER').length;
  const majorsCount = inboxItems.filter((i) => i.severity === 'MAJOR').length;
  const minorsCount = inboxItems.filter((i) => i.severity === 'MINOR').length;

  const gateCBlockers = useMemo(() => gateIssues(project, 'gateC'), [project]);
  const buyerBundleUnlocked =
    gateCBlockers.length === 0 && Boolean(project.workflow.gates.gateC.isApproved);

  const activeChapter =
    project.outline.find((c) => c.id === selectedChapterId) || project.outline[0];

  const styledPreviewHtml = useMemo(
    () => (previewMode === 'html' ? compileStyledHtml(project) : ''),
    [previewMode, project]
  );

  const handleAcceptSafeFixes = () => {
    const result = applySafeFixes(project);
    if (result.appliedFixes.length > 0) {
      onApplyProject(result.project);
    }
    setFixSummary({
      applied: result.appliedFixes.map((f) => f.description),
      skipped: result.skippedReasons,
    });
  };

  const handleApproveGateC = async () => {
    if (verifyingGateC) return;
    setVerifyingGateC(true);
    setGateError('');
    try {
      const issues = gateIssues(project, 'gateC');
      if (issues.length > 0) {
        setGateError(issues[0]);
        return;
      }
      const refCheck = await verifyProjectReferences(project);
      if (!refCheck.valid) {
        setGateError(refCheck.message);
        return;
      }
      onApplyProject(approveGate(project, 'gateC'));
    } catch (err: any) {
      setGateError(err?.message || 'Gate C verification failed.');
    } finally {
      setVerifyingGateC(false);
    }
  };

  const handleDownloadZip = async (mode: 'buyer_bundle' | 'author_review') => {
    if (mode === 'buyer_bundle' && !buyerBundleUnlocked) return;
    setExportingMode(mode);
    setGateError('');
    setExportStatus('');
    try {
      const response = await apiFetch('/api/projects/export-bundle', {
        method: 'POST',
        body: JSON.stringify({
          project: sanitizeProjectForStorage(project),
          mode,
        }),
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `Export failed (${response.status}).`);
      }

      const blob = await response.blob();
      const slug =
        (project.charter.productTitle || project.name || 'digital-product')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'digital-product';
      const filename = `${slug}-${mode === 'buyer_bundle' ? 'learning-bundle' : 'author-review'}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportStatus(
        isZh
          ? `已成功下載 ${filename}`
          : `Downloaded ${filename}`
      );
    } catch (err: any) {
      setGateError(err?.message || 'Bundle export failed.');
    } finally {
      setExportingMode(null);
    }
  };

  const handleDownloadQuickMarkdown = () => {
    const md = compileManuscriptMarkdown(project);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `manuscript-${project.projectId}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const severityBadge = (sev: 'BLOCKER' | 'MAJOR' | 'MINOR') => {
    if (sev === 'BLOCKER') return 'bg-rose-100 text-rose-900 border-rose-300';
    if (sev === 'MAJOR') return 'bg-amber-100 text-amber-950 border-amber-300';
    return 'bg-slate-100 text-slate-800 border-slate-300';
  };

  return (
    <div className="w-full space-y-5 pb-4">
      {/* Top Export Separation Banner */}
      <section className="lab-panel p-5 sm:p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider font-semibold text-teal-800">
            <ShieldCheck className="w-4 h-4" />
            <span>{isZh ? '階段 4 · 成品閱讀預覽、審核清單與安全匯出' : 'Stage 4 · Review & Export'}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">
            {project.charter.productTitle || project.name}
          </h1>
          <p className="text-sm text-slate-600">
            {buyerBundleUnlocked
              ? isZh
                ? '所有商業品質與來源驗證皆已核准，可下載商業買家學習套件。'
                : 'Gate A, Gate B, source checks, and Gate C pass — Commercial Buyer Learning Bundle unlocked.'
              : isZh
              ? '目前僅開放「作者審查草稿 ZIP」；商業買家套件須先完成右側 BLOCKER 檢查與 Gate C 人工簽署。'
              : 'Author Review Draft ZIP is unlocked. Commercial Buyer Bundle requires zero blockers and explicit Gate C approval.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={exportingMode !== null}
            onClick={() => void handleDownloadZip('author_review')}
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold flex items-center gap-2"
          >
            {exportingMode === 'author_review' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Archive className="w-4 h-4 text-slate-700" />
            )}
            <span>{isZh ? '下載作者審查草稿 (.ZIP)' : 'Author Review Draft (.ZIP)'}</span>
          </button>

          <button
            type="button"
            disabled={!buyerBundleUnlocked || exportingMode !== null}
            onClick={() => void handleDownloadZip('buyer_bundle')}
            className={`px-5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 ${
              buyerBundleUnlocked
                ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-sm'
                : 'bg-slate-200 text-slate-600 border border-slate-300'
            }`}
          >
            {exportingMode === 'buyer_bundle' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : buyerBundleUnlocked ? (
              <Download className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>{isZh ? '下載商業買家套件 (.ZIP)' : 'Commercial Buyer Bundle (.ZIP)'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadQuickMarkdown}
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800"
          >
            Markdown
          </button>

          <button
            type="button"
            onClick={() => onOpenExpertStage('export_center')}
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 flex items-center gap-1"
          >
            <span>{isZh ? '完整檔案下載頁' : 'Full Export Center'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {gateError && (
        <p role="alert" className="p-3.5 rounded-lg bg-rose-50 text-rose-900 border border-rose-200 text-sm font-medium">
          {gateError}
        </p>
      )}
      {exportStatus && (
        <p role="status" className="p-3.5 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 text-sm font-medium">
          {exportStatus}
        </p>
      )}

      {/* Split Reader Preview + Prioritized Review Inbox */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Reader Preview */}
        <section className="xl:col-span-6 lab-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Eye className="w-4 h-4 text-teal-700" />
              <span>{isZh ? '買家閱讀預覽' : 'Reader Preview'}</span>
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewMode('chapter')}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  previewMode === 'chapter'
                    ? 'bg-teal-800 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {isZh ? '章節檢視' : 'Chapters'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('html')}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  previewMode === 'html'
                    ? 'bg-teal-800 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {isZh ? '排版書籍預覽' : 'Styled E-Book'}
              </button>
            </div>
          </div>

          {previewMode === 'chapter' ? (
            <div className="space-y-3">
              <select
                aria-label={isZh ? '選擇預覽章節' : 'Select chapter to preview'}
                value={activeChapter?.id || ''}
                onChange={(e) => setSelectedChapterId(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 text-sm font-medium"
              >
                {project.outline.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.order}. {ch.title} ({ch.actualWordCount || 0} words)
                  </option>
                ))}
              </select>
              <article className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm whitespace-pre-wrap leading-relaxed max-h-[540px] overflow-y-auto">
                {activeChapter?.contentMarkdown?.trim() ||
                  (isZh ? '本章尚無正文內容。' : 'No prose generated for this chapter yet.')}
              </article>
              <div className="text-xs text-slate-600">
                <strong>{isZh ? '伴隨實作資源：' : 'Companion Resources: '}</strong>
                {project.resources.length > 0
                  ? project.resources.map((r) => r.title).join(' · ')
                  : isZh
                  ? '尚未建立'
                  : 'None yet'}
              </div>
            </div>
          ) : (
            <iframe
              title={isZh ? '精裝書籍預覽' : 'Styled E-Book Preview'}
              className="export-preview"
              sandbox="allow-scripts"
              srcDoc={styledPreviewHtml}
            />
          )}
        </section>

        {/* Right: Prioritized Review Inbox */}
        <section className="xl:col-span-6 lab-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isZh ? '審核待辦清單 (Review Inbox)' : 'Prioritized Review Inbox'}
              </h2>
              <p className="text-xs font-mono text-slate-600 mt-0.5">
                {blockersCount} BLOCKER · {majorsCount} MAJOR · {minorsCount} MINOR
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAcceptSafeFixes}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5"
              >
                <Wrench className="w-3.5 h-3.5 text-teal-700" />
                <span>{isZh ? '套用安全自動修正' : 'Accept Safe Fixes'}</span>
              </button>

              <button
                type="button"
                disabled={verifyingGateC || gateCBlockers.length > 0 || project.workflow.gates.gateC.isApproved}
                onClick={() => void handleApproveGateC()}
                className="px-4 py-2 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold flex items-center gap-1.5 disabled:bg-slate-200 disabled:text-slate-600"
              >
                {verifyingGateC ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {project.workflow.gates.gateC.isApproved
                    ? isZh
                      ? '已核准 Gate C'
                      : 'Gate C Approved'
                    : isZh
                    ? '明確簽署 Gate C 開放商業匯出'
                    : 'Approve for Buyer Export (Gate C)'}
                </span>
              </button>
            </div>
          </div>

          {fixSummary && (
            <div className="rounded-lg bg-teal-50/70 border border-teal-200 p-3 text-xs space-y-1">
              <p className="font-bold text-teal-950">
                {fixSummary.applied.length > 0
                  ? isZh
                    ? `已套用 ${fixSummary.applied.length} 項安全修正：`
                    : `Applied ${fixSummary.applied.length} safe fix(es):`
                  : isZh
                  ? '目前沒有可安全自動修正的項目。'
                  : 'No safe auto-fixes needed.'}
              </p>
              {fixSummary.applied.map((line, i) => (
                <p key={i} className="text-teal-900">
                  • {line}
                </p>
              ))}
              {fixSummary.skipped.map((reason, i) => (
                <p key={`s-${i}`} className="text-slate-600">
                  • {reason}
                </p>
              ))}
            </div>
          )}

          {inboxItems.length === 0 ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 text-sm text-emerald-950 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <span>
                {isZh
                  ? '審核待辦已清空，所有商業出版條件皆已滿足。'
                  : 'Review Inbox is clear — all publication requirements and Gate C sign-off are satisfied.'}
              </span>
            </div>
          ) : (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {inboxItems.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${severityBadge(
                          item.severity
                        )}`}
                      >
                        {item.severity}
                      </span>
                      <span className="text-xs font-bold text-slate-900">{item.category}</span>
                    </div>
                    {item.autoFixable && (
                      <span className="text-[11px] font-mono text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                        {isZh ? '可安全修正' : 'Safe Auto-Fix'}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-slate-800">{item.whatHappened}</p>
                  <p className="text-xs text-slate-600">
                    <strong>{isZh ? '影響：' : 'Impact: '}</strong>
                    {item.impact}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-slate-700">
                      <strong>{isZh ? '建議處理：' : 'Action: '}</strong>
                      {item.safeFixSuggestion}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenExpertStage(item.targetStage)}
                      className="text-teal-800 hover:text-teal-950 font-semibold underline shrink-0"
                    >
                      {isZh ? '前往對應工具修復 →' : 'Open Stage →'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
