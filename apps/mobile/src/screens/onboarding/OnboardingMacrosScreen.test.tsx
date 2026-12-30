// Reproduz o relato do usuário: no fluxo de onboarding, após "Pular por agora"
// na tela de corpo, o usuário chega em OnboardingMacros com os 3 campos vazios,
// preenche manualmente proteína/calorias/carboidratos e aperta "Finalizar
// configuração" — e, segundo o relato, nada acontece.
//
// useColors/useAppTranslation são mockados (identidade) pra isolar da store de
// tema (MMKV) e do i18next real, igual ao padrão já usado em StepModeView.test.tsx.
// OnboardingLayout é mockado pra só renderizar topContent/bottomContent, sem
// precisar de NavigationContainer/safe-area-context reais.
//
// Os mocks de store constroem o objeto de estado DENTRO da própria factory
// (não a partir de uma variável `let` externa) — mesmo padrão já usado em
// useAppleAuth.test.tsx. Referenciar um objeto pré-construído externamente
// aqui disparou uma peculiaridade real de hoisting do babel-plugin-jest-hoist
// (jest.mock() é hoisted acima de `const`/`let` não prefixados com "mock",
// então o objeto externo capturava os jest.fn() como `undefined`).
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Keyboard, Platform, TextInput } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import axios from 'axios';

// require() dentro das factories abaixo (não import estático no topo) é
// deliberado: o babel-plugin-jest-hoist recusa (ReferenceError em build-time)
// qualquer referência a uma variável fora do escopo da factory que não
// comece com "mock" — só fazendo o require() de forma lazy, dentro da própria
// factory, é que `lightColors`/`View` ficam disponíveis sem violar essa regra.
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- ver comentário acima
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- ver comentário acima
  return { useColors: () => lightColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key,
  }),
}));

