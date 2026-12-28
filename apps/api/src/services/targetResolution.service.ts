// apps/api/src/services/targetResolution.service.ts
// CP-N3.4 — FUNÇÃO ÚNICA da API para "qual meta vale numa data" (decisão de
// desenho 3). Lê o User (campos de meta + corpo + plano + consentimento), a
// versão da dieta que vale NA DATA (findDietPlanVersionFor) e os alimentos
// dela (loadDietPlanFoods), monta a entrada e chama resolveTargetsForDay do
// shared — a mesma conta que o app usa na prévia. Quem grava o DailyTarget
// (ensureDailyTarget, recordTargetChange) e quem lê um dia ≥ hoje sem linha
// (getTargetsForDate) passam por aqui; ninguém mais monta meta à mão.
//
// Regras:
// • Corpo REAL só com hasRealBodyProfile: manutenção (TDEE de
//   calculateMacroTargets com weightGoal 'maintain') e peso para o limite de
//   1%/semana e para a regra de menor. Sem corpo real = null (nada a avisar).
// • Menor: isMinor(birthDate, hoje, isRealBirthDate(user)) — o placeholder
//   de 30 anos da criação de conta nunca conta (sem data real = adulto).
// • Sexo do piso: sexForFloor (o 'male' do placeholder não vale).
// • Pro × grátis (decisão 16): tipo de dia só com getEntitlement(user).isPro;
//   grátis usa 'all_days'. Na expiração do Pro, o próximo ensure/record já
//   resolve 'all_days' (o calendário vem do plano NA HORA, nunca da linha).
// • Consentimento RECUSADO (decisão 8): modo app com as metas padrão (os
//   daily*Target já voltaram ao padrão na recusa) — dieta e manual não valem.
// • Modo dieta: só consulta DietPlan/UserFood quando o modo pedido é 'diet'
//   (modo app/manual não toca nessas coleções). A versão de cada data é
//   lida uma vez por resolvedor (cache por data e por versão).
// • dayTypeSchedule: com a meta vinda de uma dieta do Pro com mais de um tipo
//   de dia, as metas de cada tipo (resolvidas para os 7 dias a partir da
//   data, agrupadas pelo tipo) vão junto, para a leitura de um dia sem linha
//   que herda esta usar o tipo do PRÓPRIO dia da semana (A2a).
// • Piso já confirmado (revisão do CP-N3.4): floorConfirmedFor guarda o MENOR
//   valor que a pessoa confirmou abaixo do piso; todo valor ≥ ele (e abaixo
//   do piso) conta como confirmado — assim uma dieta com tipos de dia
//   diferentes não pede de novo para cada tipo. O shared compara por
//   igualdade (floorConfirmedFor === calorias); o critério de faixa fica
//   aqui, no ponto de uso da API (applyFloorConfirmation), sem mexer no
//   shared.
// • byDayType: a meta resolvida de CADA tipo de dia da semana (7 dias a
//   partir da data, um por tipo) — o PUT /users/me/targets valida todos.
//
// Nada aqui faz log (valores de meta, peso, idade e sexo nunca vão para log).

import {
  DEFAULT_DIET_TARGETS_BASIS,
  DEFAULT_TARGET_MODE,
  DAYS_PER_WEEK,
  addDays,
  computeDayTotalsByDayType,
  isMinor,
  isRealBirthDate,
  localDateWeekday,
  resolveTargetsForDay,
  sexForFloor,
  type DietDayTargetsInput,
  type DietForTargets,
  type DietTargetsBasis,
  type LocalDate,
  type NutrientTotals,
  type PartialTargets,
  type ResolvedTargets,
  type TargetMode,
  type DailyTargetSource,
} from '@blendi/shared';

import type { IDailyTargetScheduleEntry } from '../models/DailyTarget';
import type { ActivityLevel, BiologicalSex, UserGoal } from '../models/User';
import { getEntitlement } from '../utils/entitlement.utils';
import { calculateMacroTargets } from '../utils/macroCalculation.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import type { TargetUser } from './dailyTarget.service';
import {
  declaredFallbackProtein,
  findDietPlanVersionFor,
  loadDietPlanFoods,
  toPlanLike,
  type StoredDietPlan,
} from './dietPlan.service';

