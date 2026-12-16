// CP-N2.2 — Volta do segundo plano: o hoje e o dia aberto são relidos, mesmo
// dentro do prazo do cache; 'inactive' sozinho e as outras queries, não.
// CP-N2.3a — junto com o dia, o stack de suplementos de hoje e as missões do
// dia (chave sem data); as missões também na virada do dia com o app aberto.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';

const mockGetNutritionDay = jest.fn((localDate: string) => Promise.resolve({ localDate }));
jest.mock('../services/nutrition.service', () => ({
  getNutritionDay: (localDate: string) => mockGetNutritionDay(localDate),
}));

let mockToday = '2026-12-14';
const mockTodayListeners = new Set<() => void>();
jest.mock('./useToday', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const React = require('react') as typeof import('react');
  return {
    useToday: () =>
      React.useSyncExternalStore(
        (listener: () => void) => {
          mockTodayListeners.add(listener);
          return () => mockTodayListeners.delete(listener);
        },
        () => mockToday,
      ),
  };
});

import { useNutritionDay } from './useNutritionDay';
import { useNutritionDayForegroundRefresh } from './useNutritionDayForegroundRefresh';

const listeners = new Set<(state: AppStateStatus) => void>();
const emit = (...states: AppStateStatus[]) =>
  act(async () => {
    for (const state of states) listeners.forEach(listener => listener(state));
    await Promise.resolve();
  });
const otherFetch = jest.fn(() => Promise.resolve(1));
const stackFetch = jest.fn(() => Promise.resolve([]));
const missionsFetch = jest.fn(() => Promise.resolve({ missions: [] }));
let client: QueryClient;

async function renderBothDays() {
  const view = renderHook(
    () => {
      useNutritionDayForegroundRefresh(client);
      useNutritionDay('2026-12-14' as never); // Home
      useNutritionDay('2026-12-10' as never); // Diário num dia passado
      useQuery({ queryKey: ['favorites'], queryFn: otherFetch });
      useQuery({ queryKey: ['supplementStack', '2026-12-14'], queryFn: stackFetch, staleTime: 60_000 });
      useQuery({ queryKey: ['dailyMissions'], queryFn: missionsFetch, staleTime: 60_000 });
    },
    { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> },
  );
  await waitFor(() => expect(mockGetNutritionDay).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  mockGetNutritionDay.mockClear();
  otherFetch.mockClear();
  stackFetch.mockClear();
  missionsFetch.mockClear();
  return view;
}

beforeEach(() => {
  mockToday = '2026-12-14';
  mockTodayListeners.clear();
  listeners.clear();
  mockGetNutritionDay.mockClear();
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  });
});
afterEach(() => client.clear());

it('volta do segundo plano: relê hoje e o dia aberto, e mais nada', async () => {
  await renderBothDays();
  await emit('inactive', 'background', 'inactive', 'active');
  await waitFor(() => expect(mockGetNutritionDay).toHaveBeenCalledTimes(2));
  expect(mockGetNutritionDay.mock.calls.map(([day]) => day).sort()).toEqual(['2026-12-10', '2026-12-14']);
  expect(otherFetch).not.toHaveBeenCalled();
  await waitFor(() => expect(stackFetch).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(missionsFetch).toHaveBeenCalledTimes(1));
});

it('virada do dia com o app aberto: relê as missões (chave sem data)', async () => {
  await renderBothDays();
  await act(async () => {
    mockToday = '2026-12-15';
    mockTodayListeners.forEach(listener => listener());
    await Promise.resolve();
  });
  await waitFor(() => expect(missionsFetch).toHaveBeenCalledTimes(1));
  expect(otherFetch).not.toHaveBeenCalled();
});

it('Central de Controle ou alerta (só inactive) não relê', async () => {
  await renderBothDays();
  await emit('inactive', 'active');
  expect(mockGetNutritionDay).not.toHaveBeenCalled();
  expect(stackFetch).not.toHaveBeenCalled();
  expect(missionsFetch).not.toHaveBeenCalled();
});

it('ao desmontar, para de ouvir', async () => {
  const { unmount } = await renderBothDays();
  unmount();
  expect(listeners.size).toBe(0);
});
