// apps/mobile/src/screens/onboarding/OnboardingHealthConsentScreen.tsx
// CP-N3.4 (decisão 8; C3, C11) — Consentimento de dados de saúde no
// onboarding, entre a dieta e o corpo: antes de o app pedir qualquer dado do
// corpo.
//
// • Aceitar → tela de corpo (como antes).
// • Não aceitar → pula o corpo pelo MESMO caminho do "Pular por agora"
//   (skipOnboardingBody) e conclui sem corpo; as metas ficam no padrão.
// A resposta é gravada na hora (POST) quando há rede. Sem rede — ou se o POST
// falhar —, fica no rascunho do onboarding (sent: false) e o
// OnboardingMacrosScreen manda antes do PATCH final. Nunca prende: a pessoa
// segue mesmo sem conseguir gravar (se nem no fim der, a tela única antes da
// Home pergunta de novo quando houver rede).

import { useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { fontSizes, fonts, fontWeights, opacities, sizes, spacing } from '@blendi/shared';
import type { HealthDataConsentStatus } from '@blendi/shared';
import { AuthButton } from '../../components/ui/AuthButton';
import { OnboardingLayout } from '../../components/ui/OnboardingLayout';
import { HealthDataConsentContent } from '../../features/consent/HealthDataConsentContent';
import { applyHealthDataConsentResult, postHealthDataConsent } from '../../features/consent/healthDataConsent.service';
import { skipOnboardingBody } from '../../features/onboarding/onboardingBodySkip';
import { useOnboardingEntryAnimation } from '../../features/onboarding/useOnboardingEntryAnimation';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { trackEvent } from '../../services/analytics.service';
import { useNetworkStore } from '../../store/network.store';
import { useOnboardingStore } from '../../store/onboarding.store';

type OnboardingHealthConsentScreenProps = {
  navigation: {
    navigate: (screen: 'OnboardingBody' | 'OnboardingMacros') => void;
  };
};

export function OnboardingHealthConsentScreen({ navigation }: OnboardingHealthConsentScreenProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const isOnline = useNetworkStore((state) => state.isConnected && state.isInternetReachable);
  const { opacity, translateY } = useOnboardingEntryAnimation();
  const [submitting, setSubmitting] = useState<HealthDataConsentStatus | null>(null);
  const submittingRef = useRef(false);

  const answer = async (status: HealthDataConsentStatus) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    const store = useOnboardingStore.getState();
    // Já enviada com o mesmo status (voltou e respondeu igual): não reenvia.
    const alreadySent = store.healthConsent?.status === status && store.healthConsent.sent;
    let sent = alreadySent;

    if (!alreadySent && isOnline) {
      setSubmitting(status);
      try {
        const result = await postHealthDataConsent(status);
        await applyHealthDataConsentResult(result);
        sent = true;
      } catch {
        // Fica no rascunho; o fim do onboarding tenta de novo.
        sent = false;
      } finally {
        setSubmitting(null);
      }
    }

    store.setHealthConsent({ status, sent });
    submittingRef.current = false;
    // PostHog: a resposta da pessoa (vale também offline: o fim do onboarding
    // envia ao servidor). Voltar e repetir a mesma resposta não conta de novo.
    if (store.healthConsent?.status !== status) trackEvent('health_data_consent_answered', { status });

    if (status === 'granted') {
      navigation.navigate('OnboardingBody');
      return;
    }
    // Recusa: nada do corpo vai no PATCH final, nem o que já foi digitado.
    store.clearBodyData();
    skipOnboardingBody(navigation);
  };

  const styles = StyleSheet.create({
    container: {
      flex: 1,
    },
    bottomContent: {
      gap: spacing.lg,
    },
    offlineNote: {
      color: colors.text.tertiary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      textAlign: 'center',
    },
    declineButton: {
      minHeight: sizes.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.sm,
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

  const busy = submitting !== null;

  return (
    <Animated.View style={[styles.container, { opacity, transform: [{ translateY }] }]}>
      <OnboardingLayout
        step={onboardingStepOf('OnboardingHealthConsent')}
        topContent={<HealthDataConsentContent />}
        bottomContent={(
          <View style={styles.bottomContent}>
            {!isOnline ? (
              <Text style={styles.offlineNote} accessibilityLiveRegion="polite">
                {t('consent.healthData.offlineSaved')}
              </Text>
            ) : null}
            <AuthButton
              testID="consent-accept"
              disabled={busy}
              loading={submitting === 'granted'}
              onPress={() => { void answer('granted'); }}
            >
              {t('consent.healthData.accept')}
            </AuthButton>
            <Pressable
              testID="consent-decline"
              onPress={() => { void answer('declined'); }}
              disabled={busy}
              style={[styles.declineButton, busy && styles.declineButtonDisabled]}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy: submitting === 'declined' }}
            >
              <Text style={styles.declineText}>{t('consent.healthData.decline')}</Text>
            </Pressable>
          </View>
        )}
      />
    </Animated.View>
  );
}
