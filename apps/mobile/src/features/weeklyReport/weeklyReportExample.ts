// CP-N4.4 — Desenhos de EXEMPLO atrás do bloqueio do grátis. Saem de ciclos
// FIXOS do shared (WEEKLY_REPORT_EXAMPLE): nenhum dado da pessoa entra aqui,
// então não há o que vazar por trás do desfoque.
import { DAYS_PER_WEEK, DIET_MAP_CELL_STATUSES, WEEKLY_REPORT_EXAMPLE } from '@blendi/shared';

import type { DietMapGridRow } from '../../components/charts/DietMapGrid';

const { dietMap, partialFraction, waterRatios, supplementsTaken } = WEEKLY_REPORT_EXAMPLE;

/** Linhas do mapa de exemplo; `labelOf(n)` = nome genérico já traduzido (n a partir de 1). */
export function exampleDietMap(labelOf: (position: number) => string): DietMapGridRow[] {
  return dietMap.map((row, rowIndex) => ({
    key: String(rowIndex),
    label: labelOf(rowIndex + 1),
    cells: row.map(statusIndex => {
      const status = DIET_MAP_CELL_STATUSES[statusIndex] ?? 'noDiet';
      return { status, accessibilityLabel: '', ...(status === 'partial' && { fraction: partialFraction }) };
    }),
  }));
}

export function exampleWaterRatios(): number[] {
  return [...waterRatios];
}

/** Anéis de exemplo: tomou X de 7. */
export function exampleSupplements(labelOf: (position: number) => string): Array<{ id: string; name: string; taken: number; eligible: number; ratio: number }> {
  return supplementsTaken.map((taken, index) => ({
    id: String(index),
    name: labelOf(index + 1),
    taken,
    eligible: DAYS_PER_WEEK,
    ratio: taken / DAYS_PER_WEEK,
  }));
}

export const EXAMPLE_GAMIFICATION = {
  streak: WEEKLY_REPORT_EXAMPLE.streak,
  xp: WEEKLY_REPORT_EXAMPLE.xp,
  level: WEEKLY_REPORT_EXAMPLE.level,
  missions: WEEKLY_REPORT_EXAMPLE.missions,
  bestDayGoals: WEEKLY_REPORT_EXAMPLE.bestDayGoals,
};
