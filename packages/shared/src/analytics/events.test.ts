// CP-N0.4 — Catálogo fechado de eventos: guarda de privacidade e filtro.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AI_FEATURES } from '../aiFeatures';
import {
  DIET_FORMATS,
  DIET_SOURCES,
  FOOD_LOG_SOURCES,
  MEAL_OPTIONS,
  PAYWALL_TRIGGERS,
  SHARE_CARD_TYPES,
} from '../calorieCounter';
import { HEALTH_DATA_CONSENT_STATUSES, PLAN_FOLLOWING_ANSWERS } from '../targets/targetConstants';
import { TUTORIAL_CONTENT } from '../tutorial/tutorial.content';
import { isSensitiveFieldName } from '../utils/logRedaction';
import {
  ANALYTICS_EVENTS,
  type AnalyticsPropertySpec,
  isAnalyticsEventName,
  isAnalyticsScreenName,
  sanitizeAnalyticsEvent,
} from './events';

// Valor nutricional em nome de evento ou de propriedade (além do redator).
const NUTRITION_PATTERN =
  /(calor|kcal|protein|carb|fat|fiber|fibre|sugar|sodium|macro|nutri|gram|portion|serving|weight|bmi|bodyfat)/i;

const entries = Object.entries(ANALYTICS_EVENTS) as Array<
  [string, { source: string; planned?: true; properties: Record<string, AnalyticsPropertySpec> }]
>;

describe('CP-N0.4 — catálogo de eventos: privacidade', () => {
  it('nenhuma propriedade com nome pessoal ou de saúde (lista do redator único)', () => {
    for (const [event, spec] of entries) {
      for (const property of Object.keys(spec.properties)) {
        assert.equal(isSensitiveFieldName(property), false, `${event}.${property} tem nome sensível`);
      }
    }
  });

  it('nenhum evento nem propriedade com valor nutricional', () => {
    for (const [event, spec] of entries) {
      assert.doesNotMatch(event, NUTRITION_PATTERN, `evento ${event}`);
      for (const property of Object.keys(spec.properties)) {
        assert.doesNotMatch(property, NUTRITION_PATTERN, `${event}.${property}`);
      }
    }
  });

  it('o redator único cobre os nomes do contador de calorias', () => {
    for (const name of ['allergies', 'diet', 'goal', 'weight', 'height', 'birthDate', 'age', 'food', 'mealName',
      'calories', 'protein', 'carbs', 'fat', 'kcal']) {
      assert.equal(isSensitiveFieldName(name), true, name);
    }
    // `nutrient` leva o NOME do nutriente no log do requestCheck — continua visível.
    assert.equal(isSensitiveFieldName('nutrient'), false);
  });

  it('só tipos simples: enum, token, número ou booleano (sem texto livre)', () => {
    for (const [event, spec] of entries) {
      for (const [property, propertySpec] of Object.entries(spec.properties)) {
        assert.ok(['enum', 'token', 'number', 'boolean'].includes(propertySpec.type), `${event}.${property}`);
      }
    }
  });

  it('nomes em snake_case, sem repetição', () => {
    for (const [event] of entries) assert.match(event, /^[a-z][a-z0-9_]*$/);
  });
});

