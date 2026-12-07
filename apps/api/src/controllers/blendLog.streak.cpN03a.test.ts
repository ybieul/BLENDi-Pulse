// CP-N0.3a — Streak perto da meia-noite (achado A1 do CP-N0.3).
// isPreviousDayInTimezone convertia o fuso duas vezes; agora compara os dias
// de calendário (diffDays/toLocalDate do shared). O resto da regra do streak
// (mesmo dia mantém, dia seguinte soma, buraco volta a 1) não mudou.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

import { isSameDayInTimezone } from '../utils/timezone.utils';

// ─── Fakes dos models (só o que updateCurrentStreak usa) ─────────────────────

let previousLog: { createdAt: Date } | null = null;
const streakUpdates: unknown[] = [];

function resolvedChain(value: unknown) {
  const query: Record<string, unknown> = {};
  for (const method of ['sort', 'select']) query[method] = () => query;
  query.lean = async () => value;
  return query;
}

mock.module('../models/BlendLog', {
  namedExports: { BlendLogModel: { findOne: () => resolvedChain(previousLog) } },
});

mock.module('../models/User', {
  namedExports: {
    UserModel: {
      findByIdAndUpdate: (_id: string, update: unknown) => {
        streakUpdates.push(update);
        return resolvedChain({ currentStreak: 5, longestStreak: 5 });
      },
    },
  },
});

type ControllerModule = typeof import('./blendLog.controller.js');
let isPreviousDayInTimezone: ControllerModule['isPreviousDayInTimezone'];
let isSameLocalDayInTimezone: ControllerModule['isSameLocalDayInTimezone'];
let updateCurrentStreak: ControllerModule['updateCurrentStreak'];

before(async () => {
  ({ isPreviousDayInTimezone, isSameLocalDayInTimezone, updateCurrentStreak } = await import(
    './blendLog.controller.js'
  ));
});

const SP = 'America/Sao_Paulo';
const AKL = 'Pacific/Auckland';
const NY = 'America/New_York';

// Cada caso: [rótulo, fuso, blend anterior (UTC), blend atual (UTC), é o dia seguinte?]
const CASES: Array<[string, string, string, string, boolean]> = [
  // SP (UTC−3)
  ['SP: ontem 22:00 → hoje 00:30', SP, '2026-12-07T01:00:00Z', '2026-12-07T03:30:00Z', true],
  ['SP: ontem 23:59 → hoje 02:59', SP, '2026-12-07T02:59:00Z', '2026-12-07T05:59:00Z', true],
  ['SP: ontem 12:00 → hoje 01:00', SP, '2026-12-06T15:00:00Z', '2026-12-07T04:00:00Z', true],
  ['SP: anteontem 23:00 → hoje 00:30', SP, '2026-12-06T02:00:00Z', '2026-12-07T03:30:00Z', false],
  ['SP: anteontem 12:00 → hoje 01:00', SP, '2026-12-05T15:00:00Z', '2026-12-07T04:00:00Z', false],
  ['SP: hoje 00:10 → hoje 23:50 (mesmo dia)', SP, '2026-12-07T03:10:00Z', '2026-12-08T02:50:00Z', false],
  // Auckland no verão (NZDT, UTC+13)
  ['Auckland: ontem 10:00 → hoje 11:30', AKL, '2026-12-05T21:00:00Z', '2026-12-06T22:30:00Z', true],
  ['Auckland: ontem 12:00 → hoje 22:00', AKL, '2026-12-05T23:00:00Z', '2026-12-07T09:00:00Z', true],
  ['Auckland: anteontem 23:00 → hoje 00:30', AKL, '2026-12-04T10:00:00Z', '2026-12-06T11:30:00Z', false],
  // NY: 1/nov/2026 tem 25 h (fim do horário de verão)
  ['NY 25 h: 31/out 23:30 EDT → 1/nov 23:30 EST', NY, '2026-11-01T03:30:00Z', '2026-11-02T04:30:00Z', true],
  ['NY 25 h: 1/nov 00:10 EDT → 2/nov 00:05 EST', NY, '2026-11-01T04:10:00Z', '2026-11-02T05:05:00Z', true],
  // NY: 8/mar/2026 tem 23 h (início do horário de verão)
  ['NY 23 h: 7/mar 23:50 EST → 8/mar 23:50 EDT', NY, '2026-03-08T04:50:00Z', '2026-03-09T03:50:00Z', true],
  ['NY 23 h: 8/mar 00:10 EST → 9/mar 00:05 EDT', NY, '2026-03-08T05:10:00Z', '2026-03-09T04:05:00Z', true],
  ['NY 23 h: 7/mar 12:00 → 9/mar 00:30 (pulou o dia 8)', NY, '2026-03-07T17:00:00Z', '2026-03-09T04:30:00Z', false],
];

