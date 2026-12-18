// CP-N3.5 (Tarefa 1) — a roda de horário (Daily Pulse e horário da refeição)
// não trava depois de vários giros, grava o que está no centro, reabre com o
// valor salvo e é ajustável pelo leitor de tela.
import { act, fireEvent, render, type RenderAPI } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import { timeWheel } from '@blendi/shared';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { getTutorialBlockerCount } from '../../features/tutorial/tutorialRegistry';
import { TimeWheelSheet, timeWheelIndexFromOffset } from './TimeWheelSheet';

const onConfirm = jest.fn<void, [{ hour: number; minute: number }]>();
const onClose = jest.fn();

type SheetProps = Partial<Parameters<typeof TimeWheelSheet>[0]>;

function sheet(props: SheetProps = {}) {
  return (
    <TimeWheelSheet
      visible
      initialHour={8}
      initialMinute={30}
      onConfirm={onConfirm}
      onClose={onClose}
      {...props}
    />
  );
}

function openSheet(props: SheetProps = {}): RenderAPI {
  const view = render(sheet(props));
  act(() => { jest.runOnlyPendingTimers(); });
  return view;
}

const y = (index: number) => ({ nativeEvent: { contentOffset: { x: 0, y: index * timeWheel.itemHeight }, velocity: { x: 0, y: 0 } } });

/** Um giro completo como o aparelho manda: começa, rola, solta, embala, para. */
function spin(view: RenderAPI, wheel: 'hours' | 'minutes', fromIndex: number, toIndex: number) {
  const scroll = view.getByTestId(`time-wheel-${wheel}-scroll`);
  fireEvent(scroll, 'scrollBeginDrag', y(fromIndex));
  const mid = Math.round((fromIndex + toIndex) / 2);
  fireEvent.scroll(scroll, y(mid));
  fireEvent(scroll, 'scrollEndDrag', y(mid));
  fireEvent(scroll, 'momentumScrollBegin', y(mid));
  fireEvent.scroll(scroll, y(toIndex));
  fireEvent(scroll, 'momentumScrollEnd', y(toIndex));
}

function a11yValue(view: RenderAPI, wheel: 'hours' | 'minutes'): string | undefined {
  return (view.getByTestId(`time-wheel-${wheel}`).props as { accessibilityValue?: { text?: string } }).accessibilityValue?.text;
}

