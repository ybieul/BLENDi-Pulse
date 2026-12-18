// packages/shared/src/targets/targetRules.ts
// CP-N3.4 — Funções PURAS das metas: piso, menor de idade, limite de perda
// semanal, metas parciais completadas e a meta que vale num dia
// (resolveTargetsForDay). API (que grava o DailyTarget) e app (tela Metas,
// prévia antes de salvar) usam as mesmas. Nada aqui lança por dado ruim.
//
// Quem chama monta a entrada (a API lê o User, a versão da dieta do dia e os
// alimentos; o app lê GET /users/me/targets). Os números vêm de
// targetConstants.ts.

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  KCAL_PER_GRAM_CARBS,
  KCAL_PER_GRAM_FAT,
  KCAL_PER_GRAM_PROTEIN,
  type DietAuthor,
} from '../diet/dietConstants';
import type { DailyTargetSource } from '../calorieCounter';
import { localDateWeekday, type LocalDate } from '../dates/localDate';
import { hasMacroCalorieMismatch, roundNutrient, type NutrientTotals } from '../schemas/nutrition';
import {
  DAILY_CALORIE_TARGET_MAX,
  DAILY_CALORIE_TARGET_MIN,
  DAILY_CARB_TARGET_MAX,
  DAILY_FAT_TARGET_MAX,
  DAILY_PROTEIN_TARGET_VALIDATION_MAX,
  DAILY_PROTEIN_TARGET_VALIDATION_MIN,
} from '../schemas/user';
import { deriveCarbTarget, deriveFatTarget, resolveDailyTargets } from '../utils/dailyTargets.utils';
import {
  ADULT_AGE_YEARS,
  CALORIE_FLOOR_FEMALE_KCAL,
  CALORIE_FLOOR_MALE_KCAL,
  CALORIE_FLOOR_UNSPECIFIED_KCAL,
  DAYS_PER_WEEK,
  KCAL_PER_KG_BODY_WEIGHT_CHANGE,
  MAX_WEEKLY_WEIGHT_LOSS_PERCENT,
  MINOR_DEFICIT_TOLERANCE_PERCENT,
  PERCENT_BASE,
  type DietTargetsBasis,
  type TargetMode,
  type TargetWarningCode,
} from './targetConstants';

// ─── Piso (decisão 2) ────────────────────────────────────────────────────────

/**
 * Piso de calorias pelo sexo. `null`/`undefined`/qualquer outro valor = não
 * informado. Quem chama passa null quando o corpo não é real
 * (hasRealBodyProfile false: o 'male' da criação de conta é placeholder) —
 * use sexForFloor.
 */
export function calorieFloorFor(sex: string | null | undefined): number {
  if (sex === 'female') return CALORIE_FLOOR_FEMALE_KCAL;
  if (sex === 'male') return CALORIE_FLOOR_MALE_KCAL;
  return CALORIE_FLOOR_UNSPECIFIED_KCAL;
}

/** O sexo que vale para o piso: só o informado de verdade. */
export function sexForFloor(user: { biologicalSex?: string | null; hasRealBodyProfile?: boolean | null }): string | null {
  return user.hasRealBodyProfile === true ? (user.biologicalSex ?? null) : null;
}

/** kcal abaixo do piso. Valor não finito nunca é "abaixo" (nada a avisar). */
export function isBelowFloor(kcal: number, sex: string | null | undefined): boolean {
  return Number.isFinite(kcal) && kcal < calorieFloorFor(sex);
}

/** Piso explícito (gravado no DailyTarget) ou o do sexo. */
export function isBelowFloorKcal(kcal: number, floorKcal: number): boolean {
  return Number.isFinite(kcal) && Number.isFinite(floorKcal) && kcal < floorKcal;
}

// ─── Idade (decisão 1) ───────────────────────────────────────────────────────

/** Idade em anos completos num dia local (aniversário NO dia já conta). */
export function ageOnLocalDate(birthDate: Date | string, today: LocalDate): number | null {
  const birth = birthDate instanceof Date ? birthDate : new Date(birthDate);
  if (Number.isNaN(birth.getTime())) return null;
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  let age = year - birth.getUTCFullYear();
  const birthMonth = birth.getUTCMonth() + 1;
  if (month < birthMonth || (month === birthMonth && day < birth.getUTCDate())) age -= 1;
  return age;
}