// CP-R3: o layout dos passos (OnboardingStepLayout) só desenha título,
// subtítulo, conteúdo e rodapé aqui — o mesmo papel do mock do OnboardingLayout.
jest.mock('../../features/onboarding/OnboardingStepLayout', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- ver comentário acima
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

const mockUpdateUserProfile = jest.fn();
const mockCompleteOnboarding = jest.fn();
const mockMarkOnboardingSavedOnServer = jest.fn();
jest.mock('../../store/auth.store', () => ({
  useAuthStore: {
    getState: () => ({
      updateUserProfile: mockUpdateUserProfile,
      completeOnboarding: mockCompleteOnboarding,
      markOnboardingSavedOnServer: mockMarkOnboardingSavedOnServer,
    }),
  },
}));
// CP-N3.4 — o consentimento pendente do rascunho (testes próprios no cpN34).
jest.mock('../../features/consent/healthDataConsent.service', () => ({
  postHealthDataConsent: jest.fn(),
  applyHealthDataConsentResult: jest.fn(),
}));

const mockResetOnboarding = jest.fn();
// Sobrescritas por teste (modelo/posse/dieta). Lida só quando o selector roda
// (render), nunca na factory — por isso o prefixo "mock" basta para o hoisting.
let mockOnboardingOverrides: Record<string, unknown> = {};
jest.mock('../../store/onboarding.store', () => ({
  useOnboardingStore: (selector: (state: Record<string, unknown>) => unknown) =>
    // Estado inline = exatamente o resultado do fluxo "Pular por agora":
    // nenhum dado corporal, nenhuma macro pré-calculada.
    selector({
      selectedModel: 'Lite',
      blendiOwnership: 'blendi',
      otherBlenderModel: '',
      dietaryPreferences: [],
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
      ...mockOnboardingOverrides,
      resetOnboarding: mockResetOnboarding,
    }),
}));

import { TextField } from '../../components/surface';
import { OnboardingMacrosScreen } from './OnboardingMacrosScreen';

const mockReset = jest.fn();

function renderScreen() {
  return render(
    // @ts-expect-error -- só navigation.reset é usado pelo componente
    <OnboardingMacrosScreen navigation={{ reset: mockReset }} />
  );
}

/** Depois do PATCH ok, a tela de metas sai para "Montando seu plano". */
function expectWentToBuildingPlan() {
  expect(mockReset).toHaveBeenCalledTimes(1);
  expect(mockReset).toHaveBeenCalledWith({
    index: 0,
    routes: [{ name: 'OnboardingBuildingPlan', params: expect.any(Object) as unknown }],
  });
}

function fillValidMacrosAndFinish(
  utils: ReturnType<typeof renderScreen>,
) {
  const inputs = utils.UNSAFE_getAllByType(TextInput);
  fireEvent.changeText(inputs[0], '150'); // protein
  fireEvent.changeText(inputs[1], '2000'); // calories
  fireEvent.changeText(inputs[2], '200'); // carbs
  fireEvent.press(utils.getByRole('button', { name: 'onboarding.finishSetup' }));
}

const BASE_MACROS_PAYLOAD = {
  goal: 'Wellness',
  dailyProteinTarget: 150,
  dailyCalorieTarget: 2000,
  dailyCarbTarget: 200,
  unitSystem: 'metric',
  // CP-N3.4 (C5): a conclusão vai no PATCH final.
  completingOnboarding: true,
};

beforeEach(() => {
  mockOnboardingOverrides = {};
  mockPatch.mockReset();
  mockUpdateUserProfile.mockReset();
  mockCompleteOnboarding.mockReset().mockResolvedValue(undefined);
  mockResetOnboarding.mockReset();
  mockReset.mockReset();
});

describe('OnboardingMacrosScreen — botão "Finalizar configuração"', () => {
  it('começa desabilitado com os campos vazios (fluxo "Pular por agora")', () => {
    const { getByRole } = renderScreen();

    expect(getByRole('button', { name: 'onboarding.finishSetup' })).toBeDisabled();
  });

  it('carboidratos fora do range (0-1.500g) mantém o botão desabilitado e mostra o motivo no campo', () => {
    const { getByRole, getByText, UNSAFE_getAllByType } = renderScreen();
    const inputs = UNSAFE_getAllByType(TextInput);

    fireEvent.changeText(inputs[0], '150'); // protein válido
    fireEvent.changeText(inputs[1], '2000'); // calories válido
    fireEvent.changeText(inputs[2], '1501'); // carbs INVÁLIDO (max 1.500g)

    expect(getByRole('button', { name: 'onboarding.finishSetup' })).toBeDisabled();
    expect(getByText('errors.validation.number_range:{"min":0,"max":1500}')).toBeTruthy();
  });

  it('habilita o botão e dispara o PATCH ao preencher valores válidos', async () => {
    const { getByRole, UNSAFE_getAllByType } = renderScreen();

    const inputs = UNSAFE_getAllByType(TextInput);
    expect(inputs).toHaveLength(3);

    fireEvent.changeText(inputs[0], '150'); // protein
    fireEvent.changeText(inputs[1], '2000'); // calories
    fireEvent.changeText(inputs[2], '200'); // carbs

    const button = getByRole('button', { name: 'onboarding.finishSetup' });
    expect(button).not.toBeDisabled();

    fireEvent.press(button);

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));

    expect(mockPatch).toHaveBeenCalledWith('/users/me', {
      blendiModel: 'Lite',
      blendiOwnership: 'blendi',
      dietaryPreferences: [],
      goal: 'Wellness',
      dailyProteinTarget: 150,
      dailyCalorieTarget: 2000,
      dailyCarbTarget: 200,
      unitSystem: 'metric',
      completingOnboarding: true,
    });
    // CP-N3.4 (C5): a conclusão gravada no servidor vira cache no aparelho.
    await waitFor(() => expect(mockMarkOnboardingSavedOnServer).toHaveBeenCalledTimes(1));

    // Salva o perfil local e vai para "Montando seu plano" com o que foi
    // salvo; quem conclui o onboarding é a tela nova, no fim do anel.
    await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
    expect(mockUpdateUserProfile).toHaveBeenCalledTimes(1);
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{
        name: 'OnboardingBuildingPlan',
        params: {
          blendiModel: 'Lite',
          blendiOwnership: 'blendi',
          goal: 'Wellness',
          dailyProteinTarget: 150,
          dailyCalorieTarget: 2000,
          dailyCarbTarget: 200,
          dietaryPreferences: [],
          planFollowing: undefined,
        },
      }],
    });
    expect(mockCompleteOnboarding).not.toHaveBeenCalled();
    expect(mockResetOnboarding).not.toHaveBeenCalled();
  });

  it('mostra mensagem de erro visível quando o PATCH falha (não fica em silêncio)', async () => {
    mockPatch.mockRejectedValue(
      Object.assign(new Error('Request failed'), {
        isAxiosError: true,
        response: { data: { code: 'resource/not-found' } },
      })
    );
    jest.spyOn(axios, 'isAxiosError').mockReturnValue(true);

    const { getByRole, getByText, UNSAFE_getAllByType } = renderScreen();
    const inputs = UNSAFE_getAllByType(TextInput);
    fireEvent.changeText(inputs[0], '150');
    fireEvent.changeText(inputs[1], '2000');
    fireEvent.changeText(inputs[2], '200');

    fireEvent.press(getByRole('button', { name: 'onboarding.finishSetup' }));

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getByText(/errors\./)).toBeTruthy());

    expect(mockCompleteOnboarding).not.toHaveBeenCalled();
    expect(mockResetOnboarding).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockUpdateUserProfile).not.toHaveBeenCalled();

    jest.spyOn(axios, 'isAxiosError').mockRestore();
  });
});

