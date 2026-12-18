// CP-N3.4 — Depois do onboarding: "Da nutricionista" faz a dieta NOVA já
// nascer com o autor nutricionista (sem contar como alteração), e a Home
// consome a intenção "Cadastrar minha dieta agora" abrindo a Minha dieta.
import { renderHook } from '@testing-library/react-native';

jest.mock('../../config/storage', () => ({
  createAppStorage: () => {
    const map = new Map<string, string>();
    return {
      getString: (key: string) => map.get(key),
      set: (key: string, value: unknown) => { map.set(key, String(value)); },
      delete: (key: string) => { map.delete(key); },
    };
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
jest.mock('../../config/api', () => ({
  api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } } },
}));
jest.mock('../../config/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn(), cancelQueries: jest.fn(), clear: jest.fn(), getQueryData: jest.fn(), setQueryData: jest.fn() },
  queryPersister: { removeClient: jest.fn() },
}));
jest.mock('../../services/purchase.service', () => ({
  identifyPurchasesUser: jest.fn(() => Promise.resolve()),
  logoutPurchasesUser: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../services/analytics.service', () => ({
  identifyAnalyticsUser: jest.fn(),
  resetAnalyticsUser: jest.fn(),
  trackEvent: jest.fn(),
}));
jest.mock('../../services/errorReporting', () => ({ reportAppError: jest.fn() }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
  AFTER_FIRST_UNLOCK: 0,
}));

import { createDietDraft, isDietDraftDirty } from '../diet/model/dietDraft';
import type { AuthUser } from '../../services/auth.service';
import { useAuthStore } from '../../store/auth.store';
import { setPostOnboardingIntent, takePostOnboardingIntent } from './postOnboardingIntent';
import { usePostOnboardingIntent } from './usePostOnboardingIntent';

const OPTIONS = { allDaysName: 'Todos os dias' };

describe('Minha dieta nova com o autor do onboarding', () => {
  it('"Da nutricionista": a dieta nova já vem com autor nutricionista e não fica "alterada"', () => {
    const draft = createDietDraft(null, { ...OPTIONS, initialAuthor: 'nutritionist' });
    expect(draft.plan.author).toBe('nutritionist');
    expect(isDietDraftDirty(draft)).toBe(false);
  });

  it('sem resposta (ou outra resposta): sem autor, como antes', () => {
    expect(createDietDraft(null, OPTIONS).plan.author).toBeNull();
    expect(createDietDraft(null, { ...OPTIONS, initialAuthor: null }).plan.author).toBeNull();
  });
});

describe('usePostOnboardingIntent (Home)', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'user-A' } as AuthUser });
  });

  it('com a intenção da conta: abre a Minha dieta por cima do Diário, uma vez', () => {
    setPostOnboardingIntent('user-A', 'dietPlan');
    const navigate = jest.fn();
    const { rerender } = renderHook(() => { usePostOnboardingIntent({ navigate } as never); });
    rerender({});
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('Track', { screen: 'DietPlan', initial: false });
    expect(takePostOnboardingIntent('user-A')).toBeNull();
  });

  it('intenção de outra conta: não navega e é descartada', () => {
    setPostOnboardingIntent('user-B', 'dietPlan');
    const navigate = jest.fn();
    renderHook(() => { usePostOnboardingIntent({ navigate } as never); });
    expect(navigate).not.toHaveBeenCalled();
    expect(takePostOnboardingIntent('user-B')).toBeNull();
  });

  it('sem intenção: nada', () => {
    const navigate = jest.fn();
    renderHook(() => { usePostOnboardingIntent({ navigate } as never); });
    expect(navigate).not.toHaveBeenCalled();
  });
});
