// CP-N3.2 (Tarefa 5) — Meus alimentos: cota do grátis ("N de FREE_USER_FOODS")
// e do Pro (sem cota), ex-Pro acima do limite (criar → paywall
// quota_exhausted, mas abrir/editar normal), arquivar com Desfazer (o DELETE
// só sai depois da janela) e confirmação quando o alimento está na dieta ativa.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: 'en',
  }),
}));
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { timezone: string; unitSystem: string } }) => unknown) =>
    selector({ user: { timezone: 'America/Sao_Paulo', unitSystem: 'metric' } }),
}));
const mockIsPro = jest.fn(() => false);
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro(), invalidateProStatus: jest.fn() }));
const mockOpenPaywall = jest.fn<void, unknown[]>();
jest.mock('../../../utils/paywall.utils', () => ({ openPaywall: (...args: unknown[]) => {
    mockOpenPaywall(...args);
  },
}));
const mockShowToast = jest.fn<void, [unknown]>();
jest.mock('../../../utils/toast.events', () => ({
  showToast: (options: unknown) => {
    mockShowToast(options);
  },
  dismissToastByKey: jest.fn(),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({}),
}));
jest.mock('../hooks/useRequireOnline', () => ({
  useRequireOnline: () => () => true,
  useIsOnline: () => true,
  isDietOffline: () => false,
}));
const mockDietPlan = jest.fn<{ data: unknown }, []>(() => ({ data: null }));
jest.mock('../hooks/useDietPlan', () => ({ useDietPlan: () => mockDietPlan() }));
jest.mock('../../../config/api', () => ({ api: {} }));
// dietUndo usa o i18n fora do React (rótulo "Desfazer"): chave crua basta aqui.
jest.mock('../../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../api/userFoods.service', () => ({
  listUserFoods: jest.fn(),
  getUserFood: jest.fn(),
  createUserFood: jest.fn(),
  updateUserFood: jest.fn(),
  archiveUserFood: jest.fn(),
}));

import { Alert, type AlertButton } from 'react-native';
import type { InfiniteData } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { DIET_LIST_MIN_LENGTH, FREE_USER_FOODS, type UserFoodListResponse } from '@blendi/shared';

import type { TrackStackScreenProps } from '../../../navigation/types';
import { archiveUserFood, listUserFoods, type UserFoodListParams } from '../api/userFoods.service';
import { flushDietDeletions, resetDietUndoForTests } from '../hooks/dietUndo';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { foodFixture, listResponse, makeNavigation, renderWithClient } from './dietScreensTestUtils';
import { UserFoodsScreen } from './UserFoodsScreen';

const listMock = listUserFoods as jest.MockedFunction<typeof listUserFoods>;
const archiveMock = archiveUserFood as jest.MockedFunction<typeof archiveUserFood>;
const RICE = foodFixture();

function mockCount(count: number) {
  listMock.mockImplementation((params: UserFoodListParams = {}) =>
    Promise.resolve(
      (params.limit === DIET_LIST_MIN_LENGTH ? listResponse([], 'userFoods', count) : listResponse([RICE], 'userFoods')) as UserFoodListResponse,
    ),
  );
}

function renderList() {
  const navigation = makeNavigation();
  const props = { navigation, route: { key: 'ufs', name: 'UserFoods' } } as unknown as TrackStackScreenProps<'UserFoods'>;
  return { ...renderWithClient(<UserFoodsScreen {...props} />), navigation };
}

const quotaText = () => String(screen.getByTestId('user-foods-quota-text').props.children);

beforeEach(() => {
  jest.clearAllMocks();
  resetDietUndoForTests();
  mockIsPro.mockReturnValue(false);
  mockDietPlan.mockReturnValue({ data: null });
  mockCount(12);
});

afterEach(() => resetDietUndoForTests());

describe('CP-N3.2 — Meus alimentos: cota', () => {
  it('grátis: "N de FREE_USER_FOODS" e criar abre o formulário', async () => {
    const { navigation } = renderList();
    await waitFor(() => expect(quotaText()).toBe(`userFoods.quotaFree ${JSON.stringify({ used: '12', max: String(FREE_USER_FOODS) })}`));
    fireEvent.press(screen.getByTestId('user-foods-create'));
    expect(navigation.navigate).toHaveBeenCalledWith('UserFoodForm');
    expect(mockOpenPaywall).not.toHaveBeenCalled();
  });

  it('Pro: sem linha de cota e criar livre', async () => {
    mockIsPro.mockReturnValue(true);
    mockCount(FREE_USER_FOODS + 30);
    const { navigation } = renderList();
    await waitFor(() => expect(screen.getByTestId(`user-foods-item-${RICE.id}`)).toBeTruthy());
    expect(screen.queryByTestId('user-foods-quota')).toBeNull();
    fireEvent.press(screen.getByTestId('user-foods-create'));
    expect(navigation.navigate).toHaveBeenCalledWith('UserFoodForm');
  });

  it('ex-Pro acima do limite: texto próprio; criar → paywall quota_exhausted; editar normal', async () => {
    mockCount(FREE_USER_FOODS + 30);
    const { navigation } = renderList();
    await waitFor(() => expect(quotaText()).toContain('userFoods.quotaOver'));
    fireEvent.press(screen.getByTestId('user-foods-create'));
    expect(mockOpenPaywall).toHaveBeenCalledWith(expect.anything(), 'quota_exhausted');
    expect(navigation.navigate).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.getByTestId(`user-foods-item-${RICE.id}-open`)).toBeTruthy());
    fireEvent.press(screen.getByTestId(`user-foods-item-${RICE.id}-open`));
    expect(navigation.navigate).toHaveBeenCalledWith('UserFoodForm', { userFoodId: RICE.id });
  });
});

