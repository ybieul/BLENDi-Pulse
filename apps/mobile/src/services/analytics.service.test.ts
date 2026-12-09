// Testes de resiliência do analytics.service (mobile) — espelha o padrão já
// confirmado no backend (apps/api/src/services/analytics.service.test.ts):
// nunca lança erro, é idempotente, chama o SDK certo com os argumentos certos.
//
// O client (jest.fn() declarado fora da factory de jest.mock) é mantido estável
// entre chamadas de jest.resetModules() em loadAnalyticsService — a factory é
// reexecutada a cada require fresco do módulo, mas sempre devolve a mesma
// referência de mock, o que permite asserções consistentes entre os testes.
const mockIdentify = jest.fn();
const mockReset = jest.fn();
const mockCapture = jest.fn();
const mockCaptureException = jest.fn();
const mockPostHogConstructor = jest.fn().mockImplementation(() => ({
  identify: mockIdentify,
  reset: mockReset,
  capture: mockCapture,
  captureException: mockCaptureException,
}));

jest.mock('posthog-react-native', () => ({
  __esModule: true,
  default: mockPostHogConstructor,
}));

const mockGetPostHogApiKey = jest.fn();

jest.mock('../config/analytics.config', () => ({
  getPostHogApiKey: mockGetPostHogApiKey,
}));

type AnalyticsService = typeof import('./analytics.service');

// O módulo guarda o client num singleton de módulo — jest.resetModules() garante
// que cada teste comece com `client = null`, sem interferência do teste anterior.
function loadAnalyticsService(): AnalyticsService {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- precisa de require (não import) pra recarregar o módulo após jest.resetModules()
  return require('./analytics.service') as AnalyticsService;
}

beforeEach(() => {
  mockIdentify.mockReset();
  mockReset.mockReset();
  mockCapture.mockReset();
  mockCaptureException.mockReset();
  mockPostHogConstructor.mockClear();
  mockGetPostHogApiKey.mockReset();
});

describe('analytics.service (mobile)', () => {
  describe('sem chave do PostHog (getPostHogApiKey retorna null)', () => {
    it('nao cria client e as chamadas subsequentes nao lancam erro nem tocam no client', async () => {
      mockGetPostHogApiKey.mockReturnValue(null);
      const { initializeAnalytics, identifyAnalyticsUser, resetAnalyticsUser, trackEvent } =
        loadAnalyticsService();

      await initializeAnalytics();

      expect(mockPostHogConstructor).not.toHaveBeenCalled();

      expect(() => identifyAnalyticsUser('user-1')).not.toThrow();
      expect(() => resetAnalyticsUser()).not.toThrow();
      expect(() => trackEvent('pantry_scan_completed')).not.toThrow();

      expect(mockIdentify).not.toHaveBeenCalled();
      expect(mockReset).not.toHaveBeenCalled();
      expect(mockCapture).not.toHaveBeenCalled();
    });
  });

  describe('com chave valida do PostHog', () => {
    it('cria o client e e idempotente numa segunda chamada', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      const { initializeAnalytics } = loadAnalyticsService();

      await initializeAnalytics();
      await initializeAnalytics();

      expect(mockPostHogConstructor).toHaveBeenCalledTimes(1);
      expect(mockPostHogConstructor).toHaveBeenCalledWith('phc_valid_key', expect.any(Object));
    });

    it('identifyAnalyticsUser chama client.identify com o userId', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      const { initializeAnalytics, identifyAnalyticsUser } = loadAnalyticsService();
      await initializeAnalytics();

      identifyAnalyticsUser('user-123');

      expect(mockIdentify).toHaveBeenCalledWith('user-123');
    });

    it('resetAnalyticsUser chama client.reset', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      const { initializeAnalytics, resetAnalyticsUser } = loadAnalyticsService();
      await initializeAnalytics();

      resetAnalyticsUser();

      expect(mockReset).toHaveBeenCalledTimes(1);
    });

    it('trackEvent chama client.capture com eventName e properties', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      const { initializeAnalytics, trackEvent } = loadAnalyticsService();
      await initializeAnalytics();

      trackEvent('screen_viewed', { screen_name: 'Blend' });

      expect(mockCapture).toHaveBeenCalledWith('screen_viewed', { screen_name: 'Blend' });
    });

    // CP-N0.4 — catálogo fechado de eventos (@blendi/shared, analytics/events.ts).
    it('trackEvent descarta propriedade fora do catálogo e valor de tipo errado', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      const { initializeAnalytics, trackEvent } = loadAnalyticsService();
      await initializeAnalytics();
      const untyped = trackEvent as unknown as (name: string, props?: Record<string, unknown>) => void;

      untyped('blend_completed', { blendiModel: 'ProPlus', durationSeconds: 40, calories: 320, foodName: 'banana' });
      untyped('ai_message_sent', { fromCache: 'sim' });

      expect(mockCapture).toHaveBeenNthCalledWith(1, 'blend_completed', { blendiModel: 'ProPlus', durationSeconds: 40 });
      expect(mockCapture).toHaveBeenNthCalledWith(2, 'ai_message_sent', {});
    });

    it('trackEvent não envia evento fora do catálogo', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      const { initializeAnalytics, trackEvent } = loadAnalyticsService();
      await initializeAnalytics();
      const untyped = trackEvent as unknown as (name: string, props?: Record<string, unknown>) => void;

      untyped('meal_calories_logged', { calories: 500 });

      expect(mockCapture).not.toHaveBeenCalled();
    });

    it('identifyAnalyticsUser nao propaga erro lancado pelo client', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      mockIdentify.mockImplementation(() => {
        throw new Error('falha simulada no identify');
      });
      const { initializeAnalytics, identifyAnalyticsUser } = loadAnalyticsService();
      await initializeAnalytics();

      expect(() => identifyAnalyticsUser('user-123')).not.toThrow();
    });

    it('resetAnalyticsUser nao propaga erro lancado pelo client', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      mockReset.mockImplementation(() => {
        throw new Error('falha simulada no reset');
      });
      const { initializeAnalytics, resetAnalyticsUser } = loadAnalyticsService();
      await initializeAnalytics();

      expect(() => resetAnalyticsUser()).not.toThrow();
    });

    it('trackEvent nao propaga erro lancado pelo client', async () => {
      mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
      mockCapture.mockImplementation(() => {
        throw new Error('falha simulada no capture');
      });
      const { initializeAnalytics, trackEvent } = loadAnalyticsService();
      await initializeAnalytics();

      expect(() => trackEvent('pantry_scan_completed')).not.toThrow();
    });
  });
});

