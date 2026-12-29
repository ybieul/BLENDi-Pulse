// CP-R1 — "+" redesenhado: "Copiar de outro dia" e a cota nas opções.
//   • grátis: cadeado; o toque fecha a folha e, depois da descida, abre o
//     paywall 'pro_feature' (o mesmo do Diário) — nada vai à API, nenhum evento;
//   • Pro: fecha a folha e SÓ DEPOIS abre o mesmo seletor de dias do Diário
//     ("Copiar de qual dia?", sem o dia da folha); escolher copia o dia
//     escolhido PARA o dia da folha pelo POST /food-logs/copy de sempre;
//   • Meus alimentos / Refeições salvas: "N de M" (cota do grátis) quando a
//     contagem chegou; no Pro, o texto de sempre;
//   • a folha desenha nos dois temas com a paleta do kit.
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
let mockTheme: 'light' | 'dark' = 'light';
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors, darkColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => (mockTheme === 'dark' ? darkColors : lightColors) };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('../../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatDate: (date: string) => date }) }));
jest.mock('../../store/auth.store', () => {
  const state = { user: { id: 'u1', timezone: 'America/Sao_Paulo', unitSystem: 'metric', blendiModel: 'ProPlus', blendiOwnership: 'blendi' } };
  const useAuthStore = (selector: (value: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
jest.mock('../../store/network.store', () => {
  const state = () => ({ isConnected: true, isInternetReachable: true });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  useNetworkStore.getState = state;
  return { useNetworkStore };
});
let mockIsPro = false;
jest.mock('../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro, invalidateProStatus: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({}),
}));
jest.mock('../../config/api', () => ({ api: {} }));
jest.mock('../diet/api/userFoods.service', () => ({ listUserFoods: jest.fn(), getUserFood: jest.fn() }));
jest.mock('../diet/api/savedMeals.service', () => ({ listSavedMeals: jest.fn(), getSavedMeal: jest.fn() }));
const mockCopyFoodLogs = jest.fn();
jest.mock('../../services/nutrition.service', () => ({
  copyFoodLogs: (...args: unknown[]) => mockCopyFoodLogs(...args) as unknown,
}));
const mockTrackEvent = jest.fn();
jest.mock('../../services/analytics.service', () => ({ trackEvent: (...args: unknown[]) => mockTrackEvent(...args) as unknown }));
jest.mock('../../utils/toast.events', () => ({ showToast: jest.fn(), dismissToastByKey: jest.fn() }));
jest.mock('../diet/marking/useDietDay', () => ({
  ...jest.requireActual<object>('../diet/marking/useDietDay'),
  useDietDayView: () => ({ status: 'noDiet', view: null, plan: null, refetch: jest.fn() }),
}));
jest.mock('../diet/marking/useDietMealMarker', () => ({
  useDietMealMarker: () => ({ tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() }),
}));

import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { FREE_SAVED_MEALS, FREE_USER_FOODS, darkColors, lightColors, type LocalDate } from '@blendi/shared';

import { SHEET_CLOSE_MS } from '../../utils/sheetTiming';
import { listSavedMeals } from '../diet/api/savedMeals.service';
import { listUserFoods } from '../diet/api/userFoods.service';
import { renderWithClient } from '../diet/screens/dietScreensTestUtils';
import { RegisterSheet } from './RegisterSheet';
import type { RegisterSession } from './RegisterProvider';

const TODAY = '2026-12-16' as LocalDate;
const YESTERDAY = '2026-12-15' as LocalDate;
const listFoodsMock = listUserFoods as jest.MockedFunction<typeof listUserFoods>;
const listMealsMock = listSavedMeals as jest.MockedFunction<typeof listSavedMeals>;
const onOpenCopyPaywall = jest.fn();

function Harness() {
  const [session, setSession] = useState<RegisterSession | null>({ id: 'session-1', initialStep: 'menu', localDate: TODAY, mealSlot: 'lunch' });
  return (
    <RegisterSheet
      session={session}
      onClose={() => setSession(null)}
      onSelectBlend={jest.fn()}
      onOpenDietScreen={jest.fn()}
      onOpenCopyPaywall={onOpenCopyPaywall}
    />
  );
}

const afterSheetCloses = () => act(() => new Promise<void>(done => setTimeout(done, SHEET_CLOSE_MS + 50)));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsPro = false;
  mockTheme = 'light';
  listFoodsMock.mockResolvedValue({ items: [], total: 12, page: 1, limit: 1 } as never);
  listMealsMock.mockResolvedValue({ items: [], total: 1, page: 1, limit: 1 } as never);
  mockCopyFoodLogs.mockResolvedValue({ count: 2 });
});

describe('CP-R1 — "Copiar de outro dia" no "+"', () => {
  it('grátis: cadeado; fecha a folha e só depois abre o paywall, sem API nem evento', async () => {
    renderWithClient(<Harness />);
    const option = screen.getByTestId('register-copy-day');
    expect(String(option.props.accessibilityLabel)).toContain('copy.proLocked');
    fireEvent.press(option);
    expect(screen.queryByTestId('register-sheet')).toBeNull();
    expect(onOpenCopyPaywall).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(onOpenCopyPaywall).toHaveBeenCalledTimes(1);
    expect(mockCopyFoodLogs).not.toHaveBeenCalled();
    expect(mockTrackEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('copy-day-picker')).toBeNull();
  });

  it('Pro: seletor depois da descida, sem o dia da folha; copia DO dia escolhido PARA o dia da folha', async () => {
    mockIsPro = true;
    renderWithClient(<Harness />);
    const option = screen.getByTestId('register-copy-day');
    expect(String(option.props.accessibilityLabel)).not.toContain('copy.proLocked');
    fireEvent.press(option);
    expect(screen.queryByTestId('copy-day-picker')).toBeNull();
    await afterSheetCloses();
    expect(screen.getByTestId('copy-day-picker')).toBeTruthy();
    expect(screen.getByText('copy.pickSourceTitle')).toBeTruthy();
    expect(screen.queryByTestId(`copy-day-${TODAY}`)).toBeNull();
    fireEvent.press(screen.getByTestId(`copy-day-${YESTERDAY}`));
    await waitFor(() => expect(mockCopyFoodLogs).toHaveBeenCalledTimes(1));
    expect(mockCopyFoodLogs).toHaveBeenCalledWith(expect.objectContaining({ fromDate: YESTERDAY, toDate: TODAY }));
    expect(mockTrackEvent).toHaveBeenCalledWith('meal_logged', { source: 'copy', entry: 'register' });
    expect(onOpenCopyPaywall).not.toHaveBeenCalled();
    expect(screen.queryByTestId('copy-day-picker')).toBeNull();
  });

  it('Pro: cancelar o seletor não copia nada', async () => {
    mockIsPro = true;
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-copy-day'));
    await afterSheetCloses();
    fireEvent.press(screen.getByText('copy.cancel'));
    expect(screen.queryByTestId('copy-day-picker')).toBeNull();
    expect(mockCopyFoodLogs).not.toHaveBeenCalled();
  });
});

describe('CP-R1 — cota nas opções do "+"', () => {
  it('grátis: "N de M" com o limite do shared', async () => {
    renderWithClient(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId('register-subtitle-userFood').props.children).toBe(
        `dietLists.quotaFree ${JSON.stringify({ used: '12', max: String(FREE_USER_FOODS) })}`,
      ),
    );
    expect(screen.getByTestId('register-subtitle-savedMeal').props.children).toBe(
      `dietLists.quotaFree ${JSON.stringify({ used: '1', max: String(FREE_SAVED_MEALS) })}`,
    );
  });

  it('Pro: sem cota, o texto de sempre', async () => {
    mockIsPro = true;
    renderWithClient(<Harness />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('register-subtitle-userFood').props.children).toBe('register.userFood.subtitle');
    expect(screen.getByTestId('register-subtitle-savedMeal').props.children).toBe('register.savedMeal.subtitle');
  });
});

describe('CP-R1 — folha nos dois temas', () => {
  it.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as const)('%s: fundo da folha e opção em grade da paleta do kit', (theme, colors) => {
    mockTheme = theme;
    renderWithClient(<Harness />);
    expect(StyleSheet.flatten(screen.getByTestId('register-sheet').props.style)).toMatchObject({
      backgroundColor: colors.surface.sheet,
    });
    const tile = screen.getByTestId('register-option-quick');
    const style = StyleSheet.flatten(
      (typeof tile.props.style === 'function' ? (tile.props.style as (state: { pressed: boolean }) => unknown)({ pressed: false }) : tile.props.style) as never,
    ) as { backgroundColor?: string };
    expect(style.backgroundColor).toBe(colors.surface.sheetTile);
  });
});
