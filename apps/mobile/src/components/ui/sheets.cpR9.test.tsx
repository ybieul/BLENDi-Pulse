// CP-R9 — Folhas redesenhadas nesta rodada nos DOIS temas: a folha usa a cor
// e a borda da paleta do tema em uso, o véu é o do kit, e o fechar tem nome
// para o leitor de tela. Ações iguais (escolher o dia, confirmar a hora,
// fechar, começar o blend).
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { darkColors, lightColors, type Colors, type LocalDate, type PulseAiRecipe } from '@blendi/shared';

let mockTheme: Colors = lightColors;
jest.mock('../../hooks/useColors', () => ({ useColors: () => mockTheme }));

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key,
    locale: 'pt-BR',
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('../../hooks/useFormatNumbers', () => ({
  useFormatNumbers: () => ({
    formatCount: (value: number) => String(value),
    formatDecimal: (value: number) => String(value),
  }),
}));

jest.mock('../../config/api', () => ({ api: {} }));

jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

jest.mock('../../hooks/useDateFormat', () => ({
  useDateFormat: () => ({ formatDate: (date: string) => date, formatTime: (date: string) => date }),
}));

jest.mock('../../hooks/useUnits', () => ({
  useUnits: () => ({
    unitSystem: 'metric',
    displayVolume: (valueInMl: number) => `${valueInMl} ml`,
  }),
}));

jest.mock('../../features/tutorial/useTutorialBlockingSurface', () => ({
  useTutorialBlockingSurface: () => undefined,
}));

import { CopyDayPickerSheet } from '../diary/CopyDayPickerSheet';
import { TimeWheelSheet } from './TimeWheelSheet';
import { DietSheet } from '../../features/diet/components/DietSheet';
import { DailyRecipeDetailSheet } from '../home/DailyRecipeDetailSheet';

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

const THEMES: [string, Colors][] = [
  ['claro', lightColors],
  ['escuro', darkColors],
];

const RECIPE: PulseAiRecipe = {
  title: 'Shake de banana',
  ingredients: [
    { name: 'Banana', amount: '1' },
    { name: 'Aveia', amount: '30 g' },
  ],
  macros: { protein: 28, carbs: 30, fat: 2, calories: 250 },
  prepTimeSeconds: 120,
  blendInstruction: 'Bata por 40 segundos.',
  hasSubstitutes: false,
};

const BODY = 'conteúdo';
const TODAY = '2026-12-30' as LocalDate;
const YESTERDAY = '2026-12-29' as LocalDate;

function expectThemedSheet(testID: string, theme: Colors) {
  const sheet = flat(screen.getByTestId(testID).props.style);
  expect(sheet.backgroundColor).toBe(theme.surface.sheet);
  expect(sheet.borderColor).toBe(theme.surface.sheetBorder);
}

describe.each(THEMES)('CP-R9 · folhas no tema %s', (_name, theme) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('copiar para outro dia: folha do tema, véu com nome e o dia escolhido', () => {
    const onPick = jest.fn<void, [string]>();
    const onClose = jest.fn<void, []>();
    render(
      <CopyDayPickerSheet
        visible
        today={TODAY}
        fromDate={YESTERDAY}
        onPick={onPick}
        onClose={onClose}
      />
    );
    expectThemedSheet('copy-day-picker', theme);
    fireEvent.press(screen.getByTestId('copy-day-2026-12-30'));
    expect(onPick).toHaveBeenCalledWith('2026-12-30');
    fireEvent.press(screen.getByText('copy.cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('roda da hora: folha do tema e o confirmar do kit com a hora', () => {
    const onConfirm = jest.fn<void, [{ hour: number; minute: number }]>();
    render(
      <TimeWheelSheet
        visible
        initialHour={8}
        initialMinute={30}
        onConfirm={onConfirm}
        onClose={jest.fn<void, []>()}
      />
    );
    expectThemedSheet('time-wheel-sheet', theme);
    fireEvent.press(screen.getByTestId('time-wheel-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ hour: 8, minute: 30 });
  });

  it('folha da dieta: folha do tema e fechar com nome', () => {
    const onClose = jest.fn<void, []>();
    render(
      <DietSheet visible onClose={onClose} title="Editar">
        <Text>{BODY}</Text>
      </DietSheet>
    );
    expectThemedSheet('diet-sheet', theme);
    const close = screen.getByTestId('diet-sheet-close');
    expect(close.props.accessibilityLabel).toBeTruthy();
    fireEvent.press(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('receita do dia: folha do kit no tema, ingredientes e começar o blend', () => {
    const onStartBlend = jest.fn<void, [PulseAiRecipe]>();
    render(
      <DailyRecipeDetailSheet
        recipe={RECIPE}
        onClose={jest.fn<void, []>()}
        onStartBlend={onStartBlend}
        onOpenPantry={jest.fn<void, []>()}
      />
    );
    expectThemedSheet('daily-recipe-detail-sheet', theme);
    expect(
      screen.getByTestId('daily-recipe-detail-backdrop', { includeHiddenElements: true }).props
        .accessibilityLabel
    ).toBeTruthy();
    expect(screen.getAllByTestId('daily-recipe-detail-ingredient')).toHaveLength(2);
    fireEvent.press(screen.getByTestId('daily-recipe-detail-start-blend'));
    expect(onStartBlend).toHaveBeenCalledWith(RECIPE);
  });
});
