// CP-N3.5 — Folhas que não pausavam o tour (achado da análise): a lista de
// compras (nome da lista) e o suplemento (Meu stack) agora seguram o tour
// enquanto montadas e soltam ao fechar. CopyDayPickerSheet e
// PendingQueueNotice estão em features/copy/copyAndQueue.cpN23.test.tsx.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Modal } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
jest.mock('../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatShortDate: () => '16/12', formatDate: () => '16/12' }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
}));
jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('../store/network.store', () => ({
  useNetworkStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ isConnected: true }),
}));
jest.mock('../utils/toast.utils', () => ({ showToast: jest.fn() }));
jest.mock('../services/shoppingList.service', () => ({
  getLists: () => Promise.resolve({ lists: [], canCreateMore: true }),
  getArchivedLists: () => Promise.resolve([]),
  createList: jest.fn(),
  deleteList: jest.fn(),
  updateList: jest.fn(),
  ShoppingListServiceError: class extends Error {},
}));

import { getTutorialBlockerCount, resetTutorialRegistryForTests } from '../features/tutorial/tutorialRegistry';
import { ManageStackScreen } from './ManageStackScreen';
import { ShoppingListsScreen } from './ShoppingListsScreen';

beforeEach(() => {
  resetTutorialRegistryForTests();
});

describe('CP-N3.5 — folhas pausam o tour', () => {
  it('lista de compras: a folha do nome aberta pausa o tour; fechada libera', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const navigation = { navigate: jest.fn(), getParent: () => ({ navigate: jest.fn() }) } as unknown as Parameters<
      typeof ShoppingListsScreen
    >[0]['navigation'];
    render(
      <QueryClientProvider client={client}>
        <ShoppingListsScreen navigation={navigation} />
      </QueryClientProvider>,
    );
    expect(getTutorialBlockerCount()).toBe(0);
    const add = await screen.findByRole('button', { name: 'shoppingList.createNewList' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'shoppingList.createNewList' })).toBeEnabled());
    fireEvent.press(add);
    expect(getTutorialBlockerCount()).toBe(1);

    fireEvent.press(screen.getByTestId('shopping-list-name-sheet-backdrop'));
    await waitFor(() => expect(getTutorialBlockerCount()).toBe(0));
    client.clear();
  });

  it('Meu stack: a folha do suplemento aberta pausa o tour; fechada libera', async () => {
    render(<ManageStackScreen onAdd={jest.fn()} />);
    expect(getTutorialBlockerCount()).toBe(0);
    fireEvent.press(screen.getByRole('button', { name: 'track.addSupplement' }));
    expect(getTutorialBlockerCount()).toBe(1);

    const modal = screen.UNSAFE_getByType(Modal);
    act(() => {
      (modal.props as { onRequestClose: () => void }).onRequestClose();
    });
    await waitFor(() => expect(getTutorialBlockerCount()).toBe(0));
  });
});
