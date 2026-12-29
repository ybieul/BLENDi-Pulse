// CP-L1a — Anéis da Home para o leitor de tela: um elemento só por anel, com
// nome, valor, meta e unidade no formato do idioma, e "meta atingida" quando
// current >= target (target > 0). CP-N2.2: calorias restantes/acima, gordura
// e meta zero. Textos reais de en.json / pt-BR.json.
import { render, screen, within } from '@testing-library/react-native';

import en from '../../locales/en.json';
import ptBR from '../../locales/pt-BR.json';

type Json = { [key: string]: Json | string };
let mockLocale: 'en' | 'pt-BR' = 'en';

// CP-R1 (ajuste 3): o ⓘ do hero abre uma folha que pede SafeAreaProvider; aqui o alvo é o anel.
jest.mock('../home/homeDayInfo', () => ({ HomeDayInfoButton: () => null }));
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => mockTranslate(key, options),
    locale: mockLocale,
  }),
}));
jest.mock('../../hooks/useUnits', () => ({
  useUnits: () => ({ displayHydration: (ml: number) => `${ml} ml` }),
}));
jest.mock('./StaleDataIndicator', () => ({ StaleDataIndicator: () => null }));

function mockTranslate(key: string, options?: Record<string, unknown>): string {
  const dictionary = (mockLocale === 'pt-BR' ? ptBR : en) as unknown as Json;
  const value = key.split('.').reduce<Json | string | undefined>(
    (node, part) => (node && typeof node === 'object' ? node[part] : undefined),
    dictionary
  );
  if (typeof value !== 'string') return key;
  return value.replace(/\{\{(\w+)\}\}/g, (_whole, name: string) => {
    const option = options?.[name];
    return typeof option === 'string' || typeof option === 'number' ? String(option) : '';
  });
}

import { lightColors } from '@blendi/shared';
import { GoalRingsSection, getCalorieRingState, getGoalRingSize } from '../home/GoalRingsSection';
import { GoalRing } from './GoalRing';
import { RingArc } from './RingArc';

interface RingValues { calories: number; protein: number; carbs: number; fat: number }

const CONSUMED: RingValues = { calories: 1200, protein: 80, carbs: 200, fat: 20 };
const TARGETS: RingValues = { calories: 2000, protein: 150, carbs: 200, fat: 60 };

/** Na ordem da tela: calorias (grande), proteína, carboidrato, gordura. */
function renderRings(totals: Partial<RingValues> = {}, targets: Partial<RingValues> = {}) {
  render(
    <GoalRingsSection
      totals={{ ...CONSUMED, ...totals }}
      targets={{ ...TARGETS, ...targets }}
      hydrationCurrent={0}
      hydrationTarget={2500}
      dataUpdatedAt={0}
    />
  );
  // CP-R1: P/C/G viraram barras no hero (mesmo rótulo e valor do leitor de
  // tela); a ordem da tela continua calorias, proteína, carboidrato, gordura.
  return [
    screen.getByTestId('goal-ring'),
    screen.getByTestId('home-protein-ring'),
    screen.getByTestId('home-carbs-ring'),
    screen.getByTestId('home-fat-ring'),
  ].map((ring) => ring.props as {
    accessible?: boolean;
    accessibilityRole?: string;
    accessibilityLabel?: string;
    accessibilityValue?: { min: number; max: number; now: number };
  });
}

/** Cor do arco de progresso (o trilho usa a cor do tema). */
function arcColor(testID: string): unknown {
  const arcs = within(screen.getByTestId(testID)).UNSAFE_getAllByType(RingArc);
  return arcs[0]?.props.color;
}

