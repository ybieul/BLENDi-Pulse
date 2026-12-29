// CP-N3.4 (B6) — O anel grande de calorias segue day.calorieGoal.hit do
// servidor: true → "na meta" (verde, dentro da faixa do objetivo, mesmo antes
// de 100%); false → nunca verde (ex.: meta abaixo do piso); sem o campo → a
// conta local de antes. "Acima" continua âmbar, com ou sem hit.
import { render, screen, within } from '@testing-library/react-native';

import { lightColors } from '@blendi/shared';

// CP-R1 (ajuste 3): o ⓘ do hero abre uma folha que pede SafeAreaProvider; aqui o alvo é o anel.
jest.mock('./homeDayInfo', () => ({ HomeDayInfoButton: () => null }));
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors: palette } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => palette };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'en',
  }),
}));
jest.mock('../../hooks/useUnits', () => ({
  useUnits: () => ({ displayHydration: (ml: number) => `${ml} ml` }),
}));
jest.mock('../ui/StaleDataIndicator', () => ({ StaleDataIndicator: () => null }));

import { RingArc } from '../ui/RingArc';
import { GoalRingsSection, getCalorieRingState } from './GoalRingsSection';

function renderCalories(consumed: number, calorieGoalHit?: boolean) {
  render(
    <GoalRingsSection
      totals={{ calories: consumed, protein: 0, carbs: 0, fat: 0 }}
      targets={{ calories: 2000, protein: 150, carbs: 200, fat: 60 }}
      hydrationCurrent={0}
      hydrationTarget={2500}
      dataUpdatedAt={0}
      calorieGoalHit={calorieGoalHit}
    />,
  );
}

// CP-R1: cores do hero (heroGoalReached/heroRing/heroOver), legíveis sobre o
// plum nos dois temas; a regra de quando cada uma aparece é a mesma.
function calorieArcColor(): unknown {
  const arcs = within(screen.getByTestId('home-calories-ring')).UNSAFE_getAllByType(RingArc);
  return arcs[0]?.props.color;
}

describe('CP-N3.4 — getCalorieRingState com o hit do servidor', () => {
  it('hit true dentro da faixa (antes de 100%) → reached, o número continua sendo o que falta', () => {
    expect(getCalorieRingState(1900, 2000, true)).toEqual({ status: 'reached', value: 100 });
  });

  it('hit false na meta exata → nunca reached', () => {
    expect(getCalorieRingState(2000, 2000, false)).toEqual({ status: 'remaining', value: 0 });
  });

  it('sem o campo → a conta local de antes', () => {
    expect(getCalorieRingState(2000, 2000)).toEqual({ status: 'reached', value: 0 });
    expect(getCalorieRingState(1900, 2000)).toEqual({ status: 'remaining', value: 100 });
  });

  it('acima da meta é "over" mesmo com hit true; sem meta é noTarget', () => {
    expect(getCalorieRingState(2300, 2000, true)).toEqual({ status: 'over', value: 300 });
    expect(getCalorieRingState(300, 0, true)).toEqual({ status: 'noTarget', value: 300 });
  });
});

describe('CP-N3.4 — cor do anel grande', () => {
  it('hit true antes de 100% → verde', () => {
    renderCalories(1900, true);
    expect(calorieArcColor()).toBe(lightColors.surface.heroGoalReached);
  });

  it('hit false na meta exata → cor normal (não verde)', () => {
    renderCalories(2000, false);
    expect(calorieArcColor()).toBe(lightColors.surface.heroRing.colors[0]);
  });

  it('sem o campo → verde ao chegar em 100% (como antes)', () => {
    renderCalories(2000);
    expect(calorieArcColor()).toBe(lightColors.surface.heroGoalReached);
  });

  it('acima com hit true → âmbar', () => {
    renderCalories(2300, true);
    expect(calorieArcColor()).toBe(lightColors.surface.heroOver);
  });
});
