// CP-N3.4 — PATCH final do onboarding: completingOnboarding: true e
// planFollowing (C5); consentimento que ficou no rascunho (sem rede na hora)
// vai ANTES do PATCH; recusa → sem campos de meta, sem corpo no PATCH e as
// metas padrão (da resposta do servidor) na tela "Montando seu plano".
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { TextInput } from 'react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
// CP-R3: o layout dos passos (OnboardingStepLayout) só desenha título,
// subtítulo, conteúdo e rodapé aqui — o mesmo papel do mock do OnboardingLayout.
jest.mock('../../features/onboarding/OnboardingStepLayout', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { Text, View } = require('react-native');
  return {
    OnboardingStepLayout: ({ title, subtitle, children, footer }: { title?: string; subtitle?: string; children?: unknown; footer?: unknown }) => {
      return (
        <View>
          {title ? <Text>{title}</Text> : null}
          {subtitle ? <Text>{subtitle}</Text> : null}
          <View>{children}</View>
          <View>{footer}</View>
        </View>
      );
    },
  };
});
const mockPatch = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('../../config/api', () => ({
  api: { patch: (...args: unknown[]) => mockPatch(...args) },
}));
const mockPost = jest.fn<Promise<unknown>, unknown[]>();
const mockApply = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve());
jest.mock('../../features/consent/healthDataConsent.service', () => ({
  postHealthDataConsent: (...args: unknown[]) => mockPost(...args),
  applyHealthDataConsentResult: (...args: unknown[]) => mockApply(...args),
}));
const mockMarkSaved = jest.fn();
const mockUpdateUserProfile = jest.fn();
jest.mock('../../store/auth.store', () => ({
  useAuthStore: {
    getState: () => ({ updateUserProfile: mockUpdateUserProfile, markOnboardingSavedOnServer: mockMarkSaved }),
  },
}));
const mockSetHealthConsent = jest.fn();
let mockOverrides: Record<string, unknown> = {};
jest.mock('../../store/onboarding.store', () => {
  const state = () => ({
    selectedModel: 'Lite',
    blendiOwnership: 'blendi',
    otherBlenderModel: '',
    dietaryPreferences: [],
    allergies: { common: [], custom: [] },
    selectedGoal: 'Wellness',
    unitSystem: 'metric',
    weight: null,
    height: null,
    birthDate: null,
    biologicalSex: null,
    weightGoal: null,
    activityLevel: null,
    calculatedProtein: null,
    calculatedCalories: null,
    calculatedCarbs: null,
    planFollowing: null,
    healthConsent: null,
    ...mockOverrides,
    setHealthConsent: mockSetHealthConsent,
  });
  const hook = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  hook.getState = state;
  return { useOnboardingStore: hook };
});

import { AxiosError } from 'axios';
import { ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET, TARGETS_ERROR_CODES } from '@blendi/shared';
import { OnboardingMacrosScreen } from './OnboardingMacrosScreen';

const mockReset = jest.fn<void, [{ routes: Array<{ params: Record<string, unknown> }> }]>();
const mockNavigate = jest.fn();

function apiError(status: number, code: string): AxiosError {
  return new AxiosError('erro', 'ERR_BAD_REQUEST', undefined, undefined, {
    status, statusText: '', data: { success: false, code }, headers: {}, config: {} as never,
  });
}

function renderScreen() {
  // @ts-expect-error -- só navigation.reset/navigate são usados pelo componente
  return render(<OnboardingMacrosScreen navigation={{ reset: mockReset, navigate: mockNavigate }} />);
}

function fillAndFinish(utils: ReturnType<typeof renderScreen>) {
  const inputs = utils.UNSAFE_getAllByType(TextInput);
  fireEvent.changeText(inputs[0], '150');
  fireEvent.changeText(inputs[1], '2000');
  fireEvent.changeText(inputs[2], '200');
  fireEvent.press(utils.getByRole('button', { name: 'onboarding.finishSetup' }));
}

beforeEach(() => {
  mockOverrides = {};
  mockPatch.mockReset().mockResolvedValue({ data: { success: true, data: { user: {} } } });
  mockPost.mockReset().mockResolvedValue({ healthDataConsent: {}, cleared: [] });
  mockApply.mockClear();
  mockMarkSaved.mockReset();
  mockUpdateUserProfile.mockReset();
  mockSetHealthConsent.mockReset();
  mockReset.mockReset();
  mockNavigate.mockReset();
});

