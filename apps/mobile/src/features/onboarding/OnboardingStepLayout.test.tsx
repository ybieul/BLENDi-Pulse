// CP-R3 — Casca dos passos do onboarding (substitui o OnboardingLayout e o
// teste dele): "N de 7" pela ordem única dos passos, barra com o valor para o
// leitor de tela e o voltar com as mesmas regras de antes.
import { fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, vars?: { current?: number; total?: number }) =>
      vars?.current !== undefined ? `${key}:${vars.current}/${vars.total ?? ''}` : key,
  }),
}));
const mockReset = jest.fn();
const mockGoBack = jest.fn();
let mockHasParent = true;
let mockCanGoBack = true;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    getParent: () => (mockHasParent ? { reset: mockReset } : undefined),
    canGoBack: () => mockCanGoBack,
    goBack: mockGoBack,
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { ONBOARDING_TOTAL_STEPS } from '../../navigation/onboardingSteps';
import { OnboardingStepLayout } from './OnboardingStepLayout';

beforeEach(() => {
  mockReset.mockReset();
  mockGoBack.mockReset();
  mockHasParent = true;
  mockCanGoBack = true;
});

describe('OnboardingStepLayout — 7 passos', () => {
  it('o total é o da ordem única dos passos', () => {
    expect(ONBOARDING_TOTAL_STEPS).toBe(7);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])('passo %i mostra "%i de 7" e a barra com o valor', (step) => {
    const utils = render(
      <OnboardingStepLayout step={step} title="Título" subtitle="Sub" footer={<Text>rodapé</Text>}>
        <Text>conteúdo</Text>
      </OnboardingStepLayout>,
    );

    expect(utils.getByTestId('onboarding-step-count').props.children).toBe(`common.stepCount:${step}/7`);
    const bar = utils.getByTestId('onboarding-step-progress');
    expect(bar.props.accessibilityRole).toBe('progressbar');
    expect(bar.props.accessibilityValue).toEqual({ min: 1, max: 7, now: step });
    expect(bar.props.accessibilityLabel).toBe(`common.stepCountA11y:${step}/7`);
    expect(utils.getByText('Título')).toBeTruthy();
    expect(utils.getByText('conteúdo')).toBeTruthy();
    expect(utils.getByText('rodapé')).toBeTruthy();
  });

  it('voltar no primeiro passo leva à entrada (AuthFlow) pelo navegador pai', () => {
    const utils = render(<OnboardingStepLayout step={1} />);
    fireEvent.press(utils.getByTestId('onboarding-step-back'));
    expect(mockReset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'AuthFlow' }] });
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('voltar nos outros passos volta uma tela', () => {
    const utils = render(<OnboardingStepLayout step={3} />);
    fireEvent.press(utils.getByTestId('onboarding-step-back'));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('o onBack da tela tem prioridade', () => {
    const onBack = jest.fn();
    const utils = render(<OnboardingStepLayout step={1} onBack={onBack} />);
    fireEvent.press(utils.getByTestId('onboarding-step-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('sem tela anterior, voltar não faz nada', () => {
    mockCanGoBack = false;
    const utils = render(<OnboardingStepLayout step={4} />);
    fireEvent.press(utils.getByTestId('onboarding-step-back'));
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('o voltar tem nome para o leitor de tela', () => {
    const utils = render(<OnboardingStepLayout step={2} />);
    expect(utils.getByLabelText('common.actions.back')).toBeTruthy();
  });
});
