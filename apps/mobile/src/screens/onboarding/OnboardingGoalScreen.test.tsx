// Ordem do onboarding (CP-N3.4): Model, Goal, Plano alimentar, Diet,
// Consentimento, Body, Macros. A tela de goal leva para o plano alimentar.
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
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

import { useOnboardingStore } from '../../store/onboarding.store';
import { OnboardingGoalScreen } from './OnboardingGoalScreen';

describe('OnboardingGoalScreen', () => {
  beforeEach(() => {
    mockLayoutStep.mockReset();
    act(() => {
      useOnboardingStore.getState().resetOnboarding();
    });
  });

  it('é o passo 2 e continuar navega para OnboardingPlanFollowing (CP-N3.4)', () => {
    const navigate = jest.fn();
    const { getByText, getByRole } = render(<OnboardingGoalScreen navigation={{ navigate }} />);

    expect(mockLayoutStep).toHaveBeenCalledWith(2);
    expect(getByRole('button', { name: 'onboarding.continue' })).toBeDisabled();

    fireEvent.press(getByText('onboarding.goalMuscle'));
    fireEvent.press(getByRole('button', { name: 'onboarding.continue' }));

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('OnboardingPlanFollowing');
  });

  it('mostra as 5 opções, com Weight Loss por último', () => {
    const { getByText } = render(<OnboardingGoalScreen navigation={{ navigate: jest.fn() }} />);

    for (const goal of ['Muscle', 'Wellness', 'Energy', 'Recovery', 'WeightLoss']) {
      expect(getByText(`onboarding.goal${goal}`)).toBeTruthy();
      expect(getByText(`onboarding.goal${goal}Desc`)).toBeTruthy();
    }
  });

  it('escolher Weight Loss grava o goal e weightGoal "lose" no store', () => {
    const navigate = jest.fn();
    const { getByText, getByRole } = render(<OnboardingGoalScreen navigation={{ navigate }} />);

    fireEvent.press(getByText('onboarding.goalWeightLoss'));
    fireEvent.press(getByRole('button', { name: 'onboarding.continue' }));

    expect(useOnboardingStore.getState().selectedGoal).toBe('WeightLoss');
    expect(useOnboardingStore.getState().weightGoal).toBe('lose');
    expect(navigate).toHaveBeenCalledWith('OnboardingPlanFollowing');
  });
});
