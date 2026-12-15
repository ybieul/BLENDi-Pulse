// CP-N1.2 — Envio da fila de blends logo após o login / restauração da
// sessão da MESMA conta (quando restorePendingBlendsForUser devolve itens),
// além do gatilho de rede. Antes, a mesma conta saindo e entrando de novo no
// mesmo processo não reenviava (a marca "já checado" guardava o id antigo).
// Conta sem fila (outra conta) não dispara envio da fila de ninguém.

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN12HookStores?: MockStores };
  holder.__cpN12HookStores ??= new Map();
  return holder.__cpN12HookStores;
}

jest.mock('../config/storage', () => ({
  createAppStorage: (namespace: string) => {
    const store = () => {
      const stores = mockAllStores();
      if (!stores.has(namespace)) stores.set(namespace, new Map());
      return stores.get(namespace) as Map<string, string>;
    };
    return {
      getString: (key: string) => store().get(key),
      set: (key: string, value: string | number | boolean) => {
        store().set(key, String(value));
      },
      delete: (key: string) => {
        store().delete(key);
      },
    };
  },
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../utils/reconnectSync.utils', () => ({
  triggerReconnectSync: jest.fn(() => Promise.resolve()),
  // CP-N2.3: o hook registra o QueryClient para o "Tentar enviar agora".
  bindQueueQueryClient: jest.fn(),
}));
jest.mock('../utils/shoppingListSync.utils', () => ({ getDirtyLists: () => [] }));
jest.mock('../store/auth.store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const { create } = require('zustand') as typeof import('zustand');
  return { useAuthStore: create(() => ({ user: null as { id: string } | null })) };
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { CreateBlendLogInput } from '@blendi/shared';
import type { ReactNode } from 'react';

import { useAuthStore } from '../store/auth.store';
import {
  addPendingBlend,
  restorePendingBlendsForUser,
  stashPendingBlendsForUser,
} from '../utils/pendingBlends.utils';
import { triggerReconnectSync } from '../utils/reconnectSync.utils';
import { useNetworkStatus } from './useNetworkStatus';

const blendInput = {
  recipeName: 'Shake',
  protein: 30,
  carbs: 20,
  fat: 5,
  calories: 250,
  blendiModel: 'Lite',
  durationSeconds: 60,
} as CreateBlendLogInput;

const netInfoClient = {
  addEventListener: () => () => undefined,
  fetch: () => Promise.resolve({ isConnected: true, isInternetReachable: true }),
} as unknown as Parameters<typeof useNetworkStatus>[0]['netInfoClient'];

const queryClient = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

/** O mesmo que setUser do auth.store faz: devolve a fila guardada da conta e só então a marca como logada. */
function signIn(userId: string): number {
  const restored = restorePendingBlendsForUser(userId);
  useAuthStore.setState({ user: { id: userId } } as never);
  return restored;
}

function signOut(userId: string): void {
  stashPendingBlendsForUser(userId);
  useAuthStore.setState({ user: null } as never);
}

/** Roda `change` dentro do act e deixa os efeitos do React rodarem. */
async function step(change: () => void): Promise<void> {
  await act(async () => {
    change();
    await Promise.resolve();
  });
}

beforeEach(() => {
  mockAllStores().clear();
  jest.mocked(triggerReconnectSync).mockClear();
  useAuthStore.setState({ user: null } as never);
});

describe('CP-N1.2 — envio da fila após o login', () => {
  it('mesma conta sai e entra de novo (mesmo processo) → a fila que voltou é enviada; outra conta → não', async () => {
    const { rerender } = renderHook(() => useNetworkStatus({ queryClient, netInfoClient }), { wrapper });

    // A entra com um blend na fila → envia.
    await step(() => {
      signIn('user-A');
      addPendingBlend(blendInput);
    });
    rerender({});
    // A primeira checagem de A já rodou antes do blend entrar; o envio do
    // blend novo é do gatilho de rede/tela. Zera para olhar só o login.
    jest.mocked(triggerReconnectSync).mockClear();

    // A sai com a fila guardada no nome dela; B entra: nada a enviar.
    await step(() => {
      signOut('user-A');
    });
    let restored = 0;
    await step(() => {
      restored = signIn('user-B');
    });
    expect(restored).toBe(0);
    expect(triggerReconnectSync).not.toHaveBeenCalled();

    // B sai; A entra de novo: a fila volta e o envio sai na hora.
    await step(() => {
      signOut('user-B');
    });
    await step(() => {
      restored = signIn('user-A');
    });
    expect(restored).toBe(1);
    expect(triggerReconnectSync).toHaveBeenCalledTimes(1);
  });

  it('A sai e entra de novo DIRETO (sem outra conta no meio) → envia de novo', async () => {
    renderHook(() => useNetworkStatus({ queryClient, netInfoClient }), { wrapper });

    addPendingBlend(blendInput);
    await step(() => {
      signIn('user-A');
    });
    expect(triggerReconnectSync).toHaveBeenCalledTimes(1);

    await step(() => {
      signOut('user-A');
    });
    await step(() => {
      signIn('user-A');
    });
    expect(triggerReconnectSync).toHaveBeenCalledTimes(2);
  });

  it('sem conta logada não envia, mesmo com fila no aparelho', async () => {
    addPendingBlend(blendInput);
    renderHook(() => useNetworkStatus({ queryClient, netInfoClient }), { wrapper });
    await step(() => undefined);
    expect(triggerReconnectSync).not.toHaveBeenCalled();
  });
});
