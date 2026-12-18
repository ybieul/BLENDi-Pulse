// apps/mobile/src/features/targets/model/targetsView.ts
// CP-N3.4 — Contas PURAS de exibição da tela Metas (sem React, sem rede):
//   • quais modos a pessoa pode escolher (consentimento recusado → só o app);
//   • leitura tipada dos avisos da meta resolvida (piso, 1%/semana, dieta
//     incompleta, teto);
//   • a meta da dieta que vale com a base escolhida (declarada × calculada)
//     e as linhas por tipo de dia (Pro) ou só a de hoje (grátis);
//   • o piso para uma meta digitada (modo app e manual — decisão 2).

import {
  TARGET_MODES,
  isBelowFloorKcal,
  type DietTargetsBasis,
  type DietTargetsPreview,
  type ResolvedTargetsResponse,
  type TargetMode,
  type TargetsStateResponse,
  type TargetWarningResponse,
} from '@blendi/shared';

/** Modos que a tela oferece. Sem consentimento de dados de saúde: só o app (decisão 8). */
export function availableTargetModes(state: Pick<TargetsStateResponse, 'personalizationAllowed'> | null): readonly TargetMode[] {
  if (state && !state.personalizationAllowed) return ['app'];
  return TARGET_MODES;
}

function hasCode(warnings: ReadonlyArray<TargetWarningResponse>, code: string): boolean {
  return warnings.some(warning => warning.code === code);
}

/** O piso (kcal) do aviso belowFloor, se houver. */
export function belowFloorKcal(warnings: ReadonlyArray<TargetWarningResponse>): number | null {
  for (const warning of warnings) {
    if (warning.code === 'belowFloor' && 'floorKcal' in warning && typeof warning.floorKcal === 'number') {
      return warning.floorKcal;
    }
  }
  return null;
}

/** Aviso de perda de peso > 1%/semana: `applied` = o BLENDi já limitou (modo app). */
export function weeklyLossWarning(
  warnings: ReadonlyArray<TargetWarningResponse>,
): { maxWeeklyLossPercent: number; applied: boolean } | null {
  for (const warning of warnings) {
    if (
      warning.code === 'weeklyLossAboveLimit' &&
      'applied' in warning &&
      typeof warning.applied === 'boolean' &&
      'maxWeeklyLossPercent' in warning &&
      typeof warning.maxWeeklyLossPercent === 'number'
    ) {
      return { maxWeeklyLossPercent: warning.maxWeeklyLossPercent, applied: warning.applied };
    }
  }
  return null;
}

export function hasMinorDeficitWarning(warnings: ReadonlyArray<TargetWarningResponse>): boolean {
  return hasCode(warnings, 'minorDeficit');
}

export function hasManualMismatchWarning(warnings: ReadonlyArray<TargetWarningResponse>): boolean {
  return hasCode(warnings, 'manualMacrosMismatch');
}

export type DietPreviews = NonNullable<TargetsStateResponse['previews']['diet']>;

/** A prévia que vale com a base escolhida (null = essa base não tem meta hoje). */
export function dietPreviewFor(diet: DietPreviews, basis: DietTargetsBasis): ResolvedTargetsResponse | null {
  return basis === 'declared' ? diet.declared : diet.calculated;
}

/** A linha do tipo de dia de hoje (Pro: o tipo do dia da semana; grátis: 'all_days'). */
export function todayDietDayType(diet: DietPreviews): DietTargetsPreview | null {
  return diet.dayTypes.find(dayType => dayType.dayTypeId === diet.todayDayTypeId) ?? diet.dayTypes[0] ?? null;
}

/**
 * Linhas por tipo de dia que a tela mostra: Pro → todas; grátis → só a de
 * hoje ('all_days'), com cadeado nos outros tipos (decisão 16).
 */
export function visibleDietDayTypes(diet: DietPreviews, isPro: boolean): DietTargetsPreview[] {
  if (isPro) return diet.dayTypes;
  const today = todayDietDayType(diet);
  return today ? [today] : [];
}

/** O grátis tem tipos de dia que ele não vê (cadeado). */
export function hasLockedDietDayTypes(diet: DietPreviews, isPro: boolean): boolean {
  return !isPro && diet.dayTypes.length > 1;
}

/** Avisos da dieta com a base escolhida: incompleta (soma sem todas as refeições) e acima do teto. */
export function dietBasisWarnings(
  diet: DietPreviews,
  basis: DietTargetsBasis,
): { incomplete: boolean; aboveCap: boolean; missing: boolean } {
  const preview = dietPreviewFor(diet, basis);
  const warnings = preview?.warnings ?? [];
  const today = todayDietDayType(diet);
  const incomplete =
    hasCode(warnings, 'dietIncomplete') || (basis === 'calculated' && (today ? !today.mealsComplete : preview === null));
  const aboveCap = hasCode(warnings, 'dietAboveCap') || Boolean(today?.aboveCap);
  return { incomplete, aboveCap, missing: preview === null };
}

/** Meta digitada abaixo do piso (decisão 2: só avisa; ao salvar, confirma). */
export function isTypedBelowFloor(calories: number | null | undefined, floorKcal: number | null | undefined): boolean {
  return typeof calories === 'number' && typeof floorKcal === 'number' && isBelowFloorKcal(calories, floorKcal);
}
