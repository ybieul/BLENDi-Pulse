import Anthropic from '@anthropic-ai/sdk';
import {
  GoogleGenerativeAI,
  GoogleGenerativeAIFetchError,
  type GenerateContentRequest,
  type GenerativeModel,
} from '@google/generative-ai';
import OpenAI from 'openai';

import type { AiTokenUsage } from '../config/aiPricing.config';
import { env } from '../config/env';
import type { AiUsageKind, AiUsageOutcome } from '../models/AiUsage';
import { getAiRequestRemainingMs } from './aiRequestBudget.service';
import { checkAiDailyBudget, recordAiProviderCall } from './aiUsage.service';
import { logger } from '../utils/logger';

const AI_PROVIDER_TIMEOUT_MS = 30_000;
const VISION_PROVIDER_TIMEOUT_MS = 45_000;
const DEFAULT_MAX_TOKENS = 800;
const DEFAULT_VISION_MAX_TOKENS = 1000;
// CP-B1 — sobrecarga do Gemini. Antes: 1 retry fixo de 1 s em 503 (achado da
// Tarefa 10 do diagnóstico de resiliência); na auditoria de 2026-11-16 o
// Gemini de dev deu 503 em 14 de 53 pedidos do Pulse AI, e 1 retry não bastou.
// Agora: até 3 tentativas no total, com espera crescente e aleatória (~1 s e
// ~3 s, ±25%), todas dentro da MESMA janela de timeout da chamada (30 s texto,
// 45 s visão — ou menos, se o orçamento da requisição estiver no fim).
// O SDK do Google não tem retry embutido (OpenAI/Anthropic têm).
const GOOGLE_TRANSIENT_MAX_ATTEMPTS = 3;
const GOOGLE_TRANSIENT_RETRY_BASE_DELAYS_MS = [1_000, 3_000] as const;
const GOOGLE_TRANSIENT_RETRY_JITTER_RATIO = 0.25;
// 503 UNAVAILABLE ("model is overloaded / high demand") e 500 INTERNAL são os
// dois que a documentação do Gemini manda tentar de novo. 429 (cota) não é
// repetido no mesmo modelo: a cota é por minuto/dia e o retryDelay que o
// Google devolve costuma ser de dezenas de segundos, maior que a janela — mas
// a cota é por modelo, então 429 ainda leva ao modelo reserva, se houver.
const GOOGLE_TRANSIENT_STATUS_CODES: ReadonlySet<number> = new Set([500, 503]);
const GOOGLE_FALLBACK_STATUS_CODES: ReadonlySet<number> = new Set([429, 500, 503]);

// Modelo reserva sem "thinking". Em modelos que pensam por padrão (ex.:
// gemini-3.5-flash), os tokens de raciocínio contam no maxOutputTokens: num
// teste real, 1325 de 2000 foram gastos pensando, e a receita do Pulse AI
// chegava cortada (JSON inválido → pulseai/invalid-ai-response). Com
// thinkingBudget 0 a resposta veio completa em ~2 s em vez de ~8 s. O SDK
// 0.24 não tipa thinkingConfig, mas repassa o campo como está para a API.
// Só no reserva: o principal (flash-lite) já não pensa por padrão.
const GOOGLE_NO_THINKING_CONFIG = { thinkingConfig: { thinkingBudget: 0 } } as Record<string, unknown>;
// Não começa uma tentativa (nem a espera antes dela) se sobrar menos que isto
// na janela — uma chamada de geração do Gemini quase nunca termina abaixo disso.
const AI_MIN_ATTEMPT_BUDGET_MS = 5_000;
const ANTHROPIC_JSON_INSTRUCTION =
  'You must respond with valid JSON only, no additional text.';
const ANTHROPIC_VISION_JSON_INSTRUCTION = 'Respond with valid JSON only.';

type AiProviderMessageRole = 'user' | 'assistant';

export interface AiProviderRequest {
  systemPrompt: string;
  messages: Array<{
    role: AiProviderMessageRole;
    content: string;
  }>;
  maxTokens?: number;
}

export interface AiProviderResponse {
  content: string;
  model: string;
  provider: string;
  fromFallback: boolean;
}

export interface VisionProviderRequest {
  imageBase64: string;
  mimeType: string;
  prompt: string;
  maxTokens?: number;
}

export interface VisionProviderResponse {
  content: string;
  model: string;
  provider: string;
  processingTimeMs: number;
}

