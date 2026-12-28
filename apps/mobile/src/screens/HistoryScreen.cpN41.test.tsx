// CP-N4.1 — Tela Progresso de verdade (kit, gráficos e textos reais; só rede,
// navegação e módulos nativos no lugar): estados, bloqueio do grátis sem dado
// real, toque que abre o dia, ⓘ, tema, idioma e eventos.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import { AccessibilityInfo } from 'react-native';
import {
  addDays,
  constancySpan,
  oldestFreeHistoryDate,
  progressPeriodSpan,
  type LocalDate,
  type NutritionHistoryResponse,
} from '@blendi/shared';

const TODAY = '2026-12-28' as LocalDate;

let mockTheme: 'light' | 'dark' = 'dark';
let mockIsPro = false;
let mockConnected = true;
jest.mock('../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));
jest.mock('../hooks/useToday', () => ({ useToday: () => '2026-12-28' }));
jest.mock('../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro }));
jest.mock('../hooks/useUnits', () => ({ useUnits: () => ({ displayVolume: (ml: number) => `${ml} ml` }) }));
jest.mock('../store/network.store', () => ({
  useNetworkStore: (selector: (state: { isConnected: boolean }) => unknown) => selector({ isConnected: mockConnected }),
}));
jest.mock('@formatjs/intl-pluralrules/polyfill-force.js', () => ({}));
jest.mock('@formatjs/intl-pluralrules/locale-data/en.js', () => ({}));
jest.mock('@formatjs/intl-pluralrules/locale-data/pt.js', () => ({}));
jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: () => undefined, delete: () => undefined }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../features/tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../components/history/HydrationBarChart', () => ({ HydrationBarChart: () => null }));
jest.mock('../components/history/SupplementHeatmap', () => ({ SupplementHeatmap: () => null }));
jest.mock('../components/history/BlendLogItem', () => ({ BlendLogItem: () => null }));
jest.mock('../components/ui', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return { SkeletonLoader: () => <MockView /> };
});
const mockLegacyRange = jest.fn<void, [string]>();
jest.mock('../services/blendLog.service', () => ({
  getBlendHistory: () => Promise.resolve({ logs: [], page: 1, totalPages: 1 }),
}));
jest.mock('../services/hydration.service', () => ({
  getHydrationHistory: (from: string) => {
    mockLegacyRange(from);
    return Promise.resolve({ dailyHydrationTarget: 2500, summary: { totalMl: 0, averageDailyMl: 0 }, dailyBreakdown: [] });
  },
}));
jest.mock('../services/supplementLog.service', () => ({
  getSupplementHistory: () => Promise.resolve({ summary: { averageAdherence: 0 }, history: [] }),
}));
const mockGetHistory = jest.fn<Promise<NutritionHistoryResponse>, [LocalDate, LocalDate]>();
jest.mock('../services/nutrition.service', () => ({
  getNutritionHistory: (from: LocalDate, to: LocalDate) => mockGetHistory(from, to),
}));
const mockTrack = jest.fn<void, unknown[]>();
jest.mock('../services/analytics.service', () => ({ trackEvent: (...args: unknown[]) => mockTrack(...args) }));

import i18n from '../locales/i18n';
import { progressHistoryKey } from '../features/progress/progressQueryKeys';
import { historyOf } from '../features/progress/testing/historyFixture';
import { HistoryScreen } from './HistoryScreen';

notifyManager.setScheduler(callback => act(callback));

const onOpenDay = jest.fn();
const onUnlock = jest.fn();
let client: QueryClient;

/** O servidor do CP-N4.1: grátis recebe cortado, com lockedBefore. */
function serve(day?: Parameters<typeof historyOf>[2]) {
  mockGetHistory.mockImplementation((from, to) => {
    const oldest = oldestFreeHistoryDate(TODAY);
    const cut = !mockIsPro && from < oldest;
    return Promise.resolve(historyOf(cut ? oldest : from, to, day, cut ? { lockedBefore: oldest } : {}));
  });
}

