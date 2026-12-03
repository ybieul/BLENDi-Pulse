// apps/mobile/src/components/home/dailyRecipeView.ts
// CP-D2 — Receita do dia como a pessoa vê: textos traduzidos e quantidades na
// unidade da conta. Uma montagem só para o detalhe (folha) e para o Blend,
// para o que a pessoa leu antes de bater ser exatamente o que o timer mostra.
//
// Unidades: as quantidades das 100 receitas são textos fixos em métrico. Na
// conta imperial, "Nml" vira fl oz pelo mesmo formatador do copo de água
// (useUnits().displayVolume, fator do shared). Gramas, xícaras, colheres,
// scoops e unidades ficam como estão: o app não tem unidade imperial para
// comida, e proteína em gramas é o padrão também nos EUA. Conta métrica: o
// texto não muda em nada.
import type { PulseAiRecipe } from '@blendi/shared';

import type { TranslationKey } from '../../locales/i18n';
import { DAILY_RECIPE_BLEND_INSTRUCTION_KEY, type DailyRecipe } from './dailyRecipes.data';

const SECONDS_PER_MINUTE = 60;
const MILLILITER_AMOUNT = /^\s*(\d+(?:[.,]\d+)?)\s*ml\s*$/i;

export type RecipeUnitSystem = 'metric' | 'imperial';

/** Quantidade na unidade da conta (só "Nml" muda, e só no imperial). */
export function localizeRecipeAmount(
  amount: string,
  unitSystem: RecipeUnitSystem,
  displayVolume: (valueInMl: number) => string,
): string {
  if (unitSystem !== 'imperial') {
    return amount;
  }

  const match = MILLILITER_AMOUNT.exec(amount);
  if (!match) {
    return amount;
  }

  const valueInMl = Number(match[1].replace(',', '.'));
  return Number.isFinite(valueInMl) ? displayVolume(valueInMl) : amount;
}

export interface DailyRecipeViewOptions {
  translate: (key: TranslationKey) => string;
  formatAmount: (amount: string) => string;
}

/** A receita no formato do Pulse AI/Blend (mesmo objeto que vai para o timer). */
export function buildDailyPulseAiRecipe(
  recipe: DailyRecipe,
  { translate, formatAmount }: DailyRecipeViewOptions,
): PulseAiRecipe {
  return {
    title: translate(recipe.nameKey),
    ingredients: recipe.ingredients.map((ingredient) => ({
      name: translate(ingredient.nameKey),
      amount: formatAmount(translate(ingredient.amountKey)),
    })),
    macros: {
      protein: recipe.protein,
      carbs: recipe.carbs,
      fat: recipe.fat,
      calories: recipe.calories,
    },
    prepTimeSeconds: recipe.durationMinutes * SECONDS_PER_MINUTE,
    blendInstruction: translate(DAILY_RECIPE_BLEND_INSTRUCTION_KEY),
    tip: translate('home.dailyRecipeTip'),
    hasSubstitutes: false,
    steps: recipe.steps.map((step) => ({
      text: translate(step.textKey),
      pulseCount: step.pulseCount,
    })),
  };
}