type VisionProviderResult = Omit<VisionProviderResponse, 'processingTimeMs'>;

/**
 * CP-B5.2: código interno da falha do provedor, só para o log. A resposta ao
 * app continua a mesma (503 de IA indisponível) nos dois casos; o código
 * separa cota (429: no plano gratuito do Gemini, 15 pedidos/min e 500/dia)
 * de sobrecarga, rede ou timeout.
 */
export type AiFailureCode = 'ai/quota-exceeded' | 'ai/unavailable';

export const AI_QUOTA_EXCEEDED_CODE: AiFailureCode = 'ai/quota-exceeded';
export const AI_UNAVAILABLE_CODE: AiFailureCode = 'ai/unavailable';

export class AiProviderRequestError extends Error {
  readonly code: AiFailureCode;

  constructor(message = 'AI provider request failed.', code: AiFailureCode = AI_UNAVAILABLE_CODE) {
    super(message);
    this.name = 'AiProviderRequestError';
    this.code = code;
  }
}

/**
 * 429 do provedor (Gemini: GoogleGenerativeAIFetchError.status; OpenAI e
 * Anthropic: error.status) é cota/limite de taxa. Lê só o status numérico.
 */
export function classifyAiFailure(error: unknown): AiFailureCode {
  const status = typeof error === 'object' && error !== null
    ? (error as { status?: unknown }).status
    : undefined;

  return status === 429 ? AI_QUOTA_EXCEEDED_CODE : AI_UNAVAILABLE_CODE;
}

function getMaxTokens(maxTokens?: number, defaultMaxTokens = DEFAULT_MAX_TOKENS): number {
  if (Number.isInteger(maxTokens) && typeof maxTokens === 'number' && maxTokens > 0) {
    return maxTokens;
  }

  return defaultMaxTokens;
}

function getBase64SizeBytes(base64: string): number {
  const normalizedBase64 = base64.replace(/\s+/g, '');
  const padding = normalizedBase64.endsWith('==') ? 2 : normalizedBase64.endsWith('=') ? 1 : 0;

  return Math.max(0, Math.floor((normalizedBase64.length * 3) / 4) - padding);
}

function getImageSizeKb(imageBase64: string): number {
  return Number((getBase64SizeBytes(imageBase64) / 1024).toFixed(1));
}

function ensureTextContent(content: string | null | undefined, provider: string): string {
  const normalizedContent = content?.trim();

  if (!normalizedContent) {
    throw new Error(`[aiProvider] ${provider} returned empty content.`);
  }

  return normalizedContent;
}

// ─── CP-N0.4: custo de cada chamada real ao provedor ────────────────────────
//
// Toda tentativa ao provedor passa por runProviderAttempt: mede a latência,
// lê os tokens da resposta e grava UMA linha de uso (aiUsage.service.ts) —
// com sucesso ou falha, inclusive novas tentativas e modelo reserva. A
// leitura do conteúdo (`parse`) roda dentro da tentativa: resposta vazia ou
// bloqueada também foi cobrada, e a linha leva os tokens com outcome 'error'.
// Nada de prompt, resposta ou imagem vai para a linha.

interface ProviderAttemptMeta {
  kind: AiUsageKind;
  provider: string;
  model: string;
  fromFallback: boolean;
  /** Tentativa no mesmo modelo (só o Google repete por conta própria). */
  attempt?: number;
  /** Sinal de cancelamento da janela da chamada (abortado = timeout). */
  signal?: AbortSignal;
}

function finiteCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Gemini: usageMetadata (thoughtsTokenCount não é tipado no SDK 0.24, mas vem na resposta). */
function readGoogleUsage(result: Awaited<ReturnType<GenerativeModel['generateContent']>>): AiTokenUsage {
  const metadata = result.response.usageMetadata as
    | { promptTokenCount?: unknown; candidatesTokenCount?: unknown; thoughtsTokenCount?: unknown }
    | undefined;
  return {
    inputTokens: finiteCount(metadata?.promptTokenCount),
    outputTokens: finiteCount(metadata?.candidatesTokenCount),
    reasoningTokens: finiteCount(metadata?.thoughtsTokenCount),
  };
}