describe('CP-N3.4 — PATCH final do onboarding', () => {
  it('leva completingOnboarding: true e planFollowing, e grava o cache da conclusão', async () => {
    mockOverrides = { planFollowing: 'nutritionist', healthConsent: { status: 'granted', sent: true } };
    const utils = renderScreen();
    fillAndFinish(utils);

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ completingOnboarding: true, planFollowing: 'nutritionist', dailyCalorieTarget: 2000 })
    );
    // Consentimento já enviado na hora: não reenvia.
    expect(mockPost).not.toHaveBeenCalled();
    await waitFor(() => expect(mockMarkSaved).toHaveBeenCalledWith({ planFollowing: 'nutritionist' }));
    await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
    const params = mockReset.mock.calls[0]?.[0].routes[0]?.params;
    expect(params?.planFollowing).toBe('nutritionist');
  });

  it('consentimento do rascunho (sem rede na hora) vai ANTES do PATCH', async () => {
    mockOverrides = { healthConsent: { status: 'granted', sent: false } };
    const utils = renderScreen();
    fillAndFinish(utils);

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith('granted');
    expect(mockPost.mock.invocationCallOrder[0]).toBeLessThan(mockPatch.mock.invocationCallOrder[0] ?? 0);
    expect(mockSetHealthConsent).toHaveBeenCalledWith({ status: 'granted', sent: true });
  });

  it('o POST do rascunho falhar de novo não impede concluir (a tela única pergunta depois)', async () => {
    mockOverrides = { healthConsent: { status: 'granted', sent: false } };
    mockPost.mockRejectedValue(new Error('offline'));
    const utils = renderScreen();
    fillAndFinish(utils);

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
  });

  it('recusa: sem campos de meta; o PATCH não leva metas nem corpo; metas padrão da resposta', async () => {
    mockOverrides = {
      healthConsent: { status: 'declined', sent: true },
      planFollowing: 'self',
      // Weight Loss mantém o 'lose' do objetivo; o resto do corpo é null.
      weightGoal: 'lose',
    };
    mockPatch.mockResolvedValue({
      data: { success: true, data: { user: { dailyProteinTarget: 150, dailyCalorieTarget: 2000, dailyCarbTarget: 238 } } },
    });
    const utils = renderScreen();

    expect(utils.getByTestId('macros-consent-declined')).toBeTruthy();
    expect(utils.UNSAFE_queryAllByType(TextInput)).toHaveLength(0);
    fireEvent.press(utils.getByRole('button', { name: 'onboarding.finishSetup' }));

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    const payload = mockPatch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload).toEqual(expect.objectContaining({ completingOnboarding: true, planFollowing: 'self' }));
    for (const field of ['dailyProteinTarget', 'dailyCalorieTarget', 'dailyCarbTarget', 'weight', 'height', 'birthDate', 'biologicalSex', 'activityLevel', 'completingBodyOnboarding']) {
      expect(payload).not.toHaveProperty(field);
    }
    await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
    const params = mockReset.mock.calls[0]?.[0].routes[0]?.params;
    expect(params).toEqual(expect.objectContaining({ dailyCalorieTarget: 2000, dailyCarbTarget: 238 }));
  });

  it('recusa sem metas na resposta: usa as metas padrão de conta do shared', async () => {
    mockOverrides = { healthConsent: { status: 'declined', sent: true } };
    const utils = renderScreen();
    fireEvent.press(utils.getByRole('button', { name: 'onboarding.finishSetup' }));

    await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
    const params = mockReset.mock.calls[0]?.[0].routes[0]?.params;
    expect(params?.dailyCalorieTarget).toBe(ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET);
  });

  it('400 minor-deficit-blocked: explica (sem chave crua), não conclui e oferece voltar ao objetivo', async () => {
    mockOverrides = { selectedGoal: 'Weight Loss', weightGoal: 'lose' };
    mockPatch.mockRejectedValue(apiError(400, TARGETS_ERROR_CODES.minorDeficitBlocked));
    const utils = renderScreen();
    fillAndFinish(utils);

    expect(await utils.findByTestId('macros-minor-blocked')).toBeTruthy();
    expect(utils.getByText('onboardingPlan.minorBlocked')).toBeTruthy();
    expect(utils.queryByText('errors.targets_minor_deficit_blocked')).toBeNull();
    expect(mockMarkSaved).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();

    fireEvent.press(utils.getByRole('button', { name: 'onboardingPlan.minorBlockedBack' }));
    expect(mockNavigate).toHaveBeenCalledWith('OnboardingGoal');
    expect(utils.queryByTestId('macros-minor-blocked')).toBeNull();
  });

  it('403 consent/health-data-declined pelo caminho genérico: chave que existe nos locales', async () => {
    mockPatch.mockRejectedValue(apiError(403, TARGETS_ERROR_CODES.healthDataConsentDeclined));
    const utils = renderScreen();
    fillAndFinish(utils);

    expect(await utils.findByText('errors.consent_health_data_declined')).toBeTruthy();
    expect(mockReset).not.toHaveBeenCalled();
  });
});
