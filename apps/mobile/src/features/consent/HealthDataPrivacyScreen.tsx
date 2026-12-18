// apps/mobile/src/features/consent/HealthDataPrivacyScreen.tsx
// CP-N3.4 (decisão 8) — Perfil → Privacidade: mostra a resposta ao
// consentimento de dados de saúde e deixa mudar depois.
//   • Aceitar (de "não aceito" ou "sem resposta"): grava na hora.
//   • Deixar de aceitar: pede confirmação (apaga o corpo e volta as metas ao
//     padrão no servidor) e só então grava.
// Mudar precisa de rede (o servidor é quem limpa/reabilita). Mesmo padrão
// visual da tela Alergias (voltar no topo, aurora, claro/escuro).

import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { borderRadius, fontSizes, fonts, fontWeights, opacities, sizes, spacing } from '@blendi/shared';
import type { HealthDataConsentStatus } from '@blendi/shared';
import { AuroraBackground } from '../../components/ui/AuroraBackground';
import { AuthButton } from '../../components/ui/AuthButton';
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

  const styles = StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background.primary,
    },
    scrollContent: {
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing['4xl'],
      gap: spacing.lg,
    },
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
    title: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontWeight: fontWeights.bold,
      fontSize: fontSizes.lg,
    },
    statusCard: {
      gap: spacing.sm,
      padding: spacing.xl,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[6],
    },
    statusLabel: {
      color: colors.text.tertiary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
    },
    statusValue: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.xl,
    },
    footer: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      gap: spacing.sm,
    },
    error: {
      color: colors.feedback.error,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      textAlign: 'center',
    },
    declineButton: {
      minHeight: sizes.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    declineButtonDisabled: {
      opacity: opacities.disabled,
    },
    declineText: {
      color: colors.feedback.error,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
  });

  return (
    <View style={styles.root} testID="health-data-privacy-screen">
      <AuroraBackground intensity="reduced" />
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityLabel={t('common.actions.back')}
            accessibilityRole="button"
            onPress={() => { navigation.goBack(); }}
            style={styles.backButton}
          >
            <Ionicons color={colors.text.primary} name="arrow-back" size={sizes.iconMd} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            {t('consent.privacy.title')}
          </Text>
        </View>

        <View style={styles.statusCard} accessible testID="privacy-consent-status">
          <Text style={styles.statusLabel}>{t('consent.privacy.statusLabel')}</Text>
          <Text style={styles.statusValue}>{t(STATUS_LABEL_KEYS[status])}</Text>
          {answeredAt ? (
            <Text style={styles.statusLabel}>{t('consent.privacy.answeredAt', { date: answeredAt })}</Text>
          ) : null}
        </View>

        <HealthDataConsentContent />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        {error ? (
          <Text style={styles.error} accessibilityRole="alert">{error}</Text>
        ) : null}
        {status !== 'granted' ? (
          <AuthButton
            testID="privacy-accept"
            disabled={submitting}
            loading={submitting}
            onPress={() => { void save('granted'); }}
          >
            {t('consent.privacy.acceptAction')}
          </AuthButton>
        ) : null}
        {status !== 'declined' ? (
          <Pressable
            testID="privacy-decline"
            disabled={submitting}
            onPress={confirmDecline}
            style={[styles.declineButton, submitting && styles.declineButtonDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: submitting, busy: submitting }}
          >
            <Text style={styles.declineText}>
              {t(status === 'granted' ? 'consent.privacy.declineAction' : 'consent.healthData.decline')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