/** OpenAI: completion_tokens JÁ inclui o raciocínio — separado aqui para não contar duas vezes. */
function readOpenAiUsage(response: { usage?: OpenAI.Completions.CompletionUsage | null }): AiTokenUsage {
  const usage = response.usage;
  const completion = finiteCount(usage?.completion_tokens);
  const reasoning = finiteCount(usage?.completion_tokens_details?.reasoning_tokens);
  return {
    inputTokens: finiteCount(usage?.prompt_tokens),
    outputTokens: completion === null ? null : Math.max(0, completion - (reasoning ?? 0)),
    reasoningTokens: reasoning,
  };
}

/** Anthropic: output_tokens já inclui o raciocínio (thinking). */
function readAnthropicUsage(response: { usage?: { input_tokens?: unknown; output_tokens?: unknown } }): AiTokenUsage {
  return {
    inputTokens: finiteCount(response.usage?.input_tokens),
    outputTokens: finiteCount(response.usage?.output_tokens),
    reasoningTokens: null,
  };
}

function classifyAttemptOutcome(error: unknown, signal?: AbortSignal): AiUsageOutcome {
  if (signal?.aborted) return 'timeout';
  if (classifyAiFailure(error) === AI_QUOTA_EXCEEDED_CODE) return 'provider_quota';
  const name = error instanceof Error ? error.name : '';
  return /timeout|abort/i.test(name) ? 'timeout' : 'error';
}

async function runProviderAttempt<Raw, T>(
  meta: ProviderAttemptMeta,
  call: () => Promise<Raw>,
  readUsage: (raw: Raw) => AiTokenUsage,
  parse: (raw: Raw) => T
): Promise<T> {
  const startedAt = aiProviderTiming.now();
  const { signal, ...recordMeta } = meta;
  let raw: Raw;

  try {
    raw = await call();
  } catch (error) {
    recordAiProviderCall({
      ...recordMeta,
      usage: null,
      latencyMs: aiProviderTiming.now() - startedAt,
      outcome: classifyAttemptOutcome(error, signal),
    });
    throw error;
  }

  let usage: AiTokenUsage | null = null;
  try {
    usage = readUsage(raw);
  } catch {
    // Melhor esforço: sem tokens, a linha sai com null.
  }

  try {
    const result = parse(raw);
    recordAiProviderCall({ ...recordMeta, usage, latencyMs: aiProviderTiming.now() - startedAt, outcome: 'ok' });
    return result;
  } catch (error) {
    recordAiProviderCall({ ...recordMeta, usage, latencyMs: aiProviderTiming.now() - startedAt, outcome: 'error' });
    throw error;
  }
}

/**
 * CP-N0.4: cancelamento real na janela da chamada para OpenAI e Anthropic.
 * Antes, o withTimeout só desistia de esperar: a requisição seguia no
 * provedor (e era cobrada) depois do 503. O Google já tinha o seu.
 */
function createCallAbort(timeoutMs: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

async function callOpenAI(request: AiProviderRequest, timeoutMs: number): Promise<AiProviderResponse> {
  const client = new OpenAI({ apiKey: env.AI_API_KEY });
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {
      role: 'system',
      content: request.systemPrompt,
    },
    ...request.messages.map(message => ({
      role: message.role,
      content: message.content,
    })),
  ];

  const abort = createCallAbort(timeoutMs);

  try {
    const content = await runProviderAttempt(
      { kind: 'text', provider: env.AI_PROVIDER, model: env.AI_MODEL, fromFallback: false, signal: abort.signal },
      () =>
        client.chat.completions.create(
          {
            model: env.AI_MODEL,
            max_tokens: getMaxTokens(request.maxTokens),
            response_format: { type: 'json_object' },
            messages,
          },
          { signal: abort.signal }
        ),
      readOpenAiUsage,
      response => ensureTextContent(response.choices[0]?.message?.content, 'openai')
    );

    return {
      content,
      model: env.AI_MODEL,
      provider: env.AI_PROVIDER,
      fromFallback: false,
    };
  } finally {
    abort.clear();
  }
}