describe('CP-N0.4 — catálogo de eventos: eventos existentes intactos', () => {
  it('os eventos de hoje continuam com os mesmos nomes e propriedades', () => {
    const expected: Record<string, string[]> = {
      sign_up: ['method'],
      blend_completed: ['blendiModel', 'durationSeconds'],
      ai_message_sent: ['fromCache'],
      pantry_scan_completed: [],
      paywall_preview_shown: ['source'],
      paywall_preview_tapped: ['source'],
      purchase_completed: ['planId', 'productIdentifier', 'priceString', 'currencyCode'],
      screen_viewed: ['screen_name', 'source'],
      tutorial_started: ['mode', 'steps'],
      tutorial_topic_started: ['topic', 'steps'],
      tutorial_step_viewed: ['step_id', 'index', 'total'],
      tutorial_skipped: ['step_id', 'mode'],
      tutorial_completed: ['mode'],
      tutorial_step_unavailable: ['step_id', 'reason'],
      subscription_renewed: ['product_id', 'store'],
      subscription_cancel_requested: ['product_id', 'store'],
      subscription_expired: ['product_id', 'store'],
      // CP-N2.1 — Diário: "Desfazer" de uma exclusão.
      log_undone: [],
      // CP-N2.2 — registro rápido (só a origem, sem valor nutricional).
      meal_logged: ['source', 'entry'],
      // CP-N2.3 — paywall com a origem (cadeado de recurso Pro, por ex.).
      paywall_viewed: ['trigger'],
      // CP-N3.1 — dieta criada (servidor, só formato e origem).
      diet_created: ['format', 'source'],
      // CP-N3.3 — marcar refeição da dieta (app): opção e se foi no horário.
      meal_marked: ['option', 'on_time'],
      meal_skipped: [],
      // CP-N3.4 — resposta do plano alimentar e do consentimento (só a resposta).
      onboarding_diet_answer: ['answer'],
      health_data_consent_answered: ['status'],
      // CP-N4.1 — Progresso (nenhuma data, meta ou valor).
      history_locked_viewed: [],
      progress_viewed: [],
      progress_period_changed: ['period'],
      progress_day_opened: ['read_only'],
      // CP-N4.4 — relatório semanal (só o plano e a direção).
      weekly_report_opened: ['tier'],
      weekly_report_week_changed: ['direction'],
    };
    for (const [event, properties] of Object.entries(expected)) {
      assert.ok(isAnalyticsEventName(event), event);
      const spec = ANALYTICS_EVENTS[event as keyof typeof ANALYTICS_EVENTS];
      assert.deepEqual(Object.keys(spec.properties).sort(), [...properties].sort(), event);
      assert.equal('planned' in spec, false, `${event} já é enviado`);
    }
  });

  it('eventos do servidor marcados como server', () => {
    for (const event of ['subscription_renewed', 'subscription_cancel_requested', 'subscription_expired', 'diet_created'] as const) {
      assert.equal(ANALYTICS_EVENTS[event].source, 'server');
    }
  });

  it('CP-N3.4: respostas do onboarding usam as listas fechadas do shared', () => {
    assert.deepEqual([...ANALYTICS_EVENTS.onboarding_diet_answer.properties.answer.values], [...PLAN_FOLLOWING_ANSWERS]);
    assert.deepEqual([...ANALYTICS_EVENTS.health_data_consent_answered.properties.status.values], [...HEALTH_DATA_CONSENT_STATUSES]);
    assert.equal(ANALYTICS_EVENTS.onboarding_diet_answer.source, 'app');
    assert.equal(ANALYTICS_EVENTS.health_data_consent_answered.source, 'app');
    for (const screen of ['OnboardingPlanFollowing', 'OnboardingHealthConsent']) {
      assert.ok(isAnalyticsScreenName(screen), screen);
    }
    // Valor de saúde junto é descartado pelo filtro; resposta fora da lista some.
    const result = sanitizeAnalyticsEvent('health_data_consent_answered', { status: 'granted', weightKg: 80, age: 30, sex: 'female' });
    assert.deepEqual(result?.properties, { status: 'granted' });
    assert.deepEqual(sanitizeAnalyticsEvent('onboarding_diet_answer', { answer: 'outra' })?.properties, {});
  });

  it('ai_quota_* usa a lista fechada de features de IA', () => {
    const spec = ANALYTICS_EVENTS.ai_quota_shown.properties.feature;
    assert.deepEqual([...spec.values], [...AI_FEATURES]);
  });
});

