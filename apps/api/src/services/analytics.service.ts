import {
  sanitizeAnalyticsEvent,
  type AnalyticsEventProperties,
  type ServerAnalyticsEventName,
} from '@blendi/shared';
import { PostHog } from 'posthog-node';
import { env } from '../config/env';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';

let client: PostHog | null = null;

function getClient(): PostHog | null {
  if (client) return client;
  if (!env.POSTHOG_API_KEY) return null;

  client = new PostHog(env.POSTHOG_API_KEY);
  return client;
}

/**
 * Evento de servidor para o PostHog. CP-N0.4: só nomes do catálogo fechado
 * (@blendi/shared, analytics/events.ts) — o tipo obriga — e só as
 * propriedades listadas para o evento; o resto é descartado também em tempo
 * de execução (melhor esforço: nunca lança, nunca derruba a requisição).
 */
export function captureServerEvent<E extends ServerAnalyticsEventName>(
  distinctId: string,
  event: E,
  properties?: AnalyticsEventProperties<E>
): void {
  try {
    const sanitized = sanitizeAnalyticsEvent(event, properties);
    if (!sanitized) {
      logger.warn('analytics/event-dropped', '[analytics.service] event not in the catalog, dropped', {
        analyticsEvent: typeof event === 'string' ? event.slice(0, 64) : 'invalid',
      });
      return;
    }
    if (sanitized.dropped.length > 0) {
      logger.warn('analytics/event-dropped', '[analytics.service] properties outside the catalog were dropped', {
        analyticsEvent: event,
        droppedProperties: sanitized.dropped.slice(0, 10),
      });
    }

    const posthog = getClient();
    if (!posthog) return;

    posthog.capture({ distinctId, event: sanitized.name, properties: sanitized.properties });
  } catch (err) {
    logger.warn('analytics/capture-failed', '[analytics.service] failed to capture event', { analyticsEvent: event, ...describeErrorForLog(err) });
  }
}
