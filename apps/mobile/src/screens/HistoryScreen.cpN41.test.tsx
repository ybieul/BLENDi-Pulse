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
jest.mock('../hooks/useUnits', () => ({
  useUnits: () => ({ unitSystem: 'metric', volumeUnit: 'ml', displayVolume: (ml: number) => `${ml} ml` }),
}));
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
jest.mock('../components/ui', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return { SkeletonLoader: () => <MockView /> };
});
// CP-N4.2 — o Progresso não usa mais as rotas antigas de água, suplementos e
// blends: se alguém voltar a chamá-las, o teste acusa.
const mockLegacyCall = jest.fn<void, [string]>();
jest.mock('../services/blendLog.service', () => ({
  getBlendHistory: () => {
    mockLegacyCall('blends');
    return Promise.resolve({ logs: [], page: 1, totalPages: 1 });
  },
}));
jest.mock('../services/hydration.service', () => ({
  getHydrationHistory: () => {
    mockLegacyCall('hydration');
    return Promise.resolve({ dailyHydrationTarget: 2500, summary: { totalMl: 0, averageDailyMl: 0 }, dailyBreakdown: [] });
  },
}));
jest.mock('../services/supplementLog.service', () => ({
  getSupplementHistory: () => {
    mockLegacyCall('supplements');
    return Promise.resolve({ summary: { averageAdherence: 0 }, history: [] });
  },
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
const onOpenDiet = jest.fn();
const onManageStack = jest.fn();
let client: QueryClient;

/** O servidor do CP-N4.1: grátis recebe cortado, com lockedBefore. */
function serve(day?: Parameters<typeof historyOf>[2], summary?: Partial<NutritionHistoryResponse['summary']>) {
  mockGetHistory.mockImplementation((from, to) => {
    const oldest = oldestFreeHistoryDate(TODAY);
    const cut = !mockIsPro && from < oldest;
    return Promise.resolve(historyOf(cut ? oldest : from, to, day, { summary, ...(cut ? { lockedBefore: oldest } : {}) }));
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
      <HistoryScreen
        onOpenDay={onOpenDay}
        onUnlockHistory={onUnlock}
        onOpenDiet={onOpenDiet}
        onManageStack={onManageStack}
      />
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
    for (const id of ['diet', 'water', 'supplements']) expect(screen.getByTestId(`progress-${id}`)).toBeTruthy();
    expect(mockLegacyCall).not.toHaveBeenCalled();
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

  it('dieta ativa e servidor antigo (sem dietAdherence): o 3º bloco é "—"', async () => {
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
    expect(mockLegacyCall).not.toHaveBeenCalled();
    for (const id of ['calories', 'macros', 'rhythm', 'diet', 'water', 'supplements']) expect(screen.getByTestId(`progress-locked-${id}`)).toBeTruthy();
    for (const id of ['summary', 'calories', 'macro-protein', 'diet', 'water', 'supplements']) expect(screen.queryByTestId(`progress-${id}`)).toBeNull();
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

// ─── CP-N4.2 — Minha dieta, Água e Suplementos ───────────────────────────────

const ADHERENCE = {
  daysWithDiet: 30,
  planned: 100,
  followed: 81,
  eaten: 70,
  partial: 11,
  deviated: 9,
  skipped: 6,
  unmarked: 4,
  followedPercent: 81,
  partialByFraction: [
    { fraction: 0.5, count: 7 },
    { fraction: 0.25, count: 4 },
  ],
  byMeal: [
    { mealId: 'breakfast', name: 'Café da manhã', planned: 30, followed: 27, percent: 90 },
    { mealId: 'lunch', name: 'Almoço', planned: 40, followed: 30, percent: 75 },
  ],
  orphanMarks: 2,
  offDayTypeMarks: 1,
};

function vitaminD(days = 30) {
  const since = addDays(TODAY, -11);
  const states = Array.from({ length: days }, (_, index) =>
    index < days - 12 ? 'notInStack' : index === days - 1 ? 'pending' : index % 4 === 0 ? 'missed' : 'taken',
  ) as Array<'notInStack' | 'pending' | 'missed' | 'taken'>;
  return { supplementId: 'vitd', name: 'Vitamina D', since, days: states, taken: 8, partial: 0, eligible: 11, currentStreak: 3 };
}

describe('CP-N4.2 — Minha dieta, Água e Suplementos', () => {
  it('ordem: as três seções vêm depois do Ritmo', async () => {
    await open();
    await screen.findByTestId('progress-summary');
    const order = writtenText();
    const at = (title: string) => order.indexOf(title);
    expect(at('Minha dieta')).toBeGreaterThan(at('Ritmo'));
    expect(at('Água')).toBeGreaterThan(at('Minha dieta'));
    expect(at('Suplementos')).toBeGreaterThan(at('Água'));
  });

  it('Minha dieta: rosca com "81%" seguida, cinco fatias, por refeição, blends e o 3º bloco', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    serve(undefined, { dietAdherence: ADHERENCE, blendCaloriesShare: 12.5 });
    await open();
    const donut = await screen.findByTestId('progress-diet-donut');
    expect(donut.props.accessibilityLabel).toBe('Dieta seguida em 81% de 100 refeições planejadas');
    expect(screen.getByTestId('progress-tile-diet')).toHaveTextContent('81%da dieta seguida');
    for (const slice of ['eaten', 'partial', 'deviated', 'skipped', 'unmarked']) {
      expect(screen.getByTestId(`progress-diet-slice-${slice}`)).toBeTruthy();
    }
    expect(screen.getByTestId('progress-diet-slice-partial')).toHaveTextContent(/¼ ×4 · ½ ×7/);
    fireEvent.press(screen.getByTestId('progress-diet-slice-skipped'));
    expect(screen.getByTestId('progress-diet-slice-skipped').props.accessibilityState).toMatchObject({ selected: true });
    expect(announce).toHaveBeenLastCalledWith('Pulei: 6%, 6 refeições');
    fireEvent.press(screen.getByTestId('progress-diet-meal-lunch'));
    expect(announce).toHaveBeenLastCalledWith('Almoço: 75% seguida, 30 de 40');
    expect(screen.getByTestId('progress-diet-meal-lunch')).toHaveTextContent(/30 de 40 vezes/);
    expect(screen.getByTestId('progress-diet-outside')).toHaveTextContent('3 marcações de refeições fora da dieta do dia não entram na conta.');
    expect(screen.getByTestId('progress-diet-blends').props.accessibilityLabel).toBe('13% das calorias do período vieram de blends');
  });

  it('Minha dieta: sem dieta, convite discreto que abre a dieta; sem blend, o bloco some', async () => {
    serve(undefined, { blendCaloriesShare: null });
    await open();
    expect(await screen.findByTestId('progress-diet-invite')).toBeTruthy();
    expect(screen.queryByTestId('progress-diet-blends')).toBeNull();
    expect(screen.getByTestId('progress-tile-complete')).toBeTruthy();
    fireEvent.press(screen.getByTestId('progress-diet-open'));
    expect(onOpenDiet).toHaveBeenCalledTimes(1);
  });

  it('Minha dieta: dieta só com metas pede para cadastrar as refeições', async () => {
    serve(undefined, { dietAdherence: { ...ADHERENCE, planned: 0, followed: 0, eaten: 0, partial: 0, deviated: 0, skipped: 0, unmarked: 0, followedPercent: null, partialByFraction: [], byMeal: [] } });
    await open();
    expect(await screen.findByTestId('progress-diet-goals-only')).toHaveTextContent(/Cadastrar refeições/);
  });

  it('Água: média grande, meta e dias na meta; tocar escolhe, tocar de novo abre o Diário', async () => {
    serve(date => ({ hydrationTotalMl: date === TODAY ? 0 : 2500 }));
    await open();
    const hero = await screen.findByTestId('progress-water-hero');
    expect(hero).toHaveTextContent(/2,5 L/);
    expect(hero).toHaveTextContent(/por dia, em média · meta 2,5 L · \d+ dias na meta/);
    const touch = screen.getByTestId('progress-water-touch');
    expect(touch.props.accessibilityRole).toBe('adjustable');
    fireEvent.press(touch, { nativeEvent: { locationX: 0, locationY: 10 } });
    expect(screen.getByTestId('progress-water-tooltip')).toHaveTextContent(/Dom 29/);
    fireEvent.press(touch, { nativeEvent: { locationX: 0, locationY: 10 } });
    expect(onOpenDay).toHaveBeenLastCalledWith('2026-11-29');
  });

  it('Água: sem registro no período, "—" e a frase que explica', async () => {
    serve(() => ({ hydrationTotalMl: 0 }));
    await open();
    expect(await screen.findByTestId('progress-water-hero')).toHaveTextContent(/Registre a água do dia/);
  });

  it('Suplementos: nome, "X de Y dias · N seguidos" e "desde" quando entrou no meio do período', async () => {
    serve(undefined, { supplements: { stackSize: 1, items: [vitaminD()] } });
    await open();
    const row = await screen.findByTestId('progress-supplement-vitd');
    expect(row).toHaveTextContent(/Vitamina D/);
    expect(row).toHaveTextContent(/desde 17 dez/);
    expect(row).toHaveTextContent(/8 de 11 dias · 3 seguidos/);
    expect(row.props.accessibilityLabel).toBe('Vitamina D: tomou em 8 de 11 dias · 3 seguidos · desde 17 dez');
    expect(screen.getByText('Cada ponto é um dia. Antes de entrar no seu stack, o dia não conta.')).toBeTruthy();
  });

  it('Suplementos: sem stack, convite; com stack e nada no período, aviso; os dois levam ao stack', async () => {
    serve(undefined, { supplements: { stackSize: 0, items: [] } });
    await open();
    expect(await screen.findByTestId('progress-supplements-invite')).toHaveTextContent(/Monte o seu stack/);
    fireEvent.press(screen.getByTestId('progress-supplements-manage'));
    expect(onManageStack).toHaveBeenCalledTimes(1);
    screen.unmount();
    client.clear();
    serve(undefined, { supplements: { stackSize: 2, items: [] } });
    await open();
    expect(await screen.findByTestId('progress-supplements-invite')).toHaveTextContent(/Nenhum suplemento do seu stack/);
  });

  it('ⓘ em cada seção nova, sem chave crua', async () => {
    serve(undefined, { dietAdherence: ADHERENCE, supplements: { stackSize: 1, items: [vitaminD()] } });
    await open();
    for (const name of ['progressDiet', 'progressWater', 'progressSupplements']) {
      fireEvent.press(await screen.findByTestId(`info-${name}`));
      expect(screen.getByText('O que mostra')).toBeTruthy();
      expect(writtenText()).not.toContain('{{');
      fireEvent.press(screen.getByTestId(`info-${name}-sheet-confirm`));
    }
  });

  it('em inglês: as seções novas não vazam português', async () => {
    await i18n.changeLanguage('en');
    serve(undefined, { dietAdherence: ADHERENCE, supplements: { stackSize: 1, items: [vitaminD()] } });
    await open();
    await screen.findByTestId('progress-diet-donut');
    expect(screen.getByText('My diet')).toBeTruthy();
    expect(screen.queryByText(/dias|seguida|refeições/)).toBeNull();
  });
});
