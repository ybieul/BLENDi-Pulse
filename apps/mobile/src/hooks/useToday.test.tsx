// CP-N2.1 — "Hoje" que vira sozinho (relógio falso): meia-noite local,
// volta do segundo plano, nada rodando escondido, e "ontem" certo nos dias de
// horário de verão de Nova York (8/mar e 1/nov/2026), além da janela dos
// históricos andando junto com o dia.
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import {
  msUntilNextLocalMidnight,
  resetTodayClockForTests,
  setDeviceTimeZoneForTests,
  useToday,
} from './useToday';
import { buildHistoryRange } from '../utils/historyRange.utils';

let mockAccountTimezone = 'America/New_York';
jest.mock('../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { timezone: string } }) => unknown) =>
    selector({ user: { timezone: mockAccountTimezone } }),
}));
jest.mock('./useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));

import { useDateFormat } from './useDateFormat';

type Listener = (state: AppStateStatus) => void;
let appStateListeners: Listener[] = [];

function emitAppState(state: AppStateStatus): void {
  (AppState as { currentState: AppStateStatus }).currentState = state;
  appStateListeners.forEach(listener => listener(state));
}

beforeEach(() => {
  jest.useFakeTimers();
  appStateListeners = [];
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener);
    return {
      remove: () => {
        appStateListeners = appStateListeners.filter(item => item !== listener);
      },
    };
  });
  setDeviceTimeZoneForTests('America/Sao_Paulo');
  resetTodayClockForTests();
});

afterEach(() => {
  resetTodayClockForTests();
  setDeviceTimeZoneForTests(null);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('useToday', () => {
  it('vira sozinho na meia-noite local (com o app aberto)', () => {
    // 23:59:30 em São Paulo (UTC−3) = 02:59:30Z
    jest.setSystemTime(new Date('2026-12-11T02:59:30Z'));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-12-10');

    act(() => {
      jest.advanceTimersByTime(29_000);
    });
    expect(result.current).toBe('2026-12-10');

    act(() => {
      jest.advanceTimersByTime(2_000); // passa da meia-noite + folga
    });
    expect(result.current).toBe('2026-12-11');
  });

  it('em segundo plano não deixa timer rodando; na volta relê o dia', () => {
    jest.setSystemTime(new Date('2026-12-11T02:00:00Z')); // 23:00 em SP, dia 10
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-12-10');

    act(() => emitAppState('background'));
    expect(jest.getTimerCount()).toBe(0);

    // Volta na manhã seguinte (o relógio andou sem nenhum timer).
    jest.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    expect(result.current).toBe('2026-12-10');
    act(() => emitAppState('active'));
    expect(result.current).toBe('2026-12-11');
    expect(jest.getTimerCount()).toBe(1);
  });

  it('um timer só, mesmo com várias telas usando; sem ninguém, para', () => {
    jest.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    const first = renderHook(() => useToday());
    const second = renderHook(() => useToday());
    expect(jest.getTimerCount()).toBe(1);
    first.unmount();
    second.unmount();
    expect(jest.getTimerCount()).toBe(0);
    expect(appStateListeners).toHaveLength(0);
  });

  it('meia-noite certa nos dias de 23 h e 25 h (Nova York)', () => {
    // 8/mar/2026 começa o horário de verão: o dia tem 23 h.
    const startOfMar8 = new Date('2026-03-08T05:00:00Z'); // 00:00 EST
    expect(msUntilNextLocalMidnight(startOfMar8, 'America/New_York')).toBe(23 * 3600_000 + 1_000);
    // 1/nov/2026 termina: o dia tem 25 h.
    const startOfNov1 = new Date('2026-11-01T04:00:00Z'); // 00:00 EDT
    expect(msUntilNextLocalMidnight(startOfNov1, 'America/New_York')).toBe(25 * 3600_000 + 1_000);
  });
});

describe('"Ontem" pelo dia de calendário (useDateFormat)', () => {
  beforeEach(() => {
    mockAccountTimezone = 'America/New_York';
  });

  it('9/mar 00:30 (depois do dia de 23 h): 8/mar é "Ontem"', () => {
    jest.setSystemTime(new Date('2026-03-09T04:30:00Z')); // 00:30 EDT
    const { result } = renderHook(() => useDateFormat());
    expect(result.current.formatRelative('2026-03-08T17:00:00Z')).toBe('Ontem');
    expect(result.current.formatRelative('2026-03-09T04:10:00Z')).toBe('Hoje');
  });

  it('1/nov 23:30 (dia de 25 h): 31/out é "Ontem" e 1/nov 00:30 é "Hoje"', () => {
    jest.setSystemTime(new Date('2026-11-02T04:30:00Z')); // 23:30 EST de 1/nov
    const { result } = renderHook(() => useDateFormat());
    expect(result.current.formatRelative('2026-11-01T04:30:00Z')).toBe('Hoje'); // 00:30 EDT
    expect(result.current.formatRelative('2026-10-31T16:00:00Z')).toBe('Ontem');
  });
});

describe('janela dos históricos anda com o dia', () => {
  it('7 dias terminando hoje, em texto de dia local', () => {
    expect(buildHistoryRange(7, '2026-12-11' as never)).toEqual({
      from: '2026-12-05T00:00:00.000Z',
      to: '2026-12-11T23:59:59.999Z',
    });
    expect(buildHistoryRange(7, '2026-03-01' as never).from).toBe('2026-02-23T00:00:00.000Z');
  });
});
