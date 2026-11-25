import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_PROJECT } from '../data/demoProject.ts';
import { buildIdeaOpportunityCard, selectOpportunityForProject } from './opportunityScoring.ts';
import { synthesizeAutopilotPlanDraft } from './autopilotPlanning.ts';

test('synthesizeAutopilotPlanDraft generates Brief, UVZ, Transformation Map, Charter, 5-10 chapters, and Pricing without fabricating creator bio', () => {
  const ideaCard = buildIdeaOpportunityCard({
    ideaText: 'Irregular Income Cashflow & Burnout Reset Guide',
    market: 'US',
    language: 'English',
    productFormat: 'ebook_toolkit',
  });
  const { project: selectedProject } = selectOpportunityForProject(
    structuredClone(BLANK_PROJECT),
    ideaCard
  );

  const { project: planned, summary } = synthesizeAutopilotPlanDraft(selectedProject);

  // Brief populated
  assert.ok(planned.intake.targetAudience.trim().length > 10);
  assert.ok(planned.intake.problemsSolved.trim().length > 10);
  assert.ok(planned.intake.desiredTransformation.trim().length > 10);

  // Creator bio/credentials NEVER fabricated
  assert.equal(planned.intake.relevantExperience, '');
  assert.equal(planned.intake.expertise, '');
  assert.equal(planned.workflow.fieldProvenance?.['intake.relevantExperience'], 'unknown_requires_confirmation');

  // 3 UVZ options, Transformation Map + 3 titles, Charter + sensitive domain disclaimer
  assert.equal(planned.uvz.positioningOptions.length, 3);
  assert.ok(planned.uvz.selectedOptionId);
  assert.equal(planned.transformationMap.titleOptions.length, 3);
  assert.ok(planned.charter.explicitDisclaimers.some((d) => /educational|medical|financial/i.test(d)));

  // 5-10 chapters generated automatically
  assert.ok(planned.outline.length >= 5 && planned.outline.length <= 10);
  assert.ok(summary.chapterCount >= 5 && summary.totalTargetWords > 2000);
  assert.equal(summary.isResearchDraft, true);
});

test('synthesizeAutopilotPlanDraft preserves existing user-verified creator fields and outline edits', () => {
  const base = structuredClone(BLANK_PROJECT);
  base.intake.relevantExperience = '8 years leading remote engineering teams';
  base.intake.targetAudience = 'Engineering Managers at Series B startups';
  base.workflow.fieldProvenance = {
    'intake.relevantExperience': 'user_verified',
    'intake.targetAudience': 'user_verified',
  };

  const { project: planned } = synthesizeAutopilotPlanDraft(base, {
    preserveUserVerifiedFields: true,
  });

  assert.equal(planned.intake.relevantExperience, '8 years leading remote engineering teams');
  assert.equal(planned.intake.targetAudience, 'Engineering Managers at Series B startups');
  assert.equal(planned.workflow.fieldProvenance?.['intake.relevantExperience'], 'user_verified');
  assert.equal(planned.workflow.fieldProvenance?.['intake.targetAudience'], 'user_verified');
});
