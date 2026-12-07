// apps/mobile/src/services/errorReporting.ts
// CP-N0.1 — Ponto único para os catches do app registrarem um erro no
// PostHog sem risco nenhum para o fluxo de quem chama: mesmo que o módulo de
// analytics falhe (ou esteja substituído num teste), aqui nada lança.

import { captureAppError, type AppErrorContext } from './analytics.service';

export type { AppErrorArea, AppErrorContext } from './analytics.service';

export function reportAppError(error: unknown, context: AppErrorContext): void {
  try {
    captureAppError(error, context);
  } catch {
    // Melhor esforço.
  }
}
