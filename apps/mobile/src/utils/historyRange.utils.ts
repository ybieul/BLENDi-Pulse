// apps/mobile/src/utils/historyRange.utils.ts
// Janela dos históricos (blend, água, suplementos): os últimos `period` dias
// TERMINANDO em `today`.
//
// CP-N2.1 — Calculada a partir do LocalDate de hoje (hooks/useToday), não do
// relógio no momento do useMemo: antes a janela era montada uma vez por fuso
// e ficava presa no dia em que a tela abriu. Quem chama põe `today` na chave
// do React Query, então a virada do dia faz uma busca nova.
//
// Formato enviado à API (o mesmo de antes): o dia local como meia-noite UTC
// ('YYYY-MM-DDT00:00:00.000Z' … 'YYYY-MM-DDT23:59:59.999Z'); a API compara
// só a parte da data com o dia gravado em cada registro. Aritmética de dias
// pelo calendário (addDays): imune a dias de 23 h/25 h.

import { addDays, type LocalDate } from '@blendi/shared';

export type HistoryPeriod = 7 | 30 | 90;

export function buildHistoryRange(period: HistoryPeriod, today: LocalDate): { from: string; to: string } {
  const firstDay = addDays(today, -(period - 1));
  return {
    from: `${firstDay}T00:00:00.000Z`,
    to: `${today}T23:59:59.999Z`,
  };
}
