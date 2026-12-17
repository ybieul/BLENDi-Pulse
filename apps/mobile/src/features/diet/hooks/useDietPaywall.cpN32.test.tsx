// apps/mobile/src/features/diet/hooks/useDietPaywall.cpN32.test.tsx
// CP-N3.2 (correções, B6) — 403 plan/pro-required: o gatilho do paywall vem do
// `data.limit` do corpo de erro. Cota reconhecida → 'quota_exhausted'; sem
// cota reconhecida → 'pro_feature'. Outros erros não são tratados.

const mockOpenPaywall = jest.fn<void, [unknown, string]>();
jest.mock('../../../utils/paywall.utils', () => ({
  openPaywall: (navigation: unknown, trigger: string) => mockOpenPaywall(navigation, trigger),
}));
const mockInvalidateProStatus = jest.fn(() => Promise.resolve());
jest.mock('../../../hooks/useIsPro', () => ({ invalidateProStatus: () => mockInvalidateProStatus() }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));

import { renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { DIET_QUOTA_LIMIT_KEYS, PLAN_PRO_REQUIRED_CODE } from '@blendi/shared';

import { DietServiceError } from '../api/dietServiceError';
import { useDietPaywall } from './useDietPaywall';

function proRequired(data: unknown): DietServiceError {
  return new DietServiceError('Pro required', 'errors.plan_pro_required', PLAN_PRO_REQUIRED_CODE, 403, data);
}

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return renderHook(() => useDietPaywall(), { wrapper }).result;
}

beforeEach(() => jest.clearAllMocks());

describe('CP-N3.2 (correções) — handleProRequiredError (B6)', () => {
  it('403 com data.limit de cota → quota_exhausted', () => {
    const result = setup();
    expect(result.current.handleProRequiredError(proRequired({ limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: 50 }))).toBe(true);
    expect(mockOpenPaywall).toHaveBeenLastCalledWith(expect.anything(), 'quota_exhausted');
    expect(result.current.handleProRequiredError(proRequired({ limit: DIET_QUOTA_LIMIT_KEYS.savedMeals, max: 5 }))).toBe(true);
    expect(mockOpenPaywall).toHaveBeenLastCalledWith(expect.anything(), 'quota_exhausted');
  });

  it('403 sem data.limit reconhecido → pro_feature', () => {
    const result = setup();
    expect(result.current.handleProRequiredError(proRequired(undefined))).toBe(true);
    expect(mockOpenPaywall).toHaveBeenLastCalledWith(expect.anything(), 'pro_feature');
    expect(result.current.handleProRequiredError(proRequired({ limit: 'day_types', max: 1 }))).toBe(true);
    expect(mockOpenPaywall).toHaveBeenLastCalledWith(expect.anything(), 'pro_feature');
    expect(mockInvalidateProStatus).toHaveBeenCalledTimes(2);
  });

  it('outro erro não abre paywall', () => {
    const result = setup();
    expect(result.current.handleProRequiredError(new DietServiceError('x', 'errors.network_internal_server_error', 'other/code', 400))).toBe(false);
    expect(result.current.handleProRequiredError(new Error('x'))).toBe(false);
    expect(mockOpenPaywall).not.toHaveBeenCalled();
  });
});
