// packages/shared/src/analytics/events.ts
// CP-N0.4 — Catálogo FECHADO dos eventos de analytics (PostHog), do app e da
// API. Um evento só sai se o nome estiver aqui, e só com as propriedades
// listadas para ele, cada uma de um tipo simples:
//   • enum    — texto de uma lista fechada de valores;
//   • token   — identificador curto de formato fechado (id de produto da
//               loja, id de etapa do tutorial...): sem espaço livre, sem
//               texto digitado pelo usuário;
//   • number  — número finito (contagem, duração, posição);
//   • boolean.
// Não existe tipo "texto livre": não há onde encaixar alimento, refeição,
// mensagem do Pulse AI ou qualquer dado de saúde. O teste events.test.ts
// recusa propriedade com nome pessoal/de saúde (redator único do CP-N0.1) e
// qualquer nome com valor nutricional (calorias, macros...).
//
// Regras:
//   • Nenhum evento existente muda de nome nem de propriedade (o histórico do
//     PostHog depende deles). Para mudar, crie um evento novo.
//   • Nenhum enum vazio (teste-guarda). As listas do contador de calorias
//     moram em calorieCounter.ts (fonte única para os blocos seguintes).
//   • Eventos novos do contador de calorias (plano mestre, seção 12) estão
//     aqui só como definição: nada os envia ainda.
//
// Filtro em tempo de execução: sanitizeAnalyticsEvent (melhor esforço, nunca
// lança) — usado pelo trackEvent do app e pelo captureServerEvent da API.

import { AI_FEATURES } from '../aiFeatures';
import { TUTORIAL_TOPICS } from '../schemas/tutorial';
import { BLENDI_MODELS } from '../blenderLimits';
import {
  DIET_FORMATS,
  DIET_SOURCES,
  FOOD_LOG_SOURCES,
  MEAL_COPY_ENTRIES,
  MEAL_OPTIONS,
  PAYWALL_TRIGGERS,
  SHARE_CARD_TYPES,
} from '../calorieCounter';
import { PROGRESS_PERIODS } from '../progress/progressConstants';
import { TUTORIAL_STEP_ID_PATTERN } from '../schemas/tutorial';
import { HEALTH_DATA_CONSENT_STATUSES, PLAN_FOLLOWING_ANSWERS } from '../targets/targetConstants';

// ─── Tipos de propriedade ────────────────────────────────────────────────────

export interface EnumPropertySpec<V extends string = string> {
  readonly type: 'enum';
  readonly values: readonly V[];
}

export interface TokenPropertySpec {
  readonly type: 'token';
  /** Formato aceito (padrão: TOKEN_PATTERN). */
  readonly pattern?: RegExp;
}

export interface NumberPropertySpec {
  readonly type: 'number';
}

export interface BooleanPropertySpec {
  readonly type: 'boolean';
}

export type AnalyticsPropertySpec =
  | EnumPropertySpec
  | TokenPropertySpec
  | NumberPropertySpec
  | BooleanPropertySpec;

export interface AnalyticsEventSpec {
  /** Quem envia: app, API ou os dois. */
  readonly source: 'app' | 'server';
  /** true = definido para o contador de calorias, ainda sem uso. */
  readonly planned?: true;
  readonly properties: Readonly<Record<string, AnalyticsPropertySpec>>;
}

/** Identificador curto: letras, dígitos e . _ : - (até 64). */
export const TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const MAX_TOKEN_LENGTH = 64;

const enumOf = <const V extends string>(values: readonly V[]): EnumPropertySpec<V> => ({ type: 'enum', values });
const token = (pattern?: RegExp): TokenPropertySpec => (pattern ? { type: 'token', pattern } : { type: 'token' });
const num: NumberPropertySpec = { type: 'number' };
const bool: BooleanPropertySpec = { type: 'boolean' };