/** Deixa as respostas (promessas em cadeia) chegarem dentro do act. */
async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

async function open() {
  render(
    <QueryClientProvider client={client}>
      <HistoryScreen onOpenDay={onOpenDay} onUnlockHistory={onUnlock} />
    </QueryClientProvider>,
  );
  await settle();
}

/** Todo texto na tela, inclusive o escondido do leitor. */
function writtenText(): string {
  const walk = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(walk);
    return walk((node as { children?: unknown } | null)?.children ?? []);
  };
  return walk(screen.toJSON()).join('|');
}

const askedFrom = () => mockGetHistory.mock.calls.map(([from]) => from);

beforeEach(async () => {
  jest.clearAllMocks();
  mockTheme = 'dark';
  mockIsPro = false;
  mockConnected = true;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  await i18n.changeLanguage('pt-BR');
  serve();
});
afterEach(() => client.clear());

describe('CP-N4.1 — Progresso', () => {
  it('abre em 30 dias: intervalo, resumo e as cinco seções', async () => {
    await open();
    await screen.findByTestId('progress-summary');
    expect(screen.getByTestId('progress-period-30').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('progress-range')).toHaveTextContent('29 nov – 28 dez');
    expect(screen.getByText('2.000')).toBeTruthy();
    expect(screen.getByTestId('progress-summary-target')).toHaveTextContent('Meta média 2.000 kcal · 100% da meta');
    expect(screen.getByText('30/30')).toBeTruthy();
    for (const id of ['calories', 'macros', 'constancy', 'rhythm']) expect(screen.getByTestId(`progress-${id}`)).toBeTruthy();
    // 12h no eixo do relógio e no centro (horário de pico).
    expect(screen.getAllByText('12h', { includeHiddenElements: true })).toHaveLength(2);
    for (const id of ['hydration', 'supplements', 'blends']) expect(screen.getByTestId(`legacy-${id}`)).toBeTruthy();
    expect(mockTrack).toHaveBeenCalledWith('progress_viewed');
  });

  it('hoje fica fora da média e do % da meta; os gráficos continuam com hoje', async () => {
    serve(date => (date === TODAY ? { totals: { calories: 500, protein: 30, carbs: 50, fat: 10 }, calorieGoal: { hit: false } } : {}));
    await open();
    await screen.findByTestId('progress-summary');
    expect(screen.getByText('2.000')).toBeTruthy();
    expect(screen.getByTestId('progress-summary-target')).toHaveTextContent('Meta média 2.000 kcal · 100% da meta');
    expect(screen.getByText('30/30')).toBeTruthy();
    expect(screen.getByTestId('progress-calories-tooltip')).toHaveTextContent(/Seg 28 · 500 \/ 2\.000/);
  });

  it('só hoje registrado: "—" e a linha que explica', async () => {
    serve(date => (date === TODAY ? {} : { logCount: 0, totals: { calories: 0, protein: 0, carbs: 0, fat: 0 }, calorieGoal: { hit: false }, completenessLevel: 0 }));
    await open();
    await screen.findByTestId('progress-summary');
    expect(screen.queryByTestId('progress-summary-target')).toBeNull();
    expect(screen.getByTestId('progress-summary-only-today')).toHaveTextContent('A média aparece quando o dia de hoje terminar.');
    expect(screen.getByText('1/30')).toBeTruthy();
  });

  it('com dieta no período, o 3º bloco é "—"', async () => {
    serve(date => ({
      targets: { localDate: date, calories: 2000, protein: 150, carbs: 200, fat: 60, hydrationMl: 2500, goal: 'Muscle', source: 'diet_plan', resolution: 'day' },
    }));
    await open();
    expect(await screen.findByTestId('progress-tile-diet')).toHaveTextContent('—da dieta seguida');
    expect(screen.queryByTestId('progress-tile-complete')).toBeNull();
  });

  it('calorias: tocar escolhe o dia; tocar de novo (ou no balão) abre o Diário', async () => {
    await open();
    const touch = await screen.findByTestId('progress-calories-touch');
    expect(screen.getByTestId('progress-calories-tooltip')).toHaveTextContent(/Seg 28 · 2\.000 \/ 2\.000/);
    fireEvent.press(touch, { nativeEvent: { locationX: 0, locationY: 10 } });
    expect(onOpenDay).not.toHaveBeenCalled();
    expect(screen.getByTestId('progress-calories-tooltip')).toHaveTextContent(/Dom 29/);
    fireEvent.press(touch, { nativeEvent: { locationX: 0, locationY: 10 } });
    expect(onOpenDay).toHaveBeenLastCalledWith('2026-11-29');
    fireEvent.press(screen.getByTestId('progress-calories-tooltip'));
    expect(onOpenDay).toHaveBeenCalledTimes(2);
  });

  it('leitor de tela: anda dia a dia e ouve valor, meta e status', async () => {
    await open();
    const touch = await screen.findByTestId('progress-calories-touch');
    expect(touch.props.accessibilityRole).toBe('adjustable');
    fireEvent(touch, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    const value = screen.getByTestId('progress-calories-touch').props.accessibilityValue as { text: string };
    expect(value.text).toBe('Dom, 27 dez: 2.000 de 2.000 quilocalorias, Na faixa');
  });

  it('grátis em 3 meses: não busca, mostra exemplo sem números e leva ao paywall', async () => {
    serve(() => ({ totals: { calories: 1234, protein: 77, carbs: 88, fat: 33 } }));
    await open();
    await screen.findByTestId('progress-summary');
    const asked = mockGetHistory.mock.calls.length;
    fireEvent.press(screen.getByTestId('progress-period-90'));
    await settle();
    expect(mockGetHistory.mock.calls.length).toBe(asked);
    expect(askedFrom()).not.toContain(progressPeriodSpan(90, TODAY).from);
    // Nenhuma rota antiga recebe um pedido além do plano.
    expect(mockLegacyRange.mock.calls.every(([from]) => from.slice(0, 10) >= oldestFreeHistoryDate(TODAY))).toBe(true);
    for (const id of ['calories', 'macros', 'rhythm']) expect(screen.getByTestId(`progress-locked-${id}`)).toBeTruthy();
    for (const id of ['summary', 'calories', 'macro-protein']) expect(screen.queryByTestId(`progress-${id}`)).toBeNull();
    const tree = writtenText();
    for (const real of ['1.234', '1234', '77 de', '88 de']) expect(tree).not.toContain(real);
    const example = screen.getByTestId('progress-locked-calories-example', { includeHiddenElements: true });
    expect(example.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
    fireEvent.press(screen.getByTestId('progress-locked-calories'));
    expect(onUnlock).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith('progress_period_changed', { period: '90' });
    expect(mockTrack.mock.calls.filter(([name]) => name === 'history_locked_viewed')).toHaveLength(1);
  });

  it('Constância: grátis com semanas antigas bloqueadas; Pro inteira; trocar o período não a recarrega', async () => {
    await open();
    fireEvent.press(await screen.findByTestId('progress-constancy-locked'));
    expect(onUnlock).toHaveBeenCalledTimes(1);
    screen.unmount();
    client.clear();
    mockGetHistory.mockClear();
    mockIsPro = true;
    await open();
    await screen.findByTestId('progress-constancy');
    expect(screen.queryByTestId('progress-constancy-locked')).toBeNull();
    fireEvent.press(screen.getByTestId('progress-period-90'));
    await settle();
    expect(askedFrom()).toContain(progressPeriodSpan(90, TODAY).from);
    expect(askedFrom().filter(from => from === constancySpan(TODAY).from)).toHaveLength(1);
  });

  it('o app acha que é Pro e o servidor corta: vale o servidor', async () => {
    mockIsPro = true;
    const oldest = oldestFreeHistoryDate(TODAY);
    mockGetHistory.mockImplementation((from, to) =>
      Promise.resolve(from < oldest ? historyOf(oldest, to, undefined, { lockedBefore: oldest }) : historyOf(from, to)),
    );
    await open();
    fireEvent.press(screen.getByTestId('progress-period-90'));
    expect(await screen.findByTestId('progress-locked-calories')).toBeTruthy();
  });

  it('vazio: convite para registrar, e a Constância continua', async () => {
    serve(() => ({ logCount: 0, totals: { calories: 0, protein: 0, carbs: 0, fat: 0 }, calorieGoal: { hit: false }, completenessLevel: 0 }));
    await open();
    expect(await screen.findByTestId('progress-empty')).toBeTruthy();
    expect(screen.queryByTestId('progress-rhythm')).toBeNull();
    expect(screen.getByTestId('progress-constancy')).toBeTruthy();
  });

  it('erro: um aviso só, e tentar de novo busca outra vez', async () => {
    mockGetHistory.mockRejectedValue(new Error('x'));
    await open();
    await screen.findByTestId('progress-error', {}, { timeout: 4000 });
    expect(screen.getAllByText('Tentar novamente')).toHaveLength(1);
    serve();
    fireEvent.press(screen.getByText('Tentar novamente'));
    await settle();
    expect(screen.getByTestId('progress-summary')).toBeTruthy();
  });

  it('sem internet: mostra o último guardado do mesmo período e plano, com a data', async () => {
    mockConnected = false;
    mockGetHistory.mockRejectedValue(new Error('offline'));
    const yesterday = addDays(TODAY, -1);
    const span = progressPeriodSpan(30, yesterday);
    client.setQueryData(progressHistoryKey(30, 'free', yesterday), historyOf(span.from, span.to));
    await open();
    expect(await screen.findByTestId('progress-saved-notice')).toHaveTextContent(/27 dez/);
    expect(screen.getByTestId('progress-range')).toHaveTextContent('28 nov – 27 dez');
    expect(screen.getByTestId('progress-summary')).toBeTruthy();
  });

  it('ⓘ: passos com os números das regras, ressalva e "Entendi"', async () => {
    await open();
    fireEvent.press(await screen.findByTestId('info-progressSummary'));
    expect(screen.getByText('O que mostra')).toBeTruthy();
    expect(screen.getByText(/Verde é de 90% a 110% da meta/)).toBeTruthy();
    expect(screen.getByTestId('info-progressSummary-sheet-note')).toHaveTextContent(/fica fora da média e do percentual da meta até terminar/);
    expect(screen.getByText(/hoje só entra quando terminar/)).toBeTruthy();
    expect(writtenText()).not.toContain('{{');
    fireEvent.press(screen.getByTestId('info-progressSummary-sheet-confirm'));
    expect(screen.queryByText('O que mostra')).toBeNull();
  });

  it('tema claro: o texto da escala acompanha (mais escuro = mais perto); em inglês, nada em português', async () => {
    mockTheme = 'light';
    await i18n.changeLanguage('en');
    await open();
    expect(await screen.findByText(/The darker it is, the closer/)).toBeTruthy();
    expect(screen.getByTestId('progress-range')).toHaveTextContent('Nov 29 – Dec 28');
    expect(screen.queryByText(/meta|dias/)).toBeNull();
  });

  it('eventos: nenhum leva data, meta ou valor', async () => {
    await open();
    await screen.findByTestId('progress-summary');
    fireEvent.press(screen.getByTestId('progress-period-7'));
    await settle();
    for (const [name, props] of mockTrack.mock.calls) {
      if (name === 'progress_period_changed') expect(props).toEqual({ period: '7' });
      else expect(props).toBeUndefined();
    }
  });
});
