// Folha de edição dos ajustes do Perfil: modelo, objetivo, gordura (escondida
// no Perfil hoje), unidades, idioma e tema.
//
// CP-R2: aparência do kit. Modelo e objetivo em OptionCard (o selo de
// potência vira Tag); unidades, idioma e tema no segmentado do kit; botão
// principal do kit. A lógica, a animação (valores em surface.motion) e os
// papéis de acessibilidade são os de antes: cada opção continua um botão com
// "selecionado". Resolve a pendência de fonte do R0 (peso sem família no
// rótulo selecionado). Os ícones do objetivo saíram: a OptionCard já marca a
// escolha pelo círculo, como no mockup.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { OTHER_BLENDER_MODEL_MAX_LENGTH, fontWeights, fonts, spacing, surface, type BlendiOwnership } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AuthInput } from '../ui/AuthInput';
import { OptionCard, PrimaryButton, SegmentedControl, SheetHandle, Tag, sheetStyles } from '../surface';
import type { TranslationKey } from '../../locales/i18n';
import { BLENDER_OPTIONS } from '../../utils/blenderOwnership.utils';
import { resolveBlenderTextKey } from '../../utils/blenderText.utils';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { THEME_MODE_LABEL_KEYS } from '../../theme/themeModeLabels';
import { THEME_MODES } from '../../theme/themeMode';

const motion = surface.motion;

export type EditSettingType =
  | 'model'
  | 'goal'
  | 'fat'
  | 'unitSystem'
  | 'language'
  | 'theme';

export type EditSettingValue = string | number;

/** Dados extras do tipo 'model' — o texto livre de "outro modelo". */
export interface EditSettingDetails {
  otherBlenderModel: string;
}

interface ToggleOption {
  value: string;
  label: string;
}

interface EditSettingSheetProps {
  type: EditSettingType;
  /** Em 'model', é a chave da opção: um modelo de BLENDI_MODELS, 'other' ou 'none'. */
  currentValue: EditSettingValue;
  /** Só para 'model': marca/modelo já salvo, para pré-preencher o campo de "outro modelo". */
  currentOtherBlenderModel?: string | null;
  /** CP-B4: 'other' e 'none' leem o título neutro (blenderText.utils). */
  blendiOwnership?: BlendiOwnership;
  onConfirm: (nextValue: EditSettingValue, details?: EditSettingDetails) => void;
  onClose: () => void;
}

const TITLE_KEYS: Record<EditSettingType, TranslationKey> = {
  model: 'me.edit.modelTitle',
  goal: 'me.edit.goalTitle',
  fat: 'me.edit.fatTitle',
  unitSystem: 'me.edit.unitSystemTitle',
  language: 'me.edit.languageTitle',
  theme: 'me.edit.themeTitle',
};

const GOAL_OPTIONS = [
  {
    value: 'Muscle',
    titleKey: 'onboarding.goalMuscle',
    descriptionKey: 'onboarding.goalMuscleDesc',
  },
  {
    value: 'Wellness',
    titleKey: 'onboarding.goalWellness',
    descriptionKey: 'onboarding.goalWellnessDesc',
  },
  {
    value: 'Energy',
    titleKey: 'onboarding.goalEnergy',
    descriptionKey: 'onboarding.goalEnergyDesc',
  },
  {
    value: 'Recovery',
    titleKey: 'onboarding.goalRecovery',
    descriptionKey: 'onboarding.goalRecoveryDesc',
  },
  {
    value: 'WeightLoss',
    titleKey: 'onboarding.goalWeightLoss',
    descriptionKey: 'onboarding.goalWeightLossDesc',
  },
] as const;

// Proteína, carboidratos, calorias e hidratação saíram daqui: são editadas na
// tela "Minhas metas" (NutritionGoalsScreen). Resta só a gordura, cuja linha
// está comentada no Me até o consumo de gordura ser rastreado.
function isNumericType(type: EditSettingType): boolean {
  return type === 'fat';
}