async function callAnthropic(request: AiProviderRequest, timeoutMs: number): Promise<AiProviderResponse> {
  const client = new Anthropic({ apiKey: env.AI_API_KEY });
  const abort = createCallAbort(timeoutMs);

  try {
    const content = await runProviderAttempt(
      { kind: 'text', provider: env.AI_PROVIDER, model: env.AI_MODEL, fromFallback: false, signal: abort.signal },
      () =>
        client.messages.create(
          {
            model: env.AI_MODEL,
            max_tokens: getMaxTokens(request.maxTokens),
            system: `${request.systemPrompt}\n\n${ANTHROPIC_JSON_INSTRUCTION}`,
            messages: request.messages.map(message => ({
              role: message.role,
              content: message.content,
            })),
          },
          { signal: abort.signal }
        ),
      readAnthropicUsage,
      response => {
        const firstContentBlock = response.content[0];

        if (!firstContentBlock || firstContentBlock.type !== 'text') {
          throw new Error('[aiProvider] anthropic returned non-text content.');
        }

        return ensureTextContent(firstContentBlock.text, 'anthropic');
      }
    );

    return {
      content,
      model: env.AI_MODEL,
      provider: env.AI_PROVIDER,
      fromFallback: false,
    };
  } finally {
    abort.clear();
  }
}

function getGoogleErrorStatus(error: unknown): number | undefined {
  return error instanceof GoogleGenerativeAIFetchError ? error.status : undefined;
}

function isGoogleTransientError(error: unknown): boolean {
  const status = getGoogleErrorStatus(error);
  return status !== undefined && GOOGLE_TRANSIENT_STATUS_CODES.has(status);
}

