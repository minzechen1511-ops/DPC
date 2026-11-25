import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { AppConfig } from '../config.ts';
import { DataStore } from '../db/store.ts';
import { DigitalProductProject, TokenSaverMode } from '../../src/types/project.ts';
import type { JobBudgetEstimate } from '../../src/types/autopilot.ts';
import { redactSecretStrings } from '../../src/utils/projectSanitizer.ts';
import { calculateAiUsageCost } from './pricing.ts';
import { requireGeneratedText } from './structuredGeneration.ts';
import { validateAiBaseUrl } from './urlGuard.ts';
import {
  formatGeminiUpstreamError,
  getFallbackGeminiModels,
  resolveGeminiThinkingLevel,
  shouldFallbackGeminiError,
} from './geminiHelpers.ts';
import {
  fetchOpenRouterModelCatalog,
  isValidOpenRouterModelId,
  normalizeOpenRouterModel,
  resolveContainerCallbackBaseUrl,
  resolveOpenRouterCredentialForUser,
} from './openrouterAuth.ts';
import {
  ACTIVE_GEMINI_MODELS,
  callOpenRouterChat,
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModel,
  normalizeOpenAiModel,
  OPENAI_SERVER_MODELS,
  resolveServerGeminiKey,
  resolveServerOpenAiKey,
} from './aiRoutes.ts';

const THINKING_LEVEL_ENUM_MAP = {
  MINIMAL: ThinkingLevel.MINIMAL,
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
} as const;

export class OrchestratorAiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 500,
    public readonly recoverable: boolean = false,
    public readonly retryAfterSeconds: number | null = null
  ) {
    super(redactSecretStrings(message));
    this.name = 'OrchestratorAiError';
  }
}

export interface ServerAiRequest {
  userId: string;
  projectId: string;
  aiSettings: DigitalProductProject['aiSettings'];
  systemInstruction: string;
  userPrompt: string;
  wantsJson?: boolean;
  maxTokens?: number;
  currentJobSpendUsd?: number;
}

