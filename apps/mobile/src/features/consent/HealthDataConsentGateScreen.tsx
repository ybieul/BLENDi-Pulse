// apps/mobile/src/features/consent/HealthDataConsentGateScreen.tsx
// CP-N3.4 (decisão 8; C3, C10) — Tela ÚNICA de consentimento para conta
// existente que ainda não respondeu (ou respondeu uma versão antiga):
// healthDataConsentRequired do perfil.
//
// É um ramo próprio do RootNavigator (no lugar do AppFlow), não uma tela
// dentro dele: uma notificação aberta navega para rotas do AppFlow, que não
// existem enquanto esta tela está no ar — não dá para pular. Só aparece com
// rede (o RootNavigator decide); sem rede, o app abre normalmente e a tela
// volta numa próxima vez. Respondeu → o perfil perde o
// healthDataConsentRequired e o RootNavigator troca para o AppFlow sozinho.

import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fontSizes, fonts, fontWeights, opacities, sizes, spacing } from '@blendi/shared';
import type { HealthDataConsentStatus } from '@blendi/shared';
import { AuroraBackground } from '../../components/ui/AuroraBackground';
import { AuthButton } from '../../components/ui/AuthButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { HealthDataConsentContent } from './HealthDataConsentContent';
import { submitHealthDataConsent } from './healthDataConsent.service';

export function HealthDataConsentGateScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const [submitting, setSubmitting] = useState<HealthDataConsentStatus | null>(null);
  const [error, setError] = useState(false);
  const submittingRef = useRef(false);

  const answer = async (status: HealthDataConsentStatus) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(status);
    setError(false);
    try {
      await submitHealthDataConsent(status);
    } catch {
      setError(true);
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
    }
  };

  // Recusar apaga corpo e histórico de peso SEM volta (decisão 8): um toque só
  // abre a confirmação, como em Perfil → Privacidade. "Cancelar" não manda
  // nada ao servidor; só "Não aceitar" da confirmação grava a recusa.
  const confirmDecline = () => {
    if (submittingRef.current) return;
    Alert.alert(t('consent.gate.confirmDeclineTitle'), t('consent.gate.confirmDeclineBody'), [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: t('consent.gate.confirmDeclineConfirm'),
        style: 'destructive',
        onPress: () => { void answer('declined'); },
      },
    ]);
  };

  const busy = submitting !== null;

  const styles = StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background.primary,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'space-between',
      gap: spacing['3xl'],
      paddingHorizontal: spacing['3xl'],
    },
    actions: {
      gap: spacing.lg,
    },
    errorText: {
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
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
  });

  return (
    <View style={styles.screen} testID="health-data-consent-gate">
      <View style={StyleSheet.absoluteFillObject}>
        <AuroraBackground />
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + spacing['4xl'], paddingBottom: insets.bottom + spacing['3xl'] },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <HealthDataConsentContent lead={t('consent.gate.subtitle')} />
        <View style={styles.actions}>
          {error ? (
            <Text style={styles.errorText} accessibilityLiveRegion="polite" accessibilityRole="alert">
              {t('consent.healthData.error')}
            </Text>
          ) : null}
          <AuthButton
            testID="consent-gate-accept"
            disabled={busy}
            loading={submitting === 'granted'}
            onPress={() => { void answer('granted'); }}
          >
            {t('consent.healthData.accept')}
          </AuthButton>
          <Pressable
            testID="consent-gate-decline"
            disabled={busy}
            onPress={confirmDecline}
            style={[styles.declineButton, busy && styles.declineButtonDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy: submitting === 'declined' }}
          >
            <Text style={styles.declineText}>{t('consent.healthData.decline')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
