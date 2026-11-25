import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_PROJECT } from '../data/demoProject.ts';
import { synthesizeAutopilotPlanDraft } from './autopilotPlanning.ts';
import { buildReviewInbox, applySafeFixes } from './reviewInbox.ts';

test('buildReviewInbox prioritizes BLOCKER > MAJOR > MINOR and groups chapter defects cleanly', () => {
  const base = structuredClone(BLANK_PROJECT);
  const { project: planned } = synthesizeAutopilotPlanDraft(base);
  planned.outline = planned.outline.map((ch, idx) => ({
    ...ch,
    contentMarkdown:
      idx === 0
        ? 'Placeholder line:\nTODO:\n\nSubstantive operational guidance explaining baseline checklists and review metrics across multiple steps for operators.'
        : 'Short draft.',
    actualWordCount: 999, // Intentional drift
    isCompleted: idx === 0,
  }));
  planned.charter.explicitDisclaimers = [];
  planned.pricingReport.marketComparisonSummary = '';

  const items = buildReviewInbox(planned);
  assert.ok(items.length > 0);
  const severities = items.map((i) => i.severity);
  const firstMajor = severities.indexOf('MAJOR');
  const lastBlocker = severities.lastIndexOf('BLOCKER');
  if (firstMajor !== -1 && lastBlocker !== -1) {
    assert.ok(lastBlocker < firstMajor);
  }
  const shortItem = items.find((i) => i.id === 'inbox-short-chapters');
  assert.ok(shortItem && (shortItem.count || 0) >= 5);
});

test('applySafeFixes fixes word counts, disclaimers, and trivial placeholder lines without fabricating citations or approving gates', () => {
  const base = structuredClone(BLANK_PROJECT);
  const { project: planned } = synthesizeAutopilotPlanDraft(base);
  planned.workflow.gates.gateA.isApproved = false;
  planned.workflow.gates.gateB.isApproved = false;
  planned.workflow.gates.gateC.isApproved = false;
  planned.referenceLibrary.cards = [];
  planned.charter.explicitDisclaimers = [];
  planned.pricingReport.marketComparisonSummary = '';
  planned.outline[0].contentMarkdown =
    'TODO:\n\nReal paragraph with concrete actionable guidance on structuring weekly checklists and reviewing measurable outputs across teams.\n\n[SOURCE NEEDED]';
  planned.outline[0].actualWordCount = 500;

  const result = applySafeFixes(planned);

  assert.ok(result.appliedFixes.length >= 3);
  assert.equal(result.project.workflow.gates.gateA.isApproved, false);
  assert.equal(result.project.workflow.gates.gateB.isApproved, false);
  assert.equal(result.project.workflow.gates.gateC.isApproved, false);
  assert.equal(result.project.referenceLibrary.cards.length, 0);
  // Must NOT delete [SOURCE NEEDED] warnings
  const fixedMd = result.project.outline[0].contentMarkdown || '';
  assert.ok(fixedMd.includes('[SOURCE NEEDED]'));
  // Must strip standalone TODO: line
  assert.ok(!/^TODO:$/m.test(fixedMd));
  // Word counts synced accurately
  assert.ok((result.project.outline[0].actualWordCount || 0) < 500);
  assert.ok(result.project.charter.explicitDisclaimers.length >= 1);
  assert.ok(result.skippedReasons.length >= 2);
});