export interface ServerAiResponse {
  provider: 'gemini' | 'openai' | 'openrouter';
  model: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export type ServerAiExecutorFn = (req: ServerAiRequest) => Promise<ServerAiResponse>;

const PAID_GEMINI_MODELS = new Set(['gemini-4-neon', 'gemini-4-argon', 'gemini-4-carbon']);

function isOpenRouterFreeModelId(modelId: string, catalogFreeIds: Set<string>): boolean {
  if (modelId.endsWith(':free')) return true;
  return catalogFreeIds.has(modelId);
}

function parseOpenAiErrorMessage(payload: any, status: number): string {
  return payload?.error?.message || payload?.message || `Upstream AI request failed (HTTP ${status}).`;
}

export function estimateJobBudget(project: DigitalProductProject): JobBudgetEstimate {
  const chapterCount = Math.max(5, project.outline?.length || 6);
  const callsMin = chapterCount + 2; // chapters + resources + brand/pricing/audit
  const callsMax = chapterCount + 5; // includes plan refinement + retries

  const totalTargetWords = (project.outline || []).reduce((s, c) => s + (c.targetWordCount || 650), 0) || 4000;
  const estOutputTokens = Math.round(totalTargetWords * 1.65) + 3200;
  const estInputTokens = callsMax * 1800;

  const provider = String(project.aiSettings?.provider || 'gemini').toLowerCase();
  const model = String(project.aiSettings?.defaultModel || DEFAULT_GEMINI_MODEL);
  const freeOnly = Boolean(project.aiSettings?.freeOnly);
  const allowPaidFallback = Boolean(project.aiSettings?.allowPaidFallback ?? true);

  if (freeOnly && (provider === 'openrouter' ? model.endsWith(':free') : false)) {
    return {
      provider,
      model,
      freeOnly,
      allowPaidFallback,
      estimatedCallsMin: callsMin,
      estimatedCallsMax: callsMax,
      estimatedTokensMin: Math.round((estInputTokens + estOutputTokens) * 0.8),
      estimatedTokensMax: Math.round((estInputTokens + estOutputTokens) * 1.25),
      estimatedCostUsdMin: 0,
      estimatedCostUsdMax: 0,
      note: 'Free-Only mode enabled on zero-cost OpenRouter route. Paid models will never be substituted.',
    };
  }

  const minCost = calculateAiUsageCost({
    provider,
    model,
    promptTokens: Math.round(estInputTokens * 0.75),
    completionTokens: Math.round(estOutputTokens * 0.75),
  }).estimatedCostUsd;
  const maxCost = calculateAiUsageCost({
    provider,
    model,
    promptTokens: Math.round(estInputTokens * 1.25),
    completionTokens: Math.round(estOutputTokens * 1.25),
  }).estimatedCostUsd;

  return {
    provider,
    model,
    freeOnly,
    allowPaidFallback,
    estimatedCallsMin: callsMin,
    estimatedCallsMax: callsMax,
    estimatedTokensMin: Math.round((estInputTokens + estOutputTokens) * 0.8),
    estimatedTokensMax: Math.round((estInputTokens + estOutputTokens) * 1.25),
    estimatedCostUsdMin: Number(minCost.toFixed(4)),
    estimatedCostUsdMax: Number(maxCost.toFixed(4)),
    note:
      maxCost === 0
        ? 'Rate table unavailable for this model ID; usage cost tracked dynamically from provider responses.'
        : 'Token and cost figures are pre-run estimates; actual provider spend is tracked per completed step.',
  };
}

export function createServerAiExecutor(deps: {
  store: DataStore;
  config: AppConfig;
  maxRetries?: number;
  baseBackoffMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  customTransport?: ServerAiExecutorFn;
}): ServerAiExecutorFn {
  const maxRetries = deps.maxRetries ?? 2;
  const baseBackoffMs = deps.baseBackoffMs ?? 600;
  const sleepFn = deps.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  return async function executeAiStep(req: ServerAiRequest): Promise<ServerAiResponse> {
    const settings = req.aiSettings;
    const providerRaw = String(settings?.provider || 'gemini').trim().toLowerCase();
    const modelRaw = String(settings?.defaultModel || DEFAULT_GEMINI_MODEL).trim();
    const freeOnly = Boolean(settings?.freeOnly);
    const allowPaidFallback = Boolean(settings?.allowPaidFallback ?? false);
    const maxSpendPerRequest = Number(settings?.maxSpendPerRequest ?? 0.5);
    const dailyBudget = Number(settings?.dailyBudget ?? 5);
    const projectBudget = Number(settings?.projectBudget ?? 20);

    // 1. Check daily & project budget limits BEFORE calling upstream API
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const dailyUsage = await deps.store.getDailyUsageCounts(req.userId, since);
    if (dailyBudget > 0 && dailyUsage.estimatedCostUsd >= dailyBudget) {
      throw new OrchestratorAiError(
        `Daily AI budget limit ($${dailyBudget.toFixed(2)}) reached ($${dailyUsage.estimatedCostUsd.toFixed(4)} used). Raise budget or pause until quota resets.`,
        'BLOCKED_QUOTA',
        402,
        false
      );
    }

    const totalProjectSpend = Number(settings?.usageStats?.estimatedCostUsd || 0) + Number(req.currentJobSpendUsd || 0);
    if (projectBudget > 0 && totalProjectSpend >= projectBudget) {
      throw new OrchestratorAiError(
        `Project AI budget limit ($${projectBudget.toFixed(2)}) reached ($${totalProjectSpend.toFixed(4)} used).`,
        'BLOCKED_QUOTA',
        402,
        false
      );
    }

    const resolvedProvider: 'gemini' | 'openai' | 'openrouter' =
      providerRaw === 'openrouter' ||
      (providerRaw !== 'gemini' && providerRaw !== 'openai' && isValidOpenRouterModelId(modelRaw))
        ? 'openrouter'
        : providerRaw === 'openai' || OPENAI_SERVER_MODELS.some((m) => m.id === modelRaw)
        ? 'openai'
        : 'gemini';

    // 2. Enforce Free-Only policy (NEVER silently upgrade free-only to paid!)
    if (freeOnly && !allowPaidFallback) {
      if (resolvedProvider === 'openai') {
        throw new OrchestratorAiError(
          `Free-Only mode blocks paid OpenAI model "${modelRaw}". Switch to a free OpenRouter model (:free) or disable Free-Only.`,
          'BLOCKED_QUOTA',
          402,
          false
        );
      }
      if (resolvedProvider === 'gemini' && PAID_GEMINI_MODELS.has(modelRaw)) {
        throw new OrchestratorAiError(
          `Free-Only mode blocks paid Gemini tier "${modelRaw}". Select a standard/free model or allow paid fallback.`,
          'BLOCKED_QUOTA',
          402,
          false
        );
      }
      if (resolvedProvider === 'openrouter') {
        const catalog = await fetchOpenRouterModelCatalog().catch(() => []);
        const freeSet = new Set(catalog.filter((m) => m.isFree).map((m) => m.id));
        const normalizedOr = normalizeOpenRouterModel(modelRaw);
        if (!isOpenRouterFreeModelId(normalizedOr, freeSet)) {
          throw new OrchestratorAiError(
            `Free-Only mode blocks paid OpenRouter model "${normalizedOr}". Select a verified zero-price (:free) OpenRouter model.`,
            'BLOCKED_QUOTA',
            402,
            false
          );
        }
      }
    }

    // 3. Enforce maxSpendPerRequest pre-check for priced models
    const preEstimateCost = calculateAiUsageCost({
      provider: resolvedProvider,
      model: modelRaw,
      promptTokens: 2000,
      completionTokens: 2000,
    }).estimatedCostUsd;
    if (maxSpendPerRequest > 0 && preEstimateCost > maxSpendPerRequest) {
      throw new OrchestratorAiError(
        `Estimated request cost ($${preEstimateCost.toFixed(4)}) exceeds per-request cap ($${maxSpendPerRequest.toFixed(2)}).`,
        'BLOCKED_QUOTA',
        402,
        false
      );
    }

    const executeAttempt = async (): Promise<ServerAiResponse> => {
      if (deps.customTransport) {
        return deps.customTransport(req);
      }

      if (resolvedProvider === 'openrouter') {
        const cred = await resolveOpenRouterCredentialForUser(deps.store, deps.config, req.userId);
        if (!cred) {
          throw new OrchestratorAiError(
            'OpenRouter is not connected. Connect your OpenRouter account in AI Settings or set OPENROUTER_API_KEY.',
            'OPENROUTER_NOT_CONNECTED',
            401,
            false
          );
        }
        const orModel = normalizeOpenRouterModel(modelRaw);
        const payload = await callOpenRouterChat({
          apiKey: cred.apiKey,
          appBaseUrl: resolveContainerCallbackBaseUrl(deps.config),
          model: orModel,
          messages: [
            { role: 'system', content: req.systemInstruction },
            { role: 'user', content: req.userPrompt },
          ],
          wantsJson: req.wantsJson,
          maxTokens: req.maxTokens,
        });
        const content = String(payload?.choices?.[0]?.message?.content || '').trim();
        if (!content) {
          throw new OrchestratorAiError('OpenRouter returned empty content.', 'EMPTY_OPENROUTER_RESPONSE', 502, true);
        }
        const modelUsed = typeof payload?.model === 'string' && payload.model.trim() ? payload.model.trim() : orModel;
        const promptTokens = Number(payload?.usage?.prompt_tokens || 0);
        const completionTokens = Number(payload?.usage?.completion_tokens || 0);
        const totalTokens = Number(payload?.usage?.total_tokens || promptTokens + completionTokens);
        const cost = calculateAiUsageCost({
          provider: 'openrouter',
          model: modelUsed,
          promptTokens,
          completionTokens,
          totalTokens,
          reportedCostUsd: typeof payload?.usage?.cost === 'number' ? payload.usage.cost : null,
        });
        return {
          provider: 'openrouter',
          model: modelUsed,
          content,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd: cost.estimatedCostUsd,
        };
      }

      if (resolvedProvider === 'openai') {
        const apiKey = resolveServerOpenAiKey();
        if (!apiKey) {
          throw new OrchestratorAiError(
            'OpenAI server secret (OPENAI_API_KEY) is not configured.',
            'MISSING_SERVER_OPENAI_KEY',
            503,
            false
          );
        }
        const oaModel = normalizeOpenAiModel(modelRaw);
        const baseUrl = await validateAiBaseUrl('openai');
        const body: Record<string, unknown> = {
          model: oaModel,
          messages: [
            { role: 'system', content: req.systemInstruction },
            { role: 'user', content: req.userPrompt },
          ],
        };
        if (req.wantsJson) body.response_format = { type: 'json_object' };
        if (req.maxTokens) body.max_tokens = req.maxTokens;

        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(body),
        });
        const payload = await res.json().catch(() => ({} as any));
        if (!res.ok) {
          const retryHeader = Number(res.headers.get('retry-after') || 0);
          throw new OrchestratorAiError(
            parseOpenAiErrorMessage(payload, res.status),
            res.status === 429 ? 'RATE_LIMITED' : 'OPENAI_REQUEST_FAILED',
            res.status,
            res.status === 429 || res.status >= 500,
            Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : null
          );
        }
        const content = String(payload?.choices?.[0]?.message?.content || '').trim();
        if (!content) {
          throw new OrchestratorAiError('OpenAI returned empty content.', 'EMPTY_OPENAI_RESPONSE', 502, true);
        }
        const promptTokens = Number(payload?.usage?.prompt_tokens || 0);
        const completionTokens = Number(payload?.usage?.completion_tokens || 0);
        const totalTokens = Number(payload?.usage?.total_tokens || promptTokens + completionTokens);
        const cost = calculateAiUsageCost({
          provider: 'openai',
          model: oaModel,
          promptTokens,
          completionTokens,
          totalTokens,
        });
        return {
          provider: 'openai',
          model: oaModel,
          content,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd: cost.estimatedCostUsd,
        };
      }

      // Gemini provider
      const geminiKey = resolveServerGeminiKey();
      if (!geminiKey) {
        throw new OrchestratorAiError(
          'Server Gemini token (GEMINI_API_KEY) is not configured in Settings > Secrets.',
          'MISSING_SERVER_GEMINI_KEY',
          503,
          false
        );
      }

      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const tokenSaverMode: TokenSaverMode = settings?.tokenSaverMode || 'economy';
      const primaryModel = normalizeGeminiModel(modelRaw);
      const fallbackModels = freeOnly && !allowPaidFallback
        ? []
        : getFallbackGeminiModels(primaryModel, {
            useSearch: false,
            allowRateLimitFallback: settings?.allowRateLimitFallback !== false,
          }).filter((m) => ACTIVE_GEMINI_MODELS.some((am) => am.id === m));

      const chain = [primaryModel, ...fallbackModels];
      let lastErr: unknown;
      for (let idx = 0; idx < chain.length; idx++) {
        const candidate = chain[idx];
        try {
          const levelName = resolveGeminiThinkingLevel(candidate, tokenSaverMode);
          const chatConfig: Record<string, unknown> = {
            thinkingConfig: { thinkingLevel: THINKING_LEVEL_ENUM_MAP[levelName] },
            systemInstruction: req.systemInstruction,
          };
          if (req.wantsJson) chatConfig.responseMimeType = 'application/json';
          if (req.maxTokens) chatConfig.maxOutputTokens = req.maxTokens;

          const response = await ai.models.generateContent({
            model: candidate,
            contents: req.userPrompt,
            config: chatConfig,
          });
          const content = requireGeneratedText(response, Boolean(req.wantsJson));
          if (!content) {
            throw new OrchestratorAiError('Gemini returned empty response.', 'EMPTY_GEMINI_RESPONSE', 502, true);
          }
          const promptTokens = Number(response?.usageMetadata?.promptTokenCount || 0);
          const completionTokens = Number(response?.usageMetadata?.candidatesTokenCount || 0);
          const totalTokens = Number(response?.usageMetadata?.totalTokenCount || promptTokens + completionTokens);
          const cost = calculateAiUsageCost({
            provider: 'gemini',
            model: candidate,
            promptTokens,
            completionTokens,
            totalTokens,
          });
          return {
            provider: 'gemini',
            model: candidate,
            content,
            promptTokens,
            completionTokens,
            totalTokens,
            estimatedCostUsd: cost.estimatedCostUsd,
          };
        } catch (err: any) {
          lastErr = err;
          const canTryNext = idx < chain.length - 1 && shouldFallbackGeminiError(err);
          if (!canTryNext) break;
        }
      }

      const formatted = formatGeminiUpstreamError(lastErr, 'Gemini AI generation failed.');
      throw new OrchestratorAiError(
        formatted.message,
        formatted.code,
        formatted.statusCode,
        formatted.statusCode === 429 || formatted.statusCode >= 500,
        formatted.retryAfterSeconds ?? null
      );
    };