describe('CP-N0.3a — isPreviousDayInTimezone (streak)', () => {
  for (const [label, tz, previous, current, expected] of CASES) {
    it(`${label} → ${expected ? 'seguido' : 'não seguido'}`, () => {
      assert.equal(isPreviousDayInTimezone(new Date(previous), new Date(current), tz), expected);
    });
  }

  it('fuso inválido continua dando o erro 400 timezone/invalid da API', () => {
    try {
      isPreviousDayInTimezone(new Date(), new Date(), 'Mars/Olympus');
      assert.fail('deveria lançar');
    } catch (error) {
      const apiError = error as { statusCode?: number; code?: string };
      assert.equal(apiError.statusCode, 400);
      assert.equal(apiError.code, 'timezone/invalid');
    }
  });
});

describe('CP-N0.3a — "mesmo dia" do streak', () => {
  it('isSameLocalDayInTimezone dá o mesmo resultado de isSameDayInTimezone (instantes válidos)', () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const from = Date.UTC(2026, 0, 1);
    const span = 365 * 24 * 60 * 60 * 1000;
    for (let index = 0; index < 3000; index += 1) {
      const tz = [SP, AKL, NY, 'Asia/Kolkata', 'UTC'][index % 5] ?? SP;
      const a = new Date(from + Math.floor(next() * span));
      const b = new Date(a.getTime() + Math.floor((next() - 0.5) * 2 * 36 * 60 * 60 * 1000));
      assert.equal(isSameLocalDayInTimezone(a, b, tz), isSameDayInTimezone(a, b, tz), `${tz} ${a.toISOString()} ${b.toISOString()}`);
    }
  });
});

describe('CP-N0.3a — updateCurrentStreak', () => {
  beforeEach(() => {
    previousLog = null;
    streakUpdates.length = 0;
  });

  function kindOf(update: unknown): 'mesmo dia' | 'soma 1' | 'volta a 1' {
    if (Array.isArray(update)) return 'soma 1';
    const record = update as { $set?: unknown; $max?: unknown };
    if (record.$set) return 'volta a 1';
    return 'mesmo dia';
  }

  it('SP: blend ontem 23:59 e hoje 00:30 → soma 1 (antes zerava)', async () => {
    previousLog = { createdAt: new Date('2026-12-07T02:59:00Z') };
    await updateCurrentStreak('user-1', new Date('2026-12-07T03:30:00Z'), SP);
    assert.deepEqual(streakUpdates.map(kindOf), ['soma 1']);
  });

  it('SP: blend anteontem e hoje 00:30 → volta a 1 (antes contava como seguido)', async () => {
    previousLog = { createdAt: new Date('2026-12-06T02:00:00Z') };
    await updateCurrentStreak('user-1', new Date('2026-12-07T03:30:00Z'), SP);
    assert.deepEqual(streakUpdates.map(kindOf), ['volta a 1']);
  });

  it('mesmo dia → não soma (só garante o piso de 1)', async () => {
    previousLog = { createdAt: new Date('2026-12-07T03:10:00Z') };
    await updateCurrentStreak('user-1', new Date('2026-12-08T02:50:00Z'), SP);
    assert.deepEqual(streakUpdates.map(kindOf), ['mesmo dia']);
    assert.deepEqual(streakUpdates[0], { $max: { currentStreak: 1, longestStreak: 1 } });
  });

  it('Auckland: ontem 10:00 e hoje 11:30 → soma 1', async () => {
    previousLog = { createdAt: new Date('2026-12-05T21:00:00Z') };
    await updateCurrentStreak('user-1', new Date('2026-12-06T22:30:00Z'), AKL);
    assert.deepEqual(streakUpdates.map(kindOf), ['soma 1']);
  });

  it('primeiro blend da vida → volta a 1', async () => {
    await updateCurrentStreak('user-1', new Date('2026-12-07T15:00:00Z'), SP);
    assert.deepEqual(streakUpdates.map(kindOf), ['volta a 1']);
  });
});
