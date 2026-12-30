// CP-N4.4 — Relatório semanal de verdade (kit, gráficos e textos reais; só
// rede, navegação e módulos nativos no lugar): cada seção com dado, semana
// vazia, grátis bloqueado sem dado real, navegação entre semanas, toque que
// abre o Diário, ⓘ, leitor de tela, offline, compartilhar Pro × grátis e eventos.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import { AccessibilityInfo } from 'react-native';
import { darkDataviz, dataviz, type WeeklyReportResponse } from '@blendi/shared';


let mockIsPro = true;
let mockConnected = true;
jest.mock('../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => 'dark' }));
jest.mock('../hooks/useToday', () => ({ useToday: () => '2026-12-28' }));
jest.mock('../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro }));
jest.mock('../hooks/useUnits', () => ({
  useUnits: () => ({ unitSystem: 'metric', volumeUnit: 'ml', displayVolume: (ml: number) => `${ml} ml` }),
}));
jest.mock('../store/network.store', () => ({
  useNetworkStore: (selector: (state: { isConnected: boolean }) => unknown) => selector({ isConnected: mockConnected }),
}));
jest.mock('../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: unknown }) => unknown) =>
    selector({ user: { id: 'user-1', name: 'Gabi', hasProfilePhoto: false, profilePhotoUpdatedAt: null } }),
}));
jest.mock('@formatjs/intl-pluralrules/polyfill-force.js', () => ({}));
jest.mock('@formatjs/intl-pluralrules/locale-data/en.js', () => ({}));
jest.mock('@formatjs/intl-pluralrules/locale-data/pt.js', () => ({}));
jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: () => undefined, delete: () => undefined }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../features/tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../components/ui', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return { SkeletonLoader: () => <MockView /> };
});
jest.mock('../components/ui/SkeletonLoader', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return { SkeletonLoader: () => <MockView /> };
});
const mockShareCard = jest.fn<null, [Record<string, unknown>]>(() => null);
jest.mock('../components/shareCards/WeeklyShareCard', () => ({
  WeeklyShareCard: (props: Record<string, unknown>) => mockShareCard(props),
}));
const mockShare = jest.fn(() => Promise.resolve());
jest.mock('../utils/shareCard.utils', () => ({ generateAndShare: () => mockShare() }));
const mockPaywall = jest.fn<void, unknown[]>();
jest.mock('../utils/paywall.utils', () => ({ openPaywall: (...args: unknown[]) => mockPaywall(...args) }));
const mockDates = jest.fn<Promise<string[]>, []>();
const mockReport = jest.fn<Promise<WeeklyReportResponse>, [string]>();
jest.mock('../services/weeklyReport.service', () => ({
  getAllReportDates: () => mockDates(),
  getReportByWeek: (week: string) => mockReport(week),
}));
const mockTrack = jest.fn<void, unknown[]>();
jest.mock('../services/analytics.service', () => ({ trackEvent: (...args: unknown[]) => mockTrack(...args) }));

import i18n from '../locales/i18n';
import { weeklyReportDatesKey, weeklyReportKey } from '../features/weeklyReport/weeklyReportQueryKeys';
import { PREVIOUS_WEEK, WEEK, freeReport, proReport } from '../features/weeklyReport/testing/reportFixture';
import { WeeklyReportScreen } from './WeeklyReportScreen';

notifyManager.setScheduler(callback => act(callback));

const navigation = { navigate: jest.fn(), goBack: jest.fn() };
let client: QueryClient;

function serve(reports: Record<string, WeeklyReportResponse> = { [WEEK]: proReport(), [PREVIOUS_WEEK]: proReport(PREVIOUS_WEEK) }) {
  mockDates.mockResolvedValue(Object.keys(reports).sort());
  mockReport.mockImplementation(week => {
    const found = reports[week];
    return found ? Promise.resolve(found) : Promise.reject(Object.assign(new Error('nf'), { apiCode: 'weeklyReport/not-found' }));
  });
}

async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

async function open() {
  render(
    <QueryClientProvider client={client}>
      <WeeklyReportScreen navigation={navigation as never} route={{ key: 'WeeklyReport', name: 'WeeklyReport' } as never} />
    </QueryClientProvider>,
  );
  await settle();
}

