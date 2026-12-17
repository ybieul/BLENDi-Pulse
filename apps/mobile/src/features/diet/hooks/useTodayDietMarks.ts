// apps/mobile/src/features/diet/hooks/useTodayDietMarks.ts
// CP-N3.3 (Tarefa 8) — Quais refeições/opções da dieta já foram marcadas HOJE
// (GET /diet-plan/day de hoje: meals[].mark e unmatchedMarks). Usado pelo
// editor da refeição para avisar, antes de apagar, que a marcação continua no
// Diário.
//
// • Mesma leitura e chave do núcleo de marcação (getDietDay +
//   dietQueryKeys.dietDay — o cache é um só; a de hoje vai para o aparelho).
// • Sem dado (offline sem cache, erro, carregando): nada marcado → a
//   confirmação normal aparece (o aviso nunca bloqueia apagar).
// • "Pulei" e "comi diferente" também são marcação da refeição; a opção só
//   conta como marcada quando mark.optionId é ela.

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DietDayResponse, LocalDate } from '@blendi/shared';

import { useToday } from '../../../hooks/useToday';
import { getDietDay } from '../api/dietMealLog.service';
import type { DietServiceError } from '../api/dietServiceError';
import { dietQueryKeys } from './dietQueryKeys';

/** ['dietPlan','day',date] — o dia da dieta com as marcações (alias de dietQueryKeys.dietDay). */
export function dietDayQueryKey(date: LocalDate) {
  return dietQueryKeys.dietDay(date);
}

/** Marcação de hoje por refeição: id da refeição → opção marcada (null = sem opção). */
export type TodayDietMarks = ReadonlyMap<string, { optionId: string | null }>;

const NO_MARKS: TodayDietMarks = new Map();

/** Resposta do dia → marcações por refeição (as da versão e as órfãs). */
export function todayDietMarksFromDay(day: DietDayResponse | null | undefined): TodayDietMarks {
  if (!day) return NO_MARKS;
  const marks = new Map<string, { optionId: string | null }>();
  for (const meal of day.meals) {
    if (meal.mark) marks.set(meal.id, { optionId: meal.mark.optionId });
  }
  for (const mark of day.unmatchedMarks) {
    if (!marks.has(mark.mealId)) marks.set(mark.mealId, { optionId: mark.optionId });
  }
  return marks;
}

/** A refeição tem marcação hoje (comi, pulei ou comi diferente)? */
export function isDietMealMarkedToday(marks: TodayDietMarks, mealId: string): boolean {
  return marks.has(mealId);
}

/** A marcação de hoje desta refeição é ESTA opção? */
export function isDietOptionMarkedToday(marks: TodayDietMarks, mealId: string, optionId: string): boolean {
  return marks.get(mealId)?.optionId === optionId;
}

export function useTodayDietMarks(): TodayDietMarks {
  const today = useToday();
  const query = useQuery<DietDayResponse | null, DietServiceError>({
    queryKey: dietDayQueryKey(today),
    queryFn: ({ signal }) => getDietDay(today, { signal }),
    // Relê ao abrir o editor: a pessoa pode ter marcado agora há pouco na Home.
    staleTime: 0,
  });
  return useMemo(() => todayDietMarksFromDay(query.data), [query.data]);
}