/**
 * Menor de 18 pela data REAL. `birthDateIsReal` false (placeholder de 30 anos
 * da criação de conta) = adulto até a pessoa informar (decisão 1). O
 * placeholder é reconhecido pelo marcador do servidor (isRealBirthDate), nunca
 * pelo valor.
 */
export function isMinor(birthDate: Date | string | null | undefined, today: LocalDate, birthDateIsReal: boolean): boolean {
  if (!birthDateIsReal || birthDate === null || birthDate === undefined) return false;
  const age = ageOnLocalDate(birthDate, today);
  return age !== null && age < ADULT_AGE_YEARS;
}

/** Data de nascimento real: corpo completo (onboarding) ou data gravada pela própria pessoa. */
export function isRealBirthDate(user: { hasRealBodyProfile?: boolean | null; birthDateSetAt?: Date | string | null }): boolean {
  return user.hasRealBodyProfile === true || Boolean(user.birthDateSetAt);
}

// ─── Perda semanal (decisão 4) ───────────────────────────────────────────────

/** Déficit diário máximo (kcal) para perder no máximo MAX_WEEKLY_WEIGHT_LOSS_PERCENT do peso por semana. */
export function maxDailyDeficitKcal(weightKg: number): number {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return 0;
  return Math.round(
    (weightKg * (MAX_WEEKLY_WEIGHT_LOSS_PERCENT / PERCENT_BASE) * KCAL_PER_KG_BODY_WEIGHT_CHANGE) / DAYS_PER_WEEK
  );
}

/** A meta perde mais de 1%/semana em relação à manutenção. */
export function exceedsWeeklyLossLimit(kcal: number, maintenanceKcal: number, weightKg: number): boolean {
  if (![kcal, maintenanceKcal, weightKg].every(Number.isFinite) || weightKg <= 0) return false;
  return maintenanceKcal - kcal > maxDailyDeficitKcal(weightKg);
}

/** Meta de déficit para a regra de menor: abaixo da manutenção com a folga. */
export function isDeficitTarget(kcal: number, maintenanceKcal: number | null | undefined): boolean {
  if (maintenanceKcal === null || maintenanceKcal === undefined || !Number.isFinite(maintenanceKcal)) return false;
  return kcal < maintenanceKcal * (1 - MINOR_DEFICIT_TOLERANCE_PERCENT / PERCENT_BASE);
}

// ─── Metas parciais ──────────────────────────────────────────────────────────

export interface PartialTargets {
  calories?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
}

export interface CompletedTargets extends NutrientTotals {
  /** true onde o valor NÃO foi informado e foi derivado aqui. */
  derived: { calories: boolean; protein: boolean; carbs: boolean; fat: boolean };
}

const isNum = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);

/** kcal pelos macros (4/4/9). */
export function caloriesFromMacroTargets(protein: number, carbs: number, fat: number): number {
  return protein * KCAL_PER_GRAM_PROTEIN + carbs * KCAL_PER_GRAM_CARBS + fat * KCAL_PER_GRAM_FAT;
}

/**
 * Completa metas parciais (dieta declarada parcial e modo manual):
 * • kcal ausente com P, C e G → P×4 + C×4 + G×9 (decisão da tela manual);
 * • gordura ausente → 30% das kcal (deriveFatTarget); carbo ausente → o resto
 *   (deriveCarbTarget, nunca negativo) — a mesma função única do CP-N1.3;
 * • proteína ausente → `fallbackProtein` (a meta do BLENDi), limitada ao que
 *   sobra das kcal depois da gordura, para o carbo nunca ficar negativo.
 * Sem kcal e sem os 3 macros → null (não dá para completar).
 */
export function completePartialTargets(partial: PartialTargets, fallbackProtein: number): CompletedTargets | null {
  const hasMacros = isNum(partial.protein) && isNum(partial.carbs) && isNum(partial.fat);
  let calories: number;
  if (isNum(partial.calories)) calories = partial.calories;
  else if (hasMacros) calories = caloriesFromMacroTargets(partial.protein as number, partial.carbs as number, partial.fat as number);
  else return null;

  const fat = isNum(partial.fat) ? partial.fat : deriveFatTarget(calories);
  const proteinBudget = Math.max(Math.floor((calories - fat * KCAL_PER_GRAM_FAT) / KCAL_PER_GRAM_PROTEIN), 0);
  const protein = isNum(partial.protein)
    ? partial.protein
    : Math.min(Math.max(fallbackProtein, 0), proteinBudget);
  const carbs = isNum(partial.carbs) ? partial.carbs : deriveCarbTarget(calories, protein, fat);

  return {
    calories: roundNutrient(calories),
    protein: roundNutrient(protein),
    carbs: roundNutrient(carbs),
    fat: roundNutrient(fat),
    derived: {
      calories: !isNum(partial.calories),
      protein: !isNum(partial.protein),
      carbs: !isNum(partial.carbs),
      fat: !isNum(partial.fat),
    },
  };
}