/** Meta anterior (decisão 6: dieta que deixou de servir mantém a anterior). */
export interface PreviousTarget extends NutrientTotals {
  hydrationMl?: number;
  source: DailyTargetSource;
}

/** Troca a configuração ANTES de gravar (prévia do PUT /users/me/targets). */
export interface ResolutionOverrides {
  mode?: TargetMode;
  basis?: DietTargetsBasis;
  manual?: PartialTargets | null;
}

/** Uma versão da dieta pronta para a conta das metas (e para a prévia da tela). */
export interface LoadedDiet {
  plan: StoredDietPlan;
  forTargets: DietForTargets;
  /** Nome de cada tipo de dia (prévia da tela Metas). */
  dayTypeNames: Map<string, string>;
}

export interface ResolvedForDay {
  resolved: ResolvedTargets;
  /**
   * A meta resolvida de cada tipo de dia dos 7 dias a partir da data (um
   * resultado por tipo). Fora da dieta do Pro com mais de um tipo = só
   * [resolved].
   */
  byDayType: ResolvedTargets[];
  /** Metas por tipo de dia (vazia fora da dieta do Pro com mais de um tipo). */
  schedule: IDailyTargetScheduleEntry[];
  /** A versão da dieta usada (só no modo dieta). */
  diet: LoadedDiet | null;
}

export interface TargetResolver {
  today: LocalDate;
  /** Plano Pro (getEntitlement) — tipo de dia por data. */
  planIsPro: boolean;
  /** false = consentimento de dados de saúde recusado (só o modo app padrão). */
  personalizationAllowed: boolean;
  minor: boolean;
  /** Modo e base gravados (padrões para conta antiga). */
  mode: TargetMode;
  basis: DietTargetsBasis;
  resolve(date: LocalDate, options?: { previous?: PreviousTarget | null; overrides?: ResolutionOverrides }): Promise<ResolvedForDay>;
  /** A versão da dieta que vale na data (null = sem dieta). */
  dietFor(date: LocalDate): Promise<LoadedDiet | null>;
}

export function isConsentDeclined(user: Pick<TargetUser, 'healthDataConsent'>): boolean {
  return user.healthDataConsent?.status === 'declined';
}

/** Manutenção e peso do corpo REAL (null sem corpo real ou com dado faltando). */
function bodyBaseline(user: TargetUser, now: Date): { maintenanceKcal: number | null; weightKg: number | null } {
  if (
    user.hasRealBodyProfile !== true ||
    typeof user.weight !== 'number' ||
    typeof user.height !== 'number' ||
    !user.birthDate ||
    !user.biologicalSex ||
    !user.activityLevel
  ) {
    return { maintenanceKcal: null, weightKg: null };
  }
  const birthDate = new Date(user.birthDate);
  if (Number.isNaN(birthDate.getTime())) return { maintenanceKcal: null, weightKg: null };
  const { tdee } = calculateMacroTargets(
    {
      weight: user.weight,
      height: user.height,
      birthDate,
      biologicalSex: user.biologicalSex as BiologicalSex,
      activityLevel: user.activityLevel as ActivityLevel,
      // goal só mexe na proteína; a manutenção (TDEE) não depende dele.
      goal: (user.goal ?? 'Wellness') as UserGoal,
      weightGoal: 'maintain',
    },
    now
  );
  return { maintenanceKcal: tdee, weightKg: user.weight };
}

