// CP-N4.5 — A hora do toque (loggedAt) vai no envio online e na fila, a
// MESMA nos dois caminhos; item antigo sem hora não ganha uma inventada.
jest.mock('../services/nutrition.service', () => ({ createFoodLog: jest.fn() }));
jest.mock('../services/hydration.service', () => ({ logWater: jest.fn() }));
jest.mock('../services/supplementStack.service', () => ({ checkSupplement: jest.fn(), uncheckSupplement: jest.fn() }));
jest.mock('../store/network.store', () => ({ useNetworkStore: { getState: jest.fn() } }));
jest.mock('./pendingBlends.utils', () => ({
  addPendingFoodLog: jest.fn(),
  addPendingHydrationLog: jest.fn(),
  addPendingSupplementCheck: jest.fn(),
  getPendingLogs: jest.fn(() => []),
  getPendingSupplementChecks: jest.fn(() => []),
}));
jest.mock('./queueErrors.utils', () => ({ shouldQueueAfterError: () => true }));

import { createFoodLog } from '../services/nutrition.service';
import { logWater } from '../services/hydration.service';
import { useNetworkStore } from '../store/network.store';
import { loggedAtField } from './loggedAt.utils';
import { createFoodLogOrQueue, logWaterOrQueue } from './offlineSubmit.utils';
import { addPendingFoodLog, addPendingHydrationLog } from './pendingBlends.utils';

const TAP = new Date('2026-12-27T19:42:10.000Z');
const input = {
  localDate: '2026-12-27',
  mealSlot: 'dinner',
  clientRequestId: '6c3d3f7e-1b0a-4f1e-9a63-1a2b3c4d5e6f',
  items: [{ name: 'Sopa', calories: 300, protein: 12, carbs: 30, fat: 9 }],
} as const;
const online = (connected: boolean) =>
  jest.mocked(useNetworkStore.getState).mockReturnValue({ isConnected: connected, isInternetReachable: connected } as never);

beforeEach(() => jest.clearAllMocks());

describe('CP-N4.5 — loggedAtField', () => {
  it('ISO da hora do toque; ausente ou inválida → nada (não inventa)', () => {
    expect(loggedAtField(TAP)).toEqual({ loggedAt: TAP.toISOString() });
    expect(loggedAtField(TAP.toISOString())).toEqual({ loggedAt: TAP.toISOString() });
    expect(loggedAtField(undefined)).toEqual({});
    expect(loggedAtField('ontem')).toEqual({});
  });
});

describe('CP-N4.5 — envio online e fila levam a mesma hora', () => {
  it('online: o POST leva loggedAt', async () => {
    online(true);
    jest.mocked(createFoodLog).mockResolvedValue({} as never);
    jest.mocked(logWater).mockResolvedValue({} as never);
    await createFoodLogOrQueue(input as never, TAP);
    expect(jest.mocked(createFoodLog).mock.calls[0]?.[0]).toMatchObject({ loggedAt: TAP.toISOString() });
    await logWaterOrQueue(250, { clientRequestId: input.clientRequestId, localDate: input.localDate } as never, TAP);
    expect(jest.mocked(logWater).mock.calls[0]?.[1]).toMatchObject({ loggedAt: TAP.toISOString() });
  });

  it('sem internet, ou a tentativa falhou: a fila guarda a hora do toque (não a do envio)', async () => {
    online(false);
    await createFoodLogOrQueue(input as never, TAP);
    expect(jest.mocked(addPendingFoodLog)).toHaveBeenCalledWith(input, TAP);
    online(true);
    jest.mocked(logWater).mockRejectedValue(new Error('rede'));
    await logWaterOrQueue(250, { clientRequestId: input.clientRequestId, localDate: input.localDate } as never, TAP);
    expect(jest.mocked(addPendingHydrationLog)).toHaveBeenCalledWith(expect.objectContaining({ amountMl: 250 }), TAP);
  });
});
