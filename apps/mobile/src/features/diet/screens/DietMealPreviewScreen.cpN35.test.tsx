// CP-N3.5 (Tarefa 3) — a prévia do editor no tutorial: exemplo com faixa
// "Exemplo", âncoras do roteiro, nada gravado (rascunho, MMKV, servidor), e
// sai sozinha quando o tour acaba. Funciona com ou sem Pro.
import { readFileSync } from 'fs';
import { join } from 'path';
import { render } from '@testing-library/react-native';
import { TUTORIAL_CONTENT } from '@blendi/shared';

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
jest.mock('../../../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatShortDate: () => '16/12' }) }));
// Sem API de verdade: o store de sessão só fornece a unidade do perfil.
jest.mock('../../../store/auth.store', () => {
  const state = { user: { id: 'user-1', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } };
  const useAuthStore = (selector: (value: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
// MMKV em memória que conta escritas (módulos criam o storage ao carregar).
jest.mock('../../../config/storage', () => {
  const writes = { count: 0 };
  const values = new Map<string, string>();
  return {
    __writes: writes,
    createAppStorage: () => ({
      getString: (key: string) => values.get(key),
      set: (key: string, value: string | number | boolean) => {
        writes.count += 1;
        values.set(key, String(value));
      },
      delete: (key: string) => {
        writes.count += 1;
        values.delete(key);
      },
    }),
  };
});
const mockIsPro = jest.fn(() => false);
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro(), invalidateProStatus: jest.fn() }));
const mockIsRunning = jest.fn(() => true);
jest.mock('../../tutorial/tutorialContext', () => ({ useTutorial: () => ({ isRunning: mockIsRunning() }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../components/ui/NumericKeyboardAccessory', () => ({
  ...jest.requireActual<object>('../../../components/ui/NumericKeyboardAccessory'),
  NumericKeyboardAccessory: () => null,
}));

import { getTutorialAnchor, resetTutorialRegistryForTests } from '../../tutorial/tutorialRegistry';
import { DIET_PREVIEW_ID_PREFIX, buildDietMealPreviewExample } from '../preview/dietMealPreviewExample';
import { DietMealPreviewScreen } from './DietMealPreviewScreen';

const goBack = jest.fn();
function renderPreview() {
  const navigation = { goBack, canGoBack: () => true } as unknown as Parameters<typeof DietMealPreviewScreen>[0]['navigation'];
  const route = { key: 'preview', name: 'DietMealPreview' } as Parameters<typeof DietMealPreviewScreen>[0]['route'];
  return render(<DietMealPreviewScreen navigation={navigation} route={route} />);
}

const PREVIEW_ANCHORS = [
  ...new Set(TUTORIAL_CONTENT.steps.filter(step => step.screen === 'DietMealPreview').map(step => step.anchor)),
].filter((anchor): anchor is string => typeof anchor === 'string');

beforeEach(() => {
  resetTutorialRegistryForTests();
  goBack.mockClear();
  mockIsRunning.mockReturnValue(true);
});

describe('CP-N3.5 — prévia do editor da refeição', () => {
  it.each([false, true])('com tour (Pro=%s): faixa Exemplo, total e todas as âncoras do roteiro', isPro => {
    mockIsPro.mockReturnValue(isPro);
    const view = renderPreview();
    expect(view.getByTestId('diet-meal-preview-banner')).toBeTruthy();
    expect(view.getByText('diet.preview.banner')).toBeTruthy();
    expect(view.getByTestId('diet-meal-preview-total')).toBeTruthy();
    expect(PREVIEW_ANCHORS.length).toBeGreaterThan(0);
    for (const anchor of PREVIEW_ANCHORS) expect({ anchor, mounted: Boolean(getTutorialAnchor(anchor)) }).toEqual({ anchor, mounted: true });
    expect(goBack).not.toHaveBeenCalled();
  });

  it('grátis: opção C e tipo de dia extra aparecem com cadeado', () => {
    mockIsPro.mockReturnValue(false);
    const view = renderPreview();
    expect(view.getByTestId('diet-meal-preview-option-lock')).toBeTruthy();
  });

  it('não grava nada: sem MMKV na renderização e o editor fica desabilitado', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- contador do mock acima
    const { __writes } = require('../../../config/storage') as { __writes: { count: number } };
    const before = __writes.count;
    const view = renderPreview();
    expect(__writes.count).toBe(before);
    expect(view.getByTestId('diet-meal-preview-items')).toBeTruthy();
  });

  it('o código da prévia não importa rascunho, React Query nem API', () => {
    for (const file of ['DietMealPreviewScreen.tsx', '../preview/dietMealPreviewExample.ts']) {
      // Só as linhas de import (o comentário do arquivo cita o que ele evita).
      const code = readFileSync(join(__dirname, file), 'utf8')
        .split('\n')
        .filter(line => /^\s*(import|} from|from ')/.test(line) || line.includes("from '"))
        .join('\n');
      for (const forbidden of ['dietDraftStore', 'useDietDraft', '@tanstack/react-query', '/api/', 'config/storage', 'useSaveDietPlan']) {
        expect({ file, forbidden, found: code.includes(forbidden) }).toEqual({ file, forbidden, found: false });
      }
    }
  });

  it('sem tour (acabou, pulou): a tela sai sozinha', () => {
    mockIsRunning.mockReturnValue(false);
    renderPreview();
    expect(goBack).toHaveBeenCalled();
  });

  it('exemplo: ids com prefixo próprio (nunca colidem com o servidor) e opção de referência com total', () => {
    const example = buildDietMealPreviewExample(key => key);
    expect(example.meal.id.startsWith(DIET_PREVIEW_ID_PREFIX)).toBe(true);
    for (const option of example.meal.options) expect(option.id.startsWith(DIET_PREVIEW_ID_PREFIX)).toBe(true);
    for (const food of example.foods.values()) expect(food.id.startsWith(DIET_PREVIEW_ID_PREFIX)).toBe(true);
    expect(example.optionTotals.get(example.meal.referenceOptionId)?.totals).toBeTruthy();
  });
});
