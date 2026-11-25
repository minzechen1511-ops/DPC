import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_PROJECT } from '../data/demoProject.ts';
import type { MarketplaceObservation } from '../types/project.ts';
import {
  buildIdeaOpportunityCard,
  buildOpportunityCards,
  selectOpportunityForProject,
} from './opportunityScoring.ts';

function makeQualifiedObs(overrides: Partial<MarketplaceObservation>): MarketplaceObservation {
  const now = new Date().toISOString();
  return {
    id: 'obs-1',
    marketplace: 'Apple Books',
    collector: 'apple-chart-v1',
    sourceURL: 'https://rss.applemarketingtools.com/api/v2/us/books/top-paid/100/books.json',
    productURL: 'https://books.apple.com/us/book/solo-consultant-client-delivery-system/id123456',
    productTitle: 'Solo Consultant Client Delivery System',
    sellerOrAuthor: 'Studio Research',
    currentPrice: 14.99,
    currency: 'USD',
    observedRank: 4,
    reviewCount: 42,
    rating: 4.8,
    category: 'Business & Personal Finance',
    productFormat: 'ebook_toolkit',
    observedAt: now,
    dataAsOfDate: now,
    evidenceLevel: 'VERIFIED_RANKING',
    evidenceExcerpt: 'Ranked #4 in Apple Books US Top Paid Business chart snapshot.',
    acquisitionMethod: 'live_collector',
    dataLimitations: 'Chart rank reflects storefront visibility only.',
    isSample: false,
    ...overrides,
  };
}

test('buildOpportunityCards produces 5-8 distinct cards and labels empty/sample evidence strictly as Hypothesis', () => {
  const cards = buildOpportunityCards({
    observations: [],
    market: 'US',
    language: 'English',
    productFormat: 'ebook_toolkit',
  });

  assert.ok(cards.length >= 5 && cards.length <= 8);
  const titles = new Set(cards.map((c) => c.title.toLowerCase()));
  assert.equal(titles.size, cards.length);
  for (const card of cards) {
    assert.equal(card.reliabilityLevel, 'Hypothesis');
    assert.equal(card.demandEvidenceStrength, 0);
    assert.equal(card.isResearchDraftOnly, true);
    assert.ok(card.productOpportunityFit >= 45);
  }
});

test('buildOpportunityCards deduplicates same evidenceChainId and ranks live evidence above Hypothesis drafts', () => {
  const chainObs1 = makeQualifiedObs({
    id: 'obs-chain-a1',
    evidenceChainId: 'chain-alpha',
    marketplace: 'Apple Books',
    collector: 'apple-chart-v1',
    sourceURL: 'https://rss.applemarketingtools.com/api/v2/us/books/top-paid/100/books.json',
    productURL: 'https://books.apple.com/us/book/solo-consultant-client-delivery-system/id123456',
  });
  const chainObs2 = makeQualifiedObs({
    id: 'obs-chain-a2',
    evidenceChainId: 'chain-alpha',
    marketplace: 'Amazon Kindle',
    collector: 'amazon-chart-v1',
    sourceURL: 'https://www.amazon.com/Best-Sellers-Kindle-Store/zgbs/digital-text',
    productURL: 'https://www.amazon.com/dp/B09TEST123',
  });
  const secondChainObs = makeQualifiedObs({
    id: 'obs-chain-b1',
    evidenceChainId: 'chain-beta',
    marketplace: 'Amazon Kindle',
    collector: 'amazon-chart-v1',
    sourceURL: 'https://www.amazon.com/Best-Sellers-Kindle-Store/zgbs/digital-text',
    productURL: 'https://www.amazon.com/dp/B09TEST456',
  });

  const singleChainCards = buildOpportunityCards({
    observations: [chainObs1, chainObs2],
    market: 'US',
    language: 'English',
    productFormat: 'ebook_toolkit',
  });
  const multiChainCards = buildOpportunityCards({
    observations: [chainObs1, chainObs2, secondChainObs],
    market: 'US',
    language: 'English',
    productFormat: 'ebook_toolkit',
  });

  assert.equal(singleChainCards[0].distinctChainCount, 1);
  assert.equal(singleChainCards[0].reliabilityLevel, 'Partial');
  assert.ok(singleChainCards[0].demandEvidenceStrength > 0);
  assert.equal(multiChainCards[0].distinctChainCount, 2);
  assert.equal(multiChainCards[0].reliabilityLevel, 'Verified');
  assert.ok(multiChainCards[0].demandEvidenceStrength > singleChainCards[0].demandEvidenceStrength);
  // Last cards remain Hypothesis
  assert.equal(multiChainCards[multiChainCards.length - 1].reliabilityLevel, 'Hypothesis');
});

test('buildIdeaOpportunityCard and selectOpportunityForProject preserve Research Draft honesty', () => {
  const ideaCard = buildIdeaOpportunityCard({
    ideaText: 'Freelance Motion Designer Contract & Milestone Kit',
    market: 'US',
    language: 'English',
    productFormat: 'template_bundle',
  });

  assert.equal(ideaCard.reliabilityLevel, 'Hypothesis');
  assert.equal(ideaCard.isResearchDraftOnly, true);
  assert.equal(ideaCard.demandEvidenceStrength, 0);

  const selected = selectOpportunityForProject(structuredClone(BLANK_PROJECT), ideaCard, {
    approveGateA: true,
  });

  assert.equal(selected.gateAApproved, false);
  assert.equal(selected.project.workflow.gates.gateA.isApproved, false);
  assert.equal(selected.project.workflow.researchDraftMode, true);
  assert.equal(selected.project.marketResearch.selectedTopicId, ideaCard.id);
});
