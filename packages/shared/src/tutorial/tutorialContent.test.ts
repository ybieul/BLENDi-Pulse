// CP-C2 / CP-C2a — Roteiro do tutorial: schema aceita o roteiro inicial e
// recusa roteiro quebrado; marcadores (lista fechada, limite no texto
// preenchido, app antigo nunca mostra "{{" cru); regras de texto do Jon;
// Pulse Pro como Pulse AI ilimitado.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DAILY_MISSIONS_PER_DAY,
  FREE_PANTRY_SCANS_PER_MONTH,
  FREE_PULSE_AI_MESSAGES_PER_DAY,
} from '../planLimits';
import {
  TUTORIAL_BODY_MAX_LENGTH,
  TUTORIAL_LOCALES,
  TUTORIAL_MARKERS,
  TUTORIAL_MARKER_MAX_LENGTH,
  TUTORIAL_MAX_STEPS,
  TUTORIAL_TITLE_MAX_LENGTH,
  fillTutorialText,
  findTutorialMarkers,
  hasOnlyKnownTutorialMarkers,
  parseTutorialContent,
  tutorialContentSchema,
  updateTutorialProgressSchema,
  type TutorialContentInput,
  type TutorialMarkerValues,
} from '../schemas/tutorial';
import {
  TUTORIAL_LEGACY_CONDITION_VALUES,
  TUTORIAL_LEGACY_SCHEMA_VERSION,
  TUTORIAL_SCHEMA_VERSION,
  TUTORIAL_TOPICS,
  resolveTutorialSchemaVersion,
  toLegacyTutorialContent,
  tutorialLegacyContentSchema,
} from '../schemas/tutorial';
import { TUTORIAL_CONTENT, TUTORIAL_RETIRED_STEP_IDS } from './tutorial.content';

function clone(): TutorialContentInput {
  return JSON.parse(JSON.stringify(TUTORIAL_CONTENT)) as TutorialContentInput;
}

function allTexts(content: TutorialContentInput) {
  return [
    { id: 'whatsNewIntro', condition: undefined as string | undefined, text: content.whatsNewIntro },
    ...content.steps.map(step => ({ id: step.id, condition: step.condition as string | undefined, text: step.text })),
  ];
}

function step(id: string) {
  const found = TUTORIAL_CONTENT.steps.find(item => item.id === id);
  assert.ok(found, id);
  return found;
}

/** Valores reais que o app usa (o mesmo formatador do botão). */
const METRIC: TutorialMarkerValues = {
  waterGlass: '250 ml',
  freeAiPerDay: String(FREE_PULSE_AI_MESSAGES_PER_DAY),
  freeScansPerMonth: String(FREE_PANTRY_SCANS_PER_MONTH),
  missionsPerDay: String(DAILY_MISSIONS_PER_DAY),
};
const IMPERIAL: TutorialMarkerValues = { ...METRIC, waterGlass: '8.5 fl oz' };

