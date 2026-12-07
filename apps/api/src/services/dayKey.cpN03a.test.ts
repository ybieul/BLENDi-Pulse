// CP-N0.3a — Chave do dia do XP e data da missão (achado A2 do CP-N0.3).
// A chave do XP vinha de getMidnightUTC, que no dia de troca de horário de
// verão em Auckland caía no dia errado. Agora as duas usam o dia local de
// `now` (todayLocalDate do shared) — mesmo formato e, nos dias comuns, a
// mesma chave de antes.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { getMidnightUTC } from '../utils/timezone.utils';
import { formatMissionDate } from './missionProgress.service';
import { formatLocalDateKey } from './xp.service';

const AKL = 'Pacific/Auckland';

/** A chave como era calculada antes do CP-N0.3a (getMidnightUTC no relógio `now`). */
function legacyXpKey(timezone: string, now: Date): string {
  mock.timers.enable({ apis: ['Date'], now });
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(getMidnightUTC(timezone));
    const get = (type: string) => parts.find(part => part.type === type)?.value ?? '00';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } finally {
    mock.timers.reset();
  }
}

afterEach(() => {
  mock.timers.reset();
});

describe('CP-N0.3a — chave do dia do XP e data da missão', () => {
  const dstCases: Array<[string, string, string]> = [
    // Início do horário de verão em Auckland: 27/09/2026 (dia de 23 h)
    ['Auckland 27/09 00:30 NZST', '2026-09-26T12:30:00Z', '2026-09-27'],
    ['Auckland 27/09 10:00 NZDT', '2026-09-26T21:00:00Z', '2026-09-27'],
    ['Auckland 27/09 23:59 NZDT', '2026-09-27T10:59:00Z', '2026-09-27'],
    // Fim do horário de verão em Auckland: 05/04/2026 (dia de 25 h)
    ['Auckland 05/04 00:30 NZDT', '2026-04-04T11:30:00Z', '2026-04-05'],
    ['Auckland 05/04 02:30 (repetida, NZST)', '2026-04-04T14:30:00Z', '2026-04-05'],
    ['Auckland 05/04 23:30 NZST', '2026-04-05T11:30:00Z', '2026-04-05'],
  ];

  for (const [label, nowIso, expected] of dstCases) {
    it(`${label} → ${expected}`, () => {
      const now = new Date(nowIso);
      assert.equal(formatLocalDateKey(AKL, now), expected);
      assert.equal(formatMissionDate(AKL, now), expected);
    });
  }

  it('o erro de antes existia: no início do horário de verão a chave antiga era a de ontem', () => {
    assert.equal(legacyXpKey(AKL, new Date('2026-09-26T21:00:00Z')), '2026-09-26');
  });

  it('SP e NY em dias comuns: mesma chave de antes, a cada 7 min por 3 dias', () => {
    for (const timezone of ['America/Sao_Paulo', 'America/New_York']) {
      const start = Date.UTC(2026, 11, 6, 0, 0, 0);
      for (let minute = 0; minute < 3 * 24 * 60; minute += 7) {
        const now = new Date(start + minute * 60 * 1000);
        const expected = legacyXpKey(timezone, now);
        assert.equal(formatLocalDateKey(timezone, now), expected, `${timezone} ${now.toISOString()}`);
        assert.equal(formatMissionDate(timezone, now), expected, `${timezone} ${now.toISOString()}`);
      }
    }
  });

  it('formato YYYY-MM-DD e erro 400 da API para fuso inválido', () => {
    assert.match(formatLocalDateKey('UTC', new Date('2026-01-05T10:00:00Z')), /^2026-01-05$/);
    for (const call of [() => formatLocalDateKey('Mars/Olympus'), () => formatMissionDate('Mars/Olympus')]) {
      try {
        call();
        assert.fail('deveria lançar');
      } catch (error) {
        assert.equal((error as { code?: string }).code, 'timezone/invalid');
        assert.equal((error as { statusCode?: number }).statusCode, 400);
      }
    }
  });
});
