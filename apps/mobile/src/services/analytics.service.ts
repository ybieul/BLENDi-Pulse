import Constants from 'expo-constants';
import { Platform } from 'react-native';
import PostHog from 'posthog-react-native';
import {
  redactSensitiveFields,
  redactSensitiveText,
  sanitizeAnalyticsEvent,
  type AnalyticsEventProperties,
  type AppAnalyticsEventName,
} from '@blendi/shared';

import { getPostHogApiKey } from '../config/analytics.config';

let client: PostHog | null = null;

// O SDK espera valores JSON-serializáveis (JsonType) em vez de `unknown`; o tipo
// não é reexportado publicamente pelo pacote, então é extraído da própria assinatura
// de `capture` em vez de importado de um submódulo interno (@posthog/core).
type CaptureProperties = NonNullable<Parameters<PostHog['capture']>[1]>;
type PostHogOptions = NonNullable<ConstructorParameters<typeof PostHog>[1]>;
type BeforeSendFn = Extract<NonNullable<PostHogOptions['before_send']>, (...args: never[]) => unknown>;
type CaptureEvent = Parameters<BeforeSendFn>[0];

// ─── CP-N0.1: filtro de privacidade de tudo o que sai para o PostHog ─────────
//
// Roda no `before_send` do SDK (posthog-react-native 4.90.1 / @posthog/core):
// vale para TODO evento, inclusive as exceções capturadas automaticamente e o
// caminho de exceção fatal (o SDK monta o evento fatal com o mesmo
// before_send antes de entregar ao nativo). Exceção: falha ao filtrar uma
// `$exception` descarta o evento (privacidade antes do diagnóstico); nos
// demais eventos, o evento segue como antes deste CP.

const MAX_EXCEPTION_MESSAGE_LENGTH = 500;
const MAX_STACK_LENGTH = 4_000;
// `token` dentro de properties é a chave do projeto no PostHog: sem ela o
// evento é recusado na ingestão (knownUnsafeEditableEventProperty do core).
const POSTHOG_REQUIRED_KEYS = ['token'] as const;

const DROPPED_FRAME_KEYS = ['vars', 'pre_context', 'post_context', 'context_line'] as const;

function redactExceptionList(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.slice(0, 10).map((item: unknown) => {
    if (!item || typeof item !== 'object') return item;
    const exception = item as Record<string, unknown>;
    const stacktrace = exception.stacktrace as { frames?: unknown[]; type?: string } | undefined;
    return {
      ...exception,
      type: typeof exception.type === 'string' ? redactSensitiveText(exception.type, { maxLength: 200 }) : exception.type,
      value:
        typeof exception.value === 'string'
          ? redactSensitiveText(exception.value, { maxLength: MAX_EXCEPTION_MESSAGE_LENGTH })
          : exception.value,
      ...(stacktrace && {
        stacktrace: {
          ...stacktrace,
          frames: Array.isArray(stacktrace.frames)
            ? stacktrace.frames.map((frame: unknown) => {
                if (!frame || typeof frame !== 'object') return frame;
                // `vars` (valores de variáveis) e o código ao redor nunca saem.
                const rest: Record<string, unknown> = { ...(frame as Record<string, unknown>) };
                for (const key of DROPPED_FRAME_KEYS) delete rest[key];
                return redactSensitiveFields(rest, { maxLength: 500 });
              })
            : stacktrace.frames,
        },
      }),
    };
  });
}

/** Filtro do before_send: exportado para teste. */
export function redactAnalyticsEvent(event: CaptureEvent | null): CaptureEvent | null {
  if (!event) return event;
  const isException = event.event === '$exception';
  try {
    const { $exception_list: exceptionList, ...otherProperties } = (event.properties ?? {}) as Record<string, unknown>;
    const properties = redactSensitiveFields(otherProperties, {
      allowKeys: POSTHOG_REQUIRED_KEYS,
      maxLength: MAX_STACK_LENGTH,
      maxDepth: 6,
    });
    if (exceptionList !== undefined) {
      properties.$exception_list = redactExceptionList(exceptionList);
    }

    return {
      ...event,
      properties: properties as CaptureEvent['properties'],
      ...(event.$set && { $set: redactSensitiveFields(event.$set) }),
      ...(event.$set_once && { $set_once: redactSensitiveFields(event.$set_once) }),
    };
  } catch {
    return isException ? null : event;
  }
}

// ─── Inicialização ───────────────────────────────────────────────────────────