describe('CP-C2 — schema do roteiro', () => {
  it('aceita o roteiro inicial', () => {
    const result = tutorialContentSchema.safeParse(TUTORIAL_CONTENT);
    assert.equal(result.success, true, result.success ? '' : JSON.stringify(result.error.issues));
  });

  it('recusa id repetido e ordem repetida', () => {
    const ids = clone();
    ids.steps[1] = { ...ids.steps[1]!, id: ids.steps[0]!.id };
    assert.equal(parseTutorialContent(ids), null);
    const orders = clone();
    orders.steps[1] = { ...orders.steps[1]!, order: orders.steps[0]!.order };
    assert.equal(parseTutorialContent(orders), null);
  });

  it('recusa texto faltando em um idioma ou vazio', () => {
    const content = clone();
    const first = content.steps[0]!;
    content.steps[0] = { ...first, text: { en: first.text.en } as typeof first.text };
    assert.equal(parseTutorialContent(content), null);
    const empty = clone();
    empty.steps[0]!.text['pt-BR'].body = '   ';
    assert.equal(parseTutorialContent(empty), null);
  });

  it('recusa condição desconhecida', () => {
    const content = clone() as unknown as { steps: Array<Record<string, unknown>> };
    content.steps[0]!.condition = 'hasPets';
    assert.equal(parseTutorialContent(content), null);
  });

  it('recusa texto longo, id fora do formato, versão futura, outra schemaVersion e roteiro vazio', () => {
    const long = clone();
    long.steps[0]!.text.en.body = 'a'.repeat(TUTORIAL_BODY_MAX_LENGTH + 1);
    assert.equal(parseTutorialContent(long), null);
    const badId = clone();
    badId.steps[0]!.id = 'Home Rings';
    assert.equal(parseTutorialContent(badId), null);
    const future = clone();
    future.steps[0]!.addedInVersion = future.contentVersion + 1;
    assert.equal(parseTutorialContent(future), null);
    assert.equal(parseTutorialContent({ ...clone(), schemaVersion: 3 }), null);
    assert.equal(parseTutorialContent({ ...clone(), schemaVersion: 1 }), null);
    assert.equal(parseTutorialContent({ ...clone(), steps: [] }), null);
    assert.equal(parseTutorialContent(null), null);
  });

  it('ignora campo novo desconhecido numa etapa (app antigo não quebra)', () => {
    const content = clone() as unknown as { steps: Array<Record<string, unknown>> };
    content.steps[0]!.futureField = { anything: true };
    const parsed = parseTutorialContent(content);
    assert.ok(parsed);
    assert.equal('futureField' in parsed.steps[0]!, false);
  });

  it('cabe no teto de etapas', () => {
    assert.ok(TUTORIAL_CONTENT.steps.length <= TUTORIAL_MAX_STEPS);
  });

  it('schema do PATCH: teto de ids, chave desconhecida e tipo errado', () => {
    assert.equal(updateTutorialProgressSchema.safeParse({}).success, true);
    const tooMany = Array.from({ length: TUTORIAL_MAX_STEPS + 1 }, (_, index) => `a.b${index}`);
    assert.equal(updateTutorialProgressSchema.safeParse({ seenStepIds: tooMany }).success, false);
    assert.equal(updateTutorialProgressSchema.safeParse({ userId: 'x' }).success, false);
    assert.equal(updateTutorialProgressSchema.safeParse({ seenStepIds: 'home.rings' }).success, false);
    assert.equal(updateTutorialProgressSchema.safeParse({ seenStepIds: [{ $gt: '' }] }).success, false);
    assert.equal(updateTutorialProgressSchema.safeParse({ status: 'done' }).success, false);
  });
});

