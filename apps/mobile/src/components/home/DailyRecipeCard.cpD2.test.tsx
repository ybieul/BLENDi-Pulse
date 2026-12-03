// CP-D2 — Carrossel das receitas do dia e o detalhe (folha): leitor de tela
// anuncia "receita X de N", o abrir tem estado (expandido/recolhido), o
// detalhe mostra ingredientes (na unidade da conta), passos e macros, e os
// botões levam ao Blend (mesmo objeto do botão do card) e à aba do Pantry.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { PulseAiRecipe } from '@blendi/shared';

jest.mock('../../hooks/useColors', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access -- tema real no mock
  useColors: () => require('@blendi/shared').lightColors,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

let mockUnitSystem: 'metric' | 'imperial' = 'metric';
jest.mock('../../hooks/useUnits', () => ({
  useUnits: () => ({
    unitSystem: mockUnitSystem,
    displayVolume: (valueInMl: number) => `${(valueInMl / 29.5735).toFixed(1)} fl oz`,
  }),
}));

// t() devolve a chave e, com opções, a chave seguida das opções em JSON —
// dá para conferir o que foi interpolado ("receita X de N"). Quantidades
// ("...Amount") saem com o texto real em inglês, para a conversão de
// unidade ser provada com os textos de verdade.
jest.mock('../../hooks/useAppTranslation', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import do topo
  const enHome = (require('../../locales/en.json') as { home: Record<string, unknown> }).home;
  return {
    useAppTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) => {
        const amount = key.endsWith('Amount') ? enHome[key.replace('home.', '')] : undefined;
        if (typeof amount === 'string') return amount;
        return options ? `${key} ${JSON.stringify(options)}` : key;
      },
    }),
  };
});

import en from '../../locales/en.json';
import ptBR from '../../locales/pt-BR.json';
import { DailyRecipeCard } from './DailyRecipeCard';
import { DAILY_RECIPES } from './dailyRecipes.data';
import { selectDailyRecipes } from './dailyRecipeSelection';
import { getLocalDayIndex } from './DailyRecipeCard';
import { localizeRecipeAmount } from './dailyRecipeView';

const NOW = 1_800_000_000_000;

function homeText(locale: { home: object }, key: string): string {
  const value: unknown = (locale.home as Record<string, unknown>)[key.replace('home.', '')];
  return typeof value === 'string' ? value : '';
}
const enHome = (key: string) => homeText(en, key);

function renderCard() {
  const onStartBlend = jest.fn<void, [PulseAiRecipe]>();
  const onOpenPantry = jest.fn();
  render(
    <DailyRecipeCard
      goal="Muscle"
      dietaryPreferences={[]}
      blendiModel="ProPlus"
      onStartBlend={onStartBlend}
      onAskPulseAi={jest.fn()}
      onOpenPantry={onOpenPantry}
    />,
  );
  return { onStartBlend, onOpenPantry };
}

function todaysRecipes() {
  return selectDailyRecipes(
    { goal: 'Muscle', dietaryPreferences: [], blendiModel: 'ProPlus' },
    getLocalDayIndex(new Date(NOW)),
  );
}