/** Teto da meta (decisão 7): os mesmos limites da meta manual. Fora dele, a dieta não vira meta. */
export function isWithinTargetCaps(targets: NutrientTotals): boolean {
  return (
    targets.calories >= DAILY_CALORIE_TARGET_MIN &&
    targets.calories <= DAILY_CALORIE_TARGET_MAX &&
    targets.protein <= DAILY_PROTEIN_TARGET_VALIDATION_MAX &&
    targets.carbs <= DAILY_CARB_TARGET_MAX &&
    targets.fat <= DAILY_FAT_TARGET_MAX
  );
}

/** Proteína mínima de validação (a mesma do perfil). */
export const TARGET_PROTEIN_MIN = DAILY_PROTEIN_TARGET_VALIDATION_MIN;

// ─── Meta do dia (resolveTargetsForDay) ──────────────────────────────────────

export type TargetWarning =
  | { code: 'belowFloor'; floorKcal: number; requiresConfirmation: boolean }
  | { code: 'weeklyLossAboveLimit'; maxWeeklyLossPercent: number; applied: boolean }
  | { code: Exclude<TargetWarningCode, 'belowFloor' | 'weeklyLossAboveLimit'> };

/** Totais de um tipo de dia da dieta (computeDayTotalsByDayType + metas declaradas completadas). */
export interface DietDayTargetsInput {
  dayTypeId: string;
  /** Soma das refeições com conteúdo (opção de referência); null se nenhuma. */
  mealsTotals: NutrientTotals | null;
  /** Todas as refeições do tipo de dia têm conteúdo e nenhuma conta falhou (decisão 6). */
  mealsComplete: boolean;
  /** Metas declaradas (parciais permitidas) do tipo de dia, senão da dieta. */
  declaredTargets: PartialTargets | null;
}

export interface DietForTargets {
  author: DietAuthor;
  /** Tipos de dia com dias da semana (para resolver o tipo de uma data). */
  dayTypes: ReadonlyArray<{ id: string; weekdays?: ReadonlyArray<number> | null }>;
  days: ReadonlyArray<DietDayTargetsInput>;
}

export interface ProfileTargetsInput {
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyCarbTarget?: number | null;
  dailyFatTarget?: number | null;
  dailyHydrationTarget?: number | null;
}

export interface ResolveTargetsInput {
  mode: TargetMode;
  basis: DietTargetsBasis;
  /** Metas do BLENDi (User.daily*Target): o modo app e as lacunas (água, proteína ausente). */
  profile: ProfileTargetsInput;
  /** Metas do modo manual (kcal opcional se P, C e G vierem). */
  manual?: PartialTargets | null;
  /** A versão da dieta que vale na data (null = sem dieta). */
  diet?: DietForTargets | null;
  date: LocalDate;
  /** Metas por tipo de dia são do Pro; grátis usa 'all_days'. */
  isPro: boolean;
  /** Sexo para o piso (sexForFloor: null = não informado). */
  sex: string | null;
  /** Menor de idade pela data real (isMinor). */
  minor: boolean;
  /** Manutenção (TDEE) do corpo REAL; null sem corpo real. */
  maintenanceKcal: number | null;
  /** Peso REAL em kg; null sem corpo real. */
  weightKg: number | null;
  /** Valor de kcal que a pessoa já confirmou abaixo do piso (User.floorConfirmedFor). */
  floorConfirmedFor?: number | null;
  /**
   * A meta que valia antes (decisão 6: dieta incompleta sem metas declaradas
   * ou acima do teto mantém a anterior). null = a do BLENDi.
   */
  previous?: (NutrientTotals & { hydrationMl?: number; source: DailyTargetSource }) | null;
}

export interface ResolvedTargets {
  targets: NutrientTotals & { hydrationMl: number };
  source: DailyTargetSource;
  /** Modo que de fato valeu (dieta indisponível cai na anterior/app). */
  effectiveMode: TargetMode;
  /** Tipo de dia usado (modo dieta); null nos outros. */
  dayTypeId: string | null;
  /** O que foi derivado (metas parciais). */
  derived: { calories: boolean; protein: boolean; carbs: boolean; fat: boolean };
  floorKcal: number;
  warnings: TargetWarning[];
  /** A combinação não pode ser SALVA (menor com déficit fora da nutricionista). */
  blocked: boolean;
}