describe('CP-C2a — marcadores', () => {
  it('preenche os marcadores conhecidos (métrico, imperial, en e pt-BR)', () => {
    const water = step('home.logWater');
    assert.match(fillTutorialText(water.text.en.body, METRIC), /one 250 ml glass/);
    assert.match(fillTutorialText(water.text.en.body, IMPERIAL), /one 8\.5 fl oz glass/);
    assert.match(fillTutorialText(water.text['pt-BR'].body, METRIC), /copo de 250 ml/);
    assert.match(fillTutorialText(water.text['pt-BR'].body, IMPERIAL), /copo de 8\.5 fl oz/);

    const usage = step('pulseAi.usage');
    assert.match(fillTutorialText(usage.text.en.body, METRIC), new RegExp(`includes ${FREE_PULSE_AI_MESSAGES_PER_DAY} Pulse AI`));
    assert.match(fillTutorialText(step('pulseAi.pantryTab').text['pt-BR'].body, METRIC), new RegExp(`inclui ${FREE_PANTRY_SCANS_PER_MONTH} leituras`));
    assert.match(fillTutorialText(step('home.missions').text.en.body, METRIC), new RegExp(`^${DAILY_MISSIONS_PER_DAY} new missions`));
  });

  it('as etapas com número usam marcador (nenhum número de limite escrito no texto)', () => {
    const expected: Record<string, string> = {
      'home.logWater': 'waterGlass',
      'home.missions': 'missionsPerDay',
      'pulseAi.usage': 'freeAiPerDay',
      'pulseAi.pantryTab': 'freeScansPerMonth',
    };
    for (const [id, marker] of Object.entries(expected)) {
      for (const locale of TUTORIAL_LOCALES) {
        assert.deepEqual(findTutorialMarkers(step(id).text[locale].body), [marker], `${id} ${locale}`);
      }
    }
    for (const { id, text } of allTexts(TUTORIAL_CONTENT)) {
      for (const locale of TUTORIAL_LOCALES) {
        const value = `${text[locale].title} ${text[locale].body}`;
        assert.doesNotMatch(value, /\b\d+\s?(ml|fl oz)\b/i, `${id} ${locale}: volume escrito à mão`);
        assert.doesNotMatch(value, /\b(three|três|tres)\b/i, `${id} ${locale}: número por extenso`);
        assert.doesNotMatch(value, /\b3\b/, `${id} ${locale}: limite escrito à mão`);
      }
    }
  });

  it('marcador desconhecido, chave solta ou marcador vazio = roteiro inválido', () => {
    for (const bad of ['Use {{petName}} today.', 'Half {{waterGlass', 'Odd }} brace.', 'Empty {{}} marker.', 'Spaced {{ waterGlass }}.']) {
      assert.equal(hasOnlyKnownTutorialMarkers(bad), false, bad);
      const content = clone();
      content.steps[0]!.text.en.body = bad;
      assert.equal(parseTutorialContent(content), null, bad);
    }
    assert.equal(hasOnlyKnownTutorialMarkers('A {{waterGlass}} glass.'), true);
  });

  it('app antigo: marcador que ele não conhece recusa o roteiro do servidor (cai na cópia embutida, nunca "{{" cru)', () => {
    // Simula um marcador criado depois: o schema desta versão não o conhece.
    const newer = clone();
    newer.steps[0]!.text.en.body = 'You have {{freeBlendsPerWeek}} free blends.';
    assert.equal(parseTutorialContent(newer), null);
    // Regra: marcador novo sobe a schemaVersion; app antigo recusa por isso também.
    assert.equal(parseTutorialContent({ ...clone(), schemaVersion: 3 }), null);
  });

  it('o limite vale para o texto preenchido, com o maior valor possível de cada marcador', () => {
    const maxValues = Object.fromEntries(
      TUTORIAL_MARKERS.map(marker => [marker, 'x'.repeat(TUTORIAL_MARKER_MAX_LENGTH[marker])])
    ) as TutorialMarkerValues;
    for (const { id, text } of allTexts(TUTORIAL_CONTENT)) {
      for (const locale of TUTORIAL_LOCALES) {
        assert.ok(fillTutorialText(text[locale].title, maxValues).length <= TUTORIAL_TITLE_MAX_LENGTH, `${id} ${locale} título`);
        assert.ok(fillTutorialText(text[locale].body, maxValues).length <= TUTORIAL_BODY_MAX_LENGTH, `${id} ${locale} texto`);
      }
    }
    // Os valores reais cabem no tamanho máximo reservado.
    for (const values of [METRIC, IMPERIAL]) {
      for (const marker of TUTORIAL_MARKERS) {
        assert.ok(values[marker].length <= TUTORIAL_MARKER_MAX_LENGTH[marker], `${marker}: ${values[marker]}`);
      }
    }
    // Texto que só passa do limite depois de preenchido é recusado.
    const content = clone();
    const filler = 'a'.repeat(TUTORIAL_BODY_MAX_LENGTH - 5);
    content.steps[0]!.text.en.body = `${filler}{{waterGlass}}`;
    assert.equal(parseTutorialContent(content), null);
  });
});