// Assinatura precisa retornar Promise para o chamador em App.tsx usar o mesmo padrão
// fire-and-forget (.catch()) de initializePurchases, mesmo não havendo trabalho
// assíncrono aqui.
// eslint-disable-next-line @typescript-eslint/require-await
export async function initializeAnalytics(): Promise<void> {
  // Guard: não inicializa duas vezes (mesmo padrão de setupAxiosInterceptors em auth.store.ts).
  if (client) return;

  const apiKey = getPostHogApiKey();
  if (!apiKey) {
    // Sem chave: nada é enviado — e o que esperava a inicialização é descartado.
    pendingErrors.length = 0;
    return;
  }

  // CP-N0.1 — opções conferidas no código da 4.85.1 (iguais na 4.90.1, CP-N1.6):
  // • errorTracking.autocapture: exceções não tratadas (ErrorUtils global
  //   handler) e promises rejeitadas sem catch; `console: false` (nada de
  //   console.error virando exceção — ele pode levar objetos com dado).
  // • captureAppLifecycleEvents: true, como já era (é o padrão do SDK).
  // • enableSessionReplay: false (padrão do SDK, explícito aqui). Toques e
  //   telas automáticos só existem via <PostHogProvider autocapture>, que o
  //   app não usa.
  // • before_send: filtro de privacidade acima, em todo evento.
  client = new PostHog(apiKey, {
    captureAppLifecycleEvents: true,
    enableSessionReplay: false,
    errorTracking: {
      autocapture: {
        uncaughtExceptions: true,
        unhandledRejections: true,
        console: false,
      },
    },
    before_send: redactAnalyticsEvent,
  });

  flushPendingErrors();
}

export function identifyAnalyticsUser(userId: string): void {
  if (!client) return;

  try {
    client.identify(userId);
  } catch {
    // Melhor esforço: analytics não deve afetar o fluxo de autenticação.
  }
}

export function resetAnalyticsUser(): void {
  if (!client) return;

  try {
    client.reset();
  } catch {
    // Melhor esforço: analytics não deve afetar o fluxo de autenticação.
  }
}

/**
 * Evento de produto para o PostHog. CP-N0.4: só nomes do catálogo fechado
 * (@blendi/shared, analytics/events.ts) — o tipo obriga — e só as
 * propriedades listadas para o evento, com valor do tipo certo; o resto é
 * descartado também em tempo de execução (o before_send ainda passa o
 * redator por cima). Sem texto livre: não há onde caber dado de saúde.
 */
export function trackEvent<E extends AppAnalyticsEventName>(
  eventName: E,
  properties?: AnalyticsEventProperties<E>,
): void {
  if (!client) return;

  try {
    const sanitized = sanitizeAnalyticsEvent(eventName, properties);
    if (!sanitized) {
      if (__DEV__) console.warn(`[analytics] evento fora do catálogo descartado: ${String(eventName)}`);
      return;
    }
    if (__DEV__ && sanitized.dropped.length > 0) {
      console.warn(`[analytics] ${eventName}: propriedades fora do catálogo descartadas: ${sanitized.dropped.join(', ')}`);
    }
    client.capture(sanitized.name, sanitized.properties);
  } catch {
    // Melhor esforço: analytics não deve afetar nenhum fluxo principal.
  }
}

// ─── CP-N0.1: erros do app ───────────────────────────────────────────────────

export type AppErrorArea =
  | 'render'
  | 'api'
  | 'storage'
  | 'ai'
  | 'camera'
  | 'notifications'
  | 'purchases'
  | 'auth'
  | 'diagnostics';

/**
 * Contexto permitido de um erro. Só estes campos saem (lista fechada), e
 * mesmo assim passam pelo redator. Nunca corpo, cabeçalho, query, mensagem
 * do usuário ou dado do perfil.
 */
export interface AppErrorContext {
  area: AppErrorArea;
  /** Operação curta e fixa (ex.: 'mmkv-read', 'purchase-verify'). */
  operation?: string;
  /** X-Request-Id da API, para cruzar com o log do Railway. */
  requestId?: string;
  method?: string;
  /** Rota sem ids e sem query (ex.: '/blend-logs/:id'). */
  route?: string;
  status?: number;
  durationMs?: number;
  /** Código de erro nosso ou do SDK (ex.: 'purchases/...', 'ECONNABORTED'). */
  code?: string;
  /** Pilha de componentes do React (só nomes de componentes). */
  componentStack?: string;
}

const CONTEXT_KEYS: ReadonlyArray<keyof AppErrorContext> = [
  'area', 'operation', 'requestId', 'method', 'route', 'status', 'durationMs', 'code', 'componentStack',
];

// Proteção contra rajada (ex.: MMKV falhando a cada gravação, offline em
// loop): o mesmo erro no máximo uma vez por minuto, e um teto por sessão —
// o plano do PostHog conta exceções.
const DUPLICATE_WINDOW_MS = 60_000;
const MAX_ERRORS_PER_SESSION = 50;
const MAX_PENDING_ERRORS = 10;
const lastSentAt = new Map<string, number>();
let sentThisSession = 0;