const NOTHING_DERIVED = { calories: false, protein: false, carbs: false, fat: false };

/** Tipo de dia de uma data: Pro pelo calendário da dieta; grátis sempre 'all_days'. */
export function targetDayTypeFor(diet: Pick<DietForTargets, 'dayTypes'>, date: LocalDate, isPro: boolean): string {
  if (!isPro) return DIET_DEFAULT_DAY_TYPE_ID;
  const weekday = localDateWeekday(date);
  const types = diet.dayTypes ?? [];
  const listed = types.find(type => (type.weekdays ?? []).includes(weekday));
  if (listed) return listed.id;
  return types.find(type => type.id === DIET_DEFAULT_DAY_TYPE_ID)?.id ?? types[0]?.id ?? DIET_DEFAULT_DAY_TYPE_ID;
}

function profileTargets(profile: ProfileTargetsInput): NutrientTotals & { hydrationMl: number } {
  const resolved = resolveDailyTargets(profile);
  return {
    calories: roundNutrient(resolved.calories),
    protein: roundNutrient(resolved.protein),
    carbs: roundNutrient(resolved.carbs),
    fat: roundNutrient(resolved.fat),
    hydrationMl: roundNutrient(resolved.hydrationMl),
  };
}

interface DietChoice {
  targets: CompletedTargets | null;
  warnings: TargetWarning[];
  dayTypeId: string;
}

/** Decisões 6 e 7: qual total da dieta vale no tipo de dia (ou null = não dá). */
function chooseDietTargets(diet: DietForTargets, input: ResolveTargetsInput): DietChoice {
  const dayTypeId = targetDayTypeFor(diet, input.date, input.isPro);
  const day =
    diet.days.find(item => item.dayTypeId === dayTypeId) ??
    diet.days.find(item => item.dayTypeId === DIET_DEFAULT_DAY_TYPE_ID) ??
    null;
  const warnings: TargetWarning[] = [];
  if (!day) return { targets: null, warnings: [{ code: 'dietIncomplete' }], dayTypeId };

  const fallbackProtein = input.profile.dailyProteinTarget;
  const declared = day.declaredTargets ? completePartialTargets(day.declaredTargets, fallbackProtein) : null;
  const calculated =
    day.mealsComplete && day.mealsTotals ? { ...day.mealsTotals, derived: { ...NOTHING_DERIVED } } : null;

  let chosen: CompletedTargets | null;
  if (input.basis === 'calculated') {
    chosen = calculated ?? declared;
    if (!calculated) warnings.push({ code: 'dietIncomplete' });
  } else {
    chosen = declared ?? calculated;
    if (!declared && !calculated) warnings.push({ code: 'dietIncomplete' });
  }
  if (chosen === null && !warnings.some(warning => warning.code === 'dietIncomplete')) {
    warnings.push({ code: 'dietIncomplete' });
  }
  if (chosen) {
    const rounded = {
      calories: roundNutrient(chosen.calories),
      protein: roundNutrient(chosen.protein),
      carbs: roundNutrient(chosen.carbs),
      fat: roundNutrient(chosen.fat),
    };
    if (!isWithinTargetCaps(rounded)) {
      warnings.push({ code: 'dietAboveCap' });
      chosen = null;
    } else {
      chosen = { ...rounded, derived: chosen.derived };
    }
  }
  return { targets: chosen, warnings, dayTypeId };
}

/**
 * A meta que vale num dia (hoje ou futuro; o passado é o DailyTarget gravado):
 * • app: as metas do BLENDi (o limite de 1%/semana é aplicado no cálculo da API);
 * • diet: base declarada (completada) ou calculada (só com todas as refeições
 *   do tipo de dia preenchidas); teto; tipo de dia só no Pro; sem nada que
 *   sirva, mantém a meta anterior com o aviso;
 * • manual: as metas da pessoa completadas.
 * Depois: piso (aviso + confirmação fora da nutricionista), perda > 1%/semana
 * (aviso fora do app) e menor de idade (bloqueio fora da nutricionista).
 * A água vem sempre do perfil.
 */