describe('CP-C2 — regras de texto do roteiro (Jon)', () => {
  const texts = allTexts(TUTORIAL_CONTENT);
  const SMALL_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'at', 'by', 'with', 'from']);

  it('sem travessão nem exclamação, em nenhum idioma', () => {
    for (const { id, text } of texts) {
      for (const locale of TUTORIAL_LOCALES) {
        const value = `${text[locale].title} ${text[locale].body}`;
        assert.doesNotMatch(value, /[—–]/, `${id} ${locale}: travessão`);
        assert.doesNotMatch(value, /!/, `${id} ${locale}: exclamação`);
      }
    }
  });

  it('títulos em inglês em Title Case', () => {
    for (const { id, text } of texts) {
      text.en.title.split(/\s+/).forEach((word, index) => {
        const bare = word.replace(/[^A-Za-z]/g, '');
        if (!bare) return;
        if (index > 0 && SMALL_WORDS.has(bare.toLowerCase())) {
          assert.equal(bare, bare.toLowerCase(), `${id}: "${word}" deveria ser minúscula`);
          return;
        }
        assert.match(bare, /^[A-Z]/, `${id}: "${word}" deveria começar com maiúscula`);
      });
    }
  });

  it('nunca "no ice"; o Lite só aparece como "made for powders and fresh fruit"', () => {
    for (const { id, text } of texts) {
      assert.doesNotMatch(`${text.en.title} ${text.en.body}`, /no ice/i, id);
      assert.doesNotMatch(`${text['pt-BR'].title} ${text['pt-BR'].body}`, /sem gelo/i, id);
      if (/\bLite\b/.test(text.en.body)) {
        assert.match(text.en.body, /made for powders and fresh fruit/, id);
      }
    }
  });

  it('nutrição como estimativa nas etapas que falam de valores', () => {
    for (const id of ['home.goals', 'pulseAi.input', 'diet.planTotals', 'diet.previewTotal']) {
      assert.match(step(id).text.en.body, /estimate/i, id);
      assert.match(step(id).text['pt-BR'].body, /estimativa/i, id);
    }
  });

  it('texto neutro: sem "seu BLENDi" em etapa que vale para quem não tem BLENDi', () => {
    for (const { id, condition, text } of texts) {
      if (condition === 'hasBlendi') continue;
      assert.doesNotMatch(text.en.body, /your BLENDi/i, id);
      assert.doesNotMatch(text['pt-BR'].body, /seu BLENDi/i, id);
    }
  });
});

describe('CP-C2a — Pulse Pro ilimitado e Passo a passo', () => {
  it('Pro aparece como Pulse AI ilimitado, nunca "sem limite diário"', () => {
    for (const id of ['me.planPro', 'me.planFree', 'pulseAi.usage']) {
      assert.match(step(id).text.en.body, /unlimited Pulse AI/, id);
      assert.match(step(id).text['pt-BR'].body, /Pulse AI (é )?ilimitado/, id);
    }
    for (const { id, text } of allTexts(TUTORIAL_CONTENT)) {
      assert.doesNotMatch(text.en.body, /daily limit/i, id);
      assert.doesNotMatch(text['pt-BR'].body, /limite diário/i, id);
    }
  });

  it('o timer explica o Passo a passo; o seletor vem depois e não repete o timer', () => {
    const timer = step('blend.timer');
    const toggle = step('blend.modeToggle');
    assert.match(timer.text.en.body, /one step at a time/);
    assert.match(timer.text['pt-BR'].body, /uma etapa por vez/);
    assert.ok(toggle.order > timer.order);
    assert.doesNotMatch(toggle.text.en.body, /how long to blend/);
  });
});

// ─── CP-N3.5 — temas, condições de dieta, versão 4 e builds antigos ─────────

