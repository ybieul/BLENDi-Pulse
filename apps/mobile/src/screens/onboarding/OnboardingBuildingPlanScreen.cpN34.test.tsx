// CP-N3.4 — Fim do onboarding: card "Cadastrar minha dieta agora" / "Depois"
// para quem segue um plano alimentar (a tela espera a escolha); "Cadastrar"
// deixa a intenção da conta para a Home abrir a Minha dieta. Sem plano, a
// saída automática no fim dos 6 s continua igual.
import { act, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler } from 'react-native';

import type { OnboardingBuildingPlanParams } from '../../navigation/types';
import { takePostOnboardingIntent } from '../../features/onboarding/postOnboardingIntent';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- require lazy dentro da factory (hoisting do jest.mock)
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- ver acima
  return { useColors: () => lightColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    locale: 'en',
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key,
  }),
}));

jest.mock('../../components/ui/AuroraBackground', () => ({
  AuroraBackground: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockImpactAsync = jest.fn(() => Promise.resolve());
jest.mock('expo-haptics', () => ({
  impactAsync: () => mockImpactAsync(),
  ImpactFeedbackStyle: { Light: 'light' },
}));

const mockCompleteOnboarding = jest.fn(() => Promise.resolve());
jest.mock('../../store/auth.store', () => ({
  useAuthStore: { getState: () => ({ completeOnboarding: mockCompleteOnboarding, user: { id: 'user-A' } }) },
}));

const mockResetOnboarding = jest.fn();
jest.mock('../../store/onboarding.store', () => ({
  useOnboardingStore: { getState: () => ({ resetOnboarding: mockResetOnboarding }) },
}));

import { BUILDING_PLAN_DURATION_MS, OnboardingBuildingPlanScreen } from './OnboardingBuildingPlanScreen';

const BASE_PARAMS: OnboardingBuildingPlanParams = {
  blendiModel: 'Lite',
  blendiOwnership: 'blendi',
  goal: 'Muscle',
  dailyProteinTarget: 150,
  dailyCalorieTarget: 2300,
  dailyCarbTarget: 250,
  dietaryPreferences: ['dairy_free', 'vegan'],
};

let reduceMotionEnabled = false;
let backHandlers: Array<() => boolean | null | undefined> = [];
const mockRemoveBackHandler = jest.fn();

async function renderScreen(params: Partial<OnboardingBuildingPlanParams> = {}) {
  const utils = render(
    // @ts-expect-error -- só route.params é usado pelo componente
    <OnboardingBuildingPlanScreen route={{ params: { ...BASE_PARAMS, ...params } }} />
  );
  // isReduceMotionEnabled() é assíncrono: os timers só começam depois dele.
  await act(async () => { await Promise.resolve(); });
  return utils;
}

function advance(ms: number) {
  act(() => { jest.advanceTimersByTime(ms); });
}

beforeEach(() => {
  jest.useFakeTimers();
  reduceMotionEnabled = false;
  backHandlers = [];
  mockCompleteOnboarding.mockClear();
  mockResetOnboarding.mockClear();
  mockImpactAsync.mockClear();
  mockRemoveBackHandler.mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(reduceMotionEnabled));
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    backHandlers.push(handler);
    return { remove: mockRemoveBackHandler };
  });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('CP-N3.4 — card "Cadastrar minha dieta agora"', () => {
  it.each(['nutritionist', 'self'] as const)('plano %s: card aparece no fim e a tela NÃO sai sozinha', async (planFollowing) => {
    const utils = await renderScreen({ planFollowing });
    expect(utils.queryByTestId('building-plan-diet-card')).toBeNull();

    advance(BUILDING_PLAN_DURATION_MS * 2);

    expect(utils.getByTestId('building-plan-diet-card')).toBeTruthy();
    expect(mockCompleteOnboarding).not.toHaveBeenCalled();
    expect(
      utils.getByText(
        planFollowing === 'nutritionist' ? 'onboardingPlan.dietCard.bodyNutritionist' : 'onboardingPlan.dietCard.body'
      )
    ).toBeTruthy();
  });

  it('"Cadastrar minha dieta agora": conclui e deixa a intenção da conta para a Home', async () => {
    const utils = await renderScreen({ planFollowing: 'nutritionist' });
    advance(BUILDING_PLAN_DURATION_MS);

    fireEvent.press(utils.getByTestId('building-plan-diet-now'));
    await act(async () => { await Promise.resolve(); });

    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(mockResetOnboarding).toHaveBeenCalledTimes(1);
    expect(takePostOnboardingIntent('user-A')).toBe('dietPlan');
  });

  it('"Depois": conclui sem intenção', async () => {
    const utils = await renderScreen({ planFollowing: 'self' });
    advance(BUILDING_PLAN_DURATION_MS);

    fireEvent.press(utils.getByTestId('building-plan-diet-later'));
    await act(async () => { await Promise.resolve(); });

    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(takePostOnboardingIntent('user-A')).toBeNull();
  });

  it.each([['none' as const], [null], [undefined]])('sem plano (%s): sem card, sai sozinha no fim', async (planFollowing) => {
    const utils = await renderScreen({ planFollowing });
    advance(BUILDING_PLAN_DURATION_MS);
    await act(async () => { await Promise.resolve(); });

    expect(utils.queryByTestId('building-plan-diet-card')).toBeNull();
    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
  });
});
