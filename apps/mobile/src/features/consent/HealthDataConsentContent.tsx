// apps/mobile/src/features/consent/HealthDataConsentContent.tsx
// CP-N3.4 (decisão 8) — Texto do consentimento de dados de saúde, o MESMO no
// onboarding, na tela única antes da Home (conta existente) e em Perfil →
// Privacidade. A versão mostrada é HEALTH_DATA_CONSENT_VERSION (a que vai no
// POST): mudou o texto, sobe a versão no shared.

import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { fontSizes, fonts, fontWeights, HEALTH_DATA_CONSENT_VERSION, lineHeights, sizes, spacing } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const DECLINE_ITEMS = [
  'consent.healthData.declineNoBody',
  'consent.healthData.declineNoTargets',
  'consent.healthData.declineNoModes',
  'consent.healthData.declineDiaryKeeps',
] as const;

interface HealthDataConsentContentProps {
  /** Título grande (onboarding/tela única); a Privacidade usa o próprio cabeçalho. */
  showTitle?: boolean;
  /** Texto extra logo abaixo do título (ex.: "Antes de continuar…"). */
  lead?: string;
}

export function HealthDataConsentContent({ showTitle = true, lead }: HealthDataConsentContentProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  const styles = StyleSheet.create({
    container: {
      gap: spacing.lg,
    },
    title: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes['4xl'],
      lineHeight: fontSizes['4xl'] * lineHeights.tight,
    },
    body: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      lineHeight: fontSizes.md * lineHeights.normal,
    },
    declineTitle: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.semibold,
    },
    declineList: {
      gap: spacing.md,
    },
    declineRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    declineText: {
      flex: 1,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      lineHeight: fontSizes.sm * lineHeights.normal,
    },
    version: {
      color: colors.text.tertiary,
      fontFamily: fonts.mono,
      fontSize: fontSizes.xs,
    },
  });

  return (
    <View style={styles.container} testID="health-data-consent-content">
      {showTitle ? (
        <Text style={styles.title} accessibilityRole="header">{t('consent.healthData.title')}</Text>
      ) : null}
      {lead ? <Text style={styles.body}>{lead}</Text> : null}
      <Text style={styles.body}>{t('consent.healthData.intro')}</Text>
      <Text style={styles.body}>{t('consent.healthData.usage')}</Text>
      <Text style={styles.declineTitle} accessibilityRole="header">{t('consent.healthData.declineTitle')}</Text>
      <View style={styles.declineList}>
        {DECLINE_ITEMS.map((key) => (
          <View key={key} style={styles.declineRow} accessible accessibilityLabel={t(key)}>
            <Ionicons name="information-circle-outline" size={sizes.iconSm} color={colors.text.tertiary} />
            <Text style={styles.declineText}>{t(key)}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.version}>{t('consent.healthData.version', { version: HEALTH_DATA_CONSENT_VERSION })}</Text>
    </View>
  );
}