// ─── CP-N0.1 ─────────────────────────────────────────────────────────────────

const EMAIL = 'pessoa.real@exemplo.com';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJh';
const BASE64 = 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(10);
const FORBIDDEN = [EMAIL, 'eyJhbGci', 'c2lnbmF0dXJh', BASE64.slice(0, 40), 'amendoim', 'vegano', 'from=2026', 'Tenho alergia'];

function expectClean(value: unknown): void {
  const text = JSON.stringify(value, (_key, v: unknown) => (v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v));
  for (const secret of FORBIDDEN) {
    expect(text).not.toContain(secret);
  }
}

/** Erro falso como os que o axios produz: mensagem/stack com dado e config/response com corpo e cabeçalho. */
function buildDirtyError(): Error {
  const error = new Error(`Falha para ${EMAIL} em GET /blend-logs?from=2026-01-01 Bearer ${JWT} data:image/jpeg;base64,${BASE64}`);
  error.stack = `Error: ${error.message}\n    at save (app.bundle:1:2)`;
  return Object.assign(error, {
    config: { headers: { Authorization: `Bearer ${JWT}` }, data: JSON.stringify({ allergies: ['amendoim'], diet: 'vegano' }) },
    response: { data: { message: 'Tenho alergia a amendoim', email: EMAIL } },
    cause: { imageBase64: BASE64 },
  });
}

describe('CP-N0.1 — inicialização do PostHog', () => {
  it('liga o autocapture de exceções e promises rejeitadas, sem console, sem session replay, com before_send', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
    const { initializeAnalytics } = loadAnalyticsService();
    await initializeAnalytics();

    const options = (mockPostHogConstructor.mock.calls[0] as unknown[] | undefined)?.[1] as Record<string, unknown>;
    expect(options).toMatchObject({
      captureAppLifecycleEvents: true,
      enableSessionReplay: false,
      errorTracking: { autocapture: { uncaughtExceptions: true, unhandledRejections: true, console: false } },
    });
    expect(typeof options.before_send).toBe('function');
    expect(options).not.toHaveProperty('autocapture');
  });
});

