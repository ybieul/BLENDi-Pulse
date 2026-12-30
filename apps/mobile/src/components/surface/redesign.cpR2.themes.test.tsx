// CP-R2 — Peças redesenhadas nesta rodada nos DOIS temas, e a acessibilidade
// que a rodada exigiu:
//   • as cores vêm da paleta do tema em uso (nada fixo do claro no escuro);
//   • botões só com ícone têm rótulo falado (±5 s, favoritos, estrelas,
//     tirar a receita) e o mínimo de 44 pt;
//   • linhas com check anunciam o estado; estrelas e passos dizem o que são.
import { StyleSheet, View } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { darkColors, lightColors, sizes, type FavoriteItem, type PantryIngredient } from '@blendi/shared';

let mockTheme = lightColors;
jest.mock('../../hooks/useColors', () => ({ useColors: () => mockTheme }));

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: {},
}));

jest.mock('../../features/tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: null }) => unknown) => selector({ user: null }),
}));
jest.mock('../../utils/shareCard.utils', () => ({ generateAndShare: jest.fn() }));
jest.mock('../shoppingList/AddToListSheet', () => ({ AddToListSheet: () => null }));
jest.mock('../shareCards/ShareFormatSheet', () => ({ ShareFormatSheet: () => null }));
jest.mock('../shareCards/RecipeShareCard', () => ({ RecipeShareCard: () => null }));

import { TimerControls } from '../blend/TimerControls';
import { StepModeView } from '../blend/StepModeView';
import { RatingBottomSheet } from '../blend/RatingBottomSheet';
import { FavoriteCard } from '../favorites/FavoriteCard';
import { IngredientCheckItem } from '../pantryScanner/IngredientCheckItem';
import { AllergyConfirmationSheet } from '../allergies/AllergyConfirmationSheet';
import { AgeConfirmationSheet } from '../pulseAi/AgeConfirmationSheet';

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

const FAVORITE: FavoriteItem = {
  id: 'fav-1',
  recipeName: 'Verde',
  ingredients: [{ name: 'Espinafre', amount: '1 xíc.' }],
  protein: 20,
  carbs: 30,
  fat: 5,
  calories: 250,
  prepTimeSeconds: 60,
  blendInstruction: 'Bata 40 s',
  hasSubstitutes: false,
  createdAt: '2026-12-01T10:00:00.000Z',
} as FavoriteItem;

const YOGURT: PantryIngredient = { name: 'Iogurte', confidence: 'high', blendSuitable: true } as PantryIngredient;

describe.each([
  ['claro', lightColors],
  ['escuro', darkColors],
] as const)('CP-R2 — peças da rodada no tema %s', (_label, theme) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('timer pronto: ±5 s com rótulo falado, 44 pt e borda do cartão do tema', () => {
    render(<TimerControls status="ready" duration={45} onAdjust={jest.fn()} onStart={jest.fn()} onStop={jest.fn()} />);
    for (const id of ['blend-adjust-minus', 'blend-adjust-plus']) {
      const button = screen.getByTestId(id);
      expect(button.props.accessibilityLabel).toMatch(/^blend\.adjust(Minus|Plus)$/);
    }
    expect(screen.getByLabelText('blend.adjustMinus')).toBeTruthy();
    const box = flat(screen.getByTestId('blend-adjust-minus').findByType(View).props.style);
    expect(box.width).toBeGreaterThanOrEqual(sizes.touchTarget);
    expect(box.borderColor).toBe(theme.dataviz.cardBorder);
  });

  it('passos: o botão Pulsar fala o contador e usa o cartão do tema', () => {
    render(<StepModeView steps={[{ text: 'Pulse', pulseCount: 4 }]} onComplete={jest.fn()} />);
    const pulse = screen.getByTestId('blend-pulse');
    expect(pulse.props.accessibilityLabel).toBe('blend.pulseButton');
    expect(pulse.props.accessibilityValue).toEqual({ text: 'blend.pulseCounter:{"current":0,"target":4}' });
    expect(flat(pulse.props.style).backgroundColor).toBe(theme.dataviz.card);
  });

  it('avaliação: cada estrela diz quantas estrelas é e tem 44 pt; folha na cor do tema', () => {
    render(<RatingBottomSheet visible onRate={jest.fn()} onSkip={jest.fn()} />);
    for (let value = 1; value <= 5; value += 1) {
      const star = screen.getByTestId(`blend-rate-${value}`);
      expect(star.props.accessibilityLabel).toBe(`blend.rateStar:{"count":${value}}`);
      expect(flat(star.props.style).minWidth).toBeGreaterThanOrEqual(sizes.touchTarget);
    }
    expect(flat(screen.getByTestId('blend-rating-sheet').props.style).backgroundColor).toBe(theme.surface.sheet);
  });

  it('favorito: os três botões só com ícone têm rótulo e o desfavoritar diz o nome', () => {
    const onRemove = jest.fn();
    render(<FavoriteCard item={FAVORITE} onStartBlend={jest.fn()} onRemove={onRemove} />);
    expect(screen.getByTestId('favorite-add-to-list-fav-1').props.accessibilityLabel).toBe('shoppingList.addToShoppingList');
    expect(screen.getByTestId('favorite-share-fav-1').props.accessibilityLabel).toBe('share.shareRecipe');
    const remove = screen.getByTestId('favorite-remove-fav-1');
    expect(remove.props.accessibilityLabel).toBe('favorites.removeA11y:{"name":"Verde"}');
    expect(remove.props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(remove);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(flat(screen.getByTestId('favorite-card-fav-1').props.style).backgroundColor).toBe(theme.dataviz.card);
  });

  it('item do Pantry: checkbox com estado, etiqueta de alergia no vermelho do tema', () => {
    render(
      <IngredientCheckItem
        ingredient={YOGURT}
        checked={false}
        onToggle={jest.fn()}
        allergyLabel="Alergia"
        allergyA11yLabel="Iogurte, alergia"
        testID="item"
      />,
    );
    const row = screen.getByTestId('item');
    expect(row.props.accessibilityRole).toBe('checkbox');
    expect(row.props.accessibilityState).toMatchObject({ checked: false });
    expect(row.props.accessibilityLabel).toBe('Iogurte, alergia');
    expect(flat(screen.getByTestId('item-allergy').props.style).color).toBe(theme.surface.tones.red.fg);
  });

  it('confirmações (alergia e idade): folha na cor do tema, dois botões iguais', () => {
    render(<AllergyConfirmationSheet allergens={{ items: ['milk'], other: [] } as never} onConfirm={jest.fn()} onDecline={jest.fn()} onDismiss={jest.fn()} />);
    expect(flat(screen.getByTestId('allergy-confirmation-sheet').props.style).backgroundColor).toBe(theme.surface.sheet);
    const confirm = flat(screen.getByTestId('allergy-confirmation-confirm').props.style);
    const decline = flat(screen.getByTestId('allergy-confirmation-decline').props.style);
    expect(confirm.backgroundColor).toBe(decline.backgroundColor);
    screen.unmount();

    render(<AgeConfirmationSheet visible onAnswer={jest.fn()} onDismiss={jest.fn()} />);
    expect(flat(screen.getByTestId('age-confirmation-sheet').props.style).backgroundColor).toBe(theme.surface.sheet);
  });
});