// Listas de valores reaproveitadas.
const PAYWALL_PREVIEW_SOURCES = ['pulse_ai', 'pantry_scanner'] as const;
/** Telas do screen_viewed (TRACKED_SCREEN_NAMES do App.tsx; o teste do app confere). */
export const ANALYTICS_SCREEN_NAMES = [
  'OnboardingModel',
  'OnboardingGoal',
  // CP-N3.4 — "Você segue um plano alimentar?" e consentimento de dados de saúde.
  'OnboardingPlanFollowing',
  'OnboardingHealthConsent',
  'OnboardingDiet',
  'OnboardingBody',
  'OnboardingMacros',
  'OnboardingBuildingPlan',
  'Upgrade',
  'Blend',
  'PantryScanner',
] as const;
const PANTRY_OPEN_SOURCES = ['tab', 'home_card', 'daily_recipe', 'deep_link'] as const;
// CP-N3.5 — 'topic': tour de um tema (página Tutoriais). Valor novo no enum,
// mesma propriedade.
const TUTORIAL_MODES = ['full', 'whatsNew', 'review', 'topic'] as const;
const TUTORIAL_UNAVAILABLE_REASONS = [
  'condition',
  'route',
  'anchorUnknown',
  'anchorTimeout',
  'duplicate',
  'invalidText',
] as const;
// Mesmos tipos do NotificationLog da API; tipos novos entram aqui junto.
const NOTIFICATION_TYPES = [
  'dailyPulse',
  'streakReminder',
  'supplementReminder',
  'hydrationReminder',
  'levelUp',
  'weeklyReport',
] as const;
// Faixas, nunca o valor: a diferença percentual que o usuário corrigiu na
// estimativa da IA e o tamanho do streak perdido.
const DELTA_BUCKETS = ['lt_10', '10_25', '25_50', 'gt_50'] as const;
// CP-N4.1 — período do Progresso (PROGRESS_PERIODS) como texto do enum.
const PROGRESS_PERIOD_VALUES = PROGRESS_PERIODS.map(period => `${period}` as const);
const STREAK_LENGTH_BUCKETS = ['1', '2_6', '7_29', '30_99', '100_plus'] as const;

