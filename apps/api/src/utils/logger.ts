// apps/api/src/utils/logger.ts
// CP-N0.1 — Logger estruturado da API (sem biblioteca nova).
//
// Produção/staging: UMA linha JSON por evento no stdout/stderr — o Railway
// lê o JSON e permite buscar por qualquer campo (@requestId:..., @event:...,
// @level:error). Development: texto legível.
//
// Toda linha leva `event` (nome fixo, lista em LOG_EVENTS) e, quando existe,
// o `requestId` da requisição (ou da execução do job) — lido do
// AsyncLocalStorage, sem passar por parâmetro.
//
// Privacidade: a mensagem passa por redactForLog e os campos pelo redator
// único do @blendi/shared (campo com nome pessoal/de saúde vira
// '[redacted]', string com e-mail/token/base64/query é mascarada). `userId`
// nunca sai: vira `userHash` (SHA-256 com sal, só se LOG_USER_HASH_SALT
// existir). Mesmo assim, quem chama continua responsável por não mandar o
// objeto de erro bruto (use describeErrorForLog) — o guarda em
// logSafety.utils.test.ts confere isso.
//
// Este módulo NÃO importa config/env (o parse do env encerra o processo se
// faltar variável, o que derrubaria os testes de quem só quer logar): o
// index.ts chama configureLogger() no boot.
//
// Melhor esforço: nenhuma função daqui lança.

import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

import { redactSensitiveFields } from '@blendi/shared';

import { redactForLog } from './logSafety.utils';

/**
 * Nomes fixos do campo `event` — a busca no Railway é por eles. Ao criar um
 * evento novo, acrescente aqui (o tipo LogEvent obriga) e no relatório
 * docs/fixes/cp-n0-1-monitoramento-logs-posthog.md.
 */
export const LOG_EVENTS = [
  // HTTP
  'http/request',
  'http/error',
  // Processo e infraestrutura
  'process/startup',
  'process/shutdown',
  'process/unhandled-rejection',
  'process/uncaught-exception',
  'config/warning',
  'db/connection',
  // Jobs agendados
  'job/registered',
  'job/failed',
  'job/item-failed',
  // IA
  'ai/request',
  'ai/provider-retry',
  'ai/provider-failure',
  'ai/vision-request',
  'ai/recipe-retry',
  'ai/recipe-retry-failed',
  'ai/request-check',
  // CP-N0.4 — custo e teto diário da IA
  'ai/usage-unattributed',
  'ai/usage-write-failed',
  'ai/price-missing',
  'ai/budget-warning',
  'ai/budget-exceeded',
  'ai/budget-read-failed',
  'pantry/request',
  'pantry/recipe-parse',
  // CP-N1.1 — contador de calorias (só ids, contagens e códigos; nunca
  // alimento, quantidade ou valor nutricional)
  'nutrition/target-write-failed',
  // CP-N1.2 — blend no diário: blend de build antigo (sem clientRequestId;
  // só a contagem) e o resumo da conciliação diária (só contagens).
  'blend/missing-client-id',
  'nutrition/blend-reconcile',
  // Demais
  'background/task-failed',
  'data/inconsistency',
  'email/not-configured',
  'email/send-failed',
  'auth/provider-failure',
  'payments/webhook',
  'analytics/capture-failed',
  'analytics/event-dropped',
  'tutorial/invalid-content',
] as const;

export type LogEvent = (typeof LOG_EVENTS)[number];
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFormat = 'json' | 'pretty';

const LEVEL_RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Tamanhos máximos: uma exceção com stack enorme não pode virar um log de 1 MB.
const MAX_MESSAGE_LENGTH = 500;
const MAX_FIELD_STRING_LENGTH = 1_000;
const MAX_STACK_LENGTH = 4_000;

// Campos que o logger preenche; vindos de quem chama, ganham prefixo.
const RESERVED_KEYS = new Set(['timestamp', 'level', 'event', 'msg', 'requestId', 'job']);

// ─── Contexto da requisição/job (AsyncLocalStorage) ──────────────────────────

export interface LogContext {
  /** Id da requisição (X-Request-Id) ou da execução do job. */
  requestId: string;
  /** Nome do job agendado, quando o contexto é de um job. */
  job?: string;
}

const contextStorage = new AsyncLocalStorage<LogContext>();

/** Roda `fn` com o contexto de log (tudo o que for chamado dali herda o requestId). */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  return contextStorage.run(context, fn);
}

export function getLogContext(): LogContext | undefined {
  return contextStorage.getStore();
}

// ─── Configuração ────────────────────────────────────────────────────────────

interface LoggerConfig {
  format: LogFormat;
  minLevel: LogLevel;
  userHashSalt?: string;
}

const DEFAULT_CONFIG: LoggerConfig = { format: 'json', minLevel: 'info' };
let config: LoggerConfig = { ...DEFAULT_CONFIG };

export function configureLogger(next: Partial<LoggerConfig>): void {
  config = { ...config, ...next };
}

/** Só para testes. */
export function resetLoggerConfig(): void {
  config = { ...DEFAULT_CONFIG };
}

