// CP-R1 (ajuste 3) — Tipo de dia de hoje para o hero da Home. Usa o MESMO
// useDietDayView(hoje) do card "Hoje" (mesmas chaves do React Query): nenhuma
// consulta nova.
import { useToday } from '../../../hooks/useToday';
import { useDietDayView } from '../marking/useDietDay';
import { dayTypeNameOf } from './todayDayType';

export function useTodayDayTypeName(): string | null {
  return dayTypeNameOf(useDietDayView(useToday()));
}