// Erros que acontecem antes do PostHog subir (ex.: chave do MMKV no boot)
// esperam aqui e saem na inicialização; sem chave, são descartados.
const pendingErrors: Array<{ error: Error; properties: Record<string, unknown> }> = [];

let currentScreen: string | undefined;

/** Tela atual (nome da rota), atualizada pelo listener de navegação do App.tsx. */
export function setAnalyticsScreen(screenName: string | undefined): void {
  currentScreen = screenName;
}

function getAppVersion(): string | undefined {
  const version: unknown = Constants.expoConfig?.version;
  return typeof version === 'string' ? version : undefined;
}

/** Cópia segura do erro: só nome, mensagem e stack mascarados (nada de config/response/cause do axios). */
function toSafeError(error: unknown): Error {
  if (error instanceof Error) {
    const safe = new Error(redactSensitiveText(error.message, { maxLength: MAX_EXCEPTION_MESSAGE_LENGTH }));
    safe.name = redactSensitiveText(error.name || 'Error', { maxLength: 100 });
    safe.stack = error.stack ? redactSensitiveText(error.stack, { maxLength: MAX_STACK_LENGTH }) : undefined;
    return safe;
  }
  const safe = new Error(
    typeof error === 'string' ? redactSensitiveText(error, { maxLength: MAX_EXCEPTION_MESSAGE_LENGTH }) : 'Non-Error value thrown'
  );
  safe.name = 'NonError';
  return safe;
}

function buildProperties(context: AppErrorContext): Record<string, unknown> {
  const allowed: Record<string, unknown> = {};
  for (const key of CONTEXT_KEYS) {
    const value = context[key];
    if (value !== undefined && value !== null && value !== '') allowed[key] = value;
  }
  return redactSensitiveFields({
    ...allowed,
    ...(currentScreen && { screen: currentScreen }),
    appVersion: getAppVersion(),
    platform: Platform.OS,
  }, { maxLength: 2_000 });
}

function shouldSend(dedupeKey: string): boolean {
  const now = Date.now();
  const last = lastSentAt.get(dedupeKey);
  if (last !== undefined && now - last < DUPLICATE_WINDOW_MS) return false;
  if (sentThisSession >= MAX_ERRORS_PER_SESSION) return false;
  lastSentAt.set(dedupeKey, now);
  sentThisSession += 1;
  return true;
}

function flushPendingErrors(): void {
  const pending = pendingErrors.splice(0, pendingErrors.length);
  for (const { error, properties } of pending) {
    try {
      client?.captureException(error, properties as CaptureProperties);
    } catch {
      // Melhor esforço.
    }
  }
}

/**
 * Registra um erro do app no PostHog (Error tracking). Melhor esforço: nunca
 * lança, nunca muda o fluxo de quem chama. Sem chave do PostHog, nada sai.
 */
export function captureAppError(error: unknown, context: AppErrorContext): void {
  try {
    const safeError = toSafeError(error);
    const properties = buildProperties(context);
    const dedupeKey = `${context.area}|${context.operation ?? ''}|${safeError.name}|${safeError.message.slice(0, 120)}`;
    if (!shouldSend(dedupeKey)) return;

    if (!client) {
      if (pendingErrors.length < MAX_PENDING_ERRORS) pendingErrors.push({ error: safeError, properties });
      return;
    }

    client.captureException(safeError, properties as CaptureProperties);
  } catch {
    // Melhor esforço: monitoramento nunca derruba uma tela.
  }
}

// ─── CP-N1.6: erro de teste dos source maps ──────────────────────────────────

/** Mensagem fixa do erro de teste: é por ela que se acha o evento no PostHog. */
export const SOURCE_MAP_TEST_ERROR_MESSAGE = 'BLENDi source map test';

/**
 * Envia ao PostHog um erro de teste criado aqui, no nosso código, para conferir
 * que a pilha chega legível (arquivo, função e linha) depois do build. Não
 * lança nem derruba nada: só captureException, que passa pelo before_send
 * como todo evento. Contexto fechado: nada da conta, nada de saúde.
 *
 * Só é chamada pelo gatilho escondido do Perfil, que não existe em produção
 * (isProductionBuild). Fica fora do limite de repetição do captureAppError
 * para que cada toque de teste saia de fato.
 *
 * @returns false quando o PostHog não está configurado (nada foi enviado).
 */
export function sendSourceMapTestError(): boolean {
  if (!client) return false;

  try {
    const error = new Error(SOURCE_MAP_TEST_ERROR_MESSAGE);
    error.name = 'SourceMapTestError';
    client.captureException(error, buildProperties({ area: 'diagnostics', operation: 'source-map-test' }) as CaptureProperties);
    return true;
  } catch {
    return false;
  }
}