function isGoogleFallbackEligibleError(error: unknown): boolean {
  const status = getGoogleErrorStatus(error);
  return status !== undefined && GOOGLE_FALLBACK_STATUS_CODES.has(status);
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Relógio, espera e sorteio das novas tentativas do Google. Só os testes
 * substituem (para não esperar de verdade nem depender do acaso).
 */
export const aiProviderTiming = {
  now: (): number => Date.now(),
  delay,
  random: (): number => Math.random(),
};

function getGoogleRetryDelayMs(failedAttempt: number): number {
  const baseDelayMs =
    GOOGLE_TRANSIENT_RETRY_BASE_DELAYS_MS[
      Math.min(failedAttempt, GOOGLE_TRANSIENT_RETRY_BASE_DELAYS_MS.length) - 1
    ];
  const jitter = (aiProviderTiming.random() * 2 - 1) * GOOGLE_TRANSIENT_RETRY_JITTER_RATIO;

  return Math.round(baseDelayMs * (1 + jitter));
}

interface GoogleModelCandidate {
  name: string;
  model: GenerativeModel;
}

interface GoogleGenerationResult {
  /** Texto já lido e conferido (parse) dentro da tentativa. */
  content: string;
  modelName: string;
  fromFallback: boolean;
}

type GoogleRawResult = Awaited<ReturnType<GenerativeModel['generateContent']>>;

interface GoogleCallOptions {
  kind: AiUsageKind;
  provider: string;
  /** Lê o texto da resposta; erro aqui conta como falha da tentativa (sem nova tentativa). */
  parse: (result: GoogleRawResult) => string;
}

/**
 * Chama model.generateContent com cancelamento real via AbortController — o
 * SDK do Google só cria um internamente se `signal`/`timeout` forem passados
 * explicitamente (ver Tarefa 3 do diagnóstico de resiliência); sem isso, a
 * chamada ao Gemini seguia rodando em background mesmo depois do withTimeout
 * já ter descartado o resultado.
 *
 * CP-B1: o mesmo AbortController (e a mesma janela de `timeoutMs`) cobre
 * todas as tentativas — até GOOGLE_TRANSIENT_MAX_ATTEMPTS no modelo principal
 * em 500/503 e, se `fallback` vier (AI_FALLBACK_MODEL), 1 tentativa nele
 * depois de esgotar o principal com sobrecarga (429/500/503). Uma tentativa
 * (com a espera antes dela) só começa se couber na janela com pelo menos
 * AI_MIN_ATTEMPT_BUDGET_MS de sobra. Logs sem prompt nem dados do usuário.
 */
async function generateGoogleContent(
  primary: GoogleModelCandidate,
  request: GenerateContentRequest,
  timeoutMs: number,
  options: GoogleCallOptions,
  fallback?: GoogleModelCandidate
): Promise<GoogleGenerationResult> {
  const startedAt = aiProviderTiming.now();
  const deadline = startedAt + timeoutMs;
  const controller = new AbortController();
  const abortTimeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const fitsInWindow = (waitMs: number) =>
    aiProviderTiming.now() + waitMs + AI_MIN_ATTEMPT_BUDGET_MS <= deadline;

  try {
    let lastError: unknown;

    for (let attempt = 1; attempt <= GOOGLE_TRANSIENT_MAX_ATTEMPTS; attempt += 1) {
      try {
        const content = await runProviderAttempt(
          {
            kind: options.kind,
            provider: options.provider,
            model: primary.name,
            fromFallback: false,
            attempt,
            signal: controller.signal,
          },
          () => primary.model.generateContent(request, { signal: controller.signal }),
          readGoogleUsage,
          options.parse
        );

        if (attempt > 1) {
          logger.info('ai/provider-retry', '[aiProvider] google succeeded after retry', {
            model: primary.name,
            attempt,
          });
        }

        return { content, modelName: primary.name, fromFallback: false };
      } catch (error) {
        lastError = error;

        if (!isGoogleTransientError(error) || attempt === GOOGLE_TRANSIENT_MAX_ATTEMPTS) {
          break;
        }

        const retryDelayMs = getGoogleRetryDelayMs(attempt);

        if (!fitsInWindow(retryDelayMs)) {
          logger.warn('ai/provider-retry', '[aiProvider] google retry skipped, not enough time left', {
            model: primary.name,
            attempt,
            status: getGoogleErrorStatus(error),
            remainingMs: Math.max(0, deadline - aiProviderTiming.now()),
          });
          break;
        }

        logger.warn('ai/provider-retry', '[aiProvider] google transient error, retrying', {
          model: primary.name,
          attempt,
          status: getGoogleErrorStatus(error),
          retryDelayMs,
        });

        await aiProviderTiming.delay(retryDelayMs);
      }
    }

    if (fallback && isGoogleFallbackEligibleError(lastError) && fitsInWindow(0)) {
      logger.warn('ai/provider-retry', '[aiProvider] google primary model unavailable, trying fallback model', {
        model: primary.name,
        fallbackModel: fallback.name,
        status: getGoogleErrorStatus(lastError),
      });

      const content = await runProviderAttempt(
        {
          kind: options.kind,
          provider: options.provider,
          model: fallback.name,
          fromFallback: true,
          attempt: 1,
          signal: controller.signal,
        },
        () => fallback.model.generateContent(request, { signal: controller.signal }),
        readGoogleUsage,
        options.parse
      );

      return { content, modelName: fallback.name, fromFallback: true };
    }

    throw lastError;
  } finally {
    clearTimeout(abortTimeoutId);
  }
}

async function callGoogle(
  request: AiProviderRequest,
  timeoutMs: number
): Promise<AiProviderResponse> {
  const client = new GoogleGenerativeAI(env.AI_API_KEY);
  const getModel = (modelName: string, disableThinking = false): GoogleModelCandidate => ({
    name: modelName,
    model: client.getGenerativeModel({
      model: modelName,
      systemInstruction: request.systemPrompt,
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: getMaxTokens(request.maxTokens),
        ...(disableThinking ? GOOGLE_NO_THINKING_CONFIG : {}),
      },
    }),
  });
  const fallbackModelName = env.AI_FALLBACK_MODEL;

  const result = await generateGoogleContent(
    getModel(env.AI_MODEL),
    {
      contents: request.messages.map(message => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
    },
    timeoutMs,
    {
      kind: 'text',
      provider: env.AI_PROVIDER,
      parse: raw => ensureTextContent(raw.response.text(), 'google'),
    },
    fallbackModelName && fallbackModelName !== env.AI_MODEL ? getModel(fallbackModelName, true) : undefined
  );

  return {
    content: result.content,
    model: result.modelName,
    provider: env.AI_PROVIDER,
    fromFallback: result.fromFallback,
  };
}

async function callOpenAIVision(request: VisionProviderRequest, timeoutMs: number): Promise<VisionProviderResult> {
  const client = new OpenAI({ apiKey: env.VISION_API_KEY });
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {
      role: 'user',
      content: [
        {
          type: 'image_url',
          image_url: {
            url: `data:${request.mimeType};base64,${request.imageBase64}`,
          },
        },
        {
          type: 'text',
          text: request.prompt,
        },
      ],
    },
  ];

  const abort = createCallAbort(timeoutMs);

  try {
    const content = await runProviderAttempt(
      { kind: 'vision', provider: env.VISION_PROVIDER, model: env.VISION_MODEL, fromFallback: false, signal: abort.signal },
      () =>
        client.chat.completions.create(
          {
            model: env.VISION_MODEL,
            max_tokens: getMaxTokens(request.maxTokens, DEFAULT_VISION_MAX_TOKENS),
            response_format: { type: 'json_object' },
            messages,
          },
          { signal: abort.signal }
        ),
      readOpenAiUsage,
      response => ensureTextContent(response.choices[0]?.message?.content, 'openai vision')
    );

    return {
      content,
      model: env.VISION_MODEL,
      provider: env.VISION_PROVIDER,
    };
  } finally {
    abort.clear();
  }
}