export function EditSettingSheet({
  type,
  currentValue,
  currentOtherBlenderModel,
  blendiOwnership,
  onConfirm,
  onClose,
}: EditSettingSheetProps) {
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(true);
  const { t } = useAppTranslation();
  const titleKey = resolveBlenderTextKey(TITLE_KEYS[type], blendiOwnership);
  const colors = useColors();
  const palette = colors.surface;
  const { height } = useWindowDimensions();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const isClosingRef = useRef(false);

  const [selectedValue, setSelectedValue] = useState(String(currentValue));

  const [otherBlenderModelText, setOtherBlenderModelText] = useState(currentOtherBlenderModel ?? '');

  useEffect(() => {
    setSelectedValue(String(currentValue));
  }, [currentValue, type]);

  useEffect(() => {
    setOtherBlenderModelText(currentOtherBlenderModel ?? '');
  }, [currentOtherBlenderModel, type]);

  useEffect(() => {
    translateY.setValue(height);

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: motion.sheetInMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(translateY, { toValue: 0, ...motion.sheetSpring, useNativeDriver: true }),
    ]).start();
  }, [backdropOpacity, height, translateY]);

  const closeSheet = () => {
    if (isClosingRef.current) {
      return;
    }

    isClosingRef.current = true;

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: motion.sheetOutMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: height,
        duration: motion.sheetSlideOutMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      isClosingRef.current = false;

      if (finished) {
        onClose();
      }
    });
  };

  const unitSystemOptions = useMemo<ToggleOption[]>(() => ([
    { value: 'metric', label: t('me.metric') },
    { value: 'imperial', label: t('me.imperial') },
  ]), [t]);

  const languageOptions = useMemo<ToggleOption[]>(() => ([
    { value: 'en', label: t('profile.language.en') },
    { value: 'pt-BR', label: t('profile.language.pt_BR') },
  ]), [t]);

  // CP-D1: Automático (segue o aparelho) primeiro — é o padrão.
  const themeOptions = useMemo<ToggleOption[]>(
    () => THEME_MODES.map((mode) => ({ value: mode, label: t(THEME_MODE_LABEL_KEYS[mode]) })),
    [t],
  );

  const normalizedNumericValue = useMemo(() => {
    if (!isNumericType(type)) {
      return null;
    }

    const parsedValue = Number(selectedValue.trim());

    if (!Number.isFinite(parsedValue)) {
      return null;
    }

    return Math.round(parsedValue);
  }, [selectedValue, type]);

  const confirmValue: EditSettingValue | null = isNumericType(type)
    ? normalizedNumericValue
    : selectedValue.trim().length > 0
      ? selectedValue
      : null;

  const handleConfirm = () => {
    if (confirmValue === null) {
      return;
    }

    if (type === 'model') {
      onConfirm(confirmValue, { otherBlenderModel: otherBlenderModelText.trim() });
    } else {
      onConfirm(confirmValue);
    }
    closeSheet();
  };

  const renderSelectionContent = () => {
    if (type === 'model') {
      return (
        <View style={styles.cardList}>
          {BLENDER_OPTIONS.map(option => (
            <OptionCard
              key={option.key}
              role="button"
              onPress={() => { setSelectedValue(option.key); }}
              selected={selectedValue === option.key}
              description={t(option.descKey)}
              title={t(option.titleKey)}
            >
              {option.badge ? <Tag>{option.badge}</Tag> : null}
            </OptionCard>
          ))}
          {selectedValue === 'other' ? (
            <AuthInput
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={OTHER_BLENDER_MODEL_MAX_LENGTH}
              onChangeText={setOtherBlenderModelText}
              placeholder={t('onboarding.otherModelPlaceholder')}
              returnKeyType="done"
              value={otherBlenderModelText}
            />
          ) : null}
        </View>
      );
    }

    if (type === 'goal') {
      return (
        <View style={styles.cardList}>
          {GOAL_OPTIONS.map(option => (
            <OptionCard
              key={option.value}
              role="button"
              onPress={() => { setSelectedValue(option.value); }}
              selected={selectedValue === option.value}
              description={t(option.descriptionKey)}
              title={t(option.titleKey)}
            />
          ))}
        </View>
      );
    }

    return null;
  };

  const renderToggleContent = (options: ToggleOption[]) => (
    <SegmentedControl
      role="buttons"
      options={options}
      value={selectedValue}
      onChange={setSelectedValue}
      accessibilityLabel={t(titleKey)}
      testIDPrefix={`edit-setting-${type}`}
    />
  );

  const renderBody = () => {
    if (type === 'model' || type === 'goal') {
      return renderSelectionContent();
    }

    if (type === 'unitSystem') {
      return renderToggleContent(unitSystemOptions);
    }

    if (type === 'language') {
      return renderToggleContent(languageOptions);
    }

    if (type === 'theme') {
      return renderToggleContent(themeOptions);
    }

    return (
      <AuthInput
        keyboardType="numeric"
        onChangeText={setSelectedValue}
        placeholder={t(titleKey)}
        value={selectedValue}
      />
    );
  };

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={closeSheet}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.close')}
          onPress={closeSheet}
          style={StyleSheet.absoluteFill}
          testID="edit-setting-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kvContainer}>
          <Animated.View
            accessibilityViewIsModal
            testID="edit-setting-sheet"
            style={[
              sheetStyles.sheet,
              {
                backgroundColor: palette.sheet,
                borderColor: palette.sheetBorder,
                paddingBottom: spacing['4xl'],
                maxHeight: height * surface.formSheet.maxHeightRatio,
                transform: [{ translateY }],
              },
            ]}
          >
            <SheetHandle />

            <Text accessibilityRole="header" style={[sheetStyles.title, styles.title, { color: colors.text.primary }]}>
              {t(titleKey)}
            </Text>
            <Text style={[styles.subtitle, { color: palette.textMuted }]}>{t('me.edit.confirm')}</Text>

            <ScrollView bounces={false} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} style={styles.scrollView}>
              {renderBody()}
            </ScrollView>

            <PrimaryButton label={t('me.edit.confirm')} disabled={confirmValue === null} onPress={handleConfirm} testID="edit-setting-confirm" />
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  kvContainer: { justifyContent: 'flex-end' },
  title: { flex: 0, textAlign: 'center' },
  subtitle: {
    marginTop: spacing.xs,
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    lineHeight: surface.type.bodyLineHeight,
    fontWeight: fontWeights.regular,
    textAlign: 'center',
  },
  scrollView: { marginVertical: spacing.xl },
  scrollContent: { gap: spacing.md, paddingBottom: spacing.sm },
  cardList: { gap: spacing.md },
});