export function resolveTargetsForDay(input: ResolveTargetsInput): ResolvedTargets {
  const profile = profileTargets(input.profile);
  const floorKcal = calorieFloorFor(input.sex);
  const warnings: TargetWarning[] = [];
  let targets: NutrientTotals = profile;
  let source: DailyTargetSource = 'user_profile';
  let effectiveMode: TargetMode = 'app';
  let dayTypeId: string | null = null;
  let derived = { ...NOTHING_DERIVED };
  let fromNutritionist = false;

  if (input.mode === 'diet') {
    if (!input.diet) {
      warnings.push({ code: 'dietMissing' });
    } else {
      const choice = chooseDietTargets(input.diet, input);
      warnings.push(...choice.warnings);
      dayTypeId = choice.dayTypeId;
      if (choice.targets) {
        // Só os 4 valores: `derived` vai no campo próprio (não pode vazar
        // para targets, que a API grava no DailyTarget).
        const { calories, protein, carbs, fat } = choice.targets;
        targets = { calories, protein, carbs, fat };
        derived = choice.targets.derived;
        source = 'diet_plan';
        effectiveMode = 'diet';
        fromNutritionist = input.diet.author === 'nutritionist';
      } else if (input.previous) {
        // Decisão 6: mantém a meta anterior (com o aviso).
        targets = { calories: input.previous.calories, protein: input.previous.protein, carbs: input.previous.carbs, fat: input.previous.fat };
        source = input.previous.source;
        effectiveMode = source === 'diet_plan' ? 'diet' : source === 'manual' ? 'manual' : 'app';
        fromNutritionist = source === 'diet_plan' && input.diet.author === 'nutritionist';
      }
    }
  } else if (input.mode === 'manual') {
    const completed = input.manual ? completePartialTargets(input.manual, input.profile.dailyProteinTarget) : null;
    if (completed) {
      targets = { calories: completed.calories, protein: completed.protein, carbs: completed.carbs, fat: completed.fat };
      derived = completed.derived;
      source = 'manual';
      effectiveMode = 'manual';
      if (hasMacroCalorieMismatch(targets)) warnings.push({ code: 'manualMacrosMismatch' });
    }
  }

  // Menor de idade (decisão 1).
  let blocked = false;
  if (input.minor && isDeficitTarget(targets.calories, input.maintenanceKcal)) {
    if (fromNutritionist) {
      warnings.push({ code: 'minorDeficit' });
    } else {
      blocked = true;
      warnings.push({ code: 'minorDeficitBlocked' });
      // Um dia nunca fica com déficit de menor: vale a manutenção (a API
      // recusa SALVAR essa combinação; isto cobre a data real informada
      // depois de uma meta já gravada).
      const maintenance = completePartialTargets(
        { calories: Math.round(input.maintenanceKcal as number) },
        input.profile.dailyProteinTarget
      );
      if (maintenance) {
        targets = { calories: maintenance.calories, protein: maintenance.protein, carbs: maintenance.carbs, fat: maintenance.fat };
        derived = maintenance.derived;
      }
    }
  }

  // Piso (decisão 2): aviso sempre; confirmação só fora da nutricionista.
  if (isBelowFloorKcal(targets.calories, floorKcal)) {
    const confirmed = isNum(input.floorConfirmedFor) && input.floorConfirmedFor === targets.calories;
    warnings.push({ code: 'belowFloor', floorKcal, requiresConfirmation: !fromNutritionist && !confirmed });
  }

  // Perda > 1%/semana: o modo app já vem limitado pela API; nos outros, só aviso.
  if (
    effectiveMode !== 'app' &&
    input.maintenanceKcal !== null &&
    input.weightKg !== null &&
    exceedsWeeklyLossLimit(targets.calories, input.maintenanceKcal, input.weightKg)
  ) {
    warnings.push({ code: 'weeklyLossAboveLimit', maxWeeklyLossPercent: MAX_WEEKLY_WEIGHT_LOSS_PERCENT, applied: false });
  }

  return {
    targets: { ...targets, hydrationMl: profile.hydrationMl },
    source,
    effectiveMode,
    dayTypeId,
    derived,
    floorKcal,
    warnings,
    blocked,
  };
}

/** Atalho: o aviso do piso que pede confirmação (409 na API). */
export function floorConfirmationNeeded(resolved: Pick<ResolvedTargets, 'warnings'>): boolean {
  return resolved.warnings.some(warning => warning.code === 'belowFloor' && warning.requiresConfirmation);
}
