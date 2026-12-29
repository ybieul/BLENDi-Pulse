// CP-R1 (ajuste 3) — Hero da Home: overline com o tipo de dia ("Seu dia ·
// Treino") só quando há tipo de dia, e o ⓘ que abre o guia (o que mostra,
// a conta em passos e a ressalva), com rótulo para o leitor de tela.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DIET_DEFAULT_DAY_TYPE_ID, type DietPlanResponse } from '@blendi/shared';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors: palette } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => palette };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../hooks/useUnits', () => ({ useUnits: () => ({ displayHydration: (ml: number) => `${ml} ml` }) }));
jest.mock('../ui/GoalRing', () => ({ GoalRing: () => null }));
jest.mock('../surface/icons', () => ({ APP_ICONS: {}, AppIcon: () => null }));
jest.mock('../ui/StaleDataIndicator', () => ({ StaleDataIndicator: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../config/api', () => ({ api: { get: jest.fn(), post: jest.fn() } }));

import { dayTypeNameOf } from '../../features/diet/today/todayDayType';
import { GoalRingsSection } from './GoalRingsSection';

const renderHero = (dayTypeName?: string | null) =>
  render(
    <GoalRingsSection
      totals={{ calories: 800, protein: 40, carbs: 90, fat: 20 }}
      targets={{ calories: 2000, protein: 120, carbs: 220, fat: 60 }}
      hydrationCurrent={500}
      hydrationTarget={2500}
      dataUpdatedAt={0}
      dayTypeName={dayTypeName}
    />
  );

describe('CP-R1 — hero da Home', () => {
  it('com tipo de dia: "Seu dia · <tipo>"', () => {
    renderHero('Treino');
    expect(screen.getByText('home.hero.overlineDayType {"dayType":"Treino"}')).toBeTruthy();
  });

  it('sem tipo de dia: só "Seu dia"', () => {
    renderHero(null);
    expect(screen.getByText('home.hero.overline')).toBeTruthy();
    expect(screen.queryByText(/overlineDayType/)).toBeNull();
  });

  it('o ⓘ tem rótulo e abre o guia com o que mostra, os 3 passos e a ressalva', () => {
    renderHero(null);
    const info = screen.getByTestId('info-homeDay');
    expect(info.props.accessibilityLabel).toBe('info.a11yLabel {"topic":"info.homeDay.topic"}');
    fireEvent.press(info);
    for (const key of ['info.homeDay.what', 'info.homeDay.step1', 'info.homeDay.step2', 'info.homeDay.step3', 'info.homeDay.note']) {
      expect(screen.getByText(new RegExp(key.replace(/\./g, '\\.')))).toBeTruthy();
    }
  });
});

describe('CP-R1 — tipo de dia de hoje (mesmo dia da dieta do card "Hoje")', () => {
  const plan = { dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias' }, { id: 'treino', name: 'Treino' }] } as unknown as DietPlanResponse;
  const view = (dayTypeId: string) => ({ dayTypeId }) as never;

  it('tipo de hoje com nome → o nome', () => {
    expect(dayTypeNameOf({ view: view('treino'), plan })).toBe('Treino');
  });

  it('só o padrão, sem dieta, carregando ou tipo que não está no plano → null', () => {
    expect(dayTypeNameOf({ view: view(DIET_DEFAULT_DAY_TYPE_ID), plan })).toBeNull();
    expect(dayTypeNameOf({ view: null, plan })).toBeNull();
    expect(dayTypeNameOf({ view: view('treino'), plan: undefined })).toBeNull();
    expect(dayTypeNameOf({ view: view('sumiu'), plan })).toBeNull();
  });
});