/** Ids publicados no roteiro v3 (CP-D2, commit 1af24cd): nenhum pode sumir. */
const V3_STEP_IDS = [
  'home.welcome', 'home.header', 'home.logWater', 'home.quickBlend', 'home.rings', 'home.streak', 'home.missions',
  'home.protocols', 'home.dailyRecipes', 'home.pantryCard', 'pulseAi.input', 'pulseAi.howToUse', 'pulseAi.usage',
  'pulseAi.history', 'pulseAi.favorites', 'pulseAi.pantryTab', 'pulseAi.pantryTabPro', 'blend.modeToggle',
  'blend.timer', 'blend.log', 'track.shoppingLists', 'track.hydration', 'track.stack', 'track.history', 'me.level',
  'me.weeklyReport', 'me.weeklyReportFree', 'me.badges', 'me.modelGoal', 'me.goals', 'me.allergies',
  'me.preferences', 'me.replay', 'me.planPro', 'me.planFree', 'end.done',
];

/** CP-R1 — etapas que entraram na versão 5 do roteiro. */
const V5_STEP_IDS = ['home.goals'];
/** CP-R2 — etapas que entraram na versão 6 do roteiro. */
const V6_STEP_IDS = ['me.myGoals'];

function parsedContent() {
  const parsed = parseTutorialContent(TUTORIAL_CONTENT);
  assert.ok(parsed);
  return parsed;
}

