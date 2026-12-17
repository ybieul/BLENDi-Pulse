// apps/mobile/src/features/diet/components/DietSheet.cpN32.test.tsx
// CP-N3.2 (correções, M3) — Ação que sai de uma folha (Alert, navegação,
// paywall) roda DEPOIS que ela fechou: no onDismiss do Modal (iOS) ou, se ele
// não vier, depois de SHEET_CLOSE_MS — uma vez só.

jest.mock('../../tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../../../hooks/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../hooks/useColors', () => ({ useColors: () => ({}) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

import { act, renderHook } from '@testing-library/react-native';

import { SHEET_CLOSE_MS } from '../../../utils/sheetTiming';
import { useRunAfterSheetClose } from './DietSheet';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('CP-N3.2 (correções) — useRunAfterSheetClose (M3)', () => {
  it('não roda no mesmo toque; roda depois de SHEET_CLOSE_MS', () => {
    const { result } = renderHook(() => useRunAfterSheetClose());
    const action = jest.fn();
    act(() => result.current.run(action));
    expect(action).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(SHEET_CLOSE_MS - 1));
    expect(action).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('onDismiss (iOS) roda antes do tempo, e o tempo depois não repete', () => {
    const { result } = renderHook(() => useRunAfterSheetClose());
    const action = jest.fn();
    act(() => result.current.run(action));
    act(() => result.current.onDismiss());
    expect(action).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(SHEET_CLOSE_MS));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('desmontar antes de fechar descarta a ação', () => {
    const { result, unmount } = renderHook(() => useRunAfterSheetClose());
    const action = jest.fn();
    act(() => result.current.run(action));
    unmount();
    act(() => jest.advanceTimersByTime(SHEET_CLOSE_MS));
    expect(action).not.toHaveBeenCalled();
  });
});
