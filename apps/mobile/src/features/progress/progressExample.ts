// CP-N4.1 — O desenho de exemplo que aparece embaçado atrás do bloqueio do
// grátis. Repete ciclos FIXOS do shared (PROGRESS_EXAMPLE): não recebe nenhum
// dado da pessoa, então não há o que vazar por trás do desfoque.
import {
  DAYS_PER_WEEK,
  PROGRESS_EXAMPLE,
  SEQUENTIAL_STEPS,
  calorieBandFor,
  calorieBandStatus,
  sequentialStep,
} from '@blendi/shared';

import type { DailyBar } from '../../components/charts/DailyBarsWithBand';
import type { DotCell } from '../../components/charts/DotCalendar';

const { calorieRatios, macroRatios, levels, hours } = PROGRESS_EXAMPLE;

const at = <T>(cycle: readonly T[], index: number): T => cycle[index % cycle.length];

export function exampleBars(count: number): DailyBar[] {
  return Array.from({ length: count }, (_, index) => {
    const ratio = at(calorieRatios, index);
    return {
      key: String(index),
      value: ratio > 0 ? ratio : null,
      band: calorieBandFor(1),
      status: ratio > 0 ? calorieBandStatus(ratio, 1) : null,
    };
  });
}

export function exampleSteps(count: number, offset: number): number[] {
  return Array.from({ length: count }, (_, index) => sequentialStep(at(macroRatios, index + offset), SEQUENTIAL_STEPS));
}

export function exampleDots(weeks: number): DotCell[][] {
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: DAYS_PER_WEEK }, (_day, weekday) => at(levels, week * DAYS_PER_WEEK + weekday)),
  );
}

export function exampleRhythm(): number[][] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, weekday) =>
    hours.map((weight, hour) => (weight > 0 ? Math.max(0, weight - ((weekday + hour) % 2)) : 0)),
  );
}