describe('OnboardingMacrosScreen — limites iguais aos do resto do app (packages/shared)', () => {
  function fillMacros(utils: ReturnType<typeof renderScreen>, protein: string, calories: string, carbs: string) {
    const inputs = utils.UNSAFE_getAllByType(TextInput);
    fireEvent.changeText(inputs[0], protein);
    fireEvent.changeText(inputs[1], calories);
    fireEvent.changeText(inputs[2], carbs);
  }

  it('450g de proteína e 400 kcal agora são aceitos (antes: máx. 400g e mín. 500 kcal)', () => {
    const utils = renderScreen();
    fillMacros(utils, '450', '400', '200');

    expect(utils.getByRole('button', { name: 'onboarding.finishSetup' })).not.toBeDisabled();
    expect(utils.queryByText(/errors\.validation\.number_range/)).toBeNull();
  });

  it.each([
    ['mínimos (10g / 300 kcal / 0g)', '10', '300', '0'],
    ['máximos (800g / 15.000 kcal / 1.500g)', '800', '15000', '1500'],
  ])('extremos %s são aceitos', (_label, protein, calories, carbs) => {
    const utils = renderScreen();
    fillMacros(utils, protein, calories, carbs);

    expect(utils.getByRole('button', { name: 'onboarding.finishSetup' })).not.toBeDisabled();
  });

  it.each([
    ['proteína abaixo do mínimo', ['9', '2000', '200'], '{"min":10,"max":800}'],
    ['proteína acima do máximo', ['801', '2000', '200'], '{"min":10,"max":800}'],
    ['calorias abaixo do mínimo', ['150', '299', '200'], '{"min":300,"max":15000}'],
    ['calorias acima do máximo', ['150', '15001', '200'], '{"min":300,"max":15000}'],
    ['carboidratos acima do máximo', ['150', '2000', '1501'], '{"min":0,"max":1500}'],
  ] as const)('valores logo além dos extremos continuam bloqueados, com o erro no campo certo: %s', (_label, [protein, calories, carbs], range) => {
    const utils = renderScreen();
    fillMacros(utils, protein, calories, carbs);

    expect(utils.getByRole('button', { name: 'onboarding.finishSetup' })).toBeDisabled();
    expect(utils.getByText(`errors.validation.number_range:${range}`)).toBeTruthy();
  });

  it('o PATCH leva os valores novos (ex.: 450g de proteína, 400 kcal) sem alteração', async () => {
    const utils = renderScreen();
    fillMacros(utils, '450', '400', '0');
    fireEvent.press(utils.getByRole('button', { name: 'onboarding.finishSetup' }));

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith('/users/me', expect.objectContaining({
      dailyProteinTarget: 450,
      dailyCalorieTarget: 400,
      dailyCarbTarget: 0,
    }));
  });

  it('o texto de recomendação de carboidratos continua mostrando 50 a 800g (não a faixa de validação)', () => {
    const { getByText } = renderScreen();

    // Mesmo com a validação em 0-1.500g, a recomendação não muda — nem a de
    // proteína/calorias, que vêm por goal (Wellness: 100-160g, 1600-2400 kcal).
    expect(getByText(
      'onboarding.macroRecommendation:' +
      '{"goal":"onboarding.goalWellness","proteinMin":100,"proteinMax":160,"caloriesMin":1600,"caloriesMax":2400,"carbsMin":50,"carbsMax":800}'
    )).toBeTruthy();
  });
});

