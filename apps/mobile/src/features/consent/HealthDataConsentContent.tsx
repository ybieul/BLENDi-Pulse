// apps/mobile/src/features/consent/HealthDataConsentContent.tsx
// CP-N3.4 (decisão 8) — Texto do consentimento de dados de saúde, o MESMO no
// onboarding, na tela única antes da Home (conta existente) e em Perfil →
// Privacidade. A versão mostrada é HEALTH_DATA_CONSENT_VERSION (a que vai no
// POST): mudou o texto, sobe a versão no shared.
//
// CP-R3 — só o desenho mudou (título grande do fluxo, o que acontece ao recusar
// num card do kit, ícones do mapa); as chaves e o texto são os mesmos, e o
// teste healthDataConsentText.cpR3.test.ts falha se o texto mudar sem subir a versão.

import { StyleSheet, Text, View } from 'react-native';

import { fontSizes, fonts, fontWeights, HEALTH_DATA_CONSENT_VERSION, lineHeights, sizes, spacing } from '@blendi/shared';
import { AppIcon, FlowHeading, SurfaceCard } from '../../components/surface';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

export const HEALTH_DATA_CONSENT_DECLINE_ITEMS = [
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
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const body = [styles.body, { color: colors.text.secondary }];

  return (
    <View style={styles.container} testID="health-data-consent-content">
      {showTitle ? (
        <FlowHeading title={t('consent.healthData.title')} subtitle={lead} />
      ) : lead ? (
        <Text style={body}>{lead}</Text>
      ) : null}
      <Text style={body}>{t('consent.healthData.intro')}</Text>
      <Text style={body}>{t('consent.healthData.usage')}</Text>
      <SurfaceCard style={styles.declineCard}>
        <Text style={[styles.declineTitle, { color: colors.text.primary }]} accessibilityRole="header">
          {t('consent.healthData.declineTitle')}
        </Text>
        <View style={styles.declineList}>
          {HEALTH_DATA_CONSENT_DECLINE_ITEMS.map((key) => (
            <View key={key} style={styles.declineRow} accessible accessibilityLabel={t(key)}>
              <AppIcon name="info" size={sizes.iconSm} color={palette.textMuted} />
              <Text style={[styles.declineText, { color: colors.text.secondary }]}>{t(key)}</Text>
            </View>
          ))}
        </View>
      </SurfaceCard>
      <Text style={[styles.version, { color: palette.textMuted }]}>
        {t('consent.healthData.version', { version: HEALTH_DATA_CONSENT_VERSION })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.lg },
  body: { fontFamily: fonts.body, fontSize: fontSizes.md, lineHeight: fontSizes.md * lineHeights.normal },
  declineCard: { gap: spacing.md },
  declineTitle: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  declineList: { gap: spacing.md },
  declineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  declineText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.normal },
  version: { fontFamily: fonts.mono, fontSize: fontSizes.xs, fontWeight: fontWeights.medium },
});
