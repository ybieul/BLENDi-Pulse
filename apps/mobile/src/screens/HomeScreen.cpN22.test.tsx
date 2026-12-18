// CP-N2.2 — Home com o DIA INTEIRO: os anéis vêm de /nutrition/day de hoje com
// a meta do dia (a mesma query do Diário); dia que falha ou demora não
// esconde o resto da tela; "Registrar água" invalida o dia e avisa na falha.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { NutritionDayResponse } from '@blendi/shared';

jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../hooks/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }) }));
jest.mock('../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatDate: () => 'hoje' }) }));
let mockToday = '2026-12-14';
jest.mock('../hooks/useToday', () => ({ useToday: () => mockToday }));
jest.mock('../hooks/usePantryScanStatus', () => ({ usePantryScanStatus: () => ({ remaining: null }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ user: { name: 'Ana', unitSystem: 'metric' } }),
}));
jest.mock('../store/gamification.store', () => ({
  useGamificationStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ totalXP: 0, setTotalXP: jest.fn() }),
}));
jest.mock('../store/pulseAi.store', () => ({
  usePulseAIStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ setPendingProtocol: jest.fn() }),
}));
jest.mock('../config/api', () => ({
  api: { get: () => Promise.resolve({ data: { success: true, data: { user: { id: 'u1', name: 'Ana', goal: 'Muscle' } } } }) },
}));
jest.mock('../services/dailyMission.service', () => ({ getDailyMissions: () => Promise.resolve(null) }));
const mockGetNutritionDay = jest.fn();
jest.mock('../services/nutrition.service', () => ({
  getNutritionDay: (...args: unknown[]) => mockGetNutritionDay(...args) as unknown,
}));
const mockLogWater = jest.fn();
jest.mock('../services/hydration.service', () => ({
  HydrationServiceError: class extends Error { translationKey = 'errors.network.timeout'; },
  logWater: (...args: unknown[]) => mockLogWater(...args) as unknown,
}));
const mockHidden = new Set<string>();
jest.mock('../features/diary/diaryUndo', () => ({
  useHiddenDiaryKeys: () => mockHidden,
  diaryItemKey: ({ kind, id }: { kind: string; id: string }) => `${kind}:${id}`,
}));
const mockShowToast = jest.fn();
jest.mock('../utils/toast.utils', () => ({ showToast: (...args: unknown[]) => mockShowToast(...args) as unknown }));
jest.mock('../features/tutorial/TutorialAnchor', () => ({ TutorialAnchor: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('../features/tutorial/useTutorialScrollRef', () => ({ useTutorialScrollRef: () => ({ current: null }) }));
jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('../components/ui', () => ({ ProfileSkeleton: () => null, RecipeCardSkeleton: () => null, SkeletonLoader: () => null }));
jest.mock('../components/gamification/LevelDetailSheet', () => ({ LevelDetailSheet: () => null }));
jest.mock('../components/home/HomeGreetingHeader', () => ({ HomeGreetingHeader: () => null, LEVEL_PROGRESS_BAR_WIDTH: 100 }));
jest.mock('../components/home/QuickActionTrigger', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable } = require('react-native') as typeof import('react-native');
  return { QuickActionTrigger: ({ onLogWater }: { onLogWater: () => void }) => <Pressable testID="agua" onPress={() => void onLogWater()} /> };
});
jest.mock('../components/home/StreakBadge', () => ({ StreakBadge: () => null }));
jest.mock('../features/diet/today/TodayCard', () => ({ TodayCard: () => null }));
jest.mock('../components/home/QuickProtocolCards', () => ({ QuickProtocolCards: () => null }));
jest.mock('../components/home/DailyRecipeCard', () => ({ DailyRecipeCard: () => null }));
jest.mock('../components/home/PantryFridgeCard', () => ({ PantryFridgeCard: () => null }));
interface RingsProps { totals: object; targets: object; hydrationCurrent: number; hydrationTarget: number }
const mockRings = jest.fn<void, [RingsProps]>();
jest.mock('../components/home/GoalRingsSection', () => ({
  GoalRingsSection: (props: RingsProps) => {
    mockRings(props);
    return null;
  },
}));

import { HomeScreen } from './HomeScreen';

function makeDay(localDate: string): NutritionDayResponse {
  const food = { calories: 500, protein: 20, carbs: 60, fat: 15 };
  return {
    localDate,
    logs: [{ id: 'f1', status: 'eaten', totals: food }],
    totals: { calories: 1300, protein: 90, carbs: 120, fat: 40 },
    targets: { localDate, calories: 2000, protein: 150, carbs: 200, fat: 60, hydrationMl: 3000 },
    // CP-N3.4 (B6): o anel de calorias segue o hit do servidor.
    calorieGoal: { hit: false, range: { min: 1800, max: 2000 } },
    hydration: { totalMl: 750, targetMl: 3000, remainingMl: 2250, goalHit: false, entries: [] },
  } as unknown as NutritionDayResponse;
}

const clients: QueryClient[] = [];
function renderHome() {
  // gcTime infinito: sem temporizador de coleta segurando o Jest aberto.
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(queryClient);
  const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
  const ui = () => (
    <QueryClientProvider client={queryClient}>
      <HomeScreen navigation={{ navigate: jest.fn() } as never} route={{ key: 'h', name: 'Home' } as never} />
    </QueryClientProvider>
  );
  const utils = render(ui());
  return { invalidateSpy, rerender: () => utils.rerender(ui()) };
}
const lastRings = () => mockRings.mock.calls[mockRings.mock.calls.length - 1]?.[0];

beforeEach(() => {
  mockToday = '2026-12-14';
  mockHidden.clear();
  mockRings.mockReset();
  mockShowToast.mockReset();
  mockLogWater.mockReset().mockResolvedValue({});
  mockGetNutritionDay.mockReset().mockImplementation((date: string) => Promise.resolve(makeDay(date)));
});
afterEach(() => {
  clients.splice(0).forEach(client => client.clear());
});

describe('CP-N2.2 — Home com o dia inteiro', () => {
  it('anéis e água vêm de /nutrition/day de hoje, com a meta DO DIA', async () => {
    renderHome();
    await waitFor(() => expect(mockRings).toHaveBeenCalled());
    expect(mockGetNutritionDay).toHaveBeenCalledWith('2026-12-14');
    expect(lastRings()).toMatchObject({
      totals: { calories: 1300, protein: 90, carbs: 120, fat: 40 },
      targets: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
      hydrationCurrent: 750,
      hydrationTarget: 3000,
    });
  });

  it('registro sendo apagado no Diário já sai dos anéis', async () => {
    mockHidden.add('food:f1');
    renderHome();
    await waitFor(() => expect(mockRings).toHaveBeenCalled());
    expect(lastRings()?.totals).toEqual({ calories: 800, protein: 70, carbs: 60, fat: 25 });
  });

  it('virada da meia-noite: busca o dia novo; só os anéis esperam, o resto fica', async () => {
    const { rerender } = renderHome();
    await waitFor(() => expect(mockRings).toHaveBeenCalled());
    mockGetNutritionDay.mockImplementation(() => new Promise(() => undefined));
    mockToday = '2026-12-15';
    rerender();
    await waitFor(() => expect(mockGetNutritionDay).toHaveBeenLastCalledWith('2026-12-15'));
    expect(screen.getByTestId('home-rings-loading')).toBeTruthy();
    expect(screen.getByTestId('agua')).toBeTruthy();
  });

  it('o dia não carregou: aviso com "tentar de novo" no lugar dos anéis, resto da tela de pé', async () => {
    mockGetNutritionDay.mockRejectedValue(new Error('x'));
    renderHome();
    await waitFor(() => expect(screen.getByTestId('home-rings-error')).toBeTruthy(), { timeout: 4000 });
    expect(screen.getByTestId('agua')).toBeTruthy();
    mockGetNutritionDay.mockImplementation((date: string) => Promise.resolve(makeDay(date)));
    fireEvent.press(screen.getByText('common.actions.retry'));
    await waitFor(() => expect(mockRings).toHaveBeenCalled());
  });

  it('"Registrar água" invalida o dia; falha avisa em vez de sumir calada', async () => {
    const { invalidateSpy } = renderHome();
    await waitFor(() => expect(screen.getByTestId('agua')).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByTestId('agua')); await Promise.resolve(); });
    const [amount, ids] = (mockLogWater.mock.calls as Array<[number, { localDate: string }]>)[0] ?? [];
    expect(amount).toBe(250);
    const keys = invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(expect.arrayContaining([['nutritionDay', ids?.localDate], ['hydrationHistory'], ['dailyMissions']]));

    invalidateSpy.mockClear();
    mockLogWater.mockRejectedValue(new Error('x'));
    await act(async () => { fireEvent.press(screen.getByTestId('agua')); await Promise.resolve(); });
    expect(mockShowToast).toHaveBeenCalledWith('errors.network.server');
    expect(invalidateSpy).not.toHaveBeenCalled();
  });
});
