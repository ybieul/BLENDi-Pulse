// CP-N0.3 — Teste de caracterização do timezone.utils da API.
//
// Trava o comportamento ATUAL das 5 funções exportadas (a API não tinha teste
// delas) para provar que usar o shared por dentro não mudou nada. Os dias de
// troca de horário de verão em fusos como Pacific/Auckland ficam de fora de
// propósito: ali getMidnightUTC/toUTC erram (ver docs/fixes/
// cp-n0-3-base-datas-limites-cache.md) e o conserto é decisão de outro CP.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { startOfLocalDayUtc, toLocalDate as sharedToLocalDate } from '@blendi/shared';

import {
  getMidnightUTC,
  getNextOccurrenceUTC,
  isSameDayInTimezone,
  toLocalDate,
  toUTC,
} from './timezone.utils';

const SP = 'America/Sao_Paulo';

function freezeNow(iso: string): void {
  mock.timers.enable({ apis: ['Date'], now: new Date(iso) });
}

afterEach(() => {
  mock.timers.reset();
});

describe('CP-N0.3 — timezone.utils da API (caracterização)', () => {
  it('fuso inválido: erro 400 timezone/invalid, com a mesma mensagem de antes', () => {
    for (const timezone of ['', 'Mars/Olympus', 'America/SaoPaulo', undefined as unknown as string]) {
      for (const call of [
        () => toUTC(new Date(0), timezone),
        () => toLocalDate(new Date(0), timezone),
        () => getMidnightUTC(timezone),
        () => isSameDayInTimezone(new Date(0), new Date(0), timezone),
        () => getNextOccurrenceUTC(7, 0, timezone),
      ]) {
        try {
          call();
          assert.fail(`deveria lançar para "${String(timezone)}"`);
        } catch (error) {
          const apiError = error as { statusCode?: number; code?: string; message: string };
          assert.equal(apiError.statusCode, 400);
          assert.equal(apiError.code, 'timezone/invalid');
          assert.equal(apiError.message, `Invalid IANA timezone: "${String(timezone)}"`);
        }
      }
    }
  });

  it('aceita UTC, GMT e Etc/GMT+5 (fora da lista canônica do Intl)', () => {
    for (const timezone of ['UTC', 'GMT', 'Etc/GMT+5', SP, 'Asia/Kolkata']) {
      assert.doesNotThrow(() => toLocalDate(new Date(0), timezone));
    }
  });

  it('toUTC e toLocalDate (exemplos do cabeçalho)', () => {
    assert.equal(toUTC(new Date(Date.UTC(2025, 2, 15, 9, 30, 0)), SP).toISOString(), '2025-03-15T12:30:00.000Z');
    assert.equal(toLocalDate(new Date('2025-03-15T03:00:00Z'), SP).toISOString(), '2025-03-15T00:00:00.000Z');
    assert.equal(
      toLocalDate(new Date('2026-12-06T18:30:00Z'), 'Asia/Kolkata').toISOString(),
      '2026-12-07T00:00:00.000Z'
    );
  });

  it('isSameDayInTimezone (exemplos do cabeçalho)', () => {
    assert.equal(isSameDayInTimezone(new Date('2025-03-15T02:59:00Z'), new Date('2025-03-15T03:01:00Z'), SP), false);
    assert.equal(isSameDayInTimezone(new Date('2025-03-15T03:00:00Z'), new Date('2025-03-15T22:00:00Z'), SP), true);
  });

  it('getMidnightUTC (exemplo do cabeçalho)', () => {
    freezeNow('2025-03-15T20:00:00Z');
    assert.equal(getMidnightUTC(SP).toISOString(), '2025-03-15T03:00:00.000Z');
  });

  it('getNextOccurrenceUTC: hoje se ainda não passou, amanhã se já passou', () => {
    freezeNow('2025-03-15T11:00:00Z');
    assert.equal(getNextOccurrenceUTC(7, 0, SP).toISOString(), '2025-03-16T10:00:00.000Z');
    assert.equal(getNextOccurrenceUTC(9, 0, SP).toISOString(), '2025-03-15T12:00:00.000Z');
  });

  it('em dias comuns, getMidnightUTC coincide com startOfLocalDayUtc do shared', () => {
    const zones = [SP, 'America/New_York', 'Pacific/Auckland', 'Asia/Kolkata', 'UTC', 'Europe/London'];
    for (const timezone of zones) {
      for (const nowIso of ['2026-01-15T12:00:00Z', '2026-06-15T12:00:00Z', '2026-12-07T15:00:00Z']) {
        freezeNow(nowIso);
        const today = sharedToLocalDate(new Date(nowIso), timezone);
        assert.equal(
          getMidnightUTC(timezone).toISOString(),
          startOfLocalDayUtc(today, timezone).toISOString(),
          `${timezone} ${nowIso}`
        );
        mock.timers.reset();
      }
    }
  });
});
