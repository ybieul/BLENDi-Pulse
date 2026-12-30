// CP-R9 · Fase 1 — Listas de compras no kit, nos dois temas, com o
// comportamento de antes travado: criar (nome aparado, navega para a lista),
// limite do grátis (paywall com gatilho), "…" com rótulo e irmão do cartão;
// no detalhe, marcar online e offline (fila + aviso), apagar com rótulo,
// adicionar item e as seções na ordem "Comprar" → "No carrinho".
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { darkColors, lightColors, type ShoppingListDetail } from '@blendi/shared';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatDate: () => '30/12' }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../components/dataviz/RadialGlow', () => ({ ScreenGlow: () => null }));

let mockOnline = true;
jest.mock('../store/network.store', () => ({
  useNetworkStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ isConnected: mockOnline, isInternetReachable: mockOnline }),
}));
const mockShowToast = jest.fn<void, [string]>();
jest.mock('../utils/toast.utils', () => ({
  showToast: (message: string) => {
    mockShowToast(message);
  },
}));
const mockMarkDirty = jest.fn<void, [string]>();
jest.mock('../utils/shoppingListSync.utils', () => ({
  markListDirty: (id: string) => {
    mockMarkDirty(id);
  },
}));

const mockList = { id: 'l1', name: 'Mercado', pendingItems: 2, totalItems: 3, isArchived: false, updatedAt: '2026-12-30T10:00:00.000Z' };
let mockLists: { lists: (typeof mockList)[]; canCreateMore: boolean } = { lists: [mockList], canCreateMore: true };
const mockCreateList = jest.fn<Promise<unknown>, [string]>();
const mockToggle = jest.fn<Promise<unknown>, [string, string]>();
const mockUpdateItems = jest.fn<Promise<unknown>, [string, unknown]>();
const mockDetail = {
  ...mockList,
  items: [
    { itemId: 'a', name: 'Banana', quantity: '6', checked: false, addedAt: '2026-12-29T10:00:00.000Z', source: 'manual' },
    { itemId: 'b', name: 'Aveia', quantity: '', checked: true, addedAt: '2026-12-28T10:00:00.000Z', source: 'manual' },
    { itemId: 'c', name: 'Leite', quantity: '1 L', checked: false, addedAt: '2026-12-30T10:00:00.000Z', source: 'manual' },
  ],
} as unknown as ShoppingListDetail;
jest.mock('../services/shoppingList.service', () => ({
  getLists: () => Promise.resolve(mockLists),
  getArchivedLists: () => Promise.resolve([]),
  getListById: () => Promise.resolve(mockDetail),
  createList: (name: string) => mockCreateList(name),
  deleteList: jest.fn(),
  updateList: jest.fn(),
  toggleItemCheck: (listId: string, itemId: string) => mockToggle(listId, itemId),
  updateItems: (listId: string, items: unknown) => mockUpdateItems(listId, items),
  clearCheckedItems: jest.fn(),
  ShoppingListServiceError: class extends Error {},
}));
jest.mock('../components/shoppingList/ImportFromFavoritesSheet', () => ({ ImportFromFavoritesSheet: () => null }));

import { ShoppingListsScreen } from './ShoppingListsScreen';
import { ShoppingListDetailScreen } from './ShoppingListDetailScreen';

const flat = (style: unknown): Record<string, unknown> =>
  typeof style === 'function' ? {} : ((StyleSheet.flatten(style) as Record<string, unknown> | undefined) ?? {});

function withClient(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  return { client, ...render(<QueryClientProvider client={client}>{node}</QueryClientProvider>) };
}

function listsNavigation() {
  const upgrade = jest.fn();
  const navigation = { navigate: jest.fn(), getParent: () => ({ getParent: () => ({ navigate: upgrade }) }) };
  return { navigation, upgrade };
}

