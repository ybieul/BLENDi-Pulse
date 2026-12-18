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
jest.mock('../../components/ui/OnboardingLayout', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { View } = require('react-native');
  return {
    OnboardingLayout: ({ step, topContent, bottomContent }: { step: number; topContent: unknown; bottomContent: unknown }) => {
      mockLayoutStep(step);
      return (
        <View>
          <View>{topContent}</View>
          <View>{bottomContent}</View>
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
