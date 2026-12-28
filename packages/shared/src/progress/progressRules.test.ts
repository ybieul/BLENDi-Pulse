// CP-N4.1 — Regras puras do Progresso.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BACKDATE_MAX_DAYS,
  CONSTANCY_WEEKS,
  FREE_HISTORY_DAYS,
  LOCAL_DATE_RANGE_MAX_DAYS,
  PROGRESS_DEFAULT_PERIOD,
  PROGRESS_PERIODS,
  addDays,
  buildMealRhythm,
  calorieBandStatus,
  canReadDay,
  completenessLevel,
  constancySpan,
  diffDays,
  localDateWeekday,
  mealRhythmMinute,
  mealRhythmSchema,
  oldestFreeHistoryDate,
  oldestFreeReadableDay,
  parseLocalDate,
  progressPeriodSpan,
  sequentialStep,
  type CompletenessInput,
  type MealRhythmEntry,
} from '../index';

const SP = 'America/Sao_Paulo';
const NY = 'America/New_York';
const d = parseLocalDate;
const TODAY = d('2026-12-28'); // segunda

const entry = (localDate: string, createdAt: string, extra: Partial<MealRhythmEntry> = {}): MealRhythmEntry => ({
  localDate: d(localDate),
  status: 'eaten',
  createdAt: new Date(createdAt),
  ...extra,
});

describe('CP-N4.1 — janelas e limite do plano', () => {
  it('período termina hoje e tem exatamente N dias', () => {
    for (const period of PROGRESS_PERIODS) {
      const span = progressPeriodSpan(period, TODAY);
      assert.equal(diffDays(span.from, span.to) + 1, period);
      assert.equal(span.to, TODAY);
    }
  });

  it('Constância: 13 colunas de segunda a domingo em qualquer dia da semana, dentro do teto da API', () => {
    for (let i = 0; i < 7; i += 1) {
      const today = addDays(TODAY, i);
      const { from, to } = constancySpan(today);
      const days = diffDays(from, to) + 1;
      assert.equal(localDateWeekday(from), 1);
      assert.equal(Math.ceil(days / 7), CONSTANCY_WEEKS);
      assert.ok(days <= 91 && days <= LOCAL_DATE_RANGE_MAX_DAYS);
    }
  });

  it('grátis: o período padrão cabe inteiro; o maior, não', () => {
    assert.equal(progressPeriodSpan(PROGRESS_DEFAULT_PERIOD, TODAY).from >= oldestFreeHistoryDate(TODAY), true);
    assert.equal(diffDays(oldestFreeHistoryDate(TODAY), TODAY) + 1, FREE_HISTORY_DAYS);
    assert.ok(progressPeriodSpan(90, TODAY).from < oldestFreeHistoryDate(TODAY));
  });

  it('todo dia em que se escreve pode ser aberto no grátis (30 dias atrás inclusive)', () => {
    const lastWritable = addDays(TODAY, -BACKDATE_MAX_DAYS);
    assert.equal(canReadDay(lastWritable, TODAY, false), true);
    assert.equal(canReadDay(addDays(oldestFreeReadableDay(TODAY), -1), TODAY, false), false);
    assert.equal(canReadDay(d('2020-01-01'), TODAY, true), true);
  });
});

describe('CP-N4.1 — faixa da meta', () => {
  it('90% e 110% estão dentro; sem meta não há status', () => {
    assert.equal(calorieBandStatus(1799, 2000), 'below');
    assert.equal(calorieBandStatus(1800, 2000), 'inBand');
    assert.equal(calorieBandStatus(2200, 2000), 'inBand');
    assert.equal(calorieBandStatus(2201, 2000), 'above');
    assert.equal(calorieBandStatus(500, 0), null);
  });
});

