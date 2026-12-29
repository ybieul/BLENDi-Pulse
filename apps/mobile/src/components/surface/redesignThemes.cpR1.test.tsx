// CP-R1 — Os dois temas saem dos MESMOS tokens: cada peça redesenhada da
// rodada é renderizada no claro e no escuro e pega a cor do tema da vez
// (nada fixo). O hero é plum escuro nos dois temas (texto claro nos dois).
import { StyleSheet, Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { darkColors, lightColors, sizes, type Colors } from '@blendi/shared';

let mockTheme: 'light' | 'dark' = 'light';
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { darkColors: dark, lightColors: light } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => (mockTheme === 'dark' ? dark : light) };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
jest.mock('../../hooks/useFormatNumbers', () => ({
  useFormatNumbers: () => ({ formatCount: (value: number) => String(value), formatDecimal: (value: number) => String(value) }),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../config/api', () => ({ api: { get: jest.fn(), post: jest.fn() } }));
// Ícone sem fonte assíncrona (evita aviso de act() — o ícone não é o alvo aqui).
jest.mock('./icons', () => ({ APP_ICONS: {}, AppIcon: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { DiarySummaryCard } from '../diary/DiarySummaryCard';
import { DietScreenHeader } from '../../features/diet/components/DietScreenHeader';
import { DietTargetsPanel } from '../../features/targets/components/DietTargetsPanel';
import { TargetModeSelector } from '../../features/targets/components/TargetModeSelector';
import { TargetWarningBox } from '../../features/targets/components/TargetWarningBox';

const THEMES: ReadonlyArray<['light' | 'dark', Colors]> = [
  ['light', lightColors],
  ['dark', darkColors],
];

type Flat = { backgroundColor?: string; borderColor?: string; color?: string; minHeight?: number; width?: number; height?: number };
const flat = (style: unknown) => (StyleSheet.flatten(style as never) ?? {}) as Flat;

describe.each(THEMES)('CP-R1 — tema %s', (theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('Minhas metas: cartão marcado com o degradê do tema e o outro com a borda do tema', () => {
    const utils = render(<TargetModeSelector disabled={false} modes={['app', 'diet', 'manual']} onSelect={() => undefined} selected="diet" />);
    const gradients = utils.UNSAFE_getAllByType(LinearGradient);
    expect(gradients).toHaveLength(1);
    expect(gradients[0].props.colors).toEqual(colors.surface.optionOn.colors);
    expect(utils.getByTestId('targets-mode-diet').props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(JSON.stringify(utils.toJSON())).toContain(colors.surface.optionOffBorder);
  });

  it('aviso do piso: fundo e borda âmbar do tema', () => {
    const utils = render(<TargetWarningBox message="targets.belowFloor" testID="warning" />);
    const box = flat(utils.getByTestId('warning').props.style);
    expect(box.backgroundColor).toBe(colors.surface.warningBg);
    expect(box.borderColor).toBe(colors.surface.warningBorder);
  });

  it('Base da meta sem dieta: cartão do tema (dataviz.card)', () => {
    const utils = render(
      <DietTargetsPanel
        basis="declared"
        diet={null}
        disabled={false}
        isPro={false}
        onLockedPress={() => undefined}
        onOpenDiet={() => undefined}
        onSelectBasis={() => undefined}
      />
    );
    expect(flat(utils.getByTestId('targets-diet-empty').props.style).backgroundColor).toBe(colors.dataviz.card);
  });

  it('hero do Diário: texto claro do hero nos dois temas', () => {
    const totals = { calories: 1200, protein: 80, carbs: 120, fat: 40 };
    const targets = { calories: 2000, protein: 120, carbs: 220, fat: 60 };
    const utils = render(<DiarySummaryCard targets={targets} totals={totals} />);
    const heroTexts = utils.UNSAFE_getAllByType(Text).map(node => flat(node.props.style).color);
    expect(heroTexts).toContain(colors.surface.heroText);
  });

  it('cabeçalho das telas da dieta: voltar com rótulo e toque de 44 pt', () => {
    const utils = render(<DietScreenHeader backLabel="diary.segments.lists" onBack={() => undefined} testID="diet-header" title="diet.screens.dietPlan" />);
    const back = utils.getByTestId('diet-header-back');
    expect(back.props.accessibilityLabel).toBeTruthy();
    expect(flat(back.props.style).minHeight ?? 0).toBeGreaterThanOrEqual(sizes.touchTarget);
  });
});