// Loja do RevenueCat (APP_STORE, PLAY_STORE, ...): só maiúsculas e "_".
const STORE_PATTERN = /^[A-Z_]{1,32}$/;
// Preço formatado pela loja ("R$ 19,90", "$4.99", "19,90 €"): símbolo de
// moeda, letras do código, dígitos, separadores e espaço — até 24.
const PRICE_STRING_PATTERN = /^[\p{Sc}\p{L}\d.,'\s]{1,24}$/u; // \s já cobre o espaço inseparável
const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
// Id de etapa do tutorial (mesmo formato do roteiro, 'home.welcome'), ou
// 'none' (pular sem etapa na tela).
const TUTORIAL_STEP_PATTERN = new RegExp(`^(?:none|${TUTORIAL_STEP_ID_PATTERN.source.replace(/^\^|\$$/g, '')})$`);

// ─── Catálogo ────────────────────────────────────────────────────────────────

export const ANALYTICS_EVENTS = {
  // ── App: eventos existentes (nomes e propriedades de antes do CP-N0.4) ──
  sign_up: { source: 'app', properties: { method: enumOf(['email', 'google', 'apple']) } },
  blend_completed: {
    source: 'app',
    properties: { blendiModel: enumOf(BLENDI_MODELS), durationSeconds: num },
  },
  ai_message_sent: { source: 'app', properties: { fromCache: bool } },
  pantry_scan_completed: { source: 'app', properties: {} },
  paywall_preview_shown: { source: 'app', properties: { source: enumOf(PAYWALL_PREVIEW_SOURCES) } },
  paywall_preview_tapped: { source: 'app', properties: { source: enumOf(PAYWALL_PREVIEW_SOURCES) } },
  purchase_completed: {
    source: 'app',
    properties: {
      planId: enumOf(['monthly', 'annual']),
      productIdentifier: token(),
      priceString: token(PRICE_STRING_PATTERN),
      currencyCode: token(CURRENCY_CODE_PATTERN),
    },
  },
  screen_viewed: {
    source: 'app',
    properties: { screen_name: enumOf(ANALYTICS_SCREEN_NAMES), source: enumOf(PANTRY_OPEN_SOURCES) },
  },
  // Tutorial guiado (features/tutorial/TutorialController.ts)
  tutorial_started: { source: 'app', properties: { mode: enumOf(TUTORIAL_MODES), steps: num } },
  // CP-N3.5 — tour de um tema da página Tutoriais. Evento novo (não muda o
  // tutorial_started): sai junto com ele, com o tema da lista fechada.
  tutorial_topic_started: { source: 'app', properties: { topic: enumOf(TUTORIAL_TOPICS), steps: num } },
  tutorial_step_viewed: {
    source: 'app',
    properties: { step_id: token(TUTORIAL_STEP_PATTERN), index: num, total: num },
  },
  tutorial_skipped: {
    source: 'app',
    properties: { step_id: token(TUTORIAL_STEP_PATTERN), mode: enumOf(TUTORIAL_MODES) },
  },
  tutorial_completed: { source: 'app', properties: { mode: enumOf(TUTORIAL_MODES) } },
  tutorial_step_unavailable: {
    source: 'app',
    properties: { step_id: token(TUTORIAL_STEP_PATTERN), reason: enumOf(TUTORIAL_UNAVAILABLE_REASONS) },
  },

  // ── API: eventos existentes (webhook do RevenueCat) ──
  subscription_renewed: {
    source: 'server',
    properties: { product_id: token(), store: token(STORE_PATTERN) },
  },
  subscription_cancel_requested: {
    source: 'server',
    properties: { product_id: token(), store: token(STORE_PATTERN) },
  },
  subscription_expired: {
    source: 'server',
    properties: { product_id: token(), store: token(STORE_PATTERN) },
  },

  // ── Contador de calorias (plano mestre, seção 12): só definição ──
  // CP-N3.4 — enviados pelo APP, uma vez por resposta da pessoa. Só a
  // resposta (lista fechada): nenhum valor de corpo, meta, idade ou sexo.
  onboarding_diet_answer: { source: 'app', properties: { answer: enumOf(PLAN_FOLLOWING_ANSWERS) } },
  health_data_consent_answered: { source: 'app', properties: { status: enumOf(HEALTH_DATA_CONSENT_STATUSES) } },
  // CP-N3.1 — enviado pelo servidor quando a PRIMEIRA versão de uma dieta é criada.
  diet_created: {
    source: 'server',
    properties: { format: enumOf(DIET_FORMATS), source: enumOf(DIET_SOURCES) },
  },
  diet_import_started: { source: 'app', planned: true, properties: {} },
  diet_import_succeeded: { source: 'app', planned: true, properties: {} },
  diet_import_failed: { source: 'app', planned: true, properties: {} },
  // CP-N3.3 — enviados pelo APP (sabe a hora do toque mesmo sem internet), uma
  // vez por ação da pessoa, nunca no reenvio da fila. "Comi diferente" →
  // meal_marked com option 'other'. on_time: isMealMarkedOnTime (shared).
  meal_marked: { source: 'app', properties: { option: enumOf(MEAL_OPTIONS), on_time: bool } },
  meal_skipped: { source: 'app', properties: {} },
  // CP-N2.2 — registro manual pelo botão "+ Registrar" ou pelo "+" da refeição.
  // CP-R1 — `entry` (só na cópia, source 'copy'): de onde a pessoa copiou.
  // Propriedade nova e opcional: os eventos de antes continuam iguais.
  meal_logged: { source: 'app', properties: { source: enumOf(FOOD_LOG_SOURCES), entry: enumOf(MEAL_COPY_ENTRIES) } },
  // CP-N2.1 — enviado pelo Diário ao tocar "Desfazer" (sem dado do registro).
  log_undone: { source: 'app', properties: {} },
  ai_quota_shown: { source: 'app', planned: true, properties: { feature: enumOf(AI_FEATURES) } },
  ai_quota_exhausted: { source: 'app', planned: true, properties: { feature: enumOf(AI_FEATURES) } },
  ai_value_edited: { source: 'app', planned: true, properties: { delta_bucket: enumOf(DELTA_BUCKETS) } },
  // CP-N2.3 — enviado pela tela Upgrade quando quem abriu diz a origem.
  paywall_viewed: { source: 'app', properties: { trigger: enumOf(PAYWALL_TRIGGERS) } },
  paywall_dismissed: { source: 'app', planned: true, properties: {} },
  trial_started: { source: 'app', planned: true, properties: {} },
  trial_converted: { source: 'app', planned: true, properties: {} },
  trial_cancelled: { source: 'app', planned: true, properties: {} },
  streak_freeze_used: { source: 'app', planned: true, properties: {} },
  streak_broken: { source: 'app', planned: true, properties: { length_bucket: enumOf(STREAK_LENGTH_BUCKETS) } },
  mission_completed: { source: 'app', planned: true, properties: { id: token() } },
  notification_sent: { source: 'server', planned: true, properties: { type: enumOf(NOTIFICATION_TYPES) } },
  notification_opened: { source: 'app', planned: true, properties: { type: enumOf(NOTIFICATION_TYPES) } },
  notification_suppressed_by_cap: {
    source: 'server',
    planned: true,
    properties: { type: enumOf(NOTIFICATION_TYPES) },
  },
  notifications_disabled: { source: 'app', planned: true, properties: { type: enumOf(NOTIFICATION_TYPES) } },
  share_card_created: { source: 'app', planned: true, properties: { type: enumOf(SHARE_CARD_TYPES) } },
  share_card_shared: { source: 'app', planned: true, properties: { type: enumOf(SHARE_CARD_TYPES) } },
  // CP-N4.1 — Progresso. history_locked_viewed: a parte bloqueada do grátis
  // apareceu (uma vez por abertura da tela). Só o período e se o dia abriu
  // para leitura: nenhuma data, meta ou valor.
  history_locked_viewed: { source: 'app', properties: {} },
  progress_viewed: { source: 'app', properties: {} },
  progress_period_changed: { source: 'app', properties: { period: enumOf(PROGRESS_PERIOD_VALUES) } },
  progress_day_opened: { source: 'app', properties: { read_only: bool } },
  // CP-N4.4 — relatório semanal: só o plano e a direção (nenhuma data, meta ou valor).
  weekly_report_opened: { source: 'app', properties: { tier: enumOf(['free', 'pro']) } },
  weekly_report_week_changed: { source: 'app', properties: { direction: enumOf(['older', 'newer']) } },
} as const satisfies Record<string, AnalyticsEventSpec>;

// ─── Tipos derivados ─────────────────────────────────────────────────────────

type Catalog = typeof ANALYTICS_EVENTS;

export type AnalyticsEventName = keyof Catalog;

/** Eventos que a API envia (captureServerEvent). */
export type ServerAnalyticsEventName = {
  [E in AnalyticsEventName]: Catalog[E]['source'] extends 'server' ? E : never;
}[AnalyticsEventName];

/** Eventos que o app envia (trackEvent). */
export type AppAnalyticsEventName = Exclude<AnalyticsEventName, ServerAnalyticsEventName>;

type PropertyValue<S> = S extends EnumPropertySpec<infer V>
  ? V
  : S extends NumberPropertySpec
    ? number
    : S extends BooleanPropertySpec
      ? boolean
      : string;

/** Propriedades aceitas pelo evento E (todas opcionais). */
export type AnalyticsEventProperties<E extends AnalyticsEventName> =
  keyof Catalog[E]['properties'] extends never
    ? Record<string, never>
    : { [K in keyof Catalog[E]['properties']]?: PropertyValue<Catalog[E]['properties'][K]> };

export type AnalyticsScreenName = (typeof ANALYTICS_SCREEN_NAMES)[number];

export function isAnalyticsScreenName(value: unknown): value is AnalyticsScreenName {
  return typeof value === 'string' && (ANALYTICS_SCREEN_NAMES as readonly string[]).includes(value);
}

// ─── Filtro em tempo de execução ─────────────────────────────────────────────

export function isAnalyticsEventName(value: unknown): value is AnalyticsEventName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ANALYTICS_EVENTS, value);
}