describe('CP-N4.1 — completenessLevel', () => {
  const full: CompletenessInput = {
    foodLogCount: 3, hydrationMl: 2500, supplementsTaken: 1, calorieGoalHit: true,
    protein: 135, proteinTarget: 150, hydrationTargetMl: 2500,
  };
  it('cada nível', () => {
    assert.equal(completenessLevel({ ...full, foodLogCount: 0, hydrationMl: 0, supplementsTaken: 0 }), 0);
    assert.equal(completenessLevel({ ...full, foodLogCount: 0, hydrationMl: 0 }), 1);
    assert.equal(completenessLevel({ ...full, foodLogCount: 0, supplementsTaken: 0 }), 1);
    assert.equal(completenessLevel({ ...full, calorieGoalHit: false }), 2);
    assert.equal(completenessLevel({ ...full, protein: 134.9 }), 3);
    assert.equal(completenessLevel({ ...full, hydrationMl: 2499 }), 3);
    assert.equal(completenessLevel(full), 4);
  });
  it('meta 0 de proteína ou água nunca completa o dia; abaixo do piso (hit falso) fica em 2', () => {
    assert.equal(completenessLevel({ ...full, proteinTarget: 0 }), 3);
    assert.equal(completenessLevel({ ...full, hydrationTargetMl: 0 }), 3);
    assert.equal(completenessLevel({ ...full, calorieGoalHit: false, protein: 300, hydrationMl: 9000 }), 2);
  });
});

describe('CP-N4.1 — ritmo das refeições', () => {
  it('conta no dia da semana do registro e na hora do fuso da conta', () => {
    // 01:30 UTC de terça = 22:30 de segunda em São Paulo.
    const rhythm = buildMealRhythm([entry('2026-12-21', '2026-12-22T01:30:00Z')], SP, TODAY);
    assert.equal(rhythm.cells[0]?.[22], 1);
    assert.equal(rhythm.peakHour, 22);
    assert.equal(rhythm.sampleSize, 1);
    assert.ok(mealRhythmSchema.safeParse(rhythm).success);
  });

  it('retroativo, adiantado e "Pulei" ficam fora', () => {
    const rhythm = buildMealRhythm(
      [
        entry('2026-12-20', '2026-12-21T15:00:00Z'),
        entry('2026-12-22', '2026-12-21T15:00:00Z'),
        entry('2026-12-21', '2026-12-21T15:00:00Z', { status: 'skipped' }),
      ],
      SP,
      TODAY
    );
    assert.deepEqual([rhythm.sampleSize, rhythm.peakHour, rhythm.firstMealAvgMinutes, rhythm.lastMealAvgMinutes], [0, null, null, null]);
  });

  it('marcação: vale o toque, não a chegada da fila; remarcada em outro dia fica fora', () => {
    const offline = entry('2026-12-21', '2026-12-22T04:00:00Z', { clientMarkedAt: new Date('2026-12-21T15:30:00Z') });
    assert.equal(mealRhythmMinute(offline, SP), 12 * 60 + 30);
    const remarked = entry('2026-12-21', '2026-12-21T15:30:00Z', { clientMarkedAt: new Date('2026-12-23T12:00:00Z') });
    assert.equal(mealRhythmMinute(remarked, SP), null);
  });

  it('horário de verão: hora de parede antes e depois da troca (Nova York, 08/03/2026)', () => {
    assert.equal(mealRhythmMinute(entry('2026-03-07', '2026-03-07T13:00:00Z'), NY), 8 * 60);
    assert.equal(mealRhythmMinute(entry('2026-03-08', '2026-03-08T12:00:00Z'), NY), 8 * 60);
    // 23:30 do dia de 23 horas continua no próprio dia.
    assert.equal(mealRhythmMinute(entry('2026-03-08', '2026-03-09T03:30:00Z'), NY), 23 * 60 + 30);
  });

  it('médias do 1º e do último; hoje (incompleto) só entra no 1º; empate do pico = mais cedo', () => {
    const rhythm = buildMealRhythm(
      [
        entry('2026-12-21', '2026-12-21T11:00:00Z'), // 08:00
        entry('2026-12-21', '2026-12-21T23:00:00Z'), // 20:00
        entry('2026-12-28', '2026-12-28T13:00:00Z'), // 10:00 (hoje)
      ],
      SP,
      TODAY
    );
    assert.equal(rhythm.firstMealAvgMinutes, 9 * 60);
    assert.equal(rhythm.lastMealAvgMinutes, 20 * 60);
    assert.equal(rhythm.peakHour, 8);
  });
});

describe('CP-N4.1 — sequentialStep', () => {
  it('limita fora de 0–1 e nunca devolve passo inexistente', () => {
    assert.deepEqual([-1, 0, Number.NaN, 0.5, 1, 9].map(value => sequentialStep(value, 7)), [0, 0, 0, 3, 6, 6]);
  });
});