describe('CP-N3.5 — roteiro v4', () => {
  it('contentVersion 6 (CP-R2) e schemaVersion atual', () => {
    assert.equal(TUTORIAL_CONTENT.contentVersion, 6);
    assert.equal(TUTORIAL_CONTENT.schemaVersion, TUTORIAL_SCHEMA_VERSION);
  });

  it('toda etapa tem tema da lista fechada e todo tema tem etapa', () => {
    const content = parsedContent();
    for (const item of content.steps) assert.ok((TUTORIAL_TOPICS as readonly string[]).includes(item.topic), item.id);
    for (const topic of TUTORIAL_TOPICS) assert.ok(content.steps.some(item => item.topic === topic), topic);
    const missing = clone() as unknown as { steps: Array<Record<string, unknown>> };
    delete missing.steps[0]!.topic;
    assert.equal(parseTutorialContent(missing), null);
    const unknown = clone() as unknown as { steps: Array<Record<string, unknown>> };
    unknown.steps[0]!.topic = 'settings';
    assert.equal(parseTutorialContent(unknown), null);
  });

  it('a ordem do tour completo segue a ordem dos temas (o fechamento por último)', () => {
    const ordered = [...parsedContent().steps].sort((a, b) => a.order - b.order).filter(item => !item.fullTourOnly);
    const ranks = ordered.map(item => TUTORIAL_TOPICS.indexOf(item.topic));
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
    const last = [...parsedContent().steps].sort((a, b) => a.order - b.order).at(-1);
    assert.equal(last?.id, 'end.done');
  });

  it('só a abertura e o fechamento ficam fora do tour por tema', () => {
    const only = parsedContent().steps.filter(item => item.fullTourOnly).map(item => item.id).sort();
    assert.deepEqual(only, ['end.done', 'home.welcome']);
  });

  it('nenhum id do v3 sumiu sem ir para as aposentadas; id aposentado nunca volta; ids novos entram na 4 ou na 5', () => {
    const ids = new Set(parsedContent().steps.map(item => item.id));
    const retired = new Set<string>(TUTORIAL_RETIRED_STEP_IDS);
    for (const id of V3_STEP_IDS) {
      assert.ok(ids.has(id) || retired.has(id), `${id} saiu do roteiro: mova para TUTORIAL_RETIRED_STEP_IDS`);
    }
    for (const id of TUTORIAL_RETIRED_STEP_IDS) assert.equal(ids.has(id), false, id);
    for (const item of parsedContent().steps) {
      if (V3_STEP_IDS.includes(item.id)) continue;
      // CP-R1: home.goals (no lugar de home.rings) entrou na versão 5.
      // CP-R2: me.myGoals (no lugar de me.goals) entrou na versão 6.
      const expected = V6_STEP_IDS.includes(item.id) ? 6 : V5_STEP_IDS.includes(item.id) ? 5 : 4;
      assert.equal(item.addedInVersion, expected, item.id);
    }
  });

  // CP-R1 — anéis viraram barras no hero da Home: id e âncora novos (CP-D2).
  it('home.rings aposentado e home.goals no lugar, com âncora nova e o texto do card do dia', () => {
    const steps = parsedContent().steps;
    assert.ok((TUTORIAL_RETIRED_STEP_IDS as readonly string[]).includes('home.rings'));
    assert.equal(steps.some(item => item.id === 'home.rings' || item.anchor === 'home.rings'), false);
    const goals = steps.find(item => item.id === 'home.goals');
    assert.equal(goals?.anchor, 'home.goals');
    assert.match(goals?.text['pt-BR'].body ?? '', /barras de proteína, carboidratos e gordura/);
    assert.match(goals?.text.en.body ?? '', /bars for protein, carbs and fat/);
    assert.doesNotMatch(goals?.text['pt-BR'].body ?? '', /anéis/);
  });

  // CP-R2 — Minhas metas falava dos anéis do Início: id novo, mesma âncora.
  it('me.goals aposentado e me.myGoals no lugar, sem anéis e com o card Seu dia', () => {
    const steps = parsedContent().steps;
    assert.ok((TUTORIAL_RETIRED_STEP_IDS as readonly string[]).includes('me.goals'));
    assert.equal(steps.some(item => item.id === 'me.goals'), false);
    const goals = steps.find(item => item.id === 'me.myGoals');
    assert.equal(goals?.anchor, 'me.nutritionGoals');
    assert.equal(goals?.screen, 'Me');
    assert.equal(goals?.order, 650);
    assert.match(goals?.text['pt-BR'].body ?? '', /card Seu dia no Início, com as barras/);
    assert.match(goals?.text.en.body ?? '', /Your Day card on Home, with the bars/);
    // Nenhuma etapa do roteiro fala mais dos anéis do Início.
    for (const item of steps) {
      if (item.screen === 'Me' || item.screen === 'Home') {
        assert.doesNotMatch(item.text['pt-BR'].body, /anéis do Início|anéis/, item.id);
        assert.doesNotMatch(item.text.en.body, /rings on Home|\brings\b/, item.id);
      }
    }
  });

  it('home.streak: a sequência conta qualquer registro do dia, não só blend', () => {
    const streak = parsedContent().steps.find(item => item.id === 'home.streak');
    assert.match(streak?.text['pt-BR'].body ?? '', /refeição, blend, água ou suplemento/);
    assert.match(streak?.text.en.body ?? '', /a meal, a blend, water or a supplement/);
    assert.doesNotMatch(streak?.text['pt-BR'].body ?? '', /um blend por dia|sem blend/);
  });

  it('etapas da dieta: sem dieta vê os formatos, com dieta vê o card Hoje e a tela', () => {
    const byId = new Map(parsedContent().steps.map(item => [item.id, item]));
    assert.equal(byId.get('diet.empty')?.condition, 'noDiet');
    for (const id of ['diet.todayCard', 'diet.plan', 'diet.planTotals', 'diary.planned']) assert.equal(byId.get(id)?.condition, 'hasDiet', id);
    // Prévia e Listas: para todos (com e sem dieta).
    for (const id of ['diet.listsEntries', 'diet.preview', 'diet.previewMode', 'diet.previewOptions', 'diet.previewFoods', 'diet.previewTotal']) {
      assert.equal(byId.get(id)?.condition, undefined, id);
    }
    // Card Hoje: tocar marca, segurar abre as frações, trocar opção, comi diferente, pulei, Desfazer.
    const today = byId.get('diet.todayCard')!.text;
    for (const word of [/Tap/, /Hold/, /¼, ½ or ¾/, /option/, /different/, /skipped/, /Undo/]) assert.match(today.en.body, word);
    for (const word of [/Toque/, /Segure/, /¼, ½ ou ¾/, /opção/, /diferente/, /pulou/, /Desfazer/]) assert.match(today['pt-BR'].body, word);
  });

  it('Blend parte do Registrar e nenhum texto fala em botão central', () => {
    const byId = new Map(parsedContent().steps.map(item => [item.id, item]));
    const bridge = byId.get('blend.fromRegister')!;
    assert.equal(bridge.anchor, 'register.button');
    assert.ok(bridge.order < byId.get('blend.timer')!.order);
    for (const { id, text } of allTexts(TUTORIAL_CONTENT)) {
      assert.doesNotMatch(text.en.body, /center button|middle button/i, id);
      assert.doesNotMatch(text['pt-BR'].body, /botão (central|do meio)/i, id);
    }
  });
});

