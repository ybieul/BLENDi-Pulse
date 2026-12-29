// CP-R1 (ajuste 1) — A missão que acaba de ser feita anima no visual novo:
// o bloco vai de `inner` para `missionDoneBg`, o anel anda até o fim e o ✓
// aparece no lugar do alvo, nas durações de surface.motion. Nos dois temas.
import { StyleSheet } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { darkColors, lightColors, surface, type Colors, type DailyMissionItem } from '@blendi/shared';

let mockTheme: 'light' | 'dark' = 'light';
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { darkColors: dark, lightColors: light } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => (mockTheme === 'dark' ? dark : light) };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
// Ícone sem fonte assíncrona (o alvo aqui é a animação).
jest.mock('../surface/icons', () => ({ APP_ICONS: {}, AppIcon: () => null }));

import { ProgressRing } from '../surface/Progress';
import { MissionCard } from './MissionCard';

const mission = (overrides: Partial<DailyMissionItem> = {}): DailyMissionItem => ({
  missionId: 'm1',
  type: 'logBlend',
  titleKey: 'missions.logBlend.title',
  descriptionKey: 'missions.logBlend.description',
  requirement: 2,
  progress: 1,
  completed: false,
  xpReward: 20,
  ...overrides,
});

/** '#ffffff' e 'rgba(255, 255, 255, 0.051)' → [r, g, b, alfa com 2 casas] (o Animated devolve alfa em 8 bits). */
function rgba(color: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const parts = (/rgba?\(([^)]+)\)/.exec(color)?.[1] ?? '').split(',').map(Number);
  return [parts[0] ?? NaN, parts[1] ?? NaN, parts[2] ?? NaN, Math.round((parts[3] ?? 1) * 100) / 100];
}

const THEMES: ReadonlyArray<['light' | 'dark', Colors]> = [
  ['light', lightColors],
  ['dark', darkColors],
];

describe.each(THEMES)('CP-R1 — MissionCard, tema %s', (theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const background = (utils: ReturnType<typeof render>) =>
    rgba(String((StyleSheet.flatten(utils.getByTestId('mission-m1-block').props.style) as { backgroundColor?: unknown }).backgroundColor));

  it('pendente: bloco na cor `inner` e anel no progresso de agora', () => {
    const utils = render(<MissionCard mission={mission()} />);
    expect(utils.UNSAFE_getByType(ProgressRing).props.fraction).toBe(0.5);
    expect(background(utils)).toEqual(rgba(colors.surface.inner));
  });

  it('ao concluir, anima até o estado de feita na duração do token', () => {
    const utils = render(<MissionCard mission={mission()} />);
    utils.rerender(<MissionCard mission={mission({ progress: 2, completed: true })} />);

    // No meio do caminho o anel ainda não chegou.
    act(() => {
      jest.advanceTimersByTime(surface.motion.missionMs / 2);
    });
    const halfway = utils.UNSAFE_getByType(ProgressRing).props.fraction as number;
    expect(halfway).toBeGreaterThan(0.5);
    expect(halfway).toBeLessThan(1);

    act(() => {
      jest.advanceTimersByTime(surface.motion.missionMs);
    });
    expect(utils.UNSAFE_getByType(ProgressRing).props.fraction).toBe(1);
    expect(background(utils)).toEqual(rgba(colors.surface.missionDoneBg));
  });

  it('já feita ao abrir: sem animação, direto no estado final', () => {
    const utils = render(<MissionCard mission={mission({ progress: 2, completed: true })} />);
    expect(utils.UNSAFE_getByType(ProgressRing).props.fraction).toBe(1);
    expect(background(utils)).toEqual(rgba(colors.surface.missionDoneBg));
  });
});