describe('CP-N0.1 — captureAppError', () => {
  it('sem chave do PostHog: nada é enviado e nada quebra', async () => {
    mockGetPostHogApiKey.mockReturnValue(null);
    const { initializeAnalytics, captureAppError } = loadAnalyticsService();
    captureAppError(buildDirtyError(), { area: 'api' });
    await initializeAnalytics();
    expect(() => captureAppError(buildDirtyError(), { area: 'render' })).not.toThrow();
    expect(mockPostHogConstructor).not.toHaveBeenCalled();
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('erro com e-mail, token, corpo com alergia/dieta, base64 e query: nada disso sai', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
    const { initializeAnalytics, captureAppError, setAnalyticsScreen } = loadAnalyticsService();
    await initializeAnalytics();
    setAnalyticsScreen('PantryScanner');

    // Campo fora da lista fechada (body): nunca sai.
    const contextWithExtra = {
      area: 'api' as const,
      method: 'GET',
      route: '/blend-logs/:id',
      status: 503,
      requestId: 'app-abc-123',
      body: { allergies: ['amendoim'] },
    };
    captureAppError(buildDirtyError(), contextWithExtra);

    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    const [sentError, properties] = mockCaptureException.mock.calls[0] as [Error, Record<string, unknown>];
    expectClean([sentError, properties]);
    expect(sentError).toBeInstanceOf(Error);
    expect(sentError).not.toHaveProperty('config');
    expect(sentError).not.toHaveProperty('response');
    expect(sentError.message).toContain('[email]');
    expect(properties).toMatchObject({
      area: 'api',
      method: 'GET',
      route: '/blend-logs/:id',
      status: 503,
      requestId: 'app-abc-123',
      screen: 'PantryScanner',
    });
    expect(properties).toHaveProperty('platform');
    expect(properties).not.toHaveProperty('body');
  });

  it('erro repetido em rajada sai uma vez só (proteção da cota)', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
    const { initializeAnalytics, captureAppError } = loadAnalyticsService();
    await initializeAnalytics();
    for (let i = 0; i < 20; i += 1) {
      captureAppError(new Error('MMKV write failed'), { area: 'storage', operation: 'mmkv-write:x' });
    }
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
  });

  it('erro antes da inicialização espera na fila e sai quando o PostHog sobe', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
    const { initializeAnalytics, captureAppError } = loadAnalyticsService();
    captureAppError(new Error('chave do MMKV'), { area: 'storage', operation: 'mmkv-encryption-key' });
    expect(mockCaptureException).not.toHaveBeenCalled();
    await initializeAnalytics();
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
  });

  it('não-Error e falha do SDK não quebram quem chama', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_valid_key');
    mockCaptureException.mockImplementation(() => {
      throw new Error('SDK caiu');
    });
    const { initializeAnalytics, captureAppError } = loadAnalyticsService();
    await initializeAnalytics();
    expect(() => captureAppError({ email: EMAIL }, { area: 'camera' })).not.toThrow();
    expect(() => captureAppError(`texto ${EMAIL}`, { area: 'ai' })).not.toThrow();
    expectClean(mockCaptureException.mock.calls);
  });
});

describe('CP-N0.1 — before_send (redactAnalyticsEvent)', () => {
  it('exceção automática: mensagem, stack e propriedades passam pelo redator; vars e código do frame saem', () => {
    const { redactAnalyticsEvent } = loadAnalyticsService();
    const event = {
      event: '$exception',
      properties: {
        token: 'phc_projeto',
        distinct_id: 'user-1',
        $exception_list: [
          {
            type: 'TypeError',
            value: `Cannot read x of ${EMAIL} at /pantry?email=${EMAIL}`,
            stacktrace: {
              type: 'raw',
              frames: [{ filename: 'app.bundle', function: 'save', lineno: 1, vars: { diet: 'vegano' }, context_line: `const allergies = ['amendoim']` }],
            },
          },
        ],
        $exception_steps: [{ $message: `abriu chat ${EMAIL}`, message: 'Tenho alergia a amendoim' }],
        extra: { imageBase64: BASE64, allergies: ['amendoim'] },
      },
    };

    const result = redactAnalyticsEvent(event);
    expect(result).not.toBeNull();
    expectClean(result);
    const properties = (result as { properties: Record<string, unknown> }).properties;
    expect(properties.token).toBe('phc_projeto');
    const [exception] = properties.$exception_list as Array<Record<string, unknown>>;
    expect(exception?.type).toBe('TypeError');
    const [frame] = (exception?.stacktrace as { frames: Array<Record<string, unknown>> }).frames;
    expect(frame).toMatchObject({ filename: 'app.bundle', function: 'save', lineno: 1 });
    expect(frame).not.toHaveProperty('vars');
    expect(frame).not.toHaveProperty('context_line');
  });

  it('evento comum de analytics segue igual quando não tem dado sensível', () => {
    const { redactAnalyticsEvent } = loadAnalyticsService();
    const event = { event: 'screen_viewed', properties: { token: 'phc_projeto', screen_name: 'Blend', source: 'home_card' } };
    expect(redactAnalyticsEvent(event as never)).toEqual(event);
  });
});