describe('CP-L1a / CP-N2.2 — anéis acessíveis', () => {
  afterEach(() => {
    mockLocale = 'en';
  });

  it('en: calorias restantes; macros abaixo e na meta; gordura no lugar das calorias', () => {
    const [calories, protein, carbs, fat] = renderRings();
    expect(calories?.accessibilityLabel).toBe('Calories: 800 kcal left. 1,200 of 2,000 kcal');
    expect(protein?.accessibilityLabel).toBe('Protein: 80 of 150 g');
    expect(carbs?.accessibilityLabel).toBe('Carbs: 200 of 200 g, goal reached');
    expect(fat?.accessibilityLabel).toBe('Fat: 20 of 60 g');
    expect(protein?.accessible).toBe(true);
    expect(protein?.accessibilityRole).toBe('progressbar');
    expect(protein?.accessibilityValue).toEqual({ min: 0, max: 150, now: 80 });
    expect(screen.getByText('800')).toBeTruthy();
    expect(screen.getByText('kcal left')).toBeTruthy();
  });

  it('pt-BR: passou da meta → "X kcal acima", âmbar (nunca vermelho), anel cheio', () => {
    mockLocale = 'pt-BR';
    const [calories, protein] = renderRings({ calories: 3250, protein: 80.5 });
    expect(calories?.accessibilityLabel).toBe('Calorias: 1.250 kcal acima da meta. 3.250 de 2.000 kcal');
    expect(calories?.accessibilityValue).toEqual({ min: 0, max: 2000, now: 2000 });
    expect(protein?.accessibilityLabel).toBe('Proteína: 80,5 de 150 g');
    // CP-R1: âmbar claro do hero (heroOver), legível sobre o plum nos dois temas.
    expect(screen.getByText('1.250')).toHaveStyle({ color: lightColors.surface.heroOver });
    expect(screen.getByText('kcal acima')).toBeTruthy();
    expect(arcColor('home-calories-ring')).toBe(lightColors.surface.heroOver);
  });

  it('meta exata: 0 restantes, meta atingida e verde', () => {
    const [calories] = renderRings({ calories: 2000 });
    expect(calories?.accessibilityLabel).toBe('Calories: 2,000 of 2,000 kcal, goal reached');
    expect(screen.getByText('0')).toBeTruthy();
    expect(arcColor('home-calories-ring')).toBe(lightColors.surface.heroGoalReached);
  });

  it('meta zero não conta como batida: mostra o consumido, sem "restantes" nem "acima"', () => {
    const [calories, protein, , fat] = renderRings(
      { calories: 300, protein: 0, fat: 5 },
      { calories: 0, protein: 0, fat: 0 },
    );
    expect(calories?.accessibilityLabel).toBe('Calories: 300 of 0 kcal');
    expect(calories?.accessibilityValue).toBeUndefined();
    expect(protein?.accessibilityLabel).toBe('Protein: 0 of 0 g');
    expect(fat?.accessibilityLabel).toBe('Fat: 5 of 0 g');
    expect(screen.queryByText('kcal left')).toBeNull();
    expect(screen.queryByText('kcal over')).toBeNull();
    expect(arcColor('home-calories-ring')).toBe(lightColors.surface.heroRing.colors[0]);
  });

  it('a conta arredonda uma vez só, no fim', () => {
    expect(getCalorieRingState(1999.6, 2000)).toEqual({ status: 'remaining', value: 0 });
    expect(Object.is(getCalorieRingState(2000.4, 2000).value, -0)).toBe(false);
    expect(getCalorieRingState(2000.4, 2000)).toEqual({ status: 'reached', value: 0 });
    expect(getCalorieRingState(2001, 2000)).toEqual({ status: 'over', value: 1 });
  });

  // CP-R1: as três barras ficam ao lado do anel; o anel nunca passa do
  // mockup e sempre deixa mais da metade do hero para as barras.
  it('o anel e as barras cabem lado a lado de 320 a 430 pt', () => {
    for (const width of [320, 360, 390, 430]) {
      const ring = getGoalRingSize(width);
      const heroInner = width - 40 - 40;
      expect(ring).toBeLessThanOrEqual(150);
      expect(ring).toBeGreaterThan(0);
      expect(heroInner - ring).toBeGreaterThan(heroInner / 2);
    }
  });

  it('sem rótulo de quem usa: o anel continua como antes (sem texto fixo dentro)', () => {
    render(<GoalRing current={1} target={2} label="x" animate={false} />);
    const ring = screen.getByTestId('goal-ring').props as { accessible?: boolean; accessibilityLabel?: string };
    expect(ring.accessible).toBeUndefined();
    expect(ring.accessibilityLabel).toBeUndefined();
  });
});