describe('OnboardingMacrosScreen — posse do liquidificador e dieta no PATCH', () => {
  it('"Other or older model" com texto: Lite, posse "other", texto com trim e dietas', async () => {
    mockOnboardingOverrides = {
      selectedModel: 'Lite',
      blendiOwnership: 'other',
      otherBlenderModel: '  Ninja BN401  ',
      dietaryPreferences: ['vegan', 'nut_free'],
    };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith('/users/me', {
      ...BASE_MACROS_PAYLOAD,
      blendiModel: 'Lite',
      blendiOwnership: 'other',
      otherBlenderModel: 'Ninja BN401',
      dietaryPreferences: ['vegan', 'nut_free'],
    });
    await waitFor(expectWentToBuildingPlan);
    expect(mockResetOnboarding).not.toHaveBeenCalled();
  });

  it('"Other or older model" sem texto: não envia otherBlenderModel', async () => {
    mockOnboardingOverrides = {
      selectedModel: 'Lite',
      blendiOwnership: 'other',
      otherBlenderModel: '   ',
    };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith('/users/me', {
      ...BASE_MACROS_PAYLOAD,
      blendiModel: 'Lite',
      blendiOwnership: 'other',
      dietaryPreferences: [],
    });
    await waitFor(expectWentToBuildingPlan);
    expect(mockResetOnboarding).not.toHaveBeenCalled();
  });

  it('"No BLENDi yet": modelo Lite, posse "none" e sem texto (mesmo com texto antigo no store)', async () => {
    mockOnboardingOverrides = {
      selectedModel: 'Lite',
      blendiOwnership: 'none',
      // Digitado antes de trocar de "Other" para "No BLENDi yet".
      otherBlenderModel: 'NutriBullet',
      dietaryPreferences: ['dairy_free'],
    };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    const [, payload] = mockPatch.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload).toEqual({
      ...BASE_MACROS_PAYLOAD,
      blendiModel: 'Lite',
      blendiOwnership: 'none',
      dietaryPreferences: ['dairy_free'],
    });
    expect(payload).not.toHaveProperty('otherBlenderModel');
    await waitFor(expectWentToBuildingPlan);
    expect(mockResetOnboarding).not.toHaveBeenCalled();
  });

  it('BLENDi atual (Steel): posse "blendi" e nenhum texto de outro modelo', async () => {
    mockOnboardingOverrides = {
      selectedModel: 'Steel',
      blendiOwnership: 'blendi',
      otherBlenderModel: 'Ninja',
      dietaryPreferences: ['no_added_sugar'],
    };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith('/users/me', {
      ...BASE_MACROS_PAYLOAD,
      blendiModel: 'Steel',
      blendiOwnership: 'blendi',
      dietaryPreferences: ['no_added_sugar'],
    });
    await waitFor(expectWentToBuildingPlan);
    expect(mockResetOnboarding).not.toHaveBeenCalled();
  });
});

// ─── Teclado numérico ("Próximo/Concluir") e leitura estrita ───────────────────

function stubFocus(input: ReactTestInstance) {
  const focus = jest.fn();
  (input.instance as { focus: () => void }).focus = focus;
  return focus;
}

describe('OnboardingMacrosScreen — teclado numérico', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('iOS: proteína, calorias e carboidratos ligados à mesma barra; "Próximo" na ordem e "Concluir" fecha', () => {
    const dismissSpy = jest.spyOn(Keyboard, 'dismiss');
    const utils = renderScreen();
    const [protein, calories, carbs] = utils.UNSAFE_getAllByType(TextInput) as [
      ReactTestInstance,
      ReactTestInstance,
      ReactTestInstance,
    ];
    const ids = [protein, calories, carbs].map((input) => input.props.inputAccessoryViewID as unknown);
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).toBeTruthy();

    const focusCalories = stubFocus(calories);
    const focusCarbs = stubFocus(carbs);

    fireEvent(protein, 'focus');
    fireEvent.press(utils.getByText('nutritionGoals.next'));
    expect(focusCalories).toHaveBeenCalledTimes(1);

    fireEvent(calories, 'focus');
    fireEvent.press(utils.getByText('nutritionGoals.next'));
    expect(focusCarbs).toHaveBeenCalledTimes(1);

    fireEvent(carbs, 'focus');
    fireEvent.press(utils.getByText('nutritionGoals.done'));
    expect(dismissSpy).toHaveBeenCalledTimes(1);
  });

  it('Android: sem barra; a tecla de ação encadeia o foco e fecha no último', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const dismissSpy = jest.spyOn(Keyboard, 'dismiss');
    const utils = renderScreen();
    const [protein, calories, carbs] = utils.UNSAFE_getAllByType(TextInput) as [
      ReactTestInstance,
      ReactTestInstance,
      ReactTestInstance,
    ];

    expect(utils.queryByText('nutritionGoals.next')).toBeNull();
    expect([protein, calories, carbs].map((input) => input.props.inputAccessoryViewID as unknown)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect([protein, calories, carbs].map((input) => input.props.returnKeyType as unknown)).toEqual([
      'next',
      'next',
      'done',
    ]);

    const focusCalories = stubFocus(calories);
    const focusCarbs = stubFocus(carbs);
    fireEvent(protein, 'submitEditing');
    expect(focusCalories).toHaveBeenCalledTimes(1);
    fireEvent(calories, 'submitEditing');
    expect(focusCarbs).toHaveBeenCalledTimes(1);
    fireEvent(carbs, 'submitEditing');
    expect(dismissSpy).toHaveBeenCalledTimes(1);
  });
});

