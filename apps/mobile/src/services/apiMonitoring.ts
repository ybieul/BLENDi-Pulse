// apps/mobile/src/services/apiMonitoring.ts
// CP-N0.1 — Erros da API no PostHog, cruzáveis com o log do Railway.
//
// • Toda requisição sai com um X-Request-Id gerado aqui (a API aceita o id
//   do cliente quando tem formato seguro e o devolve). Assim até um timeout,
//   em que não chega resposta nenhuma, tem um id para procurar no Railway.
// • Respostas 5xx, timeout e falha de rede viram captureAppError (área
//   'api') com método, rota sem ids e sem query, status, duração, código de
//   erro da API e o X-Request-Id. 4xx (regra de negócio, sessão expirada,
//   validação) NÃO viram erro.
// • Nunca muda o resultado da requisição: o erro original segue para quem
//   chamou, exatamente como antes.

import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';

import { reportAppError } from './errorReporting';

const REQUEST_ID_HEADER = 'X-Request-Id';
const STARTED_AT = Symbol('apiMonitoringStartedAt');

type MonitoredConfig = InternalAxiosRequestConfig & { [STARTED_AT]?: number };

// Id curto [A-Za-z0-9-] (até 64), aceito pelo middleware requestContext da API.
export function generateRequestId(): string {
  const random = (): string => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return `app-${Date.now().toString(36)}-${random()}${random()}`;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC = /^\d+$/;
const SAFE_SEGMENT = /^[a-z][a-z-]{0,30}$/;

/** '/blend-logs/665f…?from=2026-01-01' → '/blend-logs/:id' (sem ids, sem query). */
export function normalizeApiRoute(url: string | undefined): string {
  if (!url) return '(unknown)';
  try {
    const withoutOrigin = url.replace(/^[a-z]+:\/\/[^/]+/i, '');
    const path = withoutOrigin.split(/[?#]/, 1)[0] ?? '';
    const segments = path.split('/').filter(Boolean).map(segment => {
      if (OBJECT_ID.test(segment) || UUID.test(segment) || NUMERIC.test(segment)) return ':id';
      return SAFE_SEGMENT.test(segment) ? segment : ':x';
    });
    return `/${segments.join('/')}`;
  } catch {
    return '(unknown)';
  }
}

const DELIBERATE_API_CODE = /^[A-Za-z][A-Za-z0-9-]*\/[a-z0-9-]+$|^unexpected-error$/;

function readApiErrorCode(error: AxiosError): string | undefined {
  const data: unknown = error.response?.data;
  const code = data && typeof data === 'object' ? (data as { code?: unknown }).code : undefined;
  return typeof code === 'string' && DELIBERATE_API_CODE.test(code) ? code : undefined;
}

/** 5xx, timeout ou falha de rede: o que vale registrar. 4xx e cancelamento, não. */
export function isMonitoredApiFailure(error: AxiosError): boolean {
  if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return false;
  const status = error.response?.status;
  if (status !== undefined) return status >= 500;
  return true; // sem resposta: timeout (ECONNABORTED/ETIMEDOUT) ou rede
}

export function installApiMonitoring(instance: AxiosInstance): void {
  instance.interceptors.request.use(config => {
    try {
      const monitored = config as MonitoredConfig;
      monitored[STARTED_AT] = Date.now();
      // Um id novo por tentativa (o retry depois do refresh também ganha o seu).
      monitored.headers.set(REQUEST_ID_HEADER, generateRequestId());
    } catch {
      // Melhor esforço.
    }
    return config;
  });

  instance.interceptors.response.use(
    response => response,
    (error: unknown) => {
      try {
        if (axios.isAxiosError(error) && isMonitoredApiFailure(error)) {
          const config = error.config as MonitoredConfig | undefined;
          const startedAt = config?.[STARTED_AT];
          const responseRequestId: unknown = error.response?.headers?.['x-request-id'];
          const sentRequestId: unknown = config?.headers?.get?.(REQUEST_ID_HEADER);
          reportAppError(error, {
            area: 'api',
            operation: error.response ? 'http-5xx' : error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' ? 'timeout' : 'network',
            method: config?.method?.toUpperCase(),
            route: normalizeApiRoute(config?.url),
            status: error.response?.status,
            durationMs: typeof startedAt === 'number' ? Date.now() - startedAt : undefined,
            code: readApiErrorCode(error) ?? error.code,
            requestId:
              typeof responseRequestId === 'string'
                ? responseRequestId
                : typeof sentRequestId === 'string'
                  ? sentRequestId
                  : undefined,
          });
        }
      } catch {
        // Melhor esforço: o monitoramento nunca troca o erro de quem chamou.
      }
      // O erro original, intacto (pode não ser um Error: o interceptor só repassa).
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject(error);
    }
  );
}
