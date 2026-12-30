// CP-R3 — Paywall no layout do mockup, com o comportamento de antes:
// paywall_viewed {trigger}, anual marcado de início com o selo de economia,
// preço da loja (ou o reserva em USD), compra do plano marcado, restaurar,
// links legais e fechar (agora com nome para o leitor de tela). Nos dois temas.
import type { ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';
import { darkColors, lightColors } from '@blendi/shared';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    locale: 'en',
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockTrack = jest.fn();
jest.mock('../services/analytics.service', () => ({
  trackEvent: (...args: unknown[]) => {
    mockTrack(...args);
  },
}));

const mockLoad = jest.fn(() => Promise.resolve());
const mockPurchase = jest.fn(() => Promise.resolve());
const mockRestore = jest.fn(() => Promise.resolve());
let mockPlans: unknown[] = [];
let mockActivePlanId: string | null = null;
let mockRestoring = false;
jest.mock('../hooks/usePulseProPurchase', () => ({
  usePulseProPurchase: () => ({
    availablePlans: mockPlans,
    activePlanId: mockActivePlanId,
    isRestoring: mockRestoring,
    loadPurchasePlans: mockLoad,
    purchaseProPlan: mockPurchase,
    restoreProAccess: mockRestore,
  }),
}));

import { PRIVACY_URL, TERMS_URL } from '../config/legal';
import { UpgradeScreen } from './UpgradeScreen';

const STORE_PLANS = [
  {
    id: 'monthly',
    productId: 'pulse_pro_monthly',
    title: 'm',
    description: 'm',
    price: 10,
    priceString: 'R$ 10,00',
    currencyCode: 'BRL',
    pricePerMonthString: null,
  },
  {
    id: 'annual',
    productId: 'pulse_pro_annual',
    title: 'a',
    description: 'a',
    price: 60,
    priceString: 'R$ 60,00',
    currencyCode: 'BRL',
    pricePerMonthString: 'R$ 5,00',
  },
];

const goBack = jest.fn();
const navigate = jest.fn();

function renderScreen(trigger?: string) {
  const navigation = { canGoBack: () => true, goBack, navigate };
  const route = { key: 'Upgrade', name: 'Upgrade', params: trigger ? { trigger } : undefined };
  type Props = ComponentProps<typeof UpgradeScreen>;
  return render(
    <UpgradeScreen navigation={navigation as unknown as Props['navigation']} route={route as unknown as Props['route']} />,
  );
}

type StyleFn = (state: { pressed: boolean }) => Parameters<typeof StyleSheet.flatten>[0];
const flat = (style: unknown): Record<string, unknown> => {
  const resolved = typeof style === 'function' ? (style as StyleFn)({ pressed: false }) : (style);
  return (StyleSheet.flatten(resolved) as Record<string, unknown> | undefined) ?? {};
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPlans = [];
  mockActivePlanId = null;
  mockRestoring = false;
});

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('UpgradeScreen no tema %s', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('textos do mockup e as 6 vantagens, na ordem', () => {
    renderScreen();
    expect(screen.getByText('me.upgradeScreen.badge')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'me.upgradeScreen.title' })).toBeTruthy();
    expect(screen.getByText('me.upgradeScreen.subtitle')).toBeTruthy();
    const benefits = [
      'benefitMealOptions',
      'benefitDayTypes',
      'benefitHistory',
      'benefitReport',
      'benefitAiPantry',
      'benefitCopyDays',
    ];
    benefits.forEach((key, index) => {
      expect(within(screen.getByTestId(`upgrade-benefit-${index + 1}`)).getByText(`me.upgradeScreen.${key}`)).toBeTruthy();
    });
    expect(screen.queryByTestId('upgrade-benefit-7')).toBeNull();
    expect(screen.getByText('me.upgradeScreen.cta')).toBeTruthy();
  });

  it('anual vem marcado, primeiro, com o selo de economia nas cores do tema', () => {
    renderScreen();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((node) => node.props.testID as string)).toEqual(['upgrade-plan-annual', 'upgrade-plan-monthly']);
    expect(screen.getByTestId('upgrade-plan-annual').props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true, selected: true }),
    );
    expect(screen.getByTestId('upgrade-plan-monthly').props.accessibilityState).toEqual(
      expect.objectContaining({ checked: false }),
    );
    expect(flat(screen.getByTestId('upgrade-plan-annual-save').props.style).backgroundColor).toBe(colors.surface.saveBadge);
    expect(screen.queryByTestId('upgrade-plan-monthly-save')).toBeNull();
    expect(flat(screen.getByTestId('upgrade-plan-annual').props.style).borderColor).toBe(colors.surface.optionOnBorder);
  });

  it('sem a loja: preço reserva em USD, equivalente por mês e economia calculada como antes', () => {
    renderScreen();
    expect(screen.getByTestId('upgrade-plan-monthly-price')).toHaveTextContent('$6.99');
    expect(screen.getByTestId('upgrade-plan-annual-price')).toHaveTextContent('$39.99');
    expect(screen.getByText('me.upgradeScreen.plans.annualEquivalent:{"price":"$3.33"}')).toBeTruthy();
    expect(screen.getByText('me.upgradeScreen.plans.save:{"percent":52}')).toBeTruthy();
    expect(screen.getByText('me.upgradeScreen.plans.perMonth')).toBeTruthy();
  });

  it('com a loja: preço localizado, equivalente e economia da loja', () => {
    mockPlans = STORE_PLANS;
    renderScreen();
    expect(screen.getByTestId('upgrade-plan-annual-price')).toHaveTextContent('R$ 60,00');
    expect(screen.getByTestId('upgrade-plan-monthly-price')).toHaveTextContent('R$ 10,00');
    expect(screen.getByText('me.upgradeScreen.plans.annualEquivalent:{"price":"R$ 5,00"}')).toBeTruthy();
    expect(screen.getByText('me.upgradeScreen.plans.save:{"percent":50}')).toBeTruthy();
  });

  it('assinar compra o plano marcado (anual, ou mensal depois de trocar)', () => {
    renderScreen();
    fireEvent.press(screen.getByTestId('upgrade-cta'));
    expect(mockPurchase).toHaveBeenCalledWith('annual', expect.objectContaining({ onActivated: expect.any(Function) as unknown }));

    fireEvent.press(screen.getByTestId('upgrade-plan-monthly'));
    fireEvent.press(screen.getByTestId('upgrade-cta'));
    expect(mockPurchase).toHaveBeenLastCalledWith('monthly', expect.objectContaining({ onActivated: expect.any(Function) as unknown }));
  });

  it('restaurar, Termos e Privacidade; fechar tem nome e volta', () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    renderScreen();
    fireEvent.press(screen.getByTestId('upgrade-restore'));
    expect(mockRestore).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('upgrade-terms'));
    expect(openURL).toHaveBeenCalledWith(TERMS_URL);
    fireEvent.press(screen.getByTestId('upgrade-privacy'));
    expect(openURL).toHaveBeenCalledWith(PRIVACY_URL);
    expect(screen.getByTestId('upgrade-terms').props.accessibilityRole).toBe('link');

    fireEvent.press(screen.getByLabelText('common.actions.close'));
    expect(goBack).toHaveBeenCalledTimes(1);
    openURL.mockRestore();
  });

  it('comprando ou restaurando: planos, assinar e restaurar travados', () => {
    mockRestoring = true;
    renderScreen();
    expect(screen.getByTestId('upgrade-cta')).toBeDisabled();
    expect(screen.getByTestId('upgrade-restore')).toBeDisabled();
    expect(screen.getByTestId('upgrade-plan-monthly')).toBeDisabled();
  });

  it('paywall_viewed {trigger} uma vez, só com a origem; carrega os planos', () => {
    renderScreen('history_limit');
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith('paywall_viewed', { trigger: 'history_limit' });
    expect(mockLoad).toHaveBeenCalled();
    jest.clearAllMocks();
    renderScreen();
    expect(mockTrack).not.toHaveBeenCalled();
  });
});
