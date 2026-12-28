// CP-N4.1 — "Reduzir movimento": as barras aparecem direto no lugar, sem animação.
import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import { calorieBandFor } from '@blendi/shared';

import { DailyBarsWithBand, type DailyBar } from './DailyBarsWithBand';

jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => 'dark' }));

const DAYS: DailyBar[] = [
  { key: '2026-12-27', value: 2000, band: calorieBandFor(2000), status: 'inBand' },
  { key: '2026-12-28', value: null, band: null, status: null },
];

async function mount(reduced: boolean, animate = true) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
  const stagger = jest.spyOn(Animated, 'stagger');
  render(<DailyBarsWithBand days={DAYS} width={300} animate={animate} />);
  await act(async () => {
    await Promise.resolve();
  });
  return stagger;
}

describe('DailyBarsWithBand', () => {
  afterEach(() => jest.restoreAllMocks());

  it('anima só quando o sistema permite', async () => {
    expect(await mount(false)).toHaveBeenCalledTimes(1);
  });

  it('com "Reduzir movimento" não anima', async () => {
    expect(await mount(true)).not.toHaveBeenCalled();
  });

  it('exemplo bloqueado (animate=false) não anima', async () => {
    expect(await mount(false, false)).not.toHaveBeenCalled();
  });
});