    // 4. Retry transient 429 / 502 / 503 with capped exponential backoff + jitter
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await executeAttempt();
        await deps.store.recordUsageEvent({
          userId: req.userId,
          projectId: req.projectId,
          eventKind: 'ai_chat',
          provider: result.provider,
          model: result.model,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          totalTokens: result.totalTokens,
          estimatedCostUsd: result.estimatedCostUsd,
          costStatus: result.estimatedCostUsd > 0 ? 'estimated' : 'actual',
        });
        return result;
      } catch (err: any) {
        lastError = err;
        const status = Number(err?.statusCode || err?.status || 0);
        const code = String(err?.code || '');
        if (code === 'OPENROUTER_INSUFFICIENT_CREDITS' || status === 402) {
          throw new OrchestratorAiError(
            err?.message || 'Quota or credits exhausted.',
            'BLOCKED_QUOTA',
            402,
            false
          );
        }
        const retryable =
          status === 429 ||
          status === 502 ||
          status === 503 ||
          Boolean(err?.recoverable) ||
          err?.name === 'FetchError';

        if (!retryable || attempt >= maxRetries) {
          if (err instanceof OrchestratorAiError) throw err;
          throw new OrchestratorAiError(
            err?.message || 'AI execution failed.',
            code || 'AI_EXECUTION_FAILED',
            status || 502,
            retryable,
            typeof err?.retryAfterSeconds === 'number' ? err.retryAfterSeconds : null
          );
        }

        const retrySec = Number(err?.retryAfterSeconds || 0);
        const jitter = Math.floor(Math.random() * Math.max(5, Math.floor(baseBackoffMs * 0.25)));
        const waitMs =
          retrySec > 0 && retrySec <= 5
            ? retrySec * 1000
            : Math.min(8000, baseBackoffMs * Math.pow(2, attempt) + jitter);
        await sleepFn(waitMs);
      }
    }

    throw lastError;
  };
}
