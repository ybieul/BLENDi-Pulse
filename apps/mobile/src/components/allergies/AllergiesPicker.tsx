// apps/mobile/src/components/allergies/AllergiesPicker.tsx
// CP-B6 — cadastro de alergias: os 8 botões prontos (ALLERGY_CODE_VALUES),
// o campo livre (até 10 itens de até 40 caracteres, sem repetir pela
// normalização do shared) e o texto de honestidade, sempre visível. Fonte
// única: usado pela tela de dieta do onboarding e pela tela "Alergias" do
// perfil — quem usa decide o que fazer com a lista.
//
// CP-R2: `appearance="surface"` desenha com as cores do kit (tela "Alergias"
// do Perfil, redesenhada). O padrão continua igual para o onboarding
// (rodada 3). Os ícones vêm do mapa do kit com os mesmos glifos de antes.

import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  ALLERGY_CODE_VALUES,
  ALLERGY_CUSTOM_ITEM_MAX_LENGTH,
  ALLERGY_CUSTOM_MAX_ITEMS,
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  isSameAllergyItem,
  sanitizeSingleLineText,
  opacities,
  sizes,
  spacing,
  surface,
  type AllergyCode,
  type UserAllergies,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { ALLERGY_TITLE_KEYS } from '../../utils/allergies.utils';
import { AppIcon } from '../surface/icons';
import { InlineNotice } from '../surface/Notice';

export interface AllergiesPickerProps {
  value: UserAllergies;
  onChange: (next: UserAllergies) => void;
  disabled?: boolean;
  /** 'surface' = visual do redesign (Perfil). Padrão: o de antes (onboarding). */
  appearance?: 'default' | 'surface';
}

type CustomError = 'limit' | 'duplicate' | null;