/** Versão gravada → a entrada da dieta de resolveTargetsForDay (metas declaradas CRUAS, parciais). */
export async function loadDietForTargets(
  user: TargetUser,
  plan: StoredDietPlan,
  /** CP-N4.0 — alimentos já em mãos (conferência prévia do seed; sem = do banco). */
  knownFoods?: Awaited<ReturnType<typeof loadDietPlanFoods>>
): Promise<LoadedDiet> {
  const foods = knownFoods ?? (await loadDietPlanFoods(user._id, plan));
  const like = toPlanLike(plan, declaredFallbackProtein(user));
  const totals = computeDayTotalsByDayType(like, foods);
  const declaredOf = (dayTypeId: string): PartialTargets | null => {
    const type = (plan.dayTypes ?? []).find(item => item.id === dayTypeId);
    return (type?.declaredTargets ?? plan.declaredTargets ?? null) as PartialTargets | null;
  };
  const days: DietDayTargetsInput[] = totals.map(day => ({
    dayTypeId: day.dayTypeId,
    mealsTotals: day.mealsTotals,
    mealsComplete: day.mealsComplete,
    declaredTargets: declaredOf(day.dayTypeId),
  }));
  return {
    plan,
    forTargets: {
      author: plan.author,
      dayTypes: (plan.dayTypes ?? []).map(type => ({ id: type.id, weekdays: type.weekdays ?? [] })),
      days,
    },
    dayTypeNames: new Map((plan.dayTypes ?? []).map(type => [type.id, type.name])),
  };
}

/**
 * Piso confirmado por FAIXA (ver cabeçalho): valor ≥ o menor confirmado e
 * abaixo do piso não pede confirmação de novo.
 */
export function applyFloorConfirmation(resolved: ResolvedTargets, floorConfirmedFor: number | null | undefined): ResolvedTargets {
  if (typeof floorConfirmedFor !== 'number' || resolved.targets.calories < floorConfirmedFor) return resolved;
  if (!resolved.warnings.some(warning => warning.code === 'belowFloor' && warning.requiresConfirmation)) return resolved;
  return {
    ...resolved,
    warnings: resolved.warnings.map(warning =>
      warning.code === 'belowFloor' ? { ...warning, requiresConfirmation: false } : warning
    ),
  };
}

/** A meta de cada tipo de dia nos 7 dias a partir de `base` (um por tipo). */
function byDayTypeFrom(
  base: LocalDate,
  resolved: ResolvedTargets,
  diet: LoadedDiet | null,
  isPro: boolean,
  resolveOn: (date: LocalDate) => ResolvedTargets
): ResolvedTargets[] {
  if (!diet || !isPro || diet.forTargets.dayTypes.length < 2) return [resolved];
  const byType = new Map<string, ResolvedTargets>();
  for (let offset = 0; offset < DAYS_PER_WEEK; offset += 1) {
    const result = offset === 0 ? resolved : resolveOn(addDays(base, offset));
    const key = result.dayTypeId ?? '';
    if (!byType.has(key)) byType.set(key, result);
  }
  return [...byType.values()];
}

/** Partes de uma meta resolvida que valem para o schedule. */
function scheduleFrom(
  base: LocalDate,
  diet: LoadedDiet,
  isPro: boolean,
  resolveOn: (date: LocalDate) => ResolvedTargets
): IDailyTargetScheduleEntry[] {
  if (!isPro || diet.forTargets.dayTypes.length < 2) return [];
  const byType = new Map<string, IDailyTargetScheduleEntry>();
  for (let offset = 0; offset < DAYS_PER_WEEK; offset += 1) {
    const date = addDays(base, offset);
    const resolved = resolveOn(date);
    if (resolved.source !== 'diet_plan' || !resolved.dayTypeId) continue;
    const entry = byType.get(resolved.dayTypeId);
    const weekday = localDateWeekday(date);
    if (entry) {
      entry.weekdays.push(weekday);
      continue;
    }
    byType.set(resolved.dayTypeId, {
      dayTypeId: resolved.dayTypeId,
      weekdays: [weekday],
      calories: resolved.targets.calories,
      protein: resolved.targets.protein,
      carbs: resolved.targets.carbs,
      fat: resolved.targets.fat,
    });
  }
  return [...byType.values()].map(entry => ({ ...entry, weekdays: [...entry.weekdays].sort((a, b) => a - b) }));
}

/**
 * Resolvedor de UMA conta num instante: guarda a versão da dieta de cada data
 * (uma consulta por data) e os alimentos de cada versão (uma por versão).
 */