beforeEach(() => {
  jest.useFakeTimers();
  onConfirm.mockReset();
  onClose.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('TimeWheelSheet — giros', () => {
  it('índice do centro a partir da rolagem, limitado à roda', () => {
    expect(timeWheelIndexFromOffset(0, 24)).toBe(0);
    expect(timeWheelIndexFromOffset(timeWheel.itemHeight * 5.4, 24)).toBe(5);
    expect(timeWheelIndexFromOffset(-timeWheel.itemHeight, 24)).toBe(0);
    expect(timeWheelIndexFromOffset(timeWheel.itemHeight * 99, 24)).toBe(23);
  });

  it('depois de vários giros nas duas rodas, confirmar grava o que está no centro', () => {
    const view = openSheet();
    spin(view, 'hours', 8, 14);
    spin(view, 'minutes', 30, 5);
    spin(view, 'hours', 14, 3);
    spin(view, 'minutes', 5, 59);
    spin(view, 'hours', 3, 21);
    spin(view, 'minutes', 59, 45);

    expect(a11yValue(view, 'hours')).toBe('21');
    expect(a11yValue(view, 'minutes')).toBe('45');
    fireEvent.press(view.getByTestId('time-wheel-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ hour: 21, minute: 45 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('confirmar no meio do embalo grava o número que está no centro naquele momento', () => {
    const view = openSheet();
    const scroll = view.getByTestId('time-wheel-hours-scroll');
    fireEvent(scroll, 'scrollBeginDrag', y(8));
    fireEvent.scroll(scroll, y(11));
    fireEvent.press(view.getByTestId('time-wheel-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ hour: 11, minute: 30 });
  });

  it('o fim do arrasto não puxa a roda de volta (não chama scrollTo durante o gesto)', () => {
    const view = openSheet();
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo');
    scrollTo.mockClear();
    spin(view, 'hours', 8, 12);
    spin(view, 'hours', 12, 2);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(a11yValue(view, 'hours')).toBe('02');
    // Prova de que o espião enxerga a roda: o ajuste pelo leitor de tela rola.
    fireEvent(view.getByTestId('time-wheel-hours'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    scrollTo.mockRestore();
  });

  it('re-render do pai com outro horário inicial não reabre a folha nem perde o giro', () => {
    const view = openSheet();
    spin(view, 'hours', 8, 17);
    // O editor da refeição mandava new Date() a cada render.
    view.rerender(sheet({ initialHour: 9, initialMinute: 31 }));
    act(() => { jest.runOnlyPendingTimers(); });
    expect(a11yValue(view, 'hours')).toBe('17');
    fireEvent.press(view.getByTestId('time-wheel-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ hour: 17, minute: 30 });
  });

  it('reabrir mostra o horário salvo (o novo inicial), não o giro anterior', () => {
    const view = openSheet();
    spin(view, 'hours', 8, 17);
    view.rerender(sheet({ visible: false }));
    act(() => { jest.runAllTimers(); });
    view.rerender(sheet({ visible: true, initialHour: 6, initialMinute: 15 }));
    act(() => { jest.runOnlyPendingTimers(); });
    expect(a11yValue(view, 'hours')).toBe('06');
    expect(a11yValue(view, 'minutes')).toBe('15');
  });

  it('pausa o tutorial enquanto aberta e solta ao fechar', () => {
    const before = getTutorialBlockerCount();
    const view = openSheet();
    expect(getTutorialBlockerCount()).toBe(before + 1);
    view.rerender(sheet({ visible: false }));
    act(() => { jest.runAllTimers(); });
    expect(getTutorialBlockerCount()).toBe(before);
  });
});

describe('TimeWheelSheet — leitor de tela', () => {
  it('cada roda é ajustável, com nome e valor', () => {
    const view = openSheet();
    for (const wheel of ['hours', 'minutes'] as const) {
      const node = view.getByTestId(`time-wheel-${wheel}`);
      expect(node.props.accessibilityRole).toBe('adjustable');
      expect(node.props.accessibilityLabel).toBe(`timeWheel.${wheel}`);
      expect(node.props.accessibilityActions).toEqual([{ name: 'increment' }, { name: 'decrement' }]);
    }
    expect(a11yValue(view, 'hours')).toBe('08');
    expect(a11yValue(view, 'minutes')).toBe('30');
  });

  it('aumentar/diminuir muda o valor, respeita as pontas e grava ao confirmar', () => {
    const view = openSheet({ initialHour: 23, initialMinute: 0 });
    const hours = view.getByTestId('time-wheel-hours');
    const minutes = view.getByTestId('time-wheel-minutes');
    fireEvent(hours, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(a11yValue(view, 'hours')).toBe('23');
    fireEvent(hours, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    fireEvent(minutes, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    fireEvent(minutes, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    fireEvent(minutes, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(a11yValue(view, 'hours')).toBe('22');
    expect(a11yValue(view, 'minutes')).toBe('02');
    fireEvent.press(view.getByTestId('time-wheel-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ hour: 22, minute: 2 });
  });
});

describe('TimeWheelSheet — os dois usos', () => {
  it('Daily Pulse: título e botão padrão', () => {
    const view = openSheet();
    expect(view.getByText('me.notifications.timePicker.title')).toBeTruthy();
    expect(view.getByText('me.notifications.timePicker.done')).toBeTruthy();
  });

  it('horário da refeição: título e botão próprios', () => {
    const view = openSheet({ title: 'diet.mealEditor.timeTitle', confirmLabel: 'diet.mealEditor.timeDone' });
    expect(view.getByText('diet.mealEditor.timeTitle')).toBeTruthy();
    expect(view.getByText('diet.mealEditor.timeDone')).toBeTruthy();
  });
});
