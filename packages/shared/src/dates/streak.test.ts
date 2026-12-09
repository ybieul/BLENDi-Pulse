// CP-N1.4a — Regras puras do streak: elegibilidade do registro (tolerância
// até as 12:00 do dia seguinte), streak pelos dias ativos e streak efetivo na
// leitura. SP e Auckland perto da meia-noite e das 12:00; dias de 23 h/25 h.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { STREAK_GRACE_HOUR } from '../planLimits';
import {
  InvalidTimeZoneError,
  computeStreak,
  effectiveStreak,
  isStreakEligible,
  longestStreakRun,
  resolveBlendEligibilityInstant,
  type LocalDate,
} from './index';

const SP = 'America/Sao_Paulo'; // UTC−3 (sem horário de verão)
const AKL = 'Pacific/Auckland'; // dezembro: NZDT, UTC+13
const NY = 'America/New_York';

const d = (value: string) => value as LocalDate;
const at = (iso: string) => new Date(iso);

describe('CP-N1.4a — isStreakEligible', () => {
  it('a regra usa STREAK_GRACE_HOUR = 12', () => {
    assert.equal(STREAK_GRACE_HOUR, 12);
  });

  // [rótulo, fuso, dia do registro, instante da gravação, conta?]
  const CASES: Array<[string, string, string, string, boolean]> = [
    // São Paulo
    ['SP: hoje', SP, '2026-12-08', '2026-12-08T15:00:00Z', true],
    ['SP: ontem às 11:59 de hoje', SP, '2026-12-07', '2026-12-08T14:59:59Z', true],
    ['SP: ontem às 12:00 de hoje', SP, '2026-12-07', '2026-12-08T15:00:00Z', false],
    ['SP: ontem às 00:00 de hoje', SP, '2026-12-07', '2026-12-08T03:00:00Z', true],
    ['SP: 23:59 — o registro de hoje', SP, '2026-12-07', '2026-12-08T02:59:00Z', true],
    ['SP: 23:59 — "amanhã" pela folga de fuso', SP, '2026-12-08', '2026-12-08T02:59:00Z', false],
    ['SP: anteontem às 08:00', SP, '2026-12-06', '2026-12-08T11:00:00Z', false],
    ['SP: 30 dias atrás', SP, '2026-11-08', '2026-12-08T11:00:00Z', false],
    // Auckland (12:00 NZDT de 08/12 = 23:00Z de 07/12)
    ['Auckland: hoje', AKL, '2026-12-08', '2026-12-07T23:30:00Z', true],
    ['Auckland: ontem às 11:59', AKL, '2026-12-07', '2026-12-07T22:59:00Z', true],
    ['Auckland: ontem às 12:00', AKL, '2026-12-07', '2026-12-07T23:00:00Z', false],
    ['Auckland: ontem logo depois da meia-noite', AKL, '2026-12-07', '2026-12-07T11:00:00Z', true],
    ['Auckland: 23:59 — "amanhã"', AKL, '2026-12-09', '2026-12-08T10:59:00Z', false],
    // O mesmo instante dá respostas diferentes em fusos diferentes.
    ['SP 08:00 de 08/12: ontem conta', SP, '2026-12-07', '2026-12-08T11:00:00Z', true],
    ['Auckland 00:00 de 09/12 (mesmo instante): 07/12 é anteontem', AKL, '2026-12-07', '2026-12-08T11:00:00Z', false],
  ];

  for (const [label, tz, date, now, expected] of CASES) {
    it(`${label} → ${expected ? 'conta' : 'não conta'}`, () => {
      assert.equal(isStreakEligible(date, tz, at(now)), expected);
    });
  }

  it('NY no dia de 25 h (1/nov): ontem às 11:59 EST conta, às 12:00 não', () => {
    assert.equal(isStreakEligible('2026-10-31', NY, at('2026-11-01T16:59:00Z')), true);
    assert.equal(isStreakEligible('2026-10-31', NY, at('2026-11-01T17:00:00Z')), false);
  });

  it('texto que não é dia → false; fuso inválido lança', () => {
    assert.equal(isStreakEligible('2026-02-31', SP, at('2026-12-08T15:00:00Z')), false);
    assert.equal(isStreakEligible('ontem', SP, at('2026-12-08T15:00:00Z')), false);
    assert.throws(() => isStreakEligible('2026-12-08', 'Mars/Olympus', at('2026-12-08T15:00:00Z')), InvalidTimeZoneError);
  });
});

