// CP-R2 (ajustes) — Folha do nível: a barra é o ProgressBar do kit e, ao fim
// da animação, a parte cheia ocupa exatamente a porcentagem do progresso.
// Antes a barra feita à mão animava até `progress` e ainda interpolava até
// `progress × 100%`, então 50% aparecia como 25% (progress²).
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { calculateLevel, surface } from '@blendi/shared';

import { LevelDetailSheet } from './LevelDetailSheet';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }) }));
jest.mock('../../hooks/useFormatNumbers', () => ({ useFormatNumbers: () => ({ formatCount: (value: number) => String(value) }) }));
jest.mock('../../features/tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockTotalXP = 0;
jest.mock('../../store/gamification.store', () => ({
  useGamificationStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ totalXP: mockTotalXP }),
}));

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;
/** Estilo com os valores animados já resolvidos (o nó animado se serializa pelo valor atual). */
const resolved = (style: unknown) => JSON.parse(JSON.stringify(flat(style))) as Record<string, unknown>;

/** XP que deixa o nível 2 com a fração pedida do caminho até o 3. */
function xpAt(fraction: number): number {
  const start = calculateLevel(0).xpForNextLevel;
  const end = calculateLevel(start).xpForNextLevel;
  return start + Math.round((end - start) * fraction);
}

/** Porcentagem da parte cheia: a cheia e a vazia dividem o trilho por flex. */
function filledPercent(): number {
  const track = screen.getByTestId('level-detail-progress');
  const [fill, rest] = track.children as unknown as { props: { style: unknown } }[];
  const filled = Number(resolved(fill.props.style).flex);
  const empty = Number(resolved(rest.props.style).flex);
  return (filled / (filled + empty)) * 100;
}

describe('CP-R2 — barra da folha do nível', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each([0.25, 0.5, 0.75])('progresso de %p → barra cheia na mesma porcentagem ao fim da animação', (fraction) => {
    mockTotalXP = xpAt(fraction);
    const { progress } = calculateLevel(mockTotalXP);
    // O XP é inteiro: a fração real fica a menos de 1 ponto da pedida.
    expect(Math.abs(progress - fraction)).toBeLessThan(0.01);

    render(<LevelDetailSheet visible onClose={jest.fn()} />);
    // Começa vazia e cresce até a fração.
    expect(filledPercent()).toBe(0);
    act(() => {
      jest.advanceTimersByTime(surface.motion.levelSheetBarMs * 2);
    });

    expect(filledPercent()).toBeCloseTo(progress * 100, 3);
  });

  it('a parte cheia usa a cor de destaque sobre o trilho da paleta', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- mesma paleta do mock
    const { lightColors } = require('@blendi/shared');
    mockTotalXP = xpAt(0.5);
    render(<LevelDetailSheet visible onClose={jest.fn()} />);
    const track = screen.getByTestId('level-detail-progress');
    const [fill] = track.children as unknown as { props: { style: unknown } }[];
    /* eslint-disable @typescript-eslint/no-unsafe-member-access -- paleta do shared */
    expect(flat(track.props.style).backgroundColor).toBe(lightColors.surface.track);
    expect(flat(fill.props.style).backgroundColor).toBe(lightColors.surface.accentText);
    expect(flat(track.props.style).height).toBe(surface.levelSheet.barHeight);
    /* eslint-enable @typescript-eslint/no-unsafe-member-access */
  });
});
