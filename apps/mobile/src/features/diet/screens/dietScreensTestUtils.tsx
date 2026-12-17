// apps/mobile/src/features/diet/screens/dietScreensTestUtils.tsx
// CP-N3.2 — Apoio aos testes das telas do agente B (FoodPicker, Meus
// alimentos, refeições salvas): alimentos de exemplo, navegação falsa e
// render com um QueryClient novo por teste. Não é teste (não roda sozinho).

import type { ReactElement } from 'react';
import { render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SavedMealResponse, UserFoodResponse } from '@blendi/shared';

const STAMP = '2026-12-16T12:00:00.000Z';

/** Alimento por 100 g, sem densidade e sem peso de unidade (só g/oz e porções em g). */
export function foodFixture(overrides: Partial<UserFoodResponse> = {}): UserFoodResponse {
  return {
    id: 'a'.repeat(24),
    name: 'Arroz',
    brand: null,
    base: 'per_100g',
    calories: 130,
    protein: 2.7,
    carbs: 28,
    fat: 0.3,
    unitWeightGrams: null,
    densityGPerMl: null,
    servings: [],
    state: null,
    origin: 'manual',
    aiSuggested: false,
    archivedAt: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export function savedMealFixture(overrides: Partial<SavedMealResponse> = {}): SavedMealResponse {
  const food = foodFixture();
  return {
    id: 'c'.repeat(24),
    name: 'Almoço de sempre',
    mealSlot: 'lunch',
    items: [
      {
        kind: 'food',
        id: null,
        userFoodId: food.id,
        quantity: 150,
        unit: 'g',
        servingId: null,
        food: { name: food.name, brand: null, base: food.base, archived: false },
        nutrients: { calories: 195, protein: 4.1, carbs: 42, fat: 0.5 },
        resolvedGrams: 150,
        resolvedMl: null,
        unresolved: null,
      },
    ],
    totals: { calories: 195, protein: 4.1, carbs: 42, fat: 0.5 },
    unresolvedCount: 0,
    hasArchivedFood: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export function listResponse<T>(items: T[], key: 'userFoods' | 'savedMeals', total = items.length) {
  return { [key]: items, page: 1, limit: Math.max(items.length, 1), total, totalPages: total > 0 ? 1 : 0 };
}

export interface FakeNavigation {
  navigate: jest.Mock;
  goBack: jest.Mock;
  setParams: jest.Mock;
  dispatch: jest.Mock;
  addListener: jest.Mock;
  getState: jest.Mock;
}

export function makeNavigation(routeNames: string[] = []): FakeNavigation {
  return {
    navigate: jest.fn(),
    goBack: jest.fn(),
    setParams: jest.fn(),
    dispatch: jest.fn(),
    addListener: jest.fn(() => () => undefined),
    getState: jest.fn(() => ({ routes: routeNames.map(name => ({ name })) })),
  };
}

export function renderWithClient(ui: ReactElement) {
  const queryClient = new QueryClient({
    // gcTime Infinity: sem timer de coleta pendurado (senão o jest não termina).
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } },
  });
  const view = render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  return {
    ...view,
    queryClient,
    rerenderWithClient: (next: ReactElement) => view.rerender(<QueryClientProvider client={queryClient}>{next}</QueryClientProvider>),
  };
}
