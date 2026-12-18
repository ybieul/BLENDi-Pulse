// CP-N3.4 (decisão 5) — Aviso único na Home ("dieta desativada, voltamos
// para a meta calculada"): mostra uma vez, confirma na hora (POST ack), tira o
// aviso do cache do perfil e das metas; falhou → fica no servidor; "Entendi"
// fecha o cartão.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('../../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));

const mockApiPost = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('../../../config/api', () => ({
  api: { post: (...args: unknown[]) => mockApiPost(...args) },
}));

import { QUERY_KEYS } from '../../../config/cache.config';
import { TargetNoticeBanner, resetTargetNoticeSessionForTests } from './TargetNoticeBanner';

const clients: QueryClient[] = [];

function setup(notice: 'dietDeactivatedFallback' | null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(queryClient);
  queryClient.setQueryData(QUERY_KEYS.userProfile, { success: true, data: { user: { targetNotice: notice } } });
  queryClient.setQueryData(QUERY_KEYS.targets, { mode: 'app', notice });
  const ui = (value: typeof notice) => (
    <QueryClientProvider client={queryClient}>
      <TargetNoticeBanner notice={value} />
    </QueryClientProvider>
  );
  return { queryClient, ui, ...render(ui(notice)) };
}

afterEach(() => {
  clients.splice(0).forEach(client => client.clear());
});

beforeEach(() => {
  resetTargetNoticeSessionForTests();
  mockApiPost.mockReset().mockResolvedValue({ data: { success: true } });
});

describe('CP-N3.4 — aviso único da meta', () => {
  it('sem aviso → nada e nenhum POST', () => {
    const utils = setup(null);
    expect(utils.queryByTestId('target-notice-banner')).toBeNull();
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it('mostra, confirma uma vez e tira o aviso do cache', async () => {
    const utils = setup('dietDeactivatedFallback');
    expect(utils.getByText('targets.notice.dietDeactivatedFallback.title')).toBeTruthy();
    await waitFor(() =>
      expect(mockApiPost).toHaveBeenCalledWith('/users/me/targets/notice/ack', { code: 'dietDeactivatedFallback' }),
    );
    await waitFor(() =>
      expect(utils.queryClient.getQueryData(QUERY_KEYS.userProfile)).toEqual({
        success: true,
        data: { user: { targetNotice: null } },
      }),
    );
    expect(utils.queryClient.getQueryData(QUERY_KEYS.targets)).toEqual({ mode: 'app', notice: null });
    // O perfil relido sem o aviso não esconde o cartão (a pessoa fecha).
    utils.rerender(utils.ui(null));
    expect(utils.getByTestId('target-notice-banner')).toBeTruthy();
    expect(mockApiPost).toHaveBeenCalledTimes(1);
  });

  it('a Home remontada na mesma sessão não mostra nem confirma de novo', async () => {
    const first = setup('dietDeactivatedFallback');
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
    first.unmount();
    const second = setup('dietDeactivatedFallback');
    expect(second.queryByTestId('target-notice-banner')).toBeNull();
    expect(mockApiPost).toHaveBeenCalledTimes(1);
  });

  it('a confirmação falhou → o cache fica com o aviso (aparece de novo na próxima vez)', async () => {
    mockApiPost.mockRejectedValueOnce(new Error('Network Error'));
    const first = setup('dietDeactivatedFallback');
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(first.queryClient.getQueryData(QUERY_KEYS.targets)).toEqual({ mode: 'app', notice: 'dietDeactivatedFallback' });
    first.unmount();
    const second = setup('dietDeactivatedFallback');
    expect(second.getByTestId('target-notice-banner')).toBeTruthy();
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(2));
  });

  it('"Entendi" fecha o cartão (botão com rótulo acessível)', async () => {
    const utils = setup('dietDeactivatedFallback');
    const dismiss = utils.getByTestId('target-notice-banner-dismiss');
    expect(dismiss.props.accessibilityRole).toBe('button');
    expect(dismiss.props.accessibilityLabel).toBe('targets.notice.dietDeactivatedFallback.dismissA11y');
    fireEvent.press(dismiss);
    expect(utils.queryByTestId('target-notice-banner')).toBeNull();
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
  });
});
