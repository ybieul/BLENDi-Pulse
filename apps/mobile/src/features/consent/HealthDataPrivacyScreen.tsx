// apps/mobile/src/features/consent/HealthDataPrivacyScreen.tsx
// CP-N3.4 (decisão 8) — Perfil → Privacidade: mostra a resposta ao
// consentimento de dados de saúde e deixa mudar depois.
//   • Aceitar (de "não aceito" ou "sem resposta"): grava na hora.
//   • Deixar de aceitar: pede confirmação (apaga o corpo e volta as metas ao
//     padrão no servidor) e só então grava.
// Mudar precisa de rede (o servidor é quem limpa/reabilita). Mesmo padrão
// visual da tela Alergias (voltar no topo, aurora, claro/escuro).
//
// CP-R3 — no kit, como a tela Alergias do R2: ScreenTitle com voltar, estado
// num SurfaceCard, o texto do consentimento e as ações fixas embaixo.

import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { fontSizes, fonts, fontWeights, spacing, surface } from '@blendi/shared';
import type { HealthDataConsentStatus } from '@blendi/shared';
import { ScreenGlow } from '../../components/dataviz/RadialGlow';
import { InlineNotice, LinkButton, PrimaryButton, ScreenTitle, SurfaceCard } from '../../components/surface';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth.store';
import { useNetworkStore } from '../../store/network.store';
import { toIntlLocale } from '../../utils/intlLocale';
import { showToast } from '../../utils/toast.utils';
import { HealthDataConsentContent } from './HealthDataConsentContent';
import { submitHealthDataConsent } from './healthDataConsent.service';

type HealthDataPrivacyScreenProps = NativeStackScreenProps<RootStackParamList, 'HealthDataPrivacy'>;

const STATUS_LABEL_KEYS = {
  granted: 'consent.privacy.statusGranted',
  declined: 'consent.privacy.statusDeclined',
  pending: 'consent.privacy.statusPending',
} as const;

export function HealthDataPrivacyScreen({ navigation }: HealthDataPrivacyScreenProps) {
  const colors = useColors();
  const palette = colors.surface;
  const insets = useSafeAreaInsets();
  const { t, locale } = useAppTranslation();
  const consent = useAuthStore((state) => state.user?.healthDataConsent ?? null);
  const isOnline = useNetworkStore((state) => state.isConnected && state.isInternetReachable);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const status = consent?.status ?? 'pending';
  const answeredAt = consent?.at
    ? new Date(consent.at).toLocaleDateString(toIntlLocale(locale), { dateStyle: 'medium' })
    : null;

  const save = async (next: HealthDataConsentStatus) => {
    if (submittingRef.current) return;
    if (!isOnline) {
      setError(t('consent.healthData.needsInternet'));
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await submitHealthDataConsent(next);
      showToast({
        message: t(next === 'granted' ? 'consent.privacy.savedGranted' : 'consent.privacy.savedDeclined'),
      });
    } catch {
      setError(t('consent.healthData.error'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const confirmDecline = () => {
    Alert.alert(t('consent.privacy.confirmDeclineTitle'), t('consent.privacy.confirmDeclineBody'), [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: t('consent.privacy.confirmDeclineConfirm'),
        style: 'destructive',
        onPress: () => { void save('declined'); },
      },
    ]);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]} testID="health-data-privacy-screen">
      <ScreenGlow />
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + surface.screen.topGap }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenTitle
          title={t('consent.privacy.title')}
          back={{ label: t('navigation.me'), accessibilityLabel: t('common.actions.back'), onPress: () => { navigation.goBack(); } }}
        />

        <SurfaceCard testID="privacy-consent-status">
          <View accessible style={styles.status}>
            <Text style={[styles.statusLabel, { color: palette.textMuted }]}>{t('consent.privacy.statusLabel')}</Text>
            <Text style={[styles.statusValue, { color: colors.text.primary }]}>{t(STATUS_LABEL_KEYS[status])}</Text>
            {answeredAt ? (
              <Text style={[styles.statusLabel, { color: palette.textMuted }]}>{t('consent.privacy.answeredAt', { date: answeredAt })}</Text>
            ) : null}
          </View>
        </SurfaceCard>

        <HealthDataConsentContent />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        {error ? <InlineNotice tone="danger" strong accessibilityRole="alert" text={error} testID="privacy-error" /> : null}
        {status !== 'granted' ? (
          <PrimaryButton
            testID="privacy-accept"
            label={t('consent.privacy.acceptAction')}
            disabled={submitting}
            loading={submitting}
            onPress={() => { void save('granted'); }}
          />
        ) : null}
        {status !== 'declined' ? (
          <View style={styles.centered}>
            <LinkButton
              testID="privacy-decline"
              tone="danger"
              label={t(status === 'granted' ? 'consent.privacy.declineAction' : 'consent.healthData.decline')}
              disabled={submitting}
              busy={submitting}
              onPress={confirmDecline}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing['4xl'], gap: spacing.lg },
  status: { gap: spacing.sm },
  statusLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  statusValue: { fontFamily: fonts.display, fontWeight: fontWeights.bold, fontSize: fontSizes.xl },
  footer: { paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.md, gap: spacing.sm },
  centered: { alignItems: 'center' },
});