export function createTargetResolver(
  user: TargetUser,
  now: Date,
  /**
   * CP-N4.0 — a dieta de cada data vinda de fora (a conferência prévia do
   * seed resolve as metas de uma dieta que ainda não foi gravada). Sem = a
   * versão gravada que vale na data.
   */
  options: { dietFor?: (date: LocalDate) => Promise<LoadedDiet | null> } = {}
): TargetResolver {
  const today = todayLocalDateKey(user.timezone, now) as LocalDate;
  const isPro = getEntitlement(user).isPro;
  const personalizationAllowed = !isConsentDeclined(user);
  const minor = isMinor(user.birthDate ?? null, today, isRealBirthDate(user));
  const baseline = bodyBaseline(user, now);
  const mode: TargetMode = user.targetMode ?? DEFAULT_TARGET_MODE;
  const basis: DietTargetsBasis = user.dietTargetsBasis ?? DEFAULT_DIET_TARGETS_BASIS;

  const versionByDate = new Map<LocalDate, Promise<StoredDietPlan | null>>();
  const dietByVersion = new Map<string, Promise<LoadedDiet>>();

  const storedDietFor = async (date: LocalDate): Promise<LoadedDiet | null> => {
    let version = versionByDate.get(date);
    if (!version) {
      version = findDietPlanVersionFor(user._id, date);
      versionByDate.set(date, version);
    }
    const plan = await version;
    if (!plan) return null;
    const key = String(plan._id);
    let loaded = dietByVersion.get(key);
    if (!loaded) {
      loaded = loadDietForTargets(user, plan);
      dietByVersion.set(key, loaded);
    }
    return loaded;
  };
  const dietFor = options.dietFor ?? storedDietFor;

  const resolve: TargetResolver['resolve'] = async (date, options = {}) => {
    const overrides = options.overrides ?? {};
    // Recusa: só o modo app (decisão 8).
    const effectiveMode: TargetMode = personalizationAllowed ? (overrides.mode ?? mode) : 'app';
    const effectiveBasis = overrides.basis ?? basis;
    const manual = overrides.manual !== undefined ? overrides.manual : (user.manualTargets ?? null);
    const diet = effectiveMode === 'diet' ? await dietFor(date) : null;

    const resolveOn = (day: LocalDate): ResolvedTargets =>
      applyFloorConfirmation(resolveTargetsForDay({
        mode: effectiveMode,
        basis: effectiveBasis,
        profile: {
          dailyCalorieTarget: user.dailyCalorieTarget,
          dailyProteinTarget: user.dailyProteinTarget,
          dailyCarbTarget: user.dailyCarbTarget,
          dailyFatTarget: user.dailyFatTarget,
          dailyHydrationTarget: user.dailyHydrationTarget,
        },
        manual: personalizationAllowed ? manual : null,
        diet: diet?.forTargets ?? null,
        date: day,
        isPro,
        sex: sexForFloor(user),
        minor,
        maintenanceKcal: baseline.maintenanceKcal,
        weightKg: baseline.weightKg,
        floorConfirmedFor: user.floorConfirmedFor ?? null,
        previous: options.previous ?? null,
      }), user.floorConfirmedFor);

    const resolved = resolveOn(date);
    const schedule = diet && resolved.source === 'diet_plan' ? scheduleFrom(date, diet, isPro, resolveOn) : [];
    const byDayType = byDayTypeFrom(date, resolved, diet, isPro, resolveOn);
    return { resolved, schedule, byDayType, diet };
  };

  return { today, planIsPro: isPro, personalizationAllowed, minor, mode, basis, resolve, dietFor };
}

/** Atalho: a meta de UMA data (decisão de desenho 3). */
export async function resolveTargetsForUserOnDate(
  user: TargetUser,
  localDate: LocalDate,
  now: Date,
  options: { previous?: PreviousTarget | null; overrides?: ResolutionOverrides } = {}
): Promise<ResolvedForDay> {
  return createTargetResolver(user, now).resolve(localDate, options);
}

/** Códigos dos avisos (o que vai gravado no DailyTarget e na resposta do dia). */
export function warningCodes(resolved: Pick<ResolvedTargets, 'warnings'>): string[] {
  return [...new Set(resolved.warnings.map(warning => warning.code))];
}

