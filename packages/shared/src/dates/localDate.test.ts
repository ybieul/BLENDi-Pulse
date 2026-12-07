// CP-N0.3 — Testes do módulo de datas (fusos difíceis, dias de 23 h/25 h,
// janela de retroativo e propriedade start/end). Rodar com:
// pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BACKDATE_MAX_DAYS, FUTURE_DATE_SLACK_DAYS } from '../planLimits';
import {
  InvalidTimeZoneError,
  LOCAL_DATE_RANGE_MAX_DAYS,
  addDays,
  diffDays,
  endOfLocalDayUtcExclusive,
  isLocalDate,
  isWithinBackdateWindow,
  localDateRange,
  localDateSchema,
  localHour,
  parseLocalDate,
  startOfLocalDayUtc,
  toLocalDate,
  todayLocalDate,
  weekStartLocalDate,
  type LocalDate,
} from './index';

const SP = 'America/Sao_Paulo';
const NY = 'America/New_York';
const AKL = 'Pacific/Auckland';
const KOL = 'Asia/Kolkata';
const UTC = 'UTC';
const HOUR = 60 * 60 * 1000;

const d = (value: string): LocalDate => parseLocalDate(value);
const at = (iso: string): Date => new Date(iso);

describe('CP-N0.3 — LocalDate e localDateSchema', () => {
  it('aceita só dias que existem, no formato exato', () => {
    for (const ok of ['2026-12-07', '2028-02-29', '2000-02-29', '2026-01-31', '0001-01-01', '9999-12-31']) {
      assert.ok(isLocalDate(ok), ok);
      assert.equal(localDateSchema.safeParse(ok).success, true, ok);
    }
    for (const bad of [
      '2026-02-31',
      '2026-13-01',
      '2026-00-10',
      '2026-04-31',
      '2026-02-29', // 2026 não é bissexto
      '2100-02-29', // múltiplo de 100 sem ser de 400
      '2026-1-5',
      '2026/01/05',
      '2026-01-05T00:00:00Z',
      ' 2026-01-05',
      '0000-01-01',
      '',
    ]) {
      assert.equal(isLocalDate(bad), false, bad);
      assert.equal(localDateSchema.safeParse(bad).success, false, bad);
    }
    for (const notString of [undefined, null, 20261207, new Date()]) {
      assert.equal(isLocalDate(notString), false);
      assert.equal(localDateSchema.safeParse(notString).success, false);
    }
  });

  it('parseLocalDate lança RangeError para dia inexistente; o schema usa a chave de i18n existente', () => {
    assert.throws(() => parseLocalDate('2026-02-31'), RangeError);
    const result = localDateSchema.safeParse('2026-02-31');
    assert.equal(result.success, false);
    if (!result.success) assert.equal(result.error.issues[0]?.message, 'errors.validation.invalid_option');
  });
});

