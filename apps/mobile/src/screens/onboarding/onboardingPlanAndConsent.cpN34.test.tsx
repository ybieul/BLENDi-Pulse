// CP-N3.4 — Passos novos do onboarding: "Você segue um plano alimentar?" e o
// consentimento de dados de saúde (entre a dieta e o corpo). Store real do
// onboarding e da rede; o POST do consentimento é mockado.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
const mockLayoutStep = jest.fn();
// CP-R3: o layout dos passos (OnboardingStepLayout) só desenha título,
// subtítulo, conteúdo e rodapé aqui — o mesmo papel do mock do OnboardingLayout.
jest.mock('../../features/onboarding/OnboardingStepLayout', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { Text, View } = require('react-native');
  return {
    OnboardingStepLayout: ({ step, title, subtitle, children, footer }: { step: number; title?: string; subtitle?: string; children?: unknown; footer?: unknown }) => {
      mockLayoutStep(step);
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
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
const mockPost = jest.fn<Promise<unknown>, unknown[]>();
const mockApply = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve());
jest.mock('../../features/consent/healthDataConsent.service', () => ({
  postHealthDataConsent: (...args: unknown[]) => mockPost(...args),
  applyHealthDataConsentResult: (...args: unknown[]) => mockApply(...args),
}));
const mockTrack = jest.fn();
jest.mock('../../services/analytics.service', () => ({
  trackEvent: (...args: unknown[]) => { mockTrack(...args); },
}));

import { HEALTH_DATA_CONSENT_VERSION } from '@blendi/shared';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { useNetworkStore } from '../../store/network.store';
import { useOnboardingStore } from '../../store/onboarding.store';
import { OnboardingHealthConsentScreen } from './OnboardingHealthConsentScreen';
import { OnboardingPlanFollowingScreen } from './OnboardingPlanFollowingScreen';

const RESULT = {
  healthDataConsent: { status: 'granted', version: HEALTH_DATA_CONSENT_VERSION, at: 'x', changedAt: null, previousStatus: null },
  cleared: [],
};

beforeEach(() => {
  mockLayoutStep.mockReset();
  mockPost.mockReset();
  mockApply.mockClear();
  mockTrack.mockReset();
  act(() => {
    useOnboardingStore.getState().resetOnboarding();
    useNetworkStore.setState({ isConnected: true, isInternetReachable: true });
  });
});

describe('OnboardingPlanFollowingScreen', () => {
  it('é o passo 3, mostra as 3 respostas, grava no store e segue para a dieta', () => {
    const navigate = jest.fn();
    const { getByText, getByRole } = render(<OnboardingPlanFollowingScreen navigation={{ navigate }} />);

    expect(mockLayoutStep).toHaveBeenCalledWith(onboardingStepOf('OnboardingPlanFollowing'));
    expect(onboardingStepOf('OnboardingPlanFollowing')).toBe(3);
    expect(getByRole('button', { name: 'onboarding.continue' })).toBeDisabled();
    for (const key of ['nutritionist', 'self', 'none']) {
      expect(getByText(`onboardingPlan.${key}`)).toBeTruthy();
    }

    fireEvent.press(getByText('onboardingPlan.nutritionist'));
    fireEvent.press(getByRole('button', { name: 'onboarding.continue' }));

    expect(useOnboardingStore.getState().planFollowing).toBe('nutritionist');
    expect(navigate).toHaveBeenCalledWith('OnboardingDiet');
  });

  it('PostHog: onboarding_diet_answer só com a resposta, no "Continuar" (escolher não envia)', () => {
    const navigate = jest.fn();
    const { getByText, getByRole } = render(<OnboardingPlanFollowingScreen navigation={{ navigate }} />);

    fireEvent.press(getByText('onboardingPlan.self'));
    fireEvent.press(getByText('onboardingPlan.none'));
    expect(mockTrack).not.toHaveBeenCalled();

    fireEvent.press(getByRole('button', { name: 'onboarding.continue' }));
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith('onboarding_diet_answer', { answer: 'none' });
  });
});

describe('OnboardingHealthConsentScreen', () => {
  it('é o passo entre a dieta e o corpo e mostra o texto com a versão do shared', () => {
    const { getByText } = render(<OnboardingHealthConsentScreen navigation={{ navigate: jest.fn() }} />);
    expect(mockLayoutStep).toHaveBeenCalledWith(onboardingStepOf('OnboardingHealthConsent'));
    expect(onboardingStepOf('OnboardingHealthConsent')).toBe(onboardingStepOf('OnboardingDiet') + 1);
    expect(onboardingStepOf('OnboardingBody')).toBe(onboardingStepOf('OnboardingHealthConsent') + 1);
    expect(getByText('consent.healthData.declineNoBody')).toBeTruthy();
    expect(getByText('consent.healthData.declineDiaryKeeps')).toBeTruthy();
  });

  it('Aceitar com rede: grava na hora e segue para o corpo', async () => {
    mockPost.mockResolvedValue(RESULT);
    const navigate = jest.fn();
    const { getByTestId } = render(<OnboardingHealthConsentScreen navigation={{ navigate }} />);

    fireEvent.press(getByTestId('consent-accept'));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('OnboardingBody'));
    expect(mockPost).toHaveBeenCalledWith('granted');
    expect(mockApply).toHaveBeenCalledTimes(1);
    expect(useOnboardingStore.getState().healthConsent).toEqual({ status: 'granted', sent: true });
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith('health_data_consent_answered', { status: 'granted' });
  });

  it('PostHog: voltar e repetir a mesma resposta não conta de novo; mudar de resposta conta', async () => {
    mockPost.mockResolvedValue(RESULT);
    const navigate = jest.fn();
    const { getByTestId } = render(<OnboardingHealthConsentScreen navigation={{ navigate }} />);

    fireEvent.press(getByTestId('consent-accept'));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    fireEvent.press(getByTestId('consent-accept'));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    expect(mockTrack).toHaveBeenCalledTimes(1);

    mockPost.mockResolvedValue({ ...RESULT, healthDataConsent: { ...RESULT.healthDataConsent, status: 'declined' } });
    fireEvent.press(getByTestId('consent-decline'));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('OnboardingMacros'));
    expect(mockTrack).toHaveBeenCalledTimes(2);
    expect(mockTrack).toHaveBeenLastCalledWith('health_data_consent_answered', { status: 'declined' });
  });

  it('Não aceitar: grava, apaga o corpo do rascunho e pula o corpo pelo caminho do "Pular por agora"', async () => {
    mockPost.mockResolvedValue({ ...RESULT, healthDataConsent: { ...RESULT.healthDataConsent, status: 'declined' } });
    act(() => {
      useOnboardingStore.getState().setBodyData({
        weight: 80, height: 180, activityLevel: 'sedentary', birthDate: '1990-01-01', biologicalSex: 'male', weightGoal: 'gain',
      });
    });
    const navigate = jest.fn();
    const { getByTestId } = render(<OnboardingHealthConsentScreen navigation={{ navigate }} />);

    fireEvent.press(getByTestId('consent-decline'));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('OnboardingMacros'));
    expect(navigate).not.toHaveBeenCalledWith('OnboardingBody');
    expect(mockPost).toHaveBeenCalledWith('declined');
    const state = useOnboardingStore.getState();
    expect(state.healthConsent).toEqual({ status: 'declined', sent: true });
    expect(state.weight).toBeNull();
    expect(state.birthDate).toBeNull();
    expect(state.unitSystem).toBe('metric');
  });

  it('sem rede: não chama a API, guarda no rascunho (sent: false) e segue — nunca prende', async () => {
    act(() => { useNetworkStore.setState({ isConnected: false, isInternetReachable: false }); });
    const navigate = jest.fn();
    const { getByTestId, getByText } = render(<OnboardingHealthConsentScreen navigation={{ navigate }} />);
    expect(getByText('consent.healthData.offlineSaved')).toBeTruthy();

    fireEvent.press(getByTestId('consent-decline'));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('OnboardingMacros'));
    expect(mockPost).not.toHaveBeenCalled();
    expect(useOnboardingStore.getState().healthConsent).toEqual({ status: 'declined', sent: false });
    // A resposta é da pessoa, mesmo offline (o fim do onboarding envia ao servidor).
    expect(mockTrack).toHaveBeenCalledWith('health_data_consent_answered', { status: 'declined' });
  });

  it('POST falhou com rede: segue mesmo assim, com o rascunho para o fim do onboarding', async () => {
    mockPost.mockRejectedValue(new Error('500'));
    const navigate = jest.fn();
    const { getByTestId } = render(<OnboardingHealthConsentScreen navigation={{ navigate }} />);

    fireEvent.press(getByTestId('consent-accept'));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('OnboardingBody'));
    expect(useOnboardingStore.getState().healthConsent).toEqual({ status: 'granted', sent: false });
  });
});