/** Todo texto na tela, inclusive o escondido do leitor (o exemplo bloqueado). */
function writtenText(): string {
  const walk = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(walk);
    return walk((node as { children?: unknown } | null)?.children ?? []);
  };
  return walk(screen.toJSON()).join('|');
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockIsPro = true;
  mockConnected = true;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  await i18n.changeLanguage('pt-BR');
  serve();
});
afterEach(() => client.clear());

describe('CP-N4.4 — relatório semanal (Pro)', () => {
  it('abre na semana mais recente: período, capa, as seções e o evento com o plano', async () => {
    await open();
    expect(screen.getByTestId('weekly-period')).toHaveTextContent('21 – 27 de dezembro');
    expect(screen.getByTestId('weekly-headline')).toHaveTextContent('Semana constante, 6 de 7 dias registrados.');
    expect(screen.getByTestId('weekly-ring').props.accessibilityLabel).toBe('6 de 7 dias registrados');
    expect(screen.getByTestId('weekly-tile-kcal').props.accessibilityLabel).toBe('Calorias por dia: 2.050 quilocalorias');
    expect(screen.getByTestId('weekly-tile-diet').props.accessibilityLabel).toBe('Dieta seguida: 86%');
    expect(screen.getByTestId('weekly-tile-protein').props.accessibilityLabel).toBe('Proteína por dia: 130 gramas');
    expect(screen.getByTestId('weekly-tile-xp').props.accessibilityLabel).toBe('XP na semana: 340');
    for (const id of ['nutrition', 'diet-map', 'best-day', 'water', 'supplements', 'gamification']) {
      expect(screen.getByTestId(`weekly-${id}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('locked-overlay')).toBeNull();
    expect(mockTrack).toHaveBeenCalledWith('weekly_report_opened', { tier: 'pro' });
    // Nenhum dado de saúde nos eventos.
    for (const [, properties] of mockTrack.mock.calls) expect(Object.keys((properties as object) ?? {})).not.toContain('calories');
  });

  it('mapa da dieta: cada célula lida sozinha, a fração por extenso e o % da semana', async () => {
    await open();
    expect(screen.getByTestId('diet-map-cell-0-0').props.accessibilityLabel).toBe('Café da manhã, segunda-feira: comi');
    expect(screen.getByTestId('diet-map-cell-0-1').props.accessibilityLabel).toBe('Café da manhã, terça-feira: comi metade');
    expect(screen.getByTestId('diet-map-cell-0-2').props.accessibilityLabel).toBe('Café da manhã, quarta-feira: desviei');
    expect(screen.getByTestId('diet-map-cell-0-3').props.accessibilityLabel).toBe('Café da manhã, quinta-feira: pulei');
    expect(screen.getByTestId('diet-map-cell-0-4').props.accessibilityLabel).toBe('Café da manhã, sexta-feira: sem marcar');
    expect(screen.getByTestId('diet-map-cell-1-2').props.accessibilityLabel).toBe('Almoço, quarta-feira: fora do plano do dia');
    expect(screen.getByTestId('diet-map-cell-1-6').props.accessibilityLabel).toBe('Almoço, domingo: sem dieta');
    expect(screen.getByTestId('weekly-diet-followed')).toHaveTextContent('75% da dieta seguida na semana');
    expect(screen.getAllByText('½', { includeHiddenElements: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByText('≈', { includeHiddenElements: true }).length).toBeGreaterThan(0);
  });

  it('melhor dia, água, suplementos e streak com o texto montado pelo app', async () => {
    await open();
    expect(screen.getByTestId('weekly-best-day-reason')).toHaveTextContent('3 de 3 refeições da dieta, calorias na meta e 150 g de proteína');
    expect(screen.getByTestId('weekly-best-day-card').props.accessibilityLabel).toMatch(/^Melhor dia: quarta-feira, 3 metas batidas\./);
    expect(screen.getByTestId('weekly-water-summary')).toHaveTextContent('6 de 7 dias na meta de 2,5 L · média 2,5 L');
    expect(screen.getByTestId('weekly-supplement-creatine').props.accessibilityLabel).toBe('Creatina: tomou em 6 de 7 dias');
    expect(screen.getByTestId('weekly-supplement-omega').props.accessibilityLabel).toBe('Ômega 3: tomou em 3 de 4 dias');
    expect(screen.getByTestId('weekly-gamification-streak').props.accessibilityLabel).toBe('42 dias de streak');
    expect(screen.getByTestId('weekly-gamification-xp').props.accessibilityLabel).toBe('+340 XP Nível 7');
    expect(screen.getByTestId('weekly-gamification-missions').props.accessibilityLabel).toBe('9 missões completas');
  });

  it('sem stack e sem melhor dia: as duas seções somem; sem dieta, o mapa some', async () => {
    serve({ [WEEK]: proReport(WEEK, { supplementItems: { stackSize: 0, items: [] }, bestDayByGoals: null, dietMap: null }) });
    await open();
    expect(screen.getByTestId('weekly-cover')).toBeTruthy();
    expect(screen.queryByTestId('weekly-supplements')).toBeNull();
    expect(screen.queryByTestId('weekly-best-day')).toBeNull();
    expect(screen.queryByTestId('weekly-diet-map')).toBeNull();
  });

  it('nutrição: o balão abre no último dia registrado; o 2º toque abre o Diário nesse dia', async () => {
    await open();
    expect(screen.getByTestId('weekly-nutrition-tooltip')).toHaveTextContent(/Sáb 26 · 2\.050 \/ 2\.000 kcal/);
    const touch = screen.getByTestId('weekly-nutrition-touch');
    // Leitor de tela: o gráfico é ajustável e diz o dia escolhido.
    expect(touch.props.accessibilityRole).toBe('adjustable');
    expect((touch.props.accessibilityValue as { text: string }).text).toBe('Sáb, 26 dez: 2.050 kcal de 2.000. Proteína 130 g, carboidratos 220 g, gordura 70 g. Sem macros: 20 kcal');
    fireEvent(touch, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect((screen.getByTestId('weekly-nutrition-touch').props.accessibilityValue as { text: string }).text).toBe('Dom, 27 dez: sem registro');
    fireEvent(screen.getByTestId('weekly-nutrition-touch'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(navigation.navigate).toHaveBeenCalledWith('AppFlow', {
      screen: 'Track',
      params: { screen: 'TrackMain', params: { segment: 'day', date: '2026-12-27' } },
    });
  });

  it('o melhor dia fica em negrito na linha dos dias', async () => {
    await open();
    expect(screen.getByTestId('weekday-strong-2026-12-23', { includeHiddenElements: true })).toBeTruthy();
  });

  it('troca de semana pelas setas (presas nas pontas); voltar não busca de novo', async () => {
    await open();
    expect(screen.getByTestId('weekly-newer').props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByTestId('weekly-older'));
    await settle();
    expect(screen.getByTestId('weekly-period')).toHaveTextContent('14 – 20 de dezembro');
    expect(screen.getByTestId('weekly-older').props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockTrack).toHaveBeenCalledWith('weekly_report_week_changed', { direction: 'older' });
    fireEvent.press(screen.getByTestId('weekly-newer'));
    await settle();
    expect(screen.getByTestId('weekly-period')).toHaveTextContent('21 – 27 de dezembro');
    expect(mockReport.mock.calls.filter(([week]) => week === WEEK)).toHaveLength(1);
  });

  it('ⓘ da capa abre a explicação com o número da regra', async () => {
    await open();
    fireEvent.press(screen.getByTestId('info-weeklyCover'));
    expect(screen.getByText(/O anel tem 7 partes, uma por dia/)).toBeTruthy();
  });

  it('compartilhar (Pro): desenha o card sem calorias nem peso e chama o compartilhamento', async () => {
    await open();
    fireEvent.press(screen.getByTestId('weekly-share'));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, dataviz.report.shareDelayMs + 10));
    });
    expect(mockShare).toHaveBeenCalledTimes(1);
    const props = mockShareCard.mock.calls[0]?.[0] ?? {};
    expect(Object.keys(props).filter(key => key !== 'ref').sort()).toEqual(
      ['averageDailyProtein', 'currentStreak', 'streakDate', 'supplementAdherenceRate', 'totalBlends', 'user', 'weekEnd', 'weekStart'].sort(),
    );
    expect(mockPaywall).not.toHaveBeenCalled();
  });
});

describe('CP-N4.5 — capa: comparação com a semana passada', () => {
  const compared = (cover: NonNullable<WeeklyReportResponse['previousWeekComparison']>['cover']) => ({
    ...proReport(),
    previousWeekComparison: { avgProteinPerDayDeltaPercent: 0, ...(cover && { cover }) },
  });
  // A linha é escondida do leitor (o tile fala por ela): a consulta inclui escondidos.
  const HIDDEN = { includeHiddenElements: true };
  const colorOf = (testID: string) => {
    const style = screen.getByTestId(testID, HIDDEN).props.style as unknown;
    const flat = (Array.isArray(style) ? style.flat(Infinity) : [style]) as Array<{ color?: string } | undefined>;
    return flat.reduce<string | undefined>((color, item) => item?.color ?? color, undefined);
  };

  it('subir é verde só onde subir é bom; descer é neutro (nunca vermelho); kcal sempre neutro; dieta em p.p.', async () => {
    serve({
      [WEEK]: compared({ avgCaloriesDeltaPercent: 12.4, dietFollowedDeltaPoints: -3.2, avgProteinDeltaPercent: 8.1, xpEarnedDeltaPercent: 0.3 }),
      [PREVIOUS_WEEK]: proReport(PREVIOUS_WEEK),
    });
    await open();
    expect(screen.getByTestId('weekly-delta-protein', HIDDEN)).toHaveTextContent('▲ 8% vs semana passada');
    expect(colorOf('weekly-delta-protein-up')).toBe(darkDataviz.reportDeltaUpMark);
    expect(colorOf('weekly-delta-protein')).toBe(darkDataviz.reportDeltaUpText);
    expect(screen.getByTestId('weekly-delta-diet', HIDDEN)).toHaveTextContent('▼ 3 p.p. vs semana passada');
    expect(colorOf('weekly-delta-diet-down')).toBe(darkDataviz.reportDeltaNeutral);
    expect(screen.getByTestId('weekly-delta-kcal', HIDDEN)).toHaveTextContent('▲ 12% vs semana passada');
    expect(colorOf('weekly-delta-kcal-up')).toBe(darkDataviz.reportDeltaNeutral);
    expect(screen.getByTestId('weekly-delta-xp', HIDDEN)).toHaveTextContent('= igual à semana passada');
    // Leitor de tela: o número e a comparação numa frase só (a linha fica escondida).
    expect(screen.getByTestId('weekly-tile-protein').props.accessibilityLabel).toBe(
      'Proteína por dia: 130 gramas, subiu 8% em relação à semana passada',
    );
    expect(screen.getByTestId('weekly-tile-diet').props.accessibilityLabel).toBe(
      'Dieta seguida: 86%, caiu 3 pontos percentuais em relação à semana passada',
    );
    expect(screen.getByTestId('weekly-delta-protein', HIDDEN).props.accessibilityElementsHidden).toBe(true);
  });

  it('sem comparação (1ª semana, nulo ou relatório antigo): nenhuma linha', async () => {
    serve({
      [WEEK]: compared({ avgCaloriesDeltaPercent: null, dietFollowedDeltaPoints: null, avgProteinDeltaPercent: 5, xpEarnedDeltaPercent: null }),
      [PREVIOUS_WEEK]: proReport(PREVIOUS_WEEK),
    });
    await open();
    expect(screen.queryByTestId('weekly-delta-kcal', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('weekly-delta-diet', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('weekly-delta-xp', HIDDEN)).toBeNull();
    expect(screen.getByTestId('weekly-delta-protein', HIDDEN)).toHaveTextContent('▲ 5% vs semana passada');
    expect(screen.getByTestId('weekly-tile-kcal').props.accessibilityLabel).toBe('Calorias por dia: 2.050 quilocalorias');
  });
});

describe('CP-N4.4 — relatório semanal (grátis)', () => {
  beforeEach(() => {
    mockIsPro = false;
    serve({ [WEEK]: freeReport() });
  });

  it('capa e nutrição por dia abertas; o resto bloqueado sobre EXEMPLO, sem nenhum dado real', async () => {
    await open();
    expect(screen.getByTestId('weekly-headline')).toHaveTextContent('Semana constante, 6 de 7 dias registrados.');
    expect(screen.getByTestId('weekly-nutrition')).toBeTruthy();
    for (const id of ['diet-map', 'best-day', 'water', 'supplements', 'gamification']) {
      expect(screen.getByTestId(`weekly-${id}-locked`)).toBeTruthy();
      expect(screen.getByTestId(`weekly-${id}-locked-example`, { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    }
    const text = writtenText();
    // Nada da pessoa por trás do desfoque (nome de refeição, streak, nível).
    expect(text).not.toMatch(/Café da manhã|42 dias|Nível 7/);
    expect(screen.queryByTestId('weekly-water-summary')).toBeNull();
    expect(mockTrack).toHaveBeenCalledWith('weekly_report_opened', { tier: 'free' });
  });

  it('tocar no bloqueio e em compartilhar abre o paywall com a origem', async () => {
    await open();
    fireEvent.press(screen.getByTestId('weekly-water-locked'));
    expect(mockPaywall).toHaveBeenLastCalledWith(navigation, 'pro_feature');
    expect(screen.getByTestId('weekly-share-lock', { includeHiddenElements: true })).toBeTruthy();
    fireEvent.press(screen.getByTestId('weekly-share'));
    expect(mockPaywall).toHaveBeenCalledTimes(2);
    expect(mockShare).not.toHaveBeenCalled();
    expect(screen.getByTestId('weekly-share').props.accessibilityLabel).toBe('Compartilhar minha semana, recurso do Pulse Pro');
  });
});

describe('CP-N4.4 — estados', () => {
  it('nenhum relatório ainda', async () => {
    serve({});
    await open();
    expect(screen.getByTestId('weekly-empty')).toHaveTextContent(/Seu primeiro relatório chega na segunda-feira/);
  });

  it('semana sem registro: a capa e a mensagem gentil, sem as outras seções', async () => {
    const empty = proReport(WEEK, { cover: { ...proReport().data.cover!, headline: { key: 'noLogs', params: {} }, loggedDays: 0 } });
    serve({ [WEEK]: empty });
    await open();
    expect(screen.getByTestId('weekly-cover')).toBeTruthy();
    expect(screen.getByTestId('weekly-empty-week')).toHaveTextContent(/Nada foi registrado nesta semana/);
    expect(screen.queryByTestId('weekly-nutrition')).toBeNull();
  });

  it('erro: aviso com tentar de novo', async () => {
    mockDates.mockRejectedValue(new Error('rede'));
    await open();
    // CP-R1 (ajuste 8): o estado de erro depende do tempo da consulta; esperar por ele.
    expect(await screen.findByTestId('weekly-error')).toBeTruthy();
    serve();
    fireEvent.press(screen.getByText('Tentar novamente'));
    await settle();
    expect(screen.getByTestId('weekly-cover')).toBeTruthy();
  });

  it('sem internet: mostra o relatório guardado e avisa', async () => {
    mockConnected = false;
    mockDates.mockRejectedValue(new Error('offline'));
    mockReport.mockRejectedValue(new Error('offline'));
    client.setQueryData(weeklyReportDatesKey('pro'), [WEEK]);
    client.setQueryData(weeklyReportKey('pro', WEEK), proReport());
    await open();
    expect(screen.getByTestId('weekly-cover')).toBeTruthy();
    expect(screen.getByText('Sem internet. Mostrando o relatório guardado no aparelho.')).toBeTruthy();
  });

  it('em inglês, o período e a frase no idioma', async () => {
    await i18n.changeLanguage('en');
    await open();
    expect(screen.getByTestId('weekly-period')).toHaveTextContent('December 21 – 27');
    expect(screen.getByTestId('weekly-headline')).toHaveTextContent('A steady week, 6 of 7 days logged.');
  });
});
