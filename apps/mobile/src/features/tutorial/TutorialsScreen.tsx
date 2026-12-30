// CP-N3.5 (Tarefa 5) — Perfil → Tutoriais: o tour completo e um tour por tema.
//
// A lista sai do roteiro (servidor → cache → cópia embutida, então funciona
// offline) e de TUTORIAL_TOPICS: nada fixo aqui. Cada item mostra quantas
// etapas valem para a pessoa (plano, BLENDi, dieta); tema sem etapa não
// aparece. Tocar fecha esta página (rota de raiz: fica por cima do overlay
// e o tour espera ela sair) e roda o tema.
//
// CP-R3 — visual do redesign: ScreenTitle, ListGroup/ListRow e ícones do
// APP_ICONS. Mesmos itens, ordem, rótulos e ações.
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { fontSizes, fonts, fontWeights, spacing, surface, type TutorialTopic } from '@blendi/shared';

import { IconSquare, ListGroup, ListRow, ScreenTitle, type AppIconName } from '../../components/surface';
import { ScreenGlow } from '../../components/dataviz/RadialGlow';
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

const TOPIC_ICONS: Record<TutorialTopic, AppIconName> = {
  home: 'tabHome',
  register: 'topicRegister',
  diary: 'tabDiary',
  diet: 'topicDiet',
  blend: 'topicBlend',
  pulseAi: 'topicPulseAi',
  profile: 'tabMe',
};

export function TutorialsScreen({ navigation }: TutorialsScreenProps) {
  const colors = useColors();
  const palette = colors.surface;
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const { replay, startTopic, topics, fullTourSteps } = useTutorial();

  const close = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const renderRow = (options: {
    key: string;
    icon: AppIconName;
    title: string;
    description: string;
    steps: number;
    featured?: boolean;
    divider?: boolean;
    onPress: () => void;
  }) => {
    const count = t('tutorials.stepsCount', { count: options.steps });
    return (
      <ListRow
        key={options.key}
        testID={`tutorials-row-${options.key}`}
        title={options.title}
        detail={options.description}
        leading={<IconSquare icon={options.icon} tone={options.featured ? 'green' : 'plum'} />}
        trailing={(
          <Text style={[styles.count, { color: palette.textMuted }]} testID={`tutorials-row-${options.key}-count`}>
            {count}
          </Text>
        )}
        chevron
        tall
        divider={options.divider}
        accessibilityLabel={t('tutorials.rowA11y', { title: options.title, description: options.description, steps: count })}
        accessibilityHint={t('tutorials.rowHint')}
        onPress={options.onPress}
      />
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]} testID="tutorials-screen">
      <ScreenGlow />
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing['4xl'] },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenTitle
          title={t('tutorials.title')}
          subtitle={t('tutorials.subtitle')}
          back={{ label: t('navigation.me'), accessibilityLabel: t('common.actions.back'), onPress: close }}
          testID="tutorials"
        />

        {topics.length === 0 ? (
          <Text style={[styles.empty, { color: colors.text.secondary }]} testID="tutorials-empty">
            {t('tutorials.loading')}
          </Text>
        ) : (
          <>
            <ListGroup>
              {renderRow({
                key: 'full',
                icon: 'tutorialFull',
                title: t('tutorials.full.title'),
                description: t('tutorials.full.description'),
                steps: fullTourSteps,
                featured: true,
                onPress: () => {
                  close();
                  replay();
                },
              })}
            </ListGroup>
            <ListGroup title={t('tutorials.byTopic')}>
              {topics.map((item, index) =>
                renderRow({
                  key: item.topic,
                  icon: TOPIC_ICONS[item.topic],
                  title: t(TUTORIAL_TOPIC_TEXT_KEYS[item.topic].title),
                  description: t(TUTORIAL_TOPIC_TEXT_KEYS[item.topic].description),
                  steps: item.steps,
                  divider: index > 0,
                  onPress: () => {
                    close();
                    startTopic(item.topic);
                  },
                })
              )}
            </ListGroup>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { paddingHorizontal: surface.screen.paddingX, gap: spacing.xl },
  count: { fontFamily: fonts.mono, fontSize: fontSizes.xs, fontWeight: fontWeights.medium },
  empty: { fontFamily: fonts.body, fontSize: fontSizes.md },
});