describe('CP-N1.4a — computeStreak', () => {
  const today = d('2026-12-08');

  it('nenhum dia → 0', () => {
    assert.deepEqual(computeStreak([], today), { current: 0, lastActiveDate: null });
  });

  it('só hoje → 1', () => {
    assert.deepEqual(computeStreak(['2026-12-08'], today), { current: 1, lastActiveDate: '2026-12-08' });
  });

  it('hoje + ontem → 2', () => {
    assert.equal(computeStreak(['2026-12-08', '2026-12-07'], today).current, 2);
  });

  it('só ontem → 1 (ainda vale hoje)', () => {
    assert.deepEqual(computeStreak(['2026-12-07', '2026-12-06'], today), { current: 2, lastActiveDate: '2026-12-07' });
    assert.equal(computeStreak(['2026-12-07'], today).current, 1);
  });

  it('anteontem → 0 (zera), com o último dia ativo informado', () => {
    assert.deepEqual(computeStreak(['2026-12-06', '2026-12-05'], today), { current: 0, lastActiveDate: '2026-12-06' });
  });

  it('buraco no meio: conta só até o buraco', () => {
    assert.equal(computeStreak(['2026-12-08', '2026-12-07', '2026-12-05', '2026-12-04'], today).current, 2);
  });

  it('fora de ordem, repetidos, inválidos e dias depois de hoje não atrapalham', () => {
    const result = computeStreak(['2026-12-06', '2026-12-08', 'lixo', '2026-12-07', '2026-12-08', '2026-12-09'], today);
    assert.deepEqual(result, { current: 3, lastActiveDate: '2026-12-08' });
  });

  it('virada de mês e de ano', () => {
    assert.equal(computeStreak(['2027-01-01', '2026-12-31', '2026-12-30'], d('2027-01-01')).current, 3);
    assert.equal(computeStreak(['2026-03-01', '2026-02-28'], d('2026-03-01')).current, 2);
  });

  it('dias de 23 h e 25 h (NY, horário de verão): só calendário', () => {
    // 8/mar/2026 tem 23 h; 1/nov/2026 tem 25 h.
    assert.equal(computeStreak(['2026-03-09', '2026-03-08', '2026-03-07'], d('2026-03-09')).current, 3);
    assert.equal(computeStreak(['2026-11-02', '2026-11-01', '2026-10-31'], d('2026-11-02')).current, 3);
  });

  it('sequência longa (400 dias)', () => {
    const dates: string[] = [];
    let cursor = new Date(Date.UTC(2026, 11, 8));
    for (let index = 0; index < 400; index += 1) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor = new Date(cursor.getTime() - 86_400_000);
    }
    assert.equal(computeStreak(dates, today).current, 400);
  });
});

describe('CP-N1.4a — longestStreakRun', () => {
  it('maior sequência em qualquer ponto do histórico', () => {
    assert.equal(longestStreakRun([]), 0);
    assert.equal(longestStreakRun(['2026-12-01']), 1);
    assert.equal(longestStreakRun(['2026-12-08', '2026-11-01', '2026-11-02', '2026-11-03', '2026-12-07', '2026-11-03']), 3);
  });
});

