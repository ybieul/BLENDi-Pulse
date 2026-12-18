// CP-N3.4 (C8) — mapCurrentUserProfile leva os campos novos do servidor
// (onboarding, plano alimentar, consentimento); ausentes continuam ausentes
// (não viram 'unknown' nem false — ausência = seguir o cache do aparelho).
jest.mock('../config/api', () => ({ api: { post: jest.fn(), get: jest.fn() } }));

import { mapCurrentUserProfile, type CurrentUserProfile } from './auth.service';

const BASE = {
  id: 'user-A',
  email: 'a@example.com',
  name: 'Ana',
  blendiModel: 'Lite',
  blendiOwnership: 'blendi',
  otherBlenderModel: null,
  dietaryPreferences: [],
  goal: 'Wellness',
  preferredLanguage: 'pt-BR',
  unitSystem: 'metric',
  timezone: 'America/Sao_Paulo',
  dailyProteinTarget: 150,
  dailyCalorieTarget: 2000,
  dailyCarbTarget: 200,
  isPro: false,
  longestStreak: 0,
  totalXP: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
} as unknown as CurrentUserProfile;

describe('mapCurrentUserProfile — campos do CP-N3.4', () => {
  it('leva onboardingStatus, onboardingCompletedAt, planFollowing e o consentimento', () => {
    const consent = { status: 'granted' as const, version: 1, at: '2026-12-01T00:00:00.000Z', changedAt: null, previousStatus: null };
    const user = mapCurrentUserProfile({
      ...BASE,
      onboardingStatus: 'pending',
      onboardingCompletedAt: null,
      planFollowing: 'nutritionist',
      healthDataConsent: consent,
      healthDataConsentRequired: false,
    });
    expect(user).toEqual(expect.objectContaining({
      onboardingStatus: 'pending',
      onboardingCompletedAt: null,
      planFollowing: 'nutritionist',
      healthDataConsent: consent,
      healthDataConsentRequired: false,
    }));
  });

  it('API anterior (sem os campos): ficam ausentes', () => {
    const user = mapCurrentUserProfile(BASE);
    for (const field of ['onboardingStatus', 'onboardingCompletedAt', 'planFollowing', 'healthDataConsent', 'healthDataConsentRequired']) {
      expect(user).not.toHaveProperty(field);
    }
  });
});
