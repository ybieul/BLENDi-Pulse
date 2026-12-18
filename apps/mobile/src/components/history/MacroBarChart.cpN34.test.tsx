// CP-N3.4 (A10) — Histórico sem o 2000 fixo: a linha de meta do gráfico segue
// a meta QUE VALEU em cada dia (degraus quando muda); sem meta por dia, uma
// linha só na meta padrão (a de hoje).
import { render } from '@testing-library/react-native';
import { Line } from 'react-native-svg';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
jest.mock('../../hooks/useDateFormat', () => ({
  useDateFormat: () => ({ formatWeekdayShort: () => 'seg', formatShortDate: () => '15/12' }),
}));

import { MacroBarChart, type MacroBarChartDatum } from './MacroBarChart';

function day(date: string, calorieTarget?: number): MacroBarChartDatum {
  return { date: `${date}T12:00:00.000Z`, protein: 100, carbs: 150, fat: 50, calories: 1450, calorieTarget };
}

/** As linhas tracejadas de meta (as barras não são Line). */
function targetLineYs(data: MacroBarChartDatum[]): number[] {
  const utils = render(<MacroBarChart animate={false} calorieTarget={2000} data={data} period={7} />);
  return utils.UNSAFE_getAllByType(Line)
    .filter(line => line.props.strokeDasharray === '4,3')
    .map(line => Number(line.props.y1));
}

describe('CP-N3.4 — linha de meta por dia no histórico', () => {
  it('metas diferentes por dia → um degrau por barra, cada um na sua altura', () => {
    const ys = targetLineYs([day('2026-12-15', 1800), day('2026-12-16', 2000), day('2026-12-17', 2200)]);
    expect(ys.length).toBeGreaterThan(1);
    // Meta maior fica mais alta (y menor).
    const unique = [...new Set(ys)].sort((a, b) => a - b);
    expect(unique.length).toBe(3);
  });

  it('sem meta por dia → uma linha só (a padrão)', () => {
    expect(targetLineYs([day('2026-12-15'), day('2026-12-16')])).toHaveLength(1);
  });

  it('todas as metas iguais à padrão → uma linha só', () => {
    expect(targetLineYs([day('2026-12-15', 2000), day('2026-12-16', 2000)])).toHaveLength(1);
  });
});
