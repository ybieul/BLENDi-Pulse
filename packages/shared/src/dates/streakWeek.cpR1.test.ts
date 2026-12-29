// CP-R1 — Pontos da semana do streak (card da Home), só do streak que o app já tem.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { streakWeekDays } from './streak';

// 2026-12-30 é quarta-feira: a semana vai de 28 (seg) a 03/01 (dom).
const WED = '2026-12-30';
const states = (days: number, active: boolean, today = WED) => streakWeekDays(days, active, today as never).map(day => day.state);

describe('CP-R1 — streakWeekDays', () => {
  it('semana de segunda a domingo, atravessando o ano', () => {
    const week = streakWeekDays(0, false, WED as never).map(day => day.localDate);
    assert.deepEqual(week, ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('com registro hoje: o streak termina hoje', () => {
    assert.deepEqual(states(3, true), ['done', 'done', 'todayDone', 'future', 'future', 'future', 'future']);
  });

  it('sem registro hoje: o streak termina ontem e hoje fica aberto', () => {
    assert.deepEqual(states(2, false), ['done', 'done', 'today', 'future', 'future', 'future', 'future']);
    assert.deepEqual(states(1, false), ['missed', 'done', 'today', 'future', 'future', 'future', 'future']);
  });

  it('streak zero ou inválido: nada marcado antes de hoje', () => {
    assert.deepEqual(states(0, false), ['missed', 'missed', 'today', 'future', 'future', 'future', 'future']);
    assert.deepEqual(states(Number.NaN, true), ['missed', 'missed', 'todayDone', 'future', 'future', 'future', 'future']);
    assert.deepEqual(states(-4, false), states(0, false));
  });

  it('streak longo cobre a semana inteira até hoje; domingo e segunda nas pontas', () => {
    assert.deepEqual(states(40, true), ['done', 'done', 'todayDone', 'future', 'future', 'future', 'future']);
    assert.deepEqual(states(40, true, '2027-01-03'), ['done', 'done', 'done', 'done', 'done', 'done', 'todayDone']);
    assert.deepEqual(states(5, false, '2026-12-28'), ['today', 'future', 'future', 'future', 'future', 'future', 'future']);
  });
});