describe('CP-N0.4 — sanitizeAnalyticsEvent', () => {
  it('evento fora do catálogo: null', () => {
    assert.equal(sanitizeAnalyticsEvent('meal_eaten_with_calories', { calories: 500 }), null);
    assert.equal(sanitizeAnalyticsEvent(undefined), null);
  });

  it('descarta propriedade fora da lista e valor inválido', () => {
    const result = sanitizeAnalyticsEvent('blend_completed', {
      blendiModel: 'ProPlus',
      durationSeconds: 42,
      calories: 300,
      foodName: 'banana',
    });
    assert.deepEqual(result?.properties, { blendiModel: 'ProPlus', durationSeconds: 42 });
    assert.deepEqual(result?.dropped.sort(), ['calories', 'foodName']);

    const invalid = sanitizeAnalyticsEvent('blend_completed', { blendiModel: 'Outro', durationSeconds: Number.NaN });
    assert.deepEqual(invalid?.properties, {});
  });

  it('token: só formato fechado, nada de texto livre', () => {
    assert.deepEqual(
      sanitizeAnalyticsEvent('tutorial_step_viewed', { step_id: 'home.welcome', index: 1, total: 9 })?.properties,
      { step_id: 'home.welcome', index: 1, total: 9 },
    );
    assert.deepEqual(sanitizeAnalyticsEvent('tutorial_skipped', { step_id: 'none', mode: 'full' })?.properties, {
      step_id: 'none',
      mode: 'full',
    });
    assert.deepEqual(
      sanitizeAnalyticsEvent('tutorial_step_viewed', { step_id: 'comi 2 bananas hoje' })?.properties,
      {},
    );
    assert.deepEqual(
      sanitizeAnalyticsEvent('subscription_renewed', { product_id: 'pulse_pro_monthly:p1m', store: 'APP_STORE' })
        ?.properties,
      { product_id: 'pulse_pro_monthly:p1m', store: 'APP_STORE' },
    );
  });

  it('CP-N3.5 — tutorial_topic_started: só tema da lista fechada', () => {
    assert.deepEqual(sanitizeAnalyticsEvent('tutorial_topic_started', { topic: 'diet', steps: 4 })?.properties, { topic: 'diet', steps: 4 });
    assert.deepEqual(sanitizeAnalyticsEvent('tutorial_topic_started', { topic: 'minha dieta da Ana', steps: 4 })?.properties, { steps: 4 });
    assert.deepEqual(sanitizeAnalyticsEvent('tutorial_started', { mode: 'topic', steps: 4 })?.properties, { mode: 'topic', steps: 4 });
  });

  it('toda etapa do roteiro do tutorial passa no step_id (senão o evento sairia sem a etapa)', () => {
    const ids = JSON.stringify(TUTORIAL_CONTENT).match(/"id":"[^"]+"/g)?.map(match => match.slice(6, -1)) ?? [];
    assert.ok(ids.length > 10);
    for (const id of ids) {
      assert.equal(sanitizeAnalyticsEvent('tutorial_step_viewed', { step_id: id })?.properties.step_id, id, id);
    }
  });

  it('preço formatado pela loja passa; e-mail não', () => {
    for (const price of ['R$ 19,90', '$4.99', '19,90 €', 'US$4.99']) {
      assert.equal(
        sanitizeAnalyticsEvent('purchase_completed', { priceString: price })?.properties.priceString,
        price,
        price,
      );
    }
    assert.deepEqual(sanitizeAnalyticsEvent('purchase_completed', { priceString: 'a@b.com' })?.properties, {});
  });

  it('nunca lança', () => {
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error('boom'); } });
    assert.equal(sanitizeAnalyticsEvent('sign_up', hostile), null);
  });
});

// ─── CP-N0.4a: enums do contador de calorias preenchidos ─────────────────────

const FILLED_ENUMS: Array<[string, string, readonly string[]]> = [
  ['diet_created', 'format', ['goals_only', 'meal_totals', 'foods', 'mixed']],
  ['diet_created', 'source', ['manual', 'import']],
  ['meal_marked', 'option', ['a', 'b', 'c', 'other']],
  ['meal_logged', 'source', ['diet_plan', 'manual', 'user_food', 'photo_ai', 'text_ai', 'blend', 'saved_meal', 'copy']],
  ['paywall_viewed', 'trigger', [
    'onboarding_info', 'first_value', 'quota_exhausted', 'pro_feature', 'history_locked', 'settings', 'trial_reminder',
  ]],
  ['share_card_created', 'type', ['streak', 'achievement', 'level', 'recipe', 'week', 'day_complete', 'protein_goal']],
  ['share_card_shared', 'type', ['streak', 'achievement', 'level', 'recipe', 'week', 'day_complete', 'protein_goal']],
];

