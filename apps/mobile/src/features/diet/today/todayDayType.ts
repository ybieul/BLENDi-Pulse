// CP-R1 (ajuste 3) — Nome do tipo de dia de hoje para o hero da Home
// ("Seu dia · Treino"). Função pura; o hook fica em useTodayDayTypeName.ts.
// Sem tipo de dia (só o padrão 'all_days', sem dieta ou carregando) → null.
import { DIET_DEFAULT_DAY_TYPE_ID } from '@blendi/shared';

import type { DietDayState } from '../marking/useDietDay';

export function dayTypeNameOf(state: Pick<DietDayState, 'view' | 'plan'>): string | null {
  const dayTypeId = state.view?.dayTypeId;
  if (!dayTypeId || dayTypeId === DIET_DEFAULT_DAY_TYPE_ID) return null;
  return state.plan?.dayTypes.find(dayType => dayType.id === dayTypeId)?.name ?? null;
}