describe('CP-N0.3 — toLocalDate / todayLocalDate / localHour', () => {
  it('23:59:59.999 e 00:00:00.000 locais caem em dias diferentes', () => {
    // SP (UTC−3): 2026-12-07 00:00 local = 03:00Z
    assert.equal(toLocalDate(at('2026-12-07T02:59:59.999Z'), SP), '2026-12-06');
    assert.equal(toLocalDate(at('2026-12-07T03:00:00.000Z'), SP), '2026-12-07');
    // Kolkata (UTC+5:30): 2026-12-07 00:00 local = 2026-12-06T18:30Z
    assert.equal(toLocalDate(at('2026-12-06T18:29:59.999Z'), KOL), '2026-12-06');
    assert.equal(toLocalDate(at('2026-12-06T18:30:00.000Z'), KOL), '2026-12-07');
    // Auckland no verão (NZDT, UTC+13): 00:00 local = 11:00Z do dia anterior
    assert.equal(toLocalDate(at('2026-12-06T10:59:59.999Z'), AKL), '2026-12-06');
    assert.equal(toLocalDate(at('2026-12-06T11:00:00.000Z'), AKL), '2026-12-07');
    // UTC
    assert.equal(toLocalDate(at('2026-12-06T23:59:59.999Z'), UTC), '2026-12-06');
    assert.equal(toLocalDate(at('2026-12-07T00:00:00.000Z'), UTC), '2026-12-07');
  });

  it('o mesmo instante dá datas diferentes em SP e Auckland', () => {
    const instant = at('2026-12-07T12:00:00.000Z'); // 09:00 em SP, 01:00 do dia 8 em Auckland
    assert.equal(toLocalDate(instant, SP), '2026-12-07');
    assert.equal(toLocalDate(instant, AKL), '2026-12-08');
    assert.equal(todayLocalDate(SP, instant), '2026-12-07');
    assert.equal(todayLocalDate(AKL, instant), '2026-12-08');
  });

  it('virada de ano', () => {
    assert.equal(toLocalDate(at('2027-01-01T02:59:59.999Z'), SP), '2026-12-31');
    assert.equal(toLocalDate(at('2027-01-01T03:00:00.000Z'), SP), '2027-01-01');
    assert.equal(toLocalDate(at('2026-12-31T11:00:00.000Z'), AKL), '2027-01-01');
  });

  it('localHour devolve 0–23 (meia-noite é 0, nunca 24)', () => {
    assert.equal(localHour(at('2026-12-07T03:00:00.000Z'), SP), 0);
    assert.equal(localHour(at('2026-12-07T02:59:59.999Z'), SP), 23);
    assert.equal(localHour(at('2026-12-06T18:30:00.000Z'), KOL), 0);
    assert.equal(localHour(at('2026-12-07T15:00:00.000Z'), UTC), 15);
    assert.equal(localHour(at('2026-03-08T07:00:00.000Z'), NY), 3); // logo após o salto 02:00→03:00
  });

  it('fuso inválido ou instante inválido dão erro claro', () => {
    for (const tz of ['', 'Mars/Olympus', 'GMT+3', 'America/SaoPaulo']) {
      assert.throws(() => toLocalDate(at('2026-12-07T12:00:00Z'), tz), InvalidTimeZoneError, tz);
      assert.throws(() => startOfLocalDayUtc(d('2026-12-07'), tz), InvalidTimeZoneError, tz);
    }
    try {
      todayLocalDate('Mars/Olympus', new Date(0));
      assert.fail('deveria lançar');
    } catch (error) {
      assert.ok(error instanceof InvalidTimeZoneError);
      assert.ok(error instanceof RangeError);
      assert.equal(error.code, 'timezone/invalid');
      assert.match(error.message, /Mars\/Olympus/);
    }
    assert.throws(() => toLocalDate(new Date(Number.NaN), SP), RangeError);
  });
});

