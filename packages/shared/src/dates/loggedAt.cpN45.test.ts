// CP-N4.5 — Hora do toque (loggedAt): aceita só no mesmo dia local e sem
// futuro além da folga; a hora que vale é uma função só.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MS_PER_MINUTE, type LocalDate } from './localDate';
import { LOGGED_AT_CLOCK_SLACK_MINUTES, effectiveLoggedAt, resolveLoggedAt } from './loggedAt';
import { loggedAtSchema } from '../schemas/nutrition';

const SP = 'America/Sao_Paulo';
const NOW = new Date('2026-12-28T15:00:00.000Z'); // 12:00 em São Paulo
const TODAY = '2026-12-28' as LocalDate;

describe('CP-N4.5 — resolveLoggedAt', () => {
  it('aceita a hora do toque no mesmo dia local', () => {
    const tap = '2026-12-28T11:30:00.000Z'; // 08:30 SP
    assert.equal(resolveLoggedAt(tap, TODAY, SP, NOW)?.toISOString(), tap);
  });

  it('recusa a hora de outro dia local (no fuso da CONTA, não em UTC)', () => {
    // 01:30 UTC do dia 28 = 22:30 do dia 27 em SP.
    assert.equal(resolveLoggedAt('2026-12-28T01:30:00.000Z', TODAY, SP, NOW), null);
    assert.ok(resolveLoggedAt('2026-12-28T01:30:00.000Z', '2026-12-27', SP, NOW));
  });

  it('futuro: aceita até a folga, recusa além dela', () => {
    const slack = LOGGED_AT_CLOCK_SLACK_MINUTES * MS_PER_MINUTE;
    assert.ok(resolveLoggedAt(new Date(NOW.getTime() + slack), TODAY, SP, NOW));
    assert.equal(resolveLoggedAt(new Date(NOW.getTime() + slack + 1), TODAY, SP, NOW), null);
    assert.equal(LOGGED_AT_CLOCK_SLACK_MINUTES, 5);
  });

  it('ausente, ilegível ou fuso inválido: null, sem lançar', () => {
    assert.equal(resolveLoggedAt(undefined, TODAY, SP, NOW), null);
    assert.equal(resolveLoggedAt(null, TODAY, SP, NOW), null);
    assert.equal(resolveLoggedAt('ontem', TODAY, SP, NOW), null);
    assert.equal(resolveLoggedAt('2026-12-28T11:30:00.000Z', TODAY, 'Nada/Isso', NOW), null);
  });

  it('meia hora (+5:30, Kolkata) e virada do horário de verão (Nova York)', () => {
    // 18:40 UTC = 00:10 do dia seguinte em Kolkata.
    assert.equal(resolveLoggedAt('2026-03-08T18:40:00.000Z', '2026-03-08', 'Asia/Kolkata', new Date('2026-03-09T00:00:00Z')), null);
    assert.ok(resolveLoggedAt('2026-03-08T18:40:00.000Z', '2026-03-09', 'Asia/Kolkata', new Date('2026-03-09T00:00:00Z')));
    // 8/mar/2026 tem 23 h em NY: 03:59 UTC do dia 9 ainda é dia 8 (23:59 EDT).
    assert.ok(resolveLoggedAt('2026-03-09T03:59:00.000Z', '2026-03-08', 'America/New_York', new Date('2026-03-10T00:00:00Z')));
  });
});

describe('CP-N4.5 — effectiveLoggedAt', () => {
  const createdAt = new Date('2026-12-28T15:00:00.000Z');
  it('loggedAt ?? clientMarkedAt ?? completedAt ?? createdAt', () => {
    const a = new Date('2026-12-28T10:00:00.000Z');
    const b = new Date('2026-12-28T11:00:00.000Z');
    const c = new Date('2026-12-28T12:00:00.000Z');
    assert.equal(effectiveLoggedAt({ loggedAt: a, clientMarkedAt: b, completedAt: c, createdAt }).getTime(), a.getTime());
    assert.equal(effectiveLoggedAt({ clientMarkedAt: b, completedAt: c, createdAt }).getTime(), b.getTime());
    assert.equal(effectiveLoggedAt({ completedAt: c, createdAt }).getTime(), c.getTime());
    assert.equal(effectiveLoggedAt({ loggedAt: null, createdAt }).getTime(), createdAt.getTime());
    assert.equal(effectiveLoggedAt({ createdAt: createdAt.toISOString() }).getTime(), createdAt.getTime());
  });
});

describe('CP-N4.5 — loggedAtSchema (tolerante)', () => {
  it('ISO válido passa; ilegível vira ausente, sem erro', () => {
    assert.equal(loggedAtSchema.parse('2026-12-28T11:30:00.000Z'), '2026-12-28T11:30:00.000Z');
    assert.equal(loggedAtSchema.parse('2026-12-28T08:30:00-03:00'), '2026-12-28T08:30:00-03:00');
    assert.equal(loggedAtSchema.parse('ontem'), undefined);
    assert.equal(loggedAtSchema.parse(42), undefined);
    assert.equal(loggedAtSchema.parse(undefined), undefined);
  });
});