export function AllergiesPicker({ value, onChange, disabled = false, appearance = 'default' }: AllergiesPickerProps) {
  const isSurface = appearance === 'surface';
  const colors = useColors();
  const { t } = useAppTranslation();
  const [draft, setDraft] = useState('');
  const [customError, setCustomError] = useState<CustomError>(null);

  const toggleCode = (code: AllergyCode) => {
    const common = value.common.includes(code)
      ? value.common.filter(current => current !== code)
      : ALLERGY_CODE_VALUES.filter(current => current === code || value.common.includes(current));
    onChange({ ...value, common });
  };

  const addCustom = () => {
    const item = sanitizeSingleLineText(draft).slice(0, ALLERGY_CUSTOM_ITEM_MAX_LENGTH).trim();
    if (!item) return;

    if (value.custom.some(existing => isSameAllergyItem(existing, item))) {
      setCustomError('duplicate');
      return;
    }

    if (value.custom.length >= ALLERGY_CUSTOM_MAX_ITEMS) {
      setCustomError('limit');
      return;
    }

    setCustomError(null);
    setDraft('');
    onChange({ ...value, custom: [...value.custom, item] });
  };

  const removeCustom = (item: string) => {
    setCustomError(null);
    onChange({ ...value, custom: value.custom.filter(current => current !== item) });
  };

  const canAdd = !disabled && draft.trim().length > 0;
  const atLimit = value.custom.length >= ALLERGY_CUSTOM_MAX_ITEMS;

  const styles = StyleSheet.create({
    root: {
      gap: spacing.md,
    },
    label: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    chip: {
      minHeight: sizes.touchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: surface.allergyPicker.chipGap,
      borderRadius: borderRadius.full,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[15],
      backgroundColor: colors.overlay.plum[6],
      paddingHorizontal: spacing.md,
    },
    chipSelected: {
      borderColor: colors.overlay.error[65],
      backgroundColor: colors.overlay.error[12],
    },
    chipLabel: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
    },
    addRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      alignItems: 'center',
    },
    input: {
      flex: 1,
      minHeight: sizes.touchTarget,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[16],
      backgroundColor: colors.overlay.plum[6],
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      paddingHorizontal: spacing.md,
    },
    addButton: {
      minHeight: sizes.touchTarget,
      justifyContent: 'center',
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[15],
      paddingHorizontal: spacing.md,
      opacity: canAdd ? 1 : surface.allergyPicker.addDisabledOpacity,
    },
    addButtonLabel: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    error: {
      color: colors.feedback.error,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
    },
    customItem: {
      minHeight: sizes.touchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.error[40],
      backgroundColor: colors.overlay.error[6],
      paddingLeft: spacing.md,
    },
    customItemLabel: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
    },
    removeButton: {
      width: sizes.touchTarget,
      height: sizes.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    honesty: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.warning[42],
      backgroundColor: colors.overlay.warning[8],
      padding: spacing.md,
    },
    honestyText: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      lineHeight: surface.allergyPicker.lineHeight,
    },
  });

  // Redesign: as mesmas peças com as cores e medidas do kit.
  const palette = colors.surface;
  const red = palette.tones.red;
  const kitStyles = StyleSheet.create({
    label: { color: palette.textMuted, fontSize: surface.type.overline, letterSpacing: surface.type.overlineLetterSpacing, textTransform: 'uppercase' },
    chip: {
      minHeight: sizes.touchTarget,
      borderRadius: borderRadius.full,
      borderColor: palette.pillOffBorder,
      backgroundColor: palette.inner,
      paddingHorizontal: surface.pill.paddingX,
    },
    chipSelected: { borderColor: red.fg, backgroundColor: red.bg },
    chipLabel: { fontSize: surface.type.body },
    input: {
      minHeight: sizes.touchTarget,
      borderRadius: surface.inner.radius,
      borderColor: palette.fieldBorder,
      backgroundColor: palette.field,
      fontSize: surface.type.body,
    },
    addButton: {
      minHeight: sizes.touchTarget,
      borderRadius: surface.inner.radius,
      borderColor: palette.pillOffBorder,
      backgroundColor: palette.inner,
      opacity: canAdd ? 1 : opacities.disabled,
    },
    addButtonLabel: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
    error: { color: red.fg },
    customItem: { minHeight: sizes.touchTarget, borderRadius: surface.inner.radius, borderColor: red.bg, backgroundColor: red.bg },
  });
  const checkColor = isSurface ? red.fg : colors.feedback.error;

  return (
    <View style={styles.root} testID="allergies-picker">
      <Text style={[styles.label, isSurface && kitStyles.label]} accessibilityRole="header">{t('allergies.picker.commonLabel')}</Text>
      <View style={styles.chips}>
        {ALLERGY_CODE_VALUES.map(code => {
          const selected = value.common.includes(code);
          const label = t(ALLERGY_TITLE_KEYS[code]);
          return (
            <Pressable
              key={code}
              accessibilityRole="checkbox"
              accessibilityLabel={t('allergies.picker.optionA11y', { item: label })}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => { toggleCode(code); }}
              style={[styles.chip, isSurface && kitStyles.chip, selected ? [styles.chipSelected, isSurface && kitStyles.chipSelected] : null]}
              testID={`allergy-option-${code}`}
            >
              {selected ? <AppIcon name="check" size={sizes.iconXs} color={checkColor} /> : null}
              <Text style={[styles.chipLabel, isSurface && kitStyles.chipLabel]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.label, isSurface && kitStyles.label]} accessibilityRole="header">{t('allergies.picker.customLabel')}</Text>
      {value.custom.map(item => (
        <View key={item} style={[styles.customItem, isSurface && kitStyles.customItem]} testID="allergy-custom-item">
          <Text style={styles.customItemLabel} numberOfLines={1}>{item}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('allergies.picker.customRemoveA11y', { item })}
            disabled={disabled}
            onPress={() => { removeCustom(item); }}
            style={styles.removeButton}
            testID={`allergy-custom-remove-${item}`}
          >
            <AppIcon name="close" size={surface.allergyPicker.icon} color={colors.text.secondary} />
          </Pressable>
        </View>
      ))}

      {!atLimit ? (
        <View style={styles.addRow}>
          <TextInput
            style={[styles.input, isSurface && kitStyles.input]}
            accessibilityLabel={t('allergies.picker.customAddA11y')}
            placeholder={t('allergies.picker.customPlaceholder')}
            placeholderTextColor={colors.text.tertiary}
            value={draft}
            editable={!disabled}
            onChangeText={(text) => {
              setDraft(text);
              setCustomError(null);
            }}
            onSubmitEditing={addCustom}
            maxLength={ALLERGY_CUSTOM_ITEM_MAX_LENGTH}
            returnKeyType="done"
            testID="allergy-custom-input"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('allergies.picker.customAddA11y')}
            accessibilityState={{ disabled: !canAdd }}
            disabled={!canAdd}
            onPress={addCustom}
            style={[styles.addButton, isSurface && kitStyles.addButton]}
            testID="allergy-custom-add"
          >
            <Text style={[styles.addButtonLabel, isSurface && kitStyles.addButtonLabel]}>{t('allergies.picker.customAdd')}</Text>
          </Pressable>
        </View>
      ) : null}

      {customError === 'duplicate' ? (
        <Text style={[styles.error, isSurface && kitStyles.error]} accessibilityRole="alert">{t('allergies.picker.customDuplicate')}</Text>
      ) : null}
      {customError === 'limit' || atLimit ? (
        <Text style={[styles.error, isSurface && kitStyles.error]}>{t('allergies.picker.customLimit', { max: ALLERGY_CUSTOM_MAX_ITEMS })}</Text>
      ) : null}

      {isSurface ? (
        <InlineNotice tone="warning" icon="alert" text={t('allergies.picker.honesty')} testID="allergies-honesty" />
      ) : (
        <View style={styles.honesty} accessible accessibilityLabel={t('allergies.picker.honesty')} testID="allergies-honesty">
          <AppIcon name="alert" size={surface.allergyPicker.icon} color={colors.feedback.warning} />
          <Text style={styles.honestyText}>{t('allergies.picker.honesty')}</Text>
        </View>
      )}
    </View>
  );
}