describe('CP-N0.3 — aritmética de calendário', () => {
  it('addDays atravessa meses, anos e 29/02, inclusive com n negativo', () => {
    assert.equal(addDays(d('2026-12-31'), 1), '2027-01-01');
    assert.equal(addDays(d('2027-01-01'), -1), '2026-12-31');
    assert.equal(addDays(d('2028-02-28'), 1), '2028-02-29');
    assert.equal(addDays(d('2028-02-29'), 1), '2028-03-01');
    assert.equal(addDays(d('2026-02-28'), 1), '2026-03-01');
    assert.equal(addDays(d('2026-03-01'), -1), '2026-02-28');
    assert.equal(addDays(d('2026-03-31'), -31), '2026-02-28');
    assert.equal(addDays(d('2026-12-07'), -30), '2026-11-07');
    assert.equal(addDays(d('2026-12-07'), 0), '2026-12-07');
    assert.equal(addDays(d('2026-03-08'), 1), '2026-03-09'); // dia de 23 h em NY: calendário não liga
    assert.throws(() => addDays(d('2026-12-07'), 1.5), RangeError);
    assert.throws(() => addDays('2026-02-31' as LocalDate, 1), RangeError);
  });

  it('diffDays é to − from e inverte addDays', () => {
    assert.equal(diffDays(d('2026-12-07'), d('2026-12-08')), 1);
    assert.equal(diffDays(d('2026-12-08'), d('2026-12-07')), -1);
    assert.equal(diffDays(d('2028-02-01'), d('2028-03-01')), 29);
    assert.equal(diffDays(d('2026-01-01'), d('2027-01-01')), 365);
    assert.equal(diffDays(d('2028-01-01'), d('2029-01-01')), 366);
    for (const n of [-400, -31, -1, 0, 1, 30, 366]) {
      assert.equal(diffDays(d('2026-12-07'), addDays(d('2026-12-07'), n)), n);
    }
  });

  it('localDateRange é inclusivo, ordenado e com teto', () => {
    assert.deepEqual(localDateRange(d('2026-12-30'), d('2027-01-02')), [
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    assert.deepEqual(localDateRange(d('2026-12-07'), d('2026-12-07')), ['2026-12-07']);
    assert.throws(() => localDateRange(d('2026-12-08'), d('2026-12-07')), RangeError);
    const maxTo = addDays(d('2026-01-01'), LOCAL_DATE_RANGE_MAX_DAYS - 1);
    assert.equal(localDateRange(d('2026-01-01'), maxTo).length, LOCAL_DATE_RANGE_MAX_DAYS);
    assert.throws(() => localDateRange(d('2026-01-01'), addDays(maxTo, 1)), RangeError);
  });

  it('weekStartLocalDate devolve a segunda-feira (semana de segunda a domingo)', () => {
    assert.equal(weekStartLocalDate(d('2026-12-07')), '2026-12-07'); // segunda
    assert.equal(weekStartLocalDate(d('2026-12-13')), '2026-12-07'); // domingo
    assert.equal(weekStartLocalDate(d('2026-12-06')), '2026-11-30'); // domingo anterior
    assert.equal(weekStartLocalDate(d('2026-12-09')), '2026-12-07'); // quarta
    assert.equal(weekStartLocalDate(d('2027-01-03')), '2026-12-28'); // domingo, semana atravessa o ano
    assert.equal(weekStartLocalDate(d('1970-01-01')), '1969-12-29'); // quinta (época)
  });
});

describe('CP-N0.3 — início e fim do dia local em UTC', () => {
  const cases: Array<{ tz: string; date: string; start: string; hours: number }> = [
    { tz: SP, date: '2026-12-07', start: '2026-12-07T03:00:00.000Z', hours: 24 },
    { tz: UTC, date: '2026-12-07', start: '2026-12-07T00:00:00.000Z', hours: 24 },
    { tz: KOL, date: '2026-12-07', start: '2026-12-06T18:30:00.000Z', hours: 24 },
    // NY: 8/mar/2026 começa o horário de verão (dia de 23 h); 1/nov termina (25 h)
    { tz: NY, date: '2026-03-08', start: '2026-03-08T05:00:00.000Z', hours: 23 },
    { tz: NY, date: '2026-11-01', start: '2026-11-01T04:00:00.000Z', hours: 25 },
    // Auckland: 5/abr/2026 termina o horário de verão (25 h); 27/set começa (23 h)
    { tz: AKL, date: '2026-04-05', start: '2026-04-04T11:00:00.000Z', hours: 25 },
    { tz: AKL, date: '2026-09-27', start: '2026-09-26T12:00:00.000Z', hours: 23 },
    // Fusos que trocam o relógio À MEIA-NOITE: a meia-noite não existe e o dia começa à 01:00
    { tz: 'America/Santiago', date: '2026-09-06', start: '2026-09-06T04:00:00.000Z', hours: 23 },
    { tz: 'America/Havana', date: '2026-03-08', start: '2026-03-08T05:00:00.000Z', hours: 23 },
    // Lord Howe: horário de verão de 30 min
    { tz: 'Australia/Lord_Howe', date: '2026-10-04', start: '2026-10-03T13:30:00.000Z', hours: 23.5 },
  ];

  for (const { tz, date, start, hours } of cases) {
    it(`${tz} ${date}: começa em ${start} e dura ${hours} h`, () => {
      const day = d(date);
      const startAt = startOfLocalDayUtc(day, tz);
      const endAt = endOfLocalDayUtcExclusive(day, tz);
      assert.equal(startAt.toISOString(), start);
      assert.equal((endAt.getTime() - startAt.getTime()) / HOUR, hours);
      assert.equal(diffDays(day, toLocalDate(endAt, tz)), 1);
      assert.equal(toLocalDate(startAt, tz), date);
      assert.equal(toLocalDate(new Date(startAt.getTime() - 1), tz), addDays(day, -1));
      assert.equal(toLocalDate(new Date(endAt.getTime() - 1), tz), date);
    });
  }

  it('dias consecutivos se encostam sem buraco nem sobreposição', () => {
    for (const tz of [NY, AKL]) {
      for (const day of localDateRange(d('2026-03-01'), d('2026-04-30'))) {
        assert.equal(endOfLocalDayUtcExclusive(day, tz).getTime(), startOfLocalDayUtc(addDays(day, 1), tz).getTime());
      }
    }
  });
});

describe('CP-N0.3 — janela de registro retroativo', () => {
  it('as regras de data vêm do planLimits', () => {
    assert.equal(BACKDATE_MAX_DAYS, 30);
    assert.equal(FUTURE_DATE_SLACK_DAYS, 1);
  });

  const windowCases: Array<{ label: string; tz: string; now: string; today: string }> = [
    { label: 'SP meio do dia', tz: SP, now: '2026-12-07T15:00:00.000Z', today: '2026-12-07' },
    { label: 'Auckland 23:59:59.999', tz: AKL, now: '2026-12-07T10:59:59.999Z', today: '2026-12-07' },
    { label: 'Auckland 00:00', tz: AKL, now: '2026-12-07T11:00:00.000Z', today: '2026-12-08' },
    { label: 'NY 23:59:59.999', tz: NY, now: '2026-12-08T04:59:59.999Z', today: '2026-12-07' },
    { label: 'NY 00:00', tz: NY, now: '2026-12-08T05:00:00.000Z', today: '2026-12-08' },
    { label: 'NY no dia de 25 h', tz: NY, now: '2026-11-02T04:30:00.000Z', today: '2026-11-01' },
    { label: 'Kolkata 00:00', tz: KOL, now: '2026-12-06T18:30:00.000Z', today: '2026-12-07' },
  ];

  for (const { label, tz, now, today } of windowCases) {
    it(`${label}: hoje−30 e hoje+1 aceitam; hoje−31 e hoje+2 recusam`, () => {
      const instant = at(now);
      const base = d(today);
      assert.equal(todayLocalDate(tz, instant), today);
      assert.equal(isWithinBackdateWindow(base, tz, instant), true);
      assert.equal(isWithinBackdateWindow(addDays(base, -BACKDATE_MAX_DAYS), tz, instant), true);
      assert.equal(isWithinBackdateWindow(addDays(base, -BACKDATE_MAX_DAYS - 1), tz, instant), false);
      assert.equal(isWithinBackdateWindow(addDays(base, FUTURE_DATE_SLACK_DAYS), tz, instant), true);
      assert.equal(isWithinBackdateWindow(addDays(base, FUTURE_DATE_SLACK_DAYS + 1), tz, instant), false);
    });
  }

  it('app em Auckland (já é dia 8) e conta ainda em SP (dia 7): a folga de +1 aceita', () => {
    const instant = at('2026-12-07T12:00:00.000Z');
    assert.equal(isWithinBackdateWindow(todayLocalDate(AKL, instant), SP, instant), true);
  });

  it('texto que não é LocalDate devolve false; fuso inválido lança', () => {
    const now = at('2026-12-07T15:00:00.000Z');
    assert.equal(isWithinBackdateWindow('2026-02-31' as LocalDate, SP, now), false);
    assert.equal(isWithinBackdateWindow('ontem' as LocalDate, SP, now), false);
    assert.throws(() => isWithinBackdateWindow(d('2026-12-07'), 'Nowhere/City', now), InvalidTimeZoneError);
  });
});

describe('CP-N0.3 — propriedade: início/fim do dia batem com toLocalDate', () => {
  // Gerador determinístico (mulberry32), sem biblioteca.
  function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const ZONES = [
    SP,
    NY,
    AKL,
    KOL,
    UTC,
    'America/Santiago',
    'America/Havana',
    'Asia/Beirut',
    'Australia/Sydney',
    'Australia/Lord_Howe',
    'Pacific/Chatham',
    'Pacific/Kiritimati',
    'Pacific/Pago_Pago',
    'Asia/Kathmandu',
    'Europe/London',
    'America/St_Johns',
  ];

  it('todo dia de 2026 a 2028, em 16 fusos: início é o 1º instante do dia e fim−1 ms ainda é o dia', () => {
    const days = localDateRange(d('2026-01-01'), d('2027-02-04')).concat(localDateRange(d('2027-02-05'), d('2028-03-10')));
    for (const tz of ZONES) {
      for (const day of days) {
        const startAt = startOfLocalDayUtc(day, tz);
        const endAt = endOfLocalDayUtcExclusive(day, tz);
        assert.equal(toLocalDate(startAt, tz), day, `${tz} ${day} início`);
        assert.equal(toLocalDate(new Date(endAt.getTime() - 1), tz), day, `${tz} ${day} fim−1ms`);
        assert.equal(toLocalDate(new Date(startAt.getTime() - 1), tz), addDays(day, -1), `${tz} ${day} início−1ms`);
        assert.ok(endAt.getTime() > startAt.getTime(), `${tz} ${day} duração`);
      }
    }
  });

  it('instantes aleatórios (1990–2060): start(dia) ≤ instante < end(dia)', () => {
    const next = random(20261207);
    const from = Date.UTC(1990, 0, 1);
    const to = Date.UTC(2060, 0, 1);
    for (let index = 0; index < 4000; index += 1) {
      const instant = new Date(Math.floor(from + next() * (to - from)));
      const tz = ZONES[Math.floor(next() * ZONES.length)] ?? UTC;
      const day = toLocalDate(instant, tz);
      const startAt = startOfLocalDayUtc(day, tz);
      const endAt = endOfLocalDayUtcExclusive(day, tz);
      assert.ok(startAt.getTime() <= instant.getTime(), `${tz} ${instant.toISOString()} antes do início`);
      assert.ok(instant.getTime() < endAt.getTime(), `${tz} ${instant.toISOString()} depois do fim`);
      assert.equal(toLocalDate(startAt, tz), day);
      assert.equal(toLocalDate(new Date(endAt.getTime() - 1), tz), day);
    }
  });
});
