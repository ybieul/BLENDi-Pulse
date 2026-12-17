// apps/mobile/src/features/diet/hooks/useScrollToFocusedField.ts
// CP-N3.2 — Rolar até o campo focado (o app não tem KeyboardAwareScrollView).
// O mesmo padrão da NutritionGoalsScreen: offsets por onLayout, scrollTo no
// foco e de novo em keyboardDidShow (a área rolável encolheu).
//
//   const { scrollRef, registerField, onFieldFocus, onFieldBlur } = useScrollToFocusedField();
//   <ScrollView ref={scrollRef}> … <View onLayout={registerField('name')}>
//     <TextInput onFocus={() => onFieldFocus('name')} onBlur={() => onFieldBlur('name')} />
// Com useNumericFieldChain: chame o onFocus/onBlur do chain DENTRO destes
// (fieldProps sobrescreve onFocus/onBlur).
// Offset do onLayout é relativo ao PAI: registre a View filha direta do
// conteúdo do ScrollView (ou some `containerOffset` com registerContainer).

import { useCallback, useEffect, useRef } from 'react';
import { Keyboard, type LayoutChangeEvent, type ScrollView } from 'react-native';
import { spacing } from '@blendi/shared';

/** Folga acima do campo ao rolar (token: espaço de seção). */
const FOCUS_SCROLL_MARGIN = spacing['4xl'];

export function useScrollToFocusedField() {
  const scrollRef = useRef<ScrollView>(null);
  const offsets = useRef(new Map<string, number>());
  const containerOffset = useRef(0);
  const focused = useRef<string | null>(null);

  const scrollToField = useCallback((field: string) => {
    const offset = containerOffset.current + (offsets.current.get(field) ?? 0);
    scrollRef.current?.scrollTo({ y: Math.max(0, offset - FOCUS_SCROLL_MARGIN), animated: true });
  }, []);

  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      if (focused.current) scrollToField(focused.current);
    });
    return () => subscription.remove();
  }, [scrollToField]);

  const registerField = useCallback(
    (field: string) => (event: LayoutChangeEvent) => {
      offsets.current.set(field, event.nativeEvent.layout.y);
    },
    [],
  );

  const registerContainer = useCallback((event: LayoutChangeEvent) => {
    containerOffset.current = event.nativeEvent.layout.y;
  }, []);

  const onFieldFocus = useCallback(
    (field: string) => {
      focused.current = field;
      scrollToField(field);
    },
    [scrollToField],
  );

  /** Campo dentro de um bloco (ex.: DietItemsEditor → onFieldFocus(chave, y)): y relativo ao bloco registrado. */
  const onNestedFieldFocus = useCallback(
    (field: string, yWithinContainer: number) => {
      offsets.current.set(field, yWithinContainer);
      onFieldFocus(field);
    },
    [onFieldFocus],
  );

  const onFieldBlur = useCallback((field: string) => {
    if (focused.current === field) focused.current = null;
  }, []);

  return { scrollRef, registerField, registerContainer, onFieldFocus, onNestedFieldFocus, onFieldBlur, scrollToField };
}
