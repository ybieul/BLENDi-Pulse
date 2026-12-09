// CP-N1.4a — Lembrete de streak: só para streak EFETIVO > 0 e sem dia de
// atividade hoje (qualquer registro, não só blend); o texto usa o streak
// efetivo. Push e modelos simulados; relógio fixo às 19:10 local.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

import mongoose from 'mongoose';

const sent: Array<{ to: string; body: string }> = [];

mock.module('../services/pushNotification.service', {
  namedExports: {
    sendNotificationBatch: async (payloads: Array<{ to: string; body: string }>) => {
      sent.push(...payloads.map(payload => ({ to: payload.to, body: payload.body })));
      return { successfulTokens: payloads.map(payload => payload.to), invalidTokens: [] };
    },
    cleanInvalidTokens: async () => undefined,
  },
});

type Candidate = {
  _id: mongoose.Types.ObjectId;
  pushToken: string;
  currentStreak: number;
  lastStreakDate?: string;
  locale: 'pt-BR' | 'en';
  timezone: string;
};

let candidates: Candidate[] = [];
const activeToday = new Set<string>();
let runStreakReminderJob: typeof import('./notifications.jobs.js').runStreakReminderJob;

function chain<T>(value: () => T) {
  const query = {
    select: () => query,
    lean: () => query,
    exec: async () => value(),
    then: (resolve: (v: T) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(value()).then(resolve, reject),
  };
  return query;
}

before(async () => {
  const { UserModel } = await import('../models/User.js');
  const { ActivityDayModel } = await import('../models/ActivityDay.js');
  const { NotificationLogModel } = await import('../models/NotificationLog.js');
  mock.method(UserModel, 'find', () => chain(() => candidates));
  mock.method(ActivityDayModel, 'exists', (filter: { userId: unknown; localDate: string }) =>
    chain(() => (activeToday.has(`${String(filter.userId)}:${filter.localDate}`) ? { _id: 'x' } : null))
  );
  mock.method(NotificationLogModel, 'exists', async () => null);
  mock.method(NotificationLogModel, 'create', async () => ({}));
  ({ runStreakReminderJob } = await import('./notifications.jobs.js'));
});

beforeEach(() => {
  sent.length = 0;
  candidates = [];
  activeToday.clear();
});

// 08/12/2026 19:10 em São Paulo.
const NOW = new Date('2026-12-08T22:10:00Z');

function candidate(token: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    _id: new mongoose.Types.ObjectId(),
    pushToken: token,
    currentStreak: 5,
    lastStreakDate: '2026-12-07',
    locale: 'pt-BR',
    timezone: 'America/Sao_Paulo',
    ...overrides,
  };
}

describe('CP-N1.4a — lembrete de streak', () => {
  it('streak efetivo > 0 sem atividade hoje → lembra, com o streak efetivo no texto', async () => {
    candidates = [candidate('ExponentPushToken[a]', { currentStreak: 12 })];
    await runStreakReminderJob(NOW);
    assert.equal(sent.length, 1);
    assert.match(sent[0]?.body ?? '', /12/);
  });

  it('já tem atividade hoje (qualquer registro) → não lembra', async () => {
    const user = candidate('ExponentPushToken[b]');
    candidates = [user];
    activeToday.add(`${String(user._id)}:2026-12-08`);
    await runStreakReminderJob(NOW);
    assert.equal(sent.length, 0);
  });

  it('gravado > 0 mas o último dia ativo é anteontem (efetivo 0) → não lembra', async () => {
    candidates = [candidate('ExponentPushToken[c]', { lastStreakDate: '2026-12-06' })];
    await runStreakReminderJob(NOW);
    assert.equal(sent.length, 0);
  });

  it('fora da janela das 19:00 → não lembra', async () => {
    candidates = [candidate('ExponentPushToken[d]')];
    await runStreakReminderJob(new Date('2026-12-08T20:10:00Z'));
    assert.equal(sent.length, 0);
  });
});
