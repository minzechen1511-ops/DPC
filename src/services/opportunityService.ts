import type { AutopilotOpportunityCard } from '../types/autopilot.ts';
import type { DigitalProductProject, MarketRegion, MarketplaceObservation, ProductFormat } from '../types/project.ts';
import { apiJson } from './apiClient.ts';
import { mergeResourceDirectory } from '../utils/marketResourceDirectory.ts';
import { buildOpportunityCards } from '../utils/opportunityScoring.ts';

function mergeObservations(
  existing: MarketplaceObservation[],
  incoming: MarketplaceObservation[]
): MarketplaceObservation[] {
  const preservedManual = (existing || []).filter(
    (obs) =>
      !obs.isSample &&
      obs.collector !== 'apple-chart-v1' &&
      obs.collector !== 'amazon-chart-v1'
  );
  const incomingIds = new Set(incoming.map((o) => o.id));
  return [...incoming, ...preservedManual.filter((o) => !incomingIds.has(o.id))];
}

export interface OpportunityDiscoveryResult {
  project: DigitalProductProject;
  cards: AutopilotOpportunityCard[];
  sourceMode: 'live' | 'mixed' | 'hypothesis_fallback';
  sourceReports: Array<{ marketplace: string; url: string; status: string; message: string; checkedAt: string; count: number }>;
  warnings: string[];
  checkedAt: string;
}

export async function runMarketOpportunityScan(
  project: DigitalProductProject,
  options?: {
    market?: MarketRegion;
    language?: string;
    productFormat?: ProductFormat;
    focus?: string;
  }
): Promise<OpportunityDiscoveryResult> {
  const market = options?.market || project.preferences.market || 'US';
  const language = options?.language || project.preferences.language || 'English';
  const productFormat = options?.productFormat || project.preferences.productFormat || 'ebook_toolkit';
  const focus = options?.focus !== undefined ? options.focus : project.preferences.optionalFocus || '';

  const warnings: string[] = [];
  let sourceReports = project.marketResearch.sourceReports || [];
  let nextObservations = project.marketResearch.platformEvidence || [];
  let nextDirectory = mergeResourceDirectory(project.marketResearch.resourceDirectory);
  let checkedAt = new Date().toISOString();

  try {
    const res = await apiJson<any>('/api/market/research', {
      method: 'POST',
      body: JSON.stringify({
        market,
        category: 'ALL',
        query: focus,
        projectId: project.projectId,
      }),
    });

    if (res.ok && res.data && Array.isArray(res.data.observations)) {
      nextObservations = mergeObservations(nextObservations, res.data.observations);
      sourceReports = Array.isArray(res.data.sources) ? res.data.sources : sourceReports;
      if (Array.isArray(res.data.resourceDirectory)) {
        nextDirectory = mergeResourceDirectory(res.data.resourceDirectory);
      }
      checkedAt = res.data.checkedAt || checkedAt;
      const blockedSources = sourceReports.filter((s: any) => s.status !== 'verified');
      if (blockedSources.length > 0) {
        warnings.push(
          `${blockedSources.length} marketplace source(s) could not be fetched directly (${blockedSources
            .map((s: any) => `${s.marketplace}: ${s.status}`)
            .join(', ')}).`
        );
      }
    } else {
      warnings.push(
        res.data?.error ||
          `Live marketplace scan unavailable (HTTP ${res.status}); continuing with existing reviewed records and Research Draft hypotheses.`
      );
    }
  } catch (err: any) {
    warnings.push(
      err?.message ||
        'Network/marketplace feeds unreachable; showing Research Draft opportunity hypotheses transparently.'
    );
  }

  const cards = buildOpportunityCards({
    observations: nextObservations,
    market,
    language,
    productFormat,
    focus,
  });

  const liveCount = cards.filter((c) => !c.isResearchDraftOnly).length;
  const sourceMode: 'live' | 'mixed' | 'hypothesis_fallback' =
    liveCount === cards.length && liveCount > 0
      ? 'live'
      : liveCount > 0
      ? 'mixed'
      : 'hypothesis_fallback';

  const updatedProject: DigitalProductProject = {
    ...project,
    updatedAt: checkedAt,
    preferences: {
      ...project.preferences,
      market,
      language,
      productFormat,
      optionalFocus: focus,
    },
    marketResearch: {
      ...project.marketResearch,
      scanState: 'complete',
      lastScanError: warnings[0],
      researchDate: checkedAt.slice(0, 10),
      platformEvidence: nextObservations,
      sourceReports,
      resourceDirectory: nextDirectory,
      opportunityScanMeta: {
        lastScannedAt: checkedAt,
        sourceMode,
        note: warnings[0] || `Evaluated ${cards.length} opportunity candidates (${liveCount} evidence-backed).`,
      },
    },
  };

  return {
    project: updatedProject,
    cards,
    sourceMode,
    sourceReports,
    warnings,
    checkedAt,
  };
}