describe('CP-N1.4a — effectiveStreak (leitura)', () => {
  const today = d('2026-12-08');

  it('último dia ativo hoje ou ontem → o gravado', () => {
    assert.equal(effectiveStreak({ currentStreak: 5, lastStreakDate: '2026-12-08' }, today), 5);
    assert.equal(effectiveStreak({ currentStreak: 5, lastStreakDate: '2026-12-07' }, today), 5);
  });

  it('último dia ativo anteontem → 0 (zera sem registro novo)', () => {
    assert.equal(effectiveStreak({ currentStreak: 5, lastStreakDate: '2026-12-06' }, today), 0);
  });

  it('fuso da conta mudou para oeste depois da gravação ("amanhã") → o gravado', () => {
    assert.equal(effectiveStreak({ currentStreak: 3, lastStreakDate: '2026-12-09' }, today), 3);
  });

  it('conta antiga sem lastStreakDate (antes do script) → o gravado, como antes', () => {
    assert.equal(effectiveStreak({ currentStreak: 4 }, today), 4);
    assert.equal(effectiveStreak({ currentStreak: 4, lastStreakDate: null }, today), 4);
  });

  it('valores ruins → 0', () => {
    assert.equal(effectiveStreak({ currentStreak: 4, lastStreakDate: 'lixo' }, today), 0);
    assert.equal(effectiveStreak({ currentStreak: -1, lastStreakDate: '2026-12-08' }, today), 0);
    assert.equal(effectiveStreak({ currentStreak: 1.5, lastStreakDate: '2026-12-08' }, today), 0);
    assert.equal(effectiveStreak({}, today), 0);
  });
});

// ─── CP-N1.4b — hora em que o blend terminou (completedAt) ───────────────────

describe('CP-N1.4b — resolveBlendEligibilityInstant', () => {
  const now = new Date('2026-12-08T13:00:00-03:00'); // hoje 13:00 em SP

  it('blend feito ontem às 23:00 e enviado hoje às 13:00: conta (usa completedAt)', () => {
    const instant = resolveBlendEligibilityInstant('2026-12-07T23:00:00-03:00', now);
    assert.equal(instant.toISOString(), new Date('2026-12-07T23:00:00-03:00').toISOString());
    assert.equal(isStreakEligible('2026-12-07', SP, instant), true);
    // Sem completedAt seria atrasado.
    assert.equal(isStreakEligible('2026-12-07', SP, resolveBlendEligibilityInstant(undefined, now)), false);
  });

  it('limites: exatamente 36 h atrás vale; 1 ms a mais é ignorado', () => {
    const edge = new Date(now.getTime() - 36 * 60 * 60 * 1000);
    assert.equal(resolveBlendEligibilityInstant(edge.toISOString(), now).getTime(), edge.getTime());
    const older = new Date(edge.getTime() - 1);
    assert.equal(resolveBlendEligibilityInstant(older.toISOString(), now), now);
  });

  it('3 dias atrás → ignorado (usa agora)', () => {
    assert.equal(resolveBlendEligibilityInstant('2026-12-05T13:00:00-03:00', now), now);
  });

  it('futuro: até 5 min vale (relógio adiantado); além disso, ignorado', () => {
    const inFive = new Date(now.getTime() + 5 * 60 * 1000);
    assert.equal(resolveBlendEligibilityInstant(inFive.toISOString(), now).getTime(), inFive.getTime());
    const inSix = new Date(now.getTime() + 6 * 60 * 1000);
    assert.equal(resolveBlendEligibilityInstant(inSix.toISOString(), now), now);
  });

  it('ausente, nulo ou ilegível → agora', () => {
    for (const value of [undefined, null, '', 'ontem', '2026-13-40T99:00:00Z']) {
      assert.equal(resolveBlendEligibilityInstant(value, now), now, String(value));
    }
  });

  it('Auckland: blend às 23:30 de ontem enviado hoje às 12:30 conta pelo completedAt', () => {
    const aklNow = new Date('2026-12-08T12:30:00+13:00');
    const completedAt = '2026-12-07T23:30:00+13:00';
    assert.equal(isStreakEligible('2026-12-07', AKL, aklNow), false);
    assert.equal(isStreakEligible('2026-12-07', AKL, resolveBlendEligibilityInstant(completedAt, aklNow)), true);
  });
});