async function callAnthropicVision(request: VisionProviderRequest, timeoutMs: number): Promise<VisionProviderResult> {
  const client = new Anthropic({ apiKey: env.VISION_API_KEY });
  const abort = createCallAbort(timeoutMs);

  try {
    const content = await runProviderAttempt(
      { kind: 'vision', provider: env.VISION_PROVIDER, model: env.VISION_MODEL, fromFallback: false, signal: abort.signal },
      () =>
        client.messages.create(
          {
            model: env.VISION_MODEL,
            max_tokens: getMaxTokens(request.maxTokens, DEFAULT_VISION_MAX_TOKENS),
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'image',
                    source: {
                      type: 'base64',
                      media_type: request.mimeType as 'image/jpeg' | 'image/png',
                      data: request.imageBase64,
                    },
                  },
                  {
                    type: 'text',
                    text: `${request.prompt}\n\n${ANTHROPIC_VISION_JSON_INSTRUCTION}`,
                  },
                ],
              },
            ],
          },
          { signal: abort.signal }
        ),
      readAnthropicUsage,
      response => {
        const firstTextBlock = response.content.find(contentBlock => contentBlock.type === 'text');

        if (!firstTextBlock) {
          throw new Error('[aiProvider] anthropic vision returned non-text content.');
        }

        return ensureTextContent(firstTextBlock.text, 'anthropic vision');
      }
    );

    return {
      content,
      model: env.VISION_MODEL,
      provider: env.VISION_PROVIDER,
    };
  } finally {
    abort.clear();
  }
}

async function callGoogleVision(
  request: VisionProviderRequest,
  timeoutMs: number
): Promise<VisionProviderResult> {
  const client = new GoogleGenerativeAI(env.VISION_API_KEY);
  const model = client.getGenerativeModel({
    model: env.VISION_MODEL,
    generationConfig: {
      responseMimeType: 'application/json',
      maxOutputTokens: getMaxTokens(request.maxTokens, DEFAULT_VISION_MAX_TOKENS),
    },
  });

  // Visão: só as novas tentativas no mesmo modelo. AI_FALLBACK_MODEL é a
  // reserva do modelo de texto (AI_MODEL/AI_API_KEY), não do de visão.
  const result = await generateGoogleContent(
    { name: env.VISION_MODEL, model },
    {
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: request.mimeType,
                data: request.imageBase64,
              },
            },
            {
              text: request.prompt,
            },
          ],
        },
      ],
    },
    timeoutMs,
    {
      kind: 'vision',
      provider: env.VISION_PROVIDER,
      parse: raw => ensureTextContent(raw.response.text(), 'google vision'),
    }
  );

  return {
    content: result.content,
    model: env.VISION_MODEL,
    provider: env.VISION_PROVIDER,
  };
}