describe('CP-N3.5 — builds antigos (schemaVersion 1)', () => {
  it('o roteiro v4 cru seria recusado pelo app antigo (por isso a API converte)', () => {
    assert.equal(tutorialLegacyContentSchema.safeParse(TUTORIAL_CONTENT).success, false);
  });

  it('a conversão passa no schema do app antigo, sem tema e sem condição nova', () => {
    const legacy = toLegacyTutorialContent(parsedContent());
    const result = tutorialLegacyContentSchema.safeParse(legacy);
    assert.equal(result.success, true, result.success ? '' : JSON.stringify(result.error.issues));
    assert.equal(legacy.schemaVersion, TUTORIAL_LEGACY_SCHEMA_VERSION);
    assert.equal(legacy.contentVersion, TUTORIAL_CONTENT.contentVersion);
    for (const item of legacy.steps) {
      assert.equal('topic' in item, false, item.id);
      assert.equal('fullTourOnly' in item, false, item.id);
      if (item.condition) assert.ok((TUTORIAL_LEGACY_CONDITION_VALUES as readonly string[]).includes(item.condition), item.id);
    }
  });

  it('a conversão só tira as etapas de condição nova; ids e textos iguais', () => {
    const current = parsedContent();
    const legacy = toLegacyTutorialContent(current);
    const dropped = current.steps.filter(item => item.condition === 'hasDiet' || item.condition === 'noDiet').map(item => item.id);
    assert.ok(dropped.length > 0);
    assert.deepEqual(
      legacy.steps.map(item => item.id),
      current.steps.map(item => item.id).filter(id => !dropped.includes(id))
    );
    const byId = new Map(current.steps.map(item => [item.id, item]));
    for (const item of legacy.steps) assert.deepEqual(item.text, byId.get(item.id)!.text, item.id);
    // Todos os ids que o app antigo mostrava continuam lá, menos os aposentados
    // (CP-R1: home.rings). O aposentado some do tour do app antigo (como no
    // CP-D2), mas o progresso continua compatível: a API aceita o id no PATCH.
    const legacyIds = new Set(legacy.steps.map(item => item.id));
    const retired = new Set<string>(TUTORIAL_RETIRED_STEP_IDS);
    for (const id of V3_STEP_IDS) assert.equal(legacyIds.has(id), !retired.has(id), id);
  });

  it('versão pelo cabeçalho: ausente/inválido/antigo = 1; atual ou maior = atual', () => {
    assert.equal(resolveTutorialSchemaVersion(undefined), TUTORIAL_LEGACY_SCHEMA_VERSION);
    assert.equal(resolveTutorialSchemaVersion(''), TUTORIAL_LEGACY_SCHEMA_VERSION);
    assert.equal(resolveTutorialSchemaVersion('abc'), TUTORIAL_LEGACY_SCHEMA_VERSION);
    assert.equal(resolveTutorialSchemaVersion('1'), TUTORIAL_LEGACY_SCHEMA_VERSION);
    assert.equal(resolveTutorialSchemaVersion(String(TUTORIAL_SCHEMA_VERSION)), TUTORIAL_SCHEMA_VERSION);
    assert.equal(resolveTutorialSchemaVersion(String(TUTORIAL_SCHEMA_VERSION + 1)), TUTORIAL_SCHEMA_VERSION);
    assert.equal(resolveTutorialSchemaVersion([String(TUTORIAL_SCHEMA_VERSION)]), TUTORIAL_SCHEMA_VERSION);
  });
});
