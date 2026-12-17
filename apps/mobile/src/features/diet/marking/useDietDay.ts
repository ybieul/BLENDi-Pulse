// apps/mobile/src/features/diet/marking/useDietDay.ts
// CP-N3.3 — A dieta de um dia para a tela (card "Hoje", Diário e o "+"):
// GET /diet-plan/day (['dietPlan', 'day', dia]; o de hoje fica no aparelho —
// M8) + a fila offline + o toque no ar → DietDayView (dietDayView.ts).
//
// Estados:
//   • 'ready'       — há dieta nesse dia (do servidor ou montada no aparelho);
//   • 'noDiet'      — o servidor disse que não há dieta valendo nesse dia
//                     (ou não há dieta nenhuma);
//   • 'loading'     — ainda sem nada para mostrar;
//   • 'unavailable' — sem internet e sem a dieta guardada (cache vencido,
//                     DIET_PERSIST_MAX_AGE): NÃO é "sem dieta" (M7).
// Sem a resposta do dia (sem internet, ou ainda carregando), o dia é montado
// pela dieta ATIVA guardada, se ela cobre o dia (buildLocalDietDay).

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DietDayResponse, DietPlanResponse, LocalDate } from '@blendi/shared';

import { CACHE_CONFIG } from '../../../config/cache.config';
import { useIsPro } from '../../../hooks/useIsPro';
import { useNutritionDay } from '../../../hooks/useNutritionDay';
import { usePendingLogs } from '../../diary/usePendingBlends';
import { getDietDay } from '../api/dietMealLog.service';
import type { DietServiceError } from '../api/dietServiceError';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { useDietPlan } from '../hooks/useDietPlan';
import { buildDietDayView, buildLocalDietDay, type DietDayMealView, type DietDayView } from './dietDayView';
import { useSendingDietMarks } from './dietMarkStore';

export type DietDayStatus = 'loading' | 'noDiet' | 'ready' | 'unavailable';

export interface DietDayState {
  status: DietDayStatus;
  view: DietDayView | null;
  /** A dieta ativa (guardada): formato (só metas) e a fonte dos valores offline. */
  plan: DietPlanResponse | null | undefined;
  refetch: () => void;
}

/** GET /diet-plan/day (60 s, como o dia do Diário: quem marca invalida). */
export function useDietDayQuery(date: LocalDate, options: { enabled?: boolean } = {}) {
  return useQuery<DietDayResponse | null, DietServiceError>({
    queryKey: dietQueryKeys.dietDay(date),
    queryFn: () => getDietDay(date),
    staleTime: CACHE_CONFIG.NUTRITION_DAY_TTL,
    retry: 1,
    enabled: options.enabled ?? true,
  });
}

/**
 * `fetchWithoutActivePlan`: busca o dia mesmo sem dieta ativa agora (Diário
 * de um dia passado: a dieta daquele dia pode ter sido desativada depois).
 */
export function useDietDayView(date: LocalDate, options: { fetchWithoutActivePlan?: boolean } = {}): DietDayState {
  const planQuery = useDietPlan();
  const plan = planQuery.data;
  const isPro = useIsPro();
  const dayQuery = useDietDayQuery(date, { enabled: plan !== null || options.fetchWithoutActivePlan === true });
  const logs = useNutritionDay(date).data?.logs;
  const pending = usePendingLogs();
  const sending = useSendingDietMarks();
  const day = dayQuery.data;
  const { refetch: refetchDay } = dayQuery;
  const { refetch: refetchPlan } = planQuery;

  return useMemo<DietDayState>(() => {
    const refetch = () => {
      void refetchPlan();
      void refetchDay();
    };
    if (day) {
      return { status: 'ready', view: buildDietDayView({ day, source: 'server', pending, sending }), plan, refetch };
    }
    if (day === null) return { status: 'noDiet', view: null, plan, refetch };
    const local = buildLocalDietDay(plan, date, isPro, logs ?? []);
    if (local) {
      return { status: 'ready', view: buildDietDayView({ day: local, source: 'local', pending, sending }), plan, refetch };
    }
    if (plan === null && !options.fetchWithoutActivePlan) return { status: 'noDiet', view: null, plan, refetch };
    const failed = (plan === undefined && planQuery.isError) || dayQuery.isError;
    return { status: failed ? 'unavailable' : 'loading', view: null, plan, refetch };
  }, [
    date,
    day,
    dayQuery.isError,
    isPro,
    logs,
    options.fetchWithoutActivePlan,
    pending,
    plan,
    planQuery.isError,
    refetchDay,
    refetchPlan,
    sending,
  ]);
}

/** CP-N3.3 (Tarefa 6) — a próxima refeição PENDENTE do dia (por horário); null sem nenhuma. */
export function nextPendingDietMeal(view: DietDayView | null): DietDayMealView | null {
  return view?.meals.find(meal => meal.mark === null && meal.meal.inDayType) ?? null;
}