beforeEach(() => {
  mockUnitSystem = 'metric';
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('CP-D2 — carrossel das receitas do dia', () => {
  it('três cards, na ordem da seleção, cada um anunciado como "receita X de 3"', () => {
    renderCard();
    const expected = todaysRecipes();
    const openButtons = screen.getAllByTestId('daily-recipe-open');

    expect(openButtons).toHaveLength(3);
    openButtons.forEach((button, index) => {
      expect(button.props.accessibilityLabel).toBe(
        `home.dailyRecipes.openA11y ${JSON.stringify({ current: index + 1, total: 3, name: expected[index].nameKey })}`,
      );
      expect(button).toBeCollapsed();
    });
    expect(screen.getByTestId('daily-recipes-dot-active', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByTestId('daily-recipes-dot', { includeHiddenElements: true })).toHaveLength(2);
  });

  it('tocar no card abre o detalhe com ingredientes, passos e macros; o card fica "expandido"', () => {
    renderCard();
    const second = todaysRecipes()[1];

    fireEvent.press(screen.getAllByTestId('daily-recipe-open')[1]);

    expect(screen.getAllByTestId('daily-recipe-open')[1]).toBeExpanded();
    const sheet = screen.getByTestId('daily-recipe-detail-sheet');
    expect(within(sheet).getByText(second.nameKey)).toBeTruthy();
    expect(within(sheet).getAllByTestId('daily-recipe-detail-ingredient')).toHaveLength(second.ingredients.length);
    expect(within(sheet).getAllByTestId('daily-recipe-detail-step')).toHaveLength(second.steps.length);
    expect(within(sheet).getByText(second.steps[0].textKey)).toBeTruthy();
    expect(within(sheet).getByTestId('macro-pill-protein')).toBeTruthy();
    expect(within(sheet).getByTestId('macro-pill-fat')).toBeTruthy();
  });

  it('"Iniciar blend" do detalhe fecha a folha e manda a receita aberta para o Blend (igual ao botão do card)', () => {
    const { onStartBlend } = renderCard();
    fireEvent.press(screen.getAllByTestId('daily-recipe-start-blend')[2]);
    const fromCard = onStartBlend.mock.calls[0][0];

    fireEvent.press(screen.getAllByTestId('daily-recipe-open')[2]);
    fireEvent.press(screen.getByTestId('daily-recipe-detail-start-blend'));

    expect(onStartBlend).toHaveBeenCalledTimes(2);
    expect(onStartBlend.mock.calls[1][0]).toEqual(fromCard);
    expect(fromCard.title).toBe(todaysRecipes()[2].nameKey);
    expect(screen.queryByTestId('daily-recipe-detail-sheet')).toBeNull();
  });

  it('"Não tem esses ingredientes? Fotografe sua geladeira" fecha a folha e abre o Pantry', () => {
    const { onOpenPantry, onStartBlend } = renderCard();
    fireEvent.press(screen.getAllByTestId('daily-recipe-open')[0]);
    fireEvent.press(screen.getByTestId('daily-recipe-detail-open-pantry'));

    expect(onOpenPantry).toHaveBeenCalledTimes(1);
    expect(onStartBlend).not.toHaveBeenCalled();
    expect(screen.queryByTestId('daily-recipe-detail-sheet')).toBeNull();
  });

  it('conta imperial: "Nml" vira fl oz no detalhe e no Blend; gramas, xícaras e colheres não mudam', () => {
    mockUnitSystem = 'imperial';
    const { onStartBlend } = renderCard();
    const recipes = todaysRecipes();

    recipes.forEach((recipe, index) => {
      fireEvent.press(screen.getAllByTestId('daily-recipe-start-blend')[index]);
      const sent = onStartBlend.mock.calls[index][0];
      recipe.ingredients.forEach((ingredient, position) => {
        const original = enHome(ingredient.amountKey);
        const amount = sent.ingredients[position].amount;
        expect(/ml$/i.test(original) ? /fl oz$/.test(amount) : amount === original).toBe(true);
      });
    });

    // O detalhe mostra a mesma quantidade convertida.
    fireEvent.press(screen.getAllByTestId('daily-recipe-open')[0]);
    const sheet = screen.getByTestId('daily-recipe-detail-sheet');
    for (const ingredient of onStartBlend.mock.calls[0][0].ingredients) {
      expect(within(sheet).getByText(ingredient.amount)).toBeTruthy();
    }
  });

  it('conta métrica: as quantidades saem exatamente como no texto', () => {
    const { onStartBlend } = renderCard();
    fireEvent.press(screen.getAllByTestId('daily-recipe-start-blend')[0]);
    const recipe = todaysRecipes()[0];
    expect(onStartBlend.mock.calls[0][0].ingredients.map((ingredient) => ingredient.amount)).toEqual(
      recipe.ingredients.map((ingredient) => enHome(ingredient.amountKey)),
    );
  });
});

describe('CP-D2 — quantidades na unidade da conta', () => {
  const displayVolume = (valueInMl: number) => `${(valueInMl / 29.5735).toFixed(1)} fl oz`;

  it('imperial converte só "Nml"; métrico não toca em nada', () => {
    expect(localizeRecipeAmount('240ml', 'imperial', displayVolume)).toBe('8.1 fl oz');
    expect(localizeRecipeAmount('240 ml', 'imperial', displayVolume)).toBe('8.1 fl oz');
    expect(localizeRecipeAmount('240ml', 'metric', displayVolume)).toBe('240ml');
    for (const amount of ['35g', '1 scoop', '1 tbsp', '1 cup', '1 scoop (30g)', '1 colher(es) de sopa']) {
      expect(localizeRecipeAmount(amount, 'imperial', displayVolume)).toBe(amount);
    }
  });

  it('todas as quantidades em ml das 100 receitas (en e pt-BR) são reconhecidas', () => {
    const locales: Array<{ home: object }> = [en, ptBR];
    const keys = Object.values(DAILY_RECIPES)
      .flat()
      .flatMap((recipe) => recipe.ingredients.map((ingredient) => ingredient.amountKey.replace('home.', '')));
    for (const locale of locales) {
      for (const key of keys) {
        const text = homeText(locale, key);
        const converted = localizeRecipeAmount(text, 'imperial', displayVolume);
        expect(/ml/i.test(text) ? /fl oz$/.test(converted) : converted === text).toBe(true);
      }
    }
  });
});
