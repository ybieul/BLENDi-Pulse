// CP-1.1.9 — casos que as 100 receitas reais não exercitam: receita com gelo
// (fora do Lite só) e nenhuma receita compatível (atalho para a Pulse AI).
// Os dados são substituídos por um conjunto pequeno e sintético.
import { fireEvent, render } from '@testing-library/react-native';

// CP-D2: o carrossel e a folha de detalhe usam mais tokens; o tema claro real.
jest.mock('../../hooks/useColors', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access -- tema real no mock
  useColors: () => require('@blendi/shared').lightColors,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// CP-D2: unidade da conta (métrico: quantidades como estão no texto).
jest.mock('../../hooks/useUnits', () => ({
  useUnits: () => ({ unitSystem: 'metric', displayVolume: (valueInMl: number) => `${valueInMl} ml` }),
}));

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('./dailyRecipes.data', () => {
  const recipe = (name: string, contains: string[]) => ({
    nameKey: name,
    protein: 20,
    carbs: 20,
    fat: 5,
    calories: 200,
    durationMinutes: 3,
    contains,
    ingredients: [],
    steps: [],
  });
  return {
    DAILY_RECIPE_BLEND_INSTRUCTION_KEY: 'home.dailyRecipeBlendInstruction',
    DAILY_RECIPES: {
      Muscle: [recipe('muscle-ice', ['ice']), recipe('muscle-dairy', ['dairy'])],
      Wellness: [recipe('wellness-dairy-ice', ['dairy', 'ice'])],
      Energy: [recipe('energy-nuts', ['nuts'])],
      Recovery: [recipe('recovery-sugar', ['added_sugar'])],
      WeightLoss: [recipe('weightloss-animal', ['animal'])],
    },
  };
});

import { DailyRecipeCard } from './DailyRecipeCard';
import { getDailyRecipePool, selectDailyRecipes } from './dailyRecipeSelection';

describe('receita do dia — gelo no Lite', () => {
  it('Lite nunca recebe receita com gelo; Pro+ e Steel recebem', () => {
    expect(getDailyRecipePool({ goal: 'Muscle', dietaryPreferences: [], blendiModel: 'Lite' })?.recipes.map((r) => r.nameKey)).toEqual(['muscle-dairy']);
    expect(getDailyRecipePool({ goal: 'Muscle', dietaryPreferences: [], blendiModel: 'ProPlus' })?.recipes.map((r) => r.nameKey)).toEqual(['muscle-ice', 'muscle-dairy']);
    expect(getDailyRecipePool({ goal: 'Muscle', dietaryPreferences: [], blendiModel: 'Steel' })?.recipes).toHaveLength(2);
  });

  it('Lite + dairy_free esvazia o Muscle e cai para os outros goals sem gelo nem laticínio', () => {
    expect(getDailyRecipePool({ goal: 'Muscle', dietaryPreferences: ['dairy_free'], blendiModel: 'Lite' })).toEqual({
      recipes: [
        expect.objectContaining({ nameKey: 'energy-nuts' }),
        expect.objectContaining({ nameKey: 'recovery-sugar' }),
        expect.objectContaining({ nameKey: 'weightloss-animal' }),
      ],
      source: 'otherGoals',
    });
  });
});

describe('receita do dia — nenhuma compatível: atalho para a Pulse AI', () => {
  const emptyingDiets = ['vegan', 'nut_free', 'no_added_sugar'] as const;

  it('a combinação que esvazia todos os goals devolve null', () => {
    expect(getDailyRecipePool({ goal: 'Muscle', dietaryPreferences: [...emptyingDiets], blendiModel: 'Lite' })).toBeNull();
  });

  it('o card da receita some e aparece o atalho, que pede a receita à Pulse AI', () => {
    const onAskPulseAi = jest.fn();
    const onStartBlend = jest.fn();
    const { getByText, queryByText, queryByTestId, getByRole } = render(
      <DailyRecipeCard
        goal="Muscle"
        dietaryPreferences={[...emptyingDiets]}
        blendiModel="Lite"
        onStartBlend={onStartBlend}
        onAskPulseAi={onAskPulseAi}
        onOpenPantry={jest.fn()}
      />
    );

    expect(getByText('home.dailyRecipeUnavailable')).toBeTruthy();
    expect(queryByText('home.startBlend')).toBeNull();
    // Os macros agora são o componente MacroChips (sem a frase home.recipeMacros).
    expect(queryByTestId('macro-pill-protein')).toBeNull();

    fireEvent.press(getByRole('button'));

    expect(onAskPulseAi).toHaveBeenCalledWith('home.dailyRecipeAskPulseAiPrompt');
    expect(onStartBlend).not.toHaveBeenCalled();
  });
});

describe('CP-D2 — o filtro deixa menos de três receitas', () => {
  it('Lite no Muscle: só uma compatível, mostra uma (sem repetir para completar)', () => {
    const options = selectDailyRecipes({ goal: 'Muscle', dietaryPreferences: [], blendiModel: 'Lite' }, 7);
    expect(options.map((recipe) => recipe.nameKey)).toEqual(['muscle-dairy']);
  });

  it('Pro+ no Muscle: duas compatíveis, mostra as duas', () => {
    const options = selectDailyRecipes({ goal: 'Muscle', dietaryPreferences: [], blendiModel: 'ProPlus' }, 7);
    expect(new Set(options.map((recipe) => recipe.nameKey))).toEqual(new Set(['muscle-ice', 'muscle-dairy']));
  });

  it('o card mostra 1 receita sem pontos nem "1/1"; com 2, mostra "receita X de 2" e os pontos', () => {
    const one = render(
      <DailyRecipeCard goal="Muscle" dietaryPreferences={[]} blendiModel="Lite" onStartBlend={jest.fn()} onAskPulseAi={jest.fn()} onOpenPantry={jest.fn()} />
    );
    expect(one.getAllByTestId('daily-recipe-card')).toHaveLength(1);
    expect(one.queryByTestId('daily-recipes-dot-active', { includeHiddenElements: true })).toBeNull();
    expect(one.queryByText('1/1')).toBeNull();
    one.unmount();

    const two = render(
      <DailyRecipeCard goal="Muscle" dietaryPreferences={[]} blendiModel="ProPlus" onStartBlend={jest.fn()} onAskPulseAi={jest.fn()} onOpenPantry={jest.fn()} />
    );
    expect(two.getAllByTestId('daily-recipe-card')).toHaveLength(2);
    expect(two.getAllByLabelText('home.dailyRecipes.positionA11y')).toHaveLength(2);
    expect(two.getByTestId('daily-recipes-dot-active', { includeHiddenElements: true })).toBeTruthy();
  });
});
