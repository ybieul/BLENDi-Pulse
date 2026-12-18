// CP-N3.5 (Tarefa 5) — Perfil → Tutoriais: o tour completo e um tour por tema.
//
// A lista sai do roteiro (servidor → cache → cópia embutida, então funciona
// offline) e de TUTORIAL_TOPICS: nada fixo aqui. Cada item mostra quantas
// etapas valem para a pessoa (plano, BLENDi, dieta); tema sem etapa não
// aparece. Tocar fecha esta página (rota de raiz: fica por cima do overlay
// e o tour espera ela sair) e roda o tema.
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { borderRadius, fontSizes, fonts, fontWeights, opacities, sizes, spacing, type TutorialTopic } from '@blendi/shared';

import { AuroraBackground } from '../../components/ui/AuroraBackground';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { TranslationKey } from '../../locales/i18n';
import type { RootStackParamList } from '../../navigation/types';
import { useTutorial } from './tutorialContext';

type TutorialsScreenProps = NativeStackScreenProps<RootStackParamList, 'Tutorials'>;

/** Título e descrição de cada tema (i18n tutorials.topics.<tema>). */
export const TUTORIAL_TOPIC_TEXT_KEYS: Record<TutorialTopic, { title: TranslationKey; description: TranslationKey }> = {
  home: { title: 'tutorials.topics.home.title', description: 'tutorials.topics.home.description' },
  register: { title: 'tutorials.topics.register.title', description: 'tutorials.topics.register.description' },
  diary: { title: 'tutorials.topics.diary.title', description: 'tutorials.topics.diary.description' },
  diet: { title: 'tutorials.topics.diet.title', description: 'tutorials.topics.diet.description' },
  blend: { title: 'tutorials.topics.blend.title', description: 'tutorials.topics.blend.description' },
  pulseAi: { title: 'tutorials.topics.pulseAi.title', description: 'tutorials.topics.pulseAi.description' },
  profile: { title: 'tutorials.topics.profile.title', description: 'tutorials.topics.profile.description' },
};

const TOPIC_ICONS: Record<TutorialTopic, keyof typeof Ionicons.glyphMap> = {
  home: 'home-outline',
  register: 'add-circle-outline',
  diary: 'book-outline',
  diet: 'nutrition-outline',
  blend: 'timer-outline',
  pulseAi: 'sparkles-outline',
  profile: 'person-outline',
};

export function TutorialsScreen({ navigation }: TutorialsScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const { replay, startTopic, topics, fullTourSteps } = useTutorial();

  const close = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + spacing['4xl'], gap: spacing.lg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    backButton: {
      width: sizes.touchTarget,
      height: sizes.touchTarget,
      borderRadius: borderRadius.md,
      backgroundColor: colors.overlay.plum[6],
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: { flex: 1, color: colors.text.primary, fontFamily: fonts.display, fontWeight: fontWeights.bold, fontSize: fontSizes.lg },
    subtitle: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.md },
    sectionLabel: { color: colors.text.tertiary, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
    row: {
      minHeight: sizes.control,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[6],
    },
    rowFeatured: { borderColor: colors.overlay.pulse[35] },
    texts: { flex: 1, gap: spacing.xs },
    rowTitle: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    rowDescription: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    rowCount: { color: colors.text.tertiary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    empty: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.md },
  });

  const renderRow = (options: {
    key: string;
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    description: string;
    steps: number;
    featured?: boolean;
    onPress: () => void;
  }) => {
    const count = t('tutorials.stepsCount', { count: options.steps });
    return (
      <Pressable
        key={options.key}
        testID={`tutorials-row-${options.key}`}
        accessibilityRole="button"
        accessibilityLabel={t('tutorials.rowA11y', { title: options.title, description: options.description, steps: count })}
        accessibilityHint={t('tutorials.rowHint')}
        onPress={options.onPress}
        style={({ pressed }) => [styles.row, options.featured && styles.rowFeatured, pressed && { opacity: opacities.pressed }]}
      >
        <Ionicons name={options.icon} size={sizes.iconLg} color={colors.brand.pulse} />
        <View style={styles.texts}>
          <Text style={styles.rowTitle}>{options.title}</Text>
          <Text style={styles.rowDescription}>{options.description}</Text>
          <Text style={styles.rowCount} testID={`tutorials-row-${options.key}-count`}>
            {count}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={sizes.iconMd} color={colors.text.secondary} />
      </Pressable>
    );
  };

  return (
    <View style={styles.root} testID="tutorials-screen">
      <AuroraBackground intensity="reduced" />
      <ScrollView contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + spacing.lg }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable
            accessibilityLabel={t('common.actions.back')}
            accessibilityRole="button"
            onPress={close}
            style={styles.backButton}
            testID="tutorials-back"
          >
            <Ionicons color={colors.text.primary} name="arrow-back" size={sizes.iconMd} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            {t('tutorials.title')}
          </Text>
        </View>
        <Text style={styles.subtitle}>{t('tutorials.subtitle')}</Text>

        {topics.length === 0 ? (
          <Text style={styles.empty} testID="tutorials-empty">
            {t('tutorials.loading')}
          </Text>
        ) : (
          <>
            {renderRow({
              key: 'full',
              icon: 'play-circle-outline',
              title: t('tutorials.full.title'),
              description: t('tutorials.full.description'),
              steps: fullTourSteps,
              featured: true,
              onPress: () => {
                close();
                replay();
              },
            })}
            <Text style={styles.sectionLabel} accessibilityRole="header">
              {t('tutorials.byTopic')}
            </Text>
            {topics.map(item =>
              renderRow({
                key: item.topic,
                icon: TOPIC_ICONS[item.topic],
                title: t(TUTORIAL_TOPIC_TEXT_KEYS[item.topic].title),
                description: t(TUTORIAL_TOPIC_TEXT_KEYS[item.topic].description),
                steps: item.steps,
                onPress: () => {
                  close();
                  startTopic(item.topic);
                },
              })
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
