import type { JobStepContext, StepExecutionResult } from './researchSourcesStep.ts';
import type { DigitalProductProject, SalesAssets } from '../../../src/types/project.ts';

function extractJsonObj(raw: string): Record<string, any> {
  const cleaned = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Pricing/sales AI response did not return JSON.');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

export async function runPricingSalesStep(ctx: JobStepContext): Promise<StepExecutionResult> {
  const project = ctx.getProject();
  const isZh = /chinese|中文/i.test(project.preferences.language || '');
  const outputLang = isZh ? 'Traditional Chinese (繁體中文)' : 'English';

  const systemInstruction =
    'You are an honest digital product launch strategist. Output valid JSON only. Never invent fake buyer testimonials, fabricated revenue figures, or outcome guarantees. Treat pricing as a test hypothesis.';

  const userPrompt = `Generate commercial launch pricing rationale and truthful storefront sales copy in ${outputLang}:
- Product Title: ${project.charter.productTitle || project.name}
- Subtitle: ${project.charter.subtitle || ''}
- Target Audience: ${project.charter.targetAudience || project.intake.targetAudience}
- Core Problem: ${project.charter.primaryProblemSolved || project.intake.problemsSolved}
- Signature Framework: ${project.charter.signatureFramework}
- Chapters: ${project.outline.map((c) => c.title).join(' | ')}
- Companion Resources: ${project.resources.map((r) => r.title).join(' | ')}
- Current Test Price Ladder: Intro $${project.pricingReport.introductoryPrice || 15}, Regular $${project.pricingReport.regularPrice || 29}, Bundle $${project.pricingReport.bundlePrice || 49}

Return valid JSON:
{
  "rationale": "2-sentence pricing hypothesis rationale noting validation assumptions",
  "salesPageHeadline": "Clear outcome-focused headline without false guarantees",
  "salesPageSubheadline": "Specific buyer + format subheadline",
  "heroPitch": "3-sentence transparent product overview",
  "productDescriptionBullets": ["4 concrete deliverables inside this bundle"],
  "targetBuyerNotice": "Who this kit fits best",
  "notForBuyerNotice": "Who should skip it (scope honesty)",
  "faqList": [
    {"question": "What format is included?", "answer": "Clear answer"},
    {"question": "Does this guarantee results?", "answer": "Honest educational scope answer"},
    {"question": "How long does implementation take?", "answer": "Realistic pacing answer"}
  ],
  "socialPosts": [
    {"platform": "LinkedIn", "postText": "Practical educational launch note"}
  ]
}`;

  const aiRes = await ctx.executeAi({
    userId: ctx.userId,
    projectId: project.projectId,
    aiSettings: project.aiSettings,
    systemInstruction,
    userPrompt,
    wantsJson: true,
  });

  const parsed = extractJsonObj(aiRes.content);
  const nextPricing = {
    ...project.pricingReport,
    introductoryPrice: project.pricingReport.introductoryPrice || 15,
    regularPrice: project.pricingReport.regularPrice || 29,
    bundlePrice: project.pricingReport.bundlePrice || 49,
    currency: project.pricingReport.currency || 'USD',
    rationale: String(parsed.rationale || project.pricingReport.rationale || '').trim(),
    marketComparisonSummary:
      project.pricingReport.marketComparisonSummary ||
      'Proposed price tiers remain validation hypotheses until storefront testing.',
  };

  const nextSales: SalesAssets = {
    ...project.salesAssets,
    salesPageHeadline: String(parsed.salesPageHeadline || project.charter.productTitle || project.name).trim(),
    salesPageSubheadline: String(parsed.salesPageSubheadline || project.charter.subtitle || '').trim(),
    heroPitch: String(parsed.heroPitch || project.charter.centralPromise || '').trim(),
    productDescriptionBullets: Array.isArray(parsed.productDescriptionBullets) && parsed.productDescriptionBullets.length
      ? parsed.productDescriptionBullets.map((x: unknown) => String(x).trim()).filter(Boolean)
      : project.outline.slice(0, 4).map((c) => c.practicalDeliverable),
    targetBuyerNotice: String(parsed.targetBuyerNotice || project.charter.targetAudience || '').trim(),
    notForBuyerNotice: String(
      parsed.notForBuyerNotice ||
        'Not intended for readers seeking individualized professional diagnosis or guaranteed financial outcomes.'
    ).trim(),
    faqList:
      Array.isArray(parsed.faqList) && parsed.faqList.length
        ? parsed.faqList.map((f: any) => ({
            question: String(f?.question || '').trim(),
            answer: String(f?.answer || '').trim(),
          }))
        : project.salesAssets.faqList,
    socialPosts:
      Array.isArray(parsed.socialPosts) && parsed.socialPosts.length
        ? parsed.socialPosts.map((s: any) => ({
            platform: String(s?.platform || 'LinkedIn').trim(),
            postText: String(s?.postText || '').trim(),
          }))
        : project.salesAssets.socialPosts,
  };

  const nextProject: DigitalProductProject = {
    ...project,
    updatedAt: new Date().toISOString(),
    pricingReport: nextPricing,
    salesAssets: nextSales,
    workflow: {
      ...project.workflow,
      stageStatuses: {
        ...project.workflow.stageStatuses,
        pricing_launch: 'COMPLETED',
      },
    },
  };

  await ctx.saveCheckpoint(nextProject, {
    checkpointRef: `pricing_sales_ready`,
    usageDelta: {
      calls: 1,
      promptTokens: aiRes.promptTokens,
      completionTokens: aiRes.completionTokens,
      totalTokens: aiRes.totalTokens,
      estimatedCostUsd: aiRes.estimatedCostUsd,
    },
  });

  return {
    checkpointRef: 'pricing_sales_ready',
    output: {
      headline: nextSales.salesPageHeadline,
      regularPrice: nextPricing.regularPrice,
      currency: nextPricing.currency,
    },
    provider: aiRes.provider,
    model: aiRes.model,
    usage: {
      promptTokens: aiRes.promptTokens,
      completionTokens: aiRes.completionTokens,
      totalTokens: aiRes.totalTokens,
      estimatedCostUsd: aiRes.estimatedCostUsd,
    },
  };
}