function acceptsValue(spec: AnalyticsPropertySpec, value: unknown): boolean {
  switch (spec.type) {
    case 'enum':
      return typeof value === 'string' && spec.values.includes(value);
    case 'token':
      return (
        typeof value === 'string'
        && value.length <= MAX_TOKEN_LENGTH
        && (spec.pattern ?? TOKEN_PATTERN).test(value)
      );
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return false;
  }
}

export interface SanitizedAnalyticsEvent {
  name: AnalyticsEventName;
  properties: Record<string, string | number | boolean>;
  /** Nomes das propriedades descartadas (fora da lista ou com valor inválido). */
  dropped: string[];
}

/**
 * Devolve o evento só com as propriedades do catálogo e de valor válido;
 * null se o nome não está no catálogo. Nunca lança (melhor esforço).
 */
export function sanitizeAnalyticsEvent(name: unknown, properties?: unknown): SanitizedAnalyticsEvent | null {
  try {
    if (!isAnalyticsEventName(name)) return null;
    const specs = ANALYTICS_EVENTS[name].properties as Readonly<Record<string, AnalyticsPropertySpec>>;
    const output: Record<string, string | number | boolean> = {};
    const dropped: string[] = [];

    if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
      for (const [key, value] of Object.entries(properties as Record<string, unknown>)) {
        if (value === undefined) continue;
        const spec = Object.prototype.hasOwnProperty.call(specs, key) ? specs[key] : undefined;
        if (spec && acceptsValue(spec, value)) {
          output[key] = value as string | number | boolean;
        } else {
          dropped.push(key);
        }
      }
    }

    return { name, properties: output, dropped };
  } catch {
    return null;
  }
}