/**
 * Hash estável do userId para cruzar linhas do mesmo usuário sem gravar o id.
 * Sem LOG_USER_HASH_SALT configurado: undefined (o usuário não entra no log).
 */
export function hashUserIdForLog(userId: unknown): string | undefined {
  if (!config.userHashSalt || (typeof userId !== 'string' && typeof userId !== 'number')) {
    return undefined;
  }
  const value = String(userId).trim();
  if (!value) return undefined;
  return createHash('sha256').update(`${config.userHashSalt}:${value}`).digest('hex').slice(0, 16);
}

/**
 * CP-N2.3 — IP do cliente em hash com o MESMO sal do userHash (domínio
 * separado: 'ip:'), para conferir no Railway que cada cliente chega com o
 * próprio IP — nunca o IP em texto. Sem sal → undefined.
 */
export function hashIpForLog(ip: unknown): string | undefined {
  if (!config.userHashSalt || typeof ip !== 'string') return undefined;
  const value = ip.trim();
  if (!value) return undefined;
  return createHash('sha256').update(`${config.userHashSalt}:ip:${value}`).digest('hex').slice(0, 16);
}

// ─── Montagem da linha ───────────────────────────────────────────────────────

function sanitizeFields(fields: object | undefined): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};

  const input: Record<string, unknown> = { ...(fields as Record<string, unknown>) };
  const output: Record<string, unknown> = {};

  // userId nunca sai como está: hash com sal, ou nada.
  if ('userId' in input) {
    const userHash = hashUserIdForLog(input.userId);
    delete input.userId;
    if (userHash) output.userHash = userHash;
  }

  // Stack é o único texto longo que vale manter (com corte maior).
  if (typeof input.stack === 'string') {
    output.stack = redactForLog(input.stack, { maxLength: MAX_STACK_LENGTH });
    delete input.stack;
  }

  const redacted = redactSensitiveFields(input, { maxLength: MAX_FIELD_STRING_LENGTH });
  for (const [key, value] of Object.entries(redacted)) {
    output[RESERVED_KEYS.has(key) ? `field_${key}` : key] = value;
  }
  return output;
}

export function buildLogEntry(
  level: LogLevel,
  event: LogEvent,
  msg: string,
  fields?: object
): Record<string, unknown> {
  const context = getLogContext();
  const safeFields = sanitizeFields(fields);
  const userHash = safeFields.userHash;
  delete safeFields.userHash;

  return {
    timestamp: new Date().toISOString(),
    level,
    event,
    msg: redactForLog(String(msg), { maxLength: MAX_MESSAGE_LENGTH }),
    ...(context?.requestId && { requestId: context.requestId }),
    ...(context?.job && { job: context.job }),
    ...(userHash !== undefined && { userHash }),
    ...safeFields,
  };
}

const PRETTY_COLORS: Record<LogLevel, string> = {
  debug: '\x1b[90m',
  info: '\x1b[36m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
};
const RESET = '\x1b[0m';

function formatPretty(entry: Record<string, unknown>): string {
  const { timestamp, level, event, msg, requestId, ...rest } = entry;
  const time = typeof timestamp === 'string' ? timestamp.slice(11, 19) : '';
  const lvl = String(level);
  const color = PRETTY_COLORS[lvl as LogLevel] ?? RESET;
  const id = typeof requestId === 'string' ? ` \x1b[90m#${requestId.slice(0, 8)}${RESET}` : '';
  const { stack, ...fields } = rest;
  const extra = Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : '';
  const stackText = typeof stack === 'string' ? `\n${stack}` : '';
  return `${time} ${color}${lvl.toUpperCase()}${RESET} [${String(event)}] ${String(msg)}${id}${extra}${stackText}`;
}

const CONSOLE_BY_LEVEL: Record<LogLevel, (line: string) => void> = {
  debug: line => console.debug(line),
  info: line => console.info(line),
  warn: line => console.warn(line),
  error: line => console.error(line),
};

function write(level: LogLevel, event: LogEvent, msg: string, fields?: object): void {
  try {
    if (LEVEL_RANK[level] < LEVEL_RANK[config.minLevel]) return;

    const entry = buildLogEntry(level, event, msg, fields);
    const line = config.format === 'pretty' ? formatPretty(entry) : JSON.stringify(entry);

    // Método de console do mesmo nível: warn/error no stderr, info/debug no
    // stdout. O Railway usa o campo `level` do JSON de qualquer forma.
    CONSOLE_BY_LEVEL[level](line);
  } catch {
    // Melhor esforço: log nunca derruba uma requisição nem um job.
  }
}

export const logger = {
  debug: (event: LogEvent, msg: string, fields?: object): void => write('debug', event, msg, fields),
  info: (event: LogEvent, msg: string, fields?: object): void => write('info', event, msg, fields),
  warn: (event: LogEvent, msg: string, fields?: object): void => write('warn', event, msg, fields),
  error: (event: LogEvent, msg: string, fields?: object): void => write('error', event, msg, fields),
};
