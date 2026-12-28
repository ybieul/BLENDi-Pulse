// CP-N4.4 — "Reduzir movimento": as barras empilhadas aparecem direto no lugar.
import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';

import { StackedMacroBars, type StackedDay } from './StackedMacroBars';

jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => 'dark' }));

const DAYS: StackedDay[] = [
  { key: '2026-12-21', kcal: { protein: 520, carbs: 880, fat: 630, noMacros: 0 }, target: 2000 },
  { key: '2026-12-22', kcal: null, target: 2000 },
];

async function mount(reduced: boolean, animate = true) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
  const stagger = jest.spyOn(Animated, 'stagger');
  render(<StackedMacroBars days={DAYS} width={300} animate={animate} />);
  await act(async () => {
    await Promise.resolve();
  });
  return stagger;
}

describe('StackedMacroBars', () => {
  afterEach(() => jest.restoreAllMocks());

  it('anima só quando o sistema permite', async () => {
    expect(await mount(false)).toHaveBeenCalledTimes(1);
  });

  it('com "Reduzir movimento" não anima', async () => {
    expect(await mount(true)).not.toHaveBeenCalled();
  });

  it('desenho parado (animate=false) não anima', async () => {
    expect(await mount(false, false)).not.toHaveBeenCalled();
  });
});