beforeEach(() => {
  mockOnline = true;
  mockLists = { lists: [mockList], canCreateMore: true };
  jest.clearAllMocks();
});

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('CP-R9 — listas de compras no tema %s', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('cartão do kit; o "…" é irmão do cartão, com rótulo falado com o nome', async () => {
    const { navigation } = listsNavigation();
    const { client } = withClient(<ShoppingListsScreen navigation={navigation as never} />);
    const card = await screen.findByTestId('shopping-list-card-l1');
    expect(flat(card.props.style).backgroundColor).toBe(colors.dataviz.card);
    const open = within(card).getByTestId('shopping-list-open-l1');
    expect(within(open).queryByTestId('shopping-list-options-l1')).toBeNull();
    expect(screen.getByTestId('shopping-list-options-l1').props.accessibilityLabel).toBe(
      `shoppingList.optionsA11y ${JSON.stringify({ name: 'Mercado' })}`,
    );
    fireEvent.press(open);
    expect(navigation.navigate).toHaveBeenCalledWith('ShoppingListDetail', { listId: 'l1', listName: 'Mercado' });
    client.clear();
  });

  it('criar: folha do kit com o campo; confirma com o nome aparado e abre a lista nova', async () => {
    mockCreateList.mockResolvedValue({ id: 'n1', name: 'Feira' });
    const { navigation } = listsNavigation();
    const { client } = withClient(<ShoppingListsScreen navigation={navigation as never} />);
    await screen.findByTestId('shopping-list-card-l1');
    fireEvent.press(screen.getByTestId('shopping-lists-add'));
    const sheet = screen.getByTestId('shopping-list-name-sheet');
    expect(flat(sheet.props.style).backgroundColor).toBe(colors.surface.sheet);
    expect(screen.getByTestId('shopping-list-name-confirm')).toBeDisabled();
    fireEvent.changeText(screen.getByTestId('shopping-list-name-input'), '  Feira  ');
    fireEvent.press(screen.getByTestId('shopping-list-name-confirm'));
    await waitFor(() => expect(mockCreateList).toHaveBeenCalledWith('Feira'));
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith('ShoppingListDetail', { listId: 'n1', listName: 'Feira' }));
    client.clear();
  });

  it('grátis no limite: o "+" abre o paywall com o gatilho, sem folha', async () => {
    mockLists = { lists: [mockList], canCreateMore: false };
    const { navigation, upgrade } = listsNavigation();
    const { client } = withClient(<ShoppingListsScreen navigation={navigation as never} />);
    await screen.findByTestId('shopping-list-card-l1');
    fireEvent.press(screen.getByTestId('shopping-lists-add'));
    expect(upgrade).toHaveBeenCalledWith('Upgrade', { trigger: 'quota_exhausted' });
    expect(screen.queryByTestId('shopping-list-name-sheet')).toBeNull();
    client.clear();
  });

  it('vazio: estado do kit com "Criar minha primeira lista"', async () => {
    mockLists = { lists: [], canCreateMore: true };
    const { navigation } = listsNavigation();
    const { client } = withClient(<ShoppingListsScreen navigation={navigation as never} />);
    expect(await screen.findByTestId('shopping-lists-empty')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'shoppingList.createFirst' })).toBeTruthy();
    client.clear();
  });

  describe('detalhe', () => {
    const route = { key: 'k', name: 'ShoppingListDetail', params: { listId: 'l1', listName: 'Mercado' } };
    const navigation = { goBack: jest.fn() };
    const renderDetail = () => withClient(<ShoppingListDetailScreen navigation={navigation as never} route={route as never} />);

    it('seções na ordem de antes; itens na linha com check (estado anunciado, comprado riscado)', async () => {
      const { client } = renderDetail();
      const toBuy = await screen.findByTestId('shopping-list-section-toBuy');
      const inCart = screen.getByTestId('shopping-list-section-inCart');
      // Mais novo primeiro (addedAt), como antes.
      const names = within(toBuy).getAllByRole('checkbox').map(node => node.props.accessibilityLabel as string);
      expect(names).toEqual(['Leite', 'Banana']);
      const bought = within(inCart).getByRole('checkbox', { name: 'Aveia' });
      expect(bought.props.accessibilityState).toMatchObject({ checked: true });
      expect(flat(within(inCart).getByText('Aveia').props.style).textDecorationLine).toBe('line-through');
      expect(within(toBuy).getByText('6')).toBeTruthy();
      client.clear();
    });

    it('marcar online chama o servidor; offline marca a lista para sincronizar e avisa', async () => {
      mockToggle.mockResolvedValue({ ...mockDetail.items[0], checked: true });
      const first = renderDetail();
      await screen.findByTestId('shopping-item-a');
      fireEvent.press(screen.getByTestId('shopping-item-a'));
      await waitFor(() => expect(mockToggle).toHaveBeenCalledWith('l1', 'a'));
      first.client.clear();
      first.unmount();

      mockOnline = false;
      const second = renderDetail();
      await screen.findByTestId('shopping-item-a');
      fireEvent.press(screen.getByTestId('shopping-item-a'));
      expect(mockMarkDirty).toHaveBeenCalledWith('l1');
      expect(mockShowToast).toHaveBeenCalledWith('shoppingList.savedLocally');
      second.client.clear();
    });

    it('apagar: lixeira com rótulo do item, fora da área do check; ações do topo com rótulo', async () => {
      mockUpdateItems.mockImplementation((_id: string, items: unknown) => Promise.resolve({ ...mockDetail, items }));
      const { client } = renderDetail();
      const trash = await screen.findByTestId('shopping-item-delete-a');
      expect(trash.props.accessibilityLabel).toBe(`shoppingList.deleteItemA11y ${JSON.stringify({ name: 'Banana' })}`);
      expect(within(screen.getByTestId('shopping-item-a')).queryByTestId('shopping-item-delete-a')).toBeNull();
      expect(screen.getByRole('button', { name: 'shoppingList.clearChecked' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'shoppingList.importFromFavorites' })).toBeTruthy();
      fireEvent.press(trash);
      await waitFor(() => expect(mockUpdateItems).toHaveBeenCalled());
      const sent = (mockUpdateItems.mock.calls[0])[1] as { itemId: string }[];
      expect(sent.map(item => item.itemId)).toEqual(['a', 'b', 'c'].filter(id => id !== 'a'));
      client.clear();
    });

    it('adicionar: campos do kit com rótulo; o item novo entra no topo com a quantidade', async () => {
      mockUpdateItems.mockImplementation((_id: string, items: unknown) => Promise.resolve({ ...mockDetail, items }));
      const { client } = renderDetail();
      await screen.findByTestId('shopping-item-a');
      expect(screen.getByTestId('shopping-list-new-item').props.accessibilityLabel).toBe('shoppingList.itemLabel');
      fireEvent.changeText(screen.getByTestId('shopping-list-new-item'), ' Mel ');
      fireEvent.changeText(screen.getByTestId('shopping-list-new-quantity'), '1 pote');
      act(() => {
        fireEvent.press(screen.getByRole('button', { name: 'common.actions.add' }));
      });
      await waitFor(() => expect(mockUpdateItems).toHaveBeenCalled());
      const sent = (mockUpdateItems.mock.calls[0])[1] as { name: string; quantity: string }[];
      expect(sent[0]).toMatchObject({ name: 'Mel', quantity: '1 pote' });
      expect(sent).toHaveLength(4);
      client.clear();
    });
  });
});