describe('CP-N3.2 — Meus alimentos: arquivar com Desfazer', () => {
  it('fora da dieta: some na hora, Desfazer traz de volta e nada vai ao servidor', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert');
    renderList();
    await waitFor(() => expect(screen.getByTestId(`user-foods-item-${RICE.id}-archive`)).toBeTruthy());
    fireEvent.press(screen.getByTestId(`user-foods-item-${RICE.id}-archive`));
    expect(alertSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId(`user-foods-item-${RICE.id}`)).toBeNull();

    const toast = mockShowToast.mock.calls[0][0] as { message: string; action: { onPress: () => void } };
    expect(toast.message).toBe('userFoods.archived');
    act(() => toast.action.onPress());
    expect(screen.getByTestId(`user-foods-item-${RICE.id}`)).toBeTruthy();
    expect(archiveMock).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it('na dieta ativa: confirma ("continua na dieta, mas some daqui") antes de arquivar', async () => {
    mockDietPlan.mockReturnValue({
      data: { meals: [{ options: [{ items: [{ kind: 'food', userFoodId: RICE.id, servingId: null }] }] }] },
    });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    renderList();
    await waitFor(() => expect(screen.getByTestId(`user-foods-item-${RICE.id}-archive`)).toBeTruthy());
    fireEvent.press(screen.getByTestId(`user-foods-item-${RICE.id}-archive`));
    expect(alertSpy).toHaveBeenCalledWith('userFoods.archiveInDietTitle', 'userFoods.archiveInDietMessage', expect.any(Array));
    // Ainda na lista até confirmar.
    expect(screen.getByTestId(`user-foods-item-${RICE.id}`)).toBeTruthy();

    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    act(() => buttons.find(button => button.style === 'destructive')?.onPress?.());
    expect(screen.queryByTestId(`user-foods-item-${RICE.id}`)).toBeNull();
    expect(mockShowToast).toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});

describe('CP-N3.2 (correções) — cota e Desfazer', () => {
  it('B3: grátis no limite arquiva um (DELETE ainda pendente) e "+ Novo" abre o formulário, sem paywall', async () => {
    mockCount(FREE_USER_FOODS);
    const { navigation } = renderList();
    await waitFor(() => expect(screen.getByTestId(`user-foods-item-${RICE.id}-archive`)).toBeTruthy());
    await waitFor(() => expect(quotaText()).toContain(`"used":"${FREE_USER_FOODS}"`));

    fireEvent.press(screen.getByTestId(`user-foods-item-${RICE.id}-archive`));
    expect(archiveMock).not.toHaveBeenCalled();
    await waitFor(() => expect(quotaText()).toContain(`"used":"${FREE_USER_FOODS - 1}"`));

    fireEvent.press(screen.getByTestId('user-foods-create'));
    expect(mockOpenPaywall).not.toHaveBeenCalled();
    expect(navigation.navigate).toHaveBeenCalledWith('UserFoodForm');
  });

  it('B4: depois do DELETE efetivo o item sai de TODAS as listas do cache (também as inativas) e a contagem desconta', async () => {
    archiveMock.mockResolvedValue(undefined);
    const { queryClient } = renderList();
    await waitFor(() => expect(screen.getByTestId(`user-foods-item-${RICE.id}-archive`)).toBeTruthy());
    // Uma busca antiga (lista inativa) com o mesmo alimento.
    const staleKey = dietQueryKeys.userFoodsInfinite('arroz');
    queryClient.setQueryData<InfiniteData<UserFoodListResponse>>(staleKey, {
      pages: [listResponse([RICE], 'userFoods') as UserFoodListResponse],
      pageParams: [1],
    });
    // Depois do DELETE o servidor já não tem o alimento (11 ativos); a lista
    // INATIVA não é relida (refetch só das ativas) — sem a correção, ela
    // guardava o alimento e ele reaparecia ao reabrir a busca.
    listMock.mockImplementation((params: UserFoodListParams = {}) =>
      Promise.resolve(listResponse<typeof RICE>([], 'userFoods', params.limit === DIET_LIST_MIN_LENGTH ? 11 : 0) as unknown as UserFoodListResponse),
    );

    fireEvent.press(screen.getByTestId(`user-foods-item-${RICE.id}-archive`));
    await act(async () => {
      await flushDietDeletions();
    });

    expect(archiveMock).toHaveBeenCalledWith(RICE.id);
    const stale = queryClient.getQueryData<InfiniteData<UserFoodListResponse>>(staleKey);
    expect(stale?.pages[0].userFoods).toEqual([]);
    const active = queryClient.getQueryData<InfiniteData<UserFoodListResponse>>(dietQueryKeys.userFoodsInfinite(''));
    expect(active?.pages.flatMap(page => page.userFoods.map(food => food.id))).not.toContain(RICE.id);
    expect(queryClient.getQueryData<UserFoodListResponse>(dietQueryKeys.userFoodsCount)?.total).toBe(11);
    // Deixou de ser escondido e mesmo assim não voltou.
    expect(screen.queryByTestId(`user-foods-item-${RICE.id}`)).toBeNull();
  });
});
