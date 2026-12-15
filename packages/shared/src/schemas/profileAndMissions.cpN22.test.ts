// CP-N2.2 — Schemas de GET /users/me e GET /daily-missions: aceitam conta
// antiga (campos ausentes/nulos) e recusam o que quebraria a tela.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dailyMissionSchema } from './dailyMission';
import { userProfileResponseSchema, userProfileSchema } from './userProfile';

const PROFILE = {
  id: 'u1', email: 'a@test.local', name: 'Ana',
  blendiModel: 'ProPlus', blendiOwnership: 'blendi', otherBlenderModel: null, dietaryPreferences: [],
  goal: 'Muscle', preferredLanguage: 'pt-BR', unitSystem: 'metric', timezone: 'America/Sao_Paulo',
  notificationPreferences: {
    dailyPulse: true, streakReminder: true, supplementReminder: true, hydrationReminder: true, levelUp: true,
  },
  dailyPulseTime: { hour: 7, minute: 0 },
  dailyProteinTarget: 150, dailyCarbTarget: 200, dailyCalorieTarget: 2000, dailyFatTarget: 60, dailyHydrationTarget: 2500,
  isPro: false, currentStreak: 0, streakDays: 0, longestStreak: 0, totalXP: 0, currentLevel: 1, levelProgress: 0,
};

const MISSION = {
  missionId: 'm1', type: 'blend', titleKey: 't', descriptionKey: 'd',
  requirement: 1, progress: 0, completed: false, xpReward: 20,
};

describe('CP-N2.2 — userProfileSchema', () => {
  it('aceita conta antiga sem dados de corpo, e campos desconhecidos do servidor', () => {
    assert.equal(userProfileSchema.safeParse(PROFILE).success, true);
    assert.equal(
      userProfileSchema.safeParse({ ...PROFILE, weight: null, birthDate: null, pantryScans: null, campoNovo: 1 }).success,
      true
    );
  });

  it('recusa o que quebraria a tela: meta em texto, sem id, objetivo desconhecido', () => {
    assert.equal(userProfileSchema.safeParse({ ...PROFILE, dailyCalorieTarget: '2000' }).success, false);
    assert.equal(userProfileSchema.safeParse({ ...PROFILE, id: undefined }).success, false);
    assert.equal(userProfileSchema.safeParse({ ...PROFILE, goal: 'Outro' }).success, false);
    assert.equal(userProfileResponseSchema.safeParse({ user: PROFILE }).success, true);
    assert.equal(userProfileResponseSchema.safeParse(PROFILE).success, false);
  });
});

describe('CP-N2.2 — dailyMissionSchema', () => {
  const day = { missionDate: '2026-12-14', missions: [MISSION], bonusAwarded: false, xpAvailable: 70, completedCount: 0 };

  it('aceita a resposta, com os campos internos do banco', () => {
    assert.equal(dailyMissionSchema.safeParse({ ...day, _id: 'x', __v: 0, createdAt: '2026-12-14T12:00:00.000Z' }).success, true);
  });

  it('recusa formato velho ou quebrado', () => {
    assert.equal(dailyMissionSchema.safeParse({ ...day, missions: [] }).success, false);
    assert.equal(dailyMissionSchema.safeParse({ ...day, missionDate: 'hoje' }).success, false);
    assert.equal(dailyMissionSchema.safeParse({ ...day, missions: [{ ...MISSION, progress: '1' }] }).success, false);
  });
});