describe('OnboardingMacrosScreen — leitura estrita dos números', () => {
  const fieldErrors = (utils: ReturnType<typeof renderScreen>) =>
    utils.UNSAFE_getAllByType(TextField).map((input) => (input.props.error as string | undefined) ?? null);

  it.each([
    ['12abc', 0],
    ['150,5', 0],
    ['1.2.3', 1],
    ['-3', 1],
    ['1e2', 2],
    ['١٢٠', 2],
  ])('"%s" mostra erro só no campo %i e mantém o botão desabilitado', (text, fieldIndex) => {
    const utils = renderScreen();
    const inputs = utils.UNSAFE_getAllByType(TextInput);
    const valid = ['150', '2000', '200'];
    valid.forEach((value, index) => {
      fireEvent.changeText(inputs[index], index === fieldIndex ? text : value);
    });

    const errors = fieldErrors(utils);
    errors.forEach((error, index) => {
      if (index === fieldIndex) {
        expect(error).toContain('errors.validation.number_range');
      } else {
        expect(error).toBeNull();
      }
    });
    expect(utils.getByRole('button', { name: 'onboarding.finishSetup' })).toBeDisabled();
  });

  it('espaços nas pontas são ignorados e o PATCH leva o número limpo', async () => {
    mockPatch.mockResolvedValueOnce({ data: { success: true } });
    const utils = renderScreen();
    const inputs = utils.UNSAFE_getAllByType(TextInput);
    fireEvent.changeText(inputs[0], ' 150 ');
    fireEvent.changeText(inputs[1], '2000');
    fireEvent.changeText(inputs[2], '200 ');

    expect(fieldErrors(utils)).toEqual([null, null, null]);
    fireEvent.press(utils.getByRole('button', { name: 'onboarding.finishSetup' }));

    await waitFor(() => {
      expect(mockPatch).toHaveBeenCalledWith(
        '/users/me',
        expect.objectContaining({ dailyProteinTarget: 150, dailyCalorieTarget: 2000, dailyCarbTarget: 200 }),
      );
    });
  });
});

describe('OnboardingMacrosScreen — goal Weight Loss (CP-1.1.9)', () => {
  it('pulando a tela de corpo, o PATCH final manda weightGoal lose (gravado no store ao escolher o goal)', async () => {
    // Estado do store depois de setGoal('WeightLoss') + "Pular por agora".
    mockOnboardingOverrides = { selectedGoal: 'WeightLoss', weightGoal: 'lose' };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith('/users/me', {
      blendiModel: 'Lite',
      blendiOwnership: 'blendi',
      dietaryPreferences: [],
      ...BASE_MACROS_PAYLOAD,
      goal: 'WeightLoss',
      weightGoal: 'lose',
    });
    // Sem os dados de corpo, não é a conclusão real do onboarding de corpo.
    expect(mockPatch.mock.calls[0]?.[1]).not.toHaveProperty('completingBodyOnboarding');
  });

  it('a recomendação usa a faixa do Weight Loss (déficit, proteína alta)', () => {
    mockOnboardingOverrides = { selectedGoal: 'WeightLoss', weightGoal: 'lose' };
    const { getByText } = renderScreen();

    expect(getByText(
      'onboarding.macroRecommendation:' +
      '{"goal":"onboarding.goalWeightLoss","proteinMin":140,"proteinMax":200,"caloriesMin":1200,"caloriesMax":1900,"carbsMin":50,"carbsMax":800}'
    )).toBeTruthy();
  });
});

describe('OnboardingMacrosScreen — alergias no PATCH (CP-B6)', () => {
  it('com alergia marcada no onboarding, o PATCH final leva o campo inteiro', async () => {
    mockOnboardingOverrides = { allergies: { common: ['peanut'], custom: ['kiwi'] } };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith('/users/me', expect.objectContaining({
      allergies: { common: ['peanut'], custom: ['kiwi'] },
    }));
  });

  it('pulada (nada marcado): o PATCH não leva o campo', async () => {
    mockOnboardingOverrides = { allergies: { common: [], custom: [] } };

    fillValidMacrosAndFinish(renderScreen());

    await waitFor(() => expect(mockPatch).toHaveBeenCalledTimes(1));
    expect(mockPatch.mock.calls[0][1]).not.toHaveProperty('allergies');
  });
});