// CP-N1.6 — source maps: o filtro de privacidade não pode quebrar a simbolização,
// e o erro de teste sai com contexto fechado.
describe('CP-N1.6 — source maps', () => {
  it('before_send preserva os campos de frame que o PostHog usa para achar o mapa (chunk_id, arquivo, linha, coluna)', () => {
    const { redactAnalyticsEvent } = loadAnalyticsService();
    const hermesFrame = {
      platform: 'hermes',
      filename: 'address at index.android.bundle',
      abs_path: 'address at index.android.bundle',
      function: 'handleSourceMapTestLongPress',
      lineno: 1,
      colno: 1834567,
      in_app: true,
      chunk_id: '0e0b4d3c-5a1f-4b7e-9c2d-8f6a1b2c3d4e',
    };
    const result = redactAnalyticsEvent({
      event: '$exception',
      properties: {
        $exception_list: [{ type: 'Error', value: 'BLENDi source map test', stacktrace: { type: 'raw', frames: [hermesFrame] } }],
      },
    });

    const [exception] = (result as unknown as { properties: { $exception_list: Array<{ stacktrace: { frames: unknown[] } }> } })
      .properties.$exception_list;
    expect(exception?.stacktrace.frames[0]).toEqual(hermesFrame);
  });

  it('sendSourceMapTestError: sem PostHog configurado não envia e avisa (false)', async () => {
    mockGetPostHogApiKey.mockReturnValue(null);
    const { initializeAnalytics, sendSourceMapTestError } = loadAnalyticsService();
    await initializeAnalytics();

    expect(sendSourceMapTestError()).toBe(false);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('sendSourceMapTestError: Error criado no nosso código, mensagem fixa, contexto fechado, sem limite de repetição', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_test');
    const { initializeAnalytics, sendSourceMapTestError, setAnalyticsScreen, SOURCE_MAP_TEST_ERROR_MESSAGE } =
      loadAnalyticsService();
    await initializeAnalytics();
    setAnalyticsScreen('Me');

    expect(sendSourceMapTestError()).toBe(true);
    expect(sendSourceMapTestError()).toBe(true);

    expect(mockCaptureException).toHaveBeenCalledTimes(2);
    const [error, properties] = mockCaptureException.mock.calls[0] as [Error, Record<string, unknown>];
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(SOURCE_MAP_TEST_ERROR_MESSAGE);
    expect(SOURCE_MAP_TEST_ERROR_MESSAGE).toBe('BLENDi source map test');
    expect(error.stack).toContain('analytics.service');
    // Lista fechada: só estas chaves podem sair (appVersion some quando o Constants do teste não tem versão).
    const allowed = ['appVersion', 'area', 'operation', 'platform', 'screen'];
    expect(Object.keys(properties).filter(key => !allowed.includes(key))).toEqual([]);
    expect(properties).toMatchObject({ area: 'diagnostics', operation: 'source-map-test', screen: 'Me' });
  });

  it('sendSourceMapTestError: falha do SDK não lança', async () => {
    mockGetPostHogApiKey.mockReturnValue('phc_test');
    const { initializeAnalytics, sendSourceMapTestError } = loadAnalyticsService();
    await initializeAnalytics();
    mockCaptureException.mockImplementation(() => {
      throw new Error('sdk');
    });

    expect(() => sendSourceMapTestError()).not.toThrow();
    expect(sendSourceMapTestError()).toBe(false);
  });
});