describe('CP-N0.4a — enums do contador de calorias', () => {
  it('as listas são exatamente as combinadas (e as constantes exportadas batem)', () => {
    const constants: Record<string, readonly string[]> = {
      'diet_created.format': DIET_FORMATS,
      'diet_created.source': DIET_SOURCES,
      'meal_marked.option': MEAL_OPTIONS,
      'meal_logged.source': FOOD_LOG_SOURCES,
      'paywall_viewed.trigger': PAYWALL_TRIGGERS,
      'share_card_created.type': SHARE_CARD_TYPES,
      'share_card_shared.type': SHARE_CARD_TYPES,
    };
    for (const [event, property, values] of FILLED_ENUMS) {
      const spec = ANALYTICS_EVENTS[event as keyof typeof ANALYTICS_EVENTS].properties as Record<string, AnalyticsPropertySpec>;
      const propertySpec = spec[property];
      assert.equal(propertySpec.type, 'enum', `${event}.${property}`);
      assert.deepEqual([...(propertySpec as { values: readonly string[] }).values], [...values], `${event}.${property}`);
      assert.deepEqual([...constants[`${event}.${property}`]], [...values], `${event}.${property}`);
    }
  });

  it('todo valor listado passa no sanitizeAnalyticsEvent', () => {
    for (const [event, property, values] of FILLED_ENUMS) {
      for (const value of values) {
        assert.deepEqual(sanitizeAnalyticsEvent(event, { [property]: value })?.properties, { [property]: value }, `${event}.${property}=${value}`);
      }
    }
  });

  it('valor fora da lista é descartado (inclusive caixa diferente e texto livre)', () => {
    for (const [event, property] of FILLED_ENUMS) {
      for (const value of ['photo', 'MANUAL', 'Streak', 'comi 2 bananas', '', 1]) {
        const result = sanitizeAnalyticsEvent(event, { [property]: value });
        assert.deepEqual(result?.properties, {}, `${event}.${property}=${String(value)}`);
        assert.deepEqual(result?.dropped, [property], `${event}.${property}=${String(value)}`);
      }
    }
  });

  it('guarda: nenhum enum do catálogo está vazio', () => {
    const empty: string[] = [];
    for (const [event, spec] of entries) {
      for (const [property, propertySpec] of Object.entries(spec.properties)) {
        if (propertySpec.type === 'enum' && propertySpec.values.length === 0) empty.push(`${event}.${property}`);
      }
    }
    assert.deepEqual(empty, [], `enum sem valores: ${empty.join(', ')}`);
  });
});

// CP-R1 (ajuste 10) — meal_logged ganhou `entry` (só na cópia): propriedade
// nova e opcional, lista fechada; os envios de antes continuam válidos.
describe('CP-R1 — meal_logged com entry da cópia', () => {
  it('aceita register e diary; valor fora da lista é descartado; sem entry continua igual', () => {
    assert.deepEqual(sanitizeAnalyticsEvent('meal_logged', { source: 'copy', entry: 'register' })?.properties, { source: 'copy', entry: 'register' });
    assert.deepEqual(sanitizeAnalyticsEvent('meal_logged', { source: 'copy', entry: 'diary' })?.properties, { source: 'copy', entry: 'diary' });
    const bogus = sanitizeAnalyticsEvent('meal_logged', { source: 'copy', entry: 'home' });
    assert.deepEqual(bogus?.properties, { source: 'copy' });
    assert.deepEqual(bogus?.dropped, ['entry']);
    assert.deepEqual(sanitizeAnalyticsEvent('meal_logged', { source: 'manual' })?.properties, { source: 'manual' });
  });
});
