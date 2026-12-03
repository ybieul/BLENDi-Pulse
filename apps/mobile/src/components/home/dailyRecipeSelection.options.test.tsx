// CP-D2 — Receitas do dia (até DAILY_RECIPE_OPTIONS_PER_DAY), com os dados
// reais das 100 receitas: determinísticas por dia, sem repetição, a primeira
// igual à receita de sempre, e as mesmas regras de dieta, modelo e alergia
// em todas as opções (não só na primeira). O caso "o filtro deixa menos de
// 3" usa dados sintéticos em dailyRecipeSelection.synthetic.test.tsx.
import {
  ALLERGY_CODE_VALUES,
  ALLERGY_FORBIDDEN_CONTENTS,
  DAILY_RECIPE_OPTIONS_PER_DAY,
  DIETARY_PREFERENCE_VALUES,
  USER_GOAL_VALUES,
  getForbiddenHomeRecipeContents,
  type DietaryPreference,
} from '@blendi/shared';

import en from '../../locales/en.json';
import ptBR from '../../locales/pt-BR.json';
import type { DailyRecipe } from './dailyRecipes.data';
import { getDailyRecipePool, selectDailyRecipe, selectDailyRecipes } from './dailyRecipeSelection';

const DAY = 20_000;

function lookup(resources: unknown, key: string): string {
  return String(key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources));
}

const namesOf = (recipe: DailyRecipe) =>
  recipe.ingredients.flatMap((ingredient) => [lookup(en, ingredient.nameKey), lookup(ptBR, ingredient.nameKey)]);

const names = (recipes: readonly DailyRecipe[]) => recipes.map((recipe) => recipe.nameKey);

describe('CP-D2 — receitas do dia: quantidade, ordem e repetição', () => {
  it('três receitas diferentes por dia, e a primeira é a receita de sempre', () => {
    for (const goal of USER_GOAL_VALUES) {
      for (let day = 0; day < 40; day += 1) {
        const input = { goal, dietaryPreferences: [], blendiModel: 'ProPlus' as const };
        const options = selectDailyRecipes(input, DAY + day);
        expect(options).toHaveLength(DAILY_RECIPE_OPTIONS_PER_DAY);
        expect(new Set(names(options)).size).toBe(options.length);
        expect(options[0]).toBe(selectDailyRecipe(input, DAY + day));
      }
    }
  });

  it('mesmo dia = mesmas receitas na mesma ordem', () => {
    const input = { goal: 'Energy' as const, dietaryPreferences: ['vegan'] as DietaryPreference[], blendiModel: 'Lite' as const };
    expect(names(selectDailyRecipes(input, DAY))).toEqual(names(selectDailyRecipes(input, DAY)));
  });

  it('dia seguinte não repete as de hoje enquanto a lista tiver opções (pool de 20)', () => {
    const input = { goal: 'Muscle' as const, dietaryPreferences: [], blendiModel: 'ProPlus' as const };
    const today = new Set(names(selectDailyRecipes(input, DAY)));
    for (const name of names(selectDailyRecipes(input, DAY + 1))) {
      expect(today.has(name)).toBe(false);
    }
  });

  it('quantidade pedida maior que a lista: todas, sem repetir; zero: nenhuma', () => {
    const input = { goal: 'Wellness' as const, dietaryPreferences: [], blendiModel: 'ProPlus' as const };
    const pool = getDailyRecipePool(input)?.recipes ?? [];
    const all = selectDailyRecipes(input, DAY, pool.length + 5);
    expect(all).toHaveLength(pool.length);
    expect(new Set(names(all)).size).toBe(pool.length);
    expect(selectDailyRecipes(input, DAY, 0)).toEqual([]);
  });

  it('dia negativo (perto da época Unix em fuso atrás de UTC) não sai da lista', () => {
    const options = selectDailyRecipes({ goal: 'Recovery', dietaryPreferences: [], blendiModel: 'ProPlus' }, -1);
    expect(options).toHaveLength(DAILY_RECIPE_OPTIONS_PER_DAY);
    expect(options.every(Boolean)).toBe(true);
  });
});

describe('CP-D2 — receitas do dia: todas as opções seguem dieta, modelo e alergia', () => {
  const dietCombinations: DietaryPreference[][] = DIETARY_PREFERENCE_VALUES.reduce<DietaryPreference[][]>(
    (combinations, diet) => [...combinations, ...combinations.map((combination) => [...combination, diet])],
    [[]],
  );

  it('dieta × modelo: nenhuma das opções viola (todo goal, 10 dias)', () => {
    for (const goal of USER_GOAL_VALUES) {
      for (const diets of dietCombinations) {
        for (const blendiModel of ['Lite', 'ProPlus'] as const) {
          const forbidden = getForbiddenHomeRecipeContents(diets, blendiModel);
          for (let day = 0; day < 10; day += 1) {
            for (const recipe of selectDailyRecipes({ goal, dietaryPreferences: diets, blendiModel }, DAY + day)) {
              expect(recipe.contains.some((content) => forbidden.has(content))).toBe(false);
            }
          }
        }
      }
    }
  });

  it('alergia comum e item livre: nenhuma das opções tem o alérgeno', () => {
    for (const goal of USER_GOAL_VALUES) {
      for (const code of ALLERGY_CODE_VALUES) {
        const options = selectDailyRecipes(
          { goal, dietaryPreferences: [], blendiModel: 'ProPlus', allergies: { common: [code], custom: [] }, ingredientNamesOf: namesOf },
          DAY,
        );
        expect(options.length).toBeGreaterThan(0);
        for (const recipe of options) {
          expect(recipe.contains.some((content) => ALLERGY_FORBIDDEN_CONTENTS[code].includes(content))).toBe(false);
        }
      }
    }

    const withBanana = selectDailyRecipes(
      { goal: 'Muscle', dietaryPreferences: [], blendiModel: 'ProPlus', allergies: { common: [], custom: ['banana'] }, ingredientNamesOf: namesOf },
      DAY,
    );
    for (const recipe of withBanana) {
      expect(namesOf(recipe).some((name) => /banana/i.test(name))).toBe(false);
    }
  });
});