async function withTimeout<T>(
  operation: Promise<T>,
  provider: string,
  model: string,
  timeoutMs = AI_PROVIDER_TIMEOUT_MS,
  requestType = 'request'
): Promise<T> {
  let timeoutId: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          reject(
            new Error(
              `[aiProvider] ${provider} ${requestType} timed out after ${timeoutMs}ms for model ${model}.`
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

class AiRequestBudgetExhaustedError extends Error {
  constructor(remainingMs: number) {
    super(`[aiProvider] request budget exhausted (${remainingMs}ms left), call not started.`);
    this.name = 'AiRequestBudgetExhaustedError';
  }
}

/**
 * CP-B1: timeout desta chamada = min(timeout padrão, tempo restante do
 * orçamento da requisição — aiRequestBudget.service.ts). Sem tempo para uma
 * tentativa útil, a chamada nem começa: lança, e o caller trata como falha
 * do provedor (AiProviderRequestError → 503 com uso/scan devolvido).
 */
function resolveCallTimeoutMs(defaultTimeoutMs: number): number {
  const remainingMs = getAiRequestRemainingMs(aiProviderTiming.now());

  if (remainingMs === null) {
    return defaultTimeoutMs;
  }

  if (remainingMs < AI_MIN_ATTEMPT_BUDGET_MS) {
    throw new AiRequestBudgetExhaustedError(remainingMs);
  }

  return Math.min(defaultTimeoutMs, remainingMs);
}

/**
 * CP-N0.4: teto diário global (AI_DAILY_BUDGET_USD; aiUsage.service.ts). No
 * teto, a chamada nem começa: grava a linha 'budget_blocked' (custo 0) e
 * falha com o MESMO erro de IA indisponível — os controllers seguem o
 * caminho de sempre (503, uso/scan devolvido). O log do bloqueio é o
 * ai/budget-exceeded (uma vez por dia por processo), não o provider-failure.
 */
async function assertWithinDailyBudget(kind: AiUsageKind, provider: string, model: string): Promise<void> {
  if ((await checkAiDailyBudget()) === 'allowed') return;

  recordAiProviderCall({
    kind,
    provider,
    model,
    fromFallback: false,
    usage: null,
    latencyMs: 0,
    outcome: 'budget_blocked',
  });
  throw new AiProviderRequestError('AI daily budget reached.', AI_UNAVAILABLE_CODE);
}

export async function callVisionAi(
  request: VisionProviderRequest
): Promise<VisionProviderResponse> {
  const provider = env.VISION_PROVIDER;
  const model = env.VISION_MODEL;
  const imageSizeKb = getImageSizeKb(request.imageBase64);
  const startedAt = Date.now();

  await assertWithinDailyBudget('vision', provider, model);

  try {
    const timeoutMs = resolveCallTimeoutMs(VISION_PROVIDER_TIMEOUT_MS);
    let response: VisionProviderResult;

    switch (provider) {
      case 'openai':
        response = await withTimeout(
          callOpenAIVision(request, timeoutMs),
          provider,
          model,
          timeoutMs,
          'vision request'
        );
        break;
      case 'anthropic':
        response = await withTimeout(
          callAnthropicVision(request, timeoutMs),
          provider,
          model,
          timeoutMs,
          'vision request'
        );
        break;
      case 'google':
        response = await withTimeout(
          callGoogleVision(request, timeoutMs),
          provider,
          model,
          timeoutMs,
          'vision request'
        );
        break;
      default:
        throw new Error(`[aiProvider] Unsupported vision provider: ${provider}`);
    }

    const processingTimeMs = Date.now() - startedAt;

    logger.info('ai/vision-request', '[aiProvider] vision request completed', {
      provider,
      model,
      imageSizeKb,
      processingTimeMs,
    });

    return {
      ...response,
      processingTimeMs,
    };
  } catch (error) {
    const code = classifyAiFailure(error);

    logger.error('ai/provider-failure', '[aiProvider] vision request failed', {
      provider,
      model,
      code,
      imageSizeKb,
      processingTimeMs: Date.now() - startedAt,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    });

    throw new AiProviderRequestError(undefined, code);
  }
}

export async function callAi(request: AiProviderRequest): Promise<AiProviderResponse> {
  const provider = env.AI_PROVIDER;
  const model = env.AI_MODEL;
  const startedAt = Date.now();

  logger.info('ai/request', `[aiProvider] provider=${provider} model=${model}`);

  await assertWithinDailyBudget('text', provider, model);

  try {
    const timeoutMs = resolveCallTimeoutMs(AI_PROVIDER_TIMEOUT_MS);

    switch (provider) {
      case 'openai':
        return await withTimeout(callOpenAI(request, timeoutMs), provider, model, timeoutMs);
      case 'anthropic':
        return await withTimeout(callAnthropic(request, timeoutMs), provider, model, timeoutMs);
      case 'google':
        return await withTimeout(callGoogle(request, timeoutMs), provider, model, timeoutMs);
      default:
        throw new Error(`[aiProvider] Unsupported provider: ${provider}`);
    }
  } catch (error) {
    const code = classifyAiFailure(error);

    logger.error('ai/provider-failure', '[aiProvider] request failed', {
      provider,
      model,
      code,
      processingTimeMs: Date.now() - startedAt,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    });

    throw new AiProviderRequestError(undefined, code);
  }
}
