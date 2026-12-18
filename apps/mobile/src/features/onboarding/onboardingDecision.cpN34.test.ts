// CP-N3.4 (decisão 10) — Tabela da regra única "onboarding ou app?".
import { decideOnboarding, type OnboardingDeviceMark } from './onboardingDecision';
import type { OnboardingStatus } from '@blendi/shared';

type Row = [OnboardingStatus | undefined, OnboardingDeviceMark, boolean, boolean, OnboardingDeviceMark, boolean];

describe('decideOnboarding', () => {
  // [servidor, marca, conta nova, abre onboarding, marca a gravar, migra]
  const rows: Row[] = [
    ['completed', null, false, false, 'completed', false],
    ['completed', 'pending', false, false, 'completed', false],
    ['pending', null, false, true, 'pending', false],
    // Concluiu neste aparelho e o PATCH se perdeu: app + migração (não prende).
    ['pending', 'completed', false, false, null, true],
    ['pending', 'pending', false, true, 'pending', false],
    ['unknown', 'completed', false, false, null, true],
    ['unknown', 'pending', false, true, null, false],
    ['unknown', null, false, false, null, false],
    [undefined, null, false, false, null, false],
    [undefined, 'completed', false, false, null, false],
    [undefined, 'pending', false, true, null, false],
    [undefined, null, true, true, 'pending', false],
  ];

  it.each(rows)('servidor %s, marca %s, conta nova %s → onboarding %s', (serverStatus, deviceMark, isNewAccount, show, markToStore, migrate) => {
    expect(decideOnboarding({ serverStatus, deviceMark, isNewAccount })).toEqual({
      showOnboarding: show,
      markToStore,
      migrateCompletion: migrate,
    });
  });

  it('sem resposta nunca manda para o onboarding se o aparelho não tem marca pendente', () => {
    for (const deviceMark of [null, 'completed'] as const) {
      expect(decideOnboarding({ serverStatus: undefined, deviceMark }).showOnboarding).toBe(false);
    }
  });
});
