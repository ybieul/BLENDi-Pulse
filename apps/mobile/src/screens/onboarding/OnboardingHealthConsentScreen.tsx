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
//
// CP-R3 — visual do redesign: o texto do consentimento (HealthDataConsentContent,
// sem mudar uma palavra) no passo, "Aceitar" com degradê e "Agora não" como
// link, os dois fixos embaixo.

import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fontSizes, fonts, type HealthDataConsentStatus } from '@blendi/shared';
import { LinkButton, PrimaryButton } from '../../components/surface';
import { HealthDataConsentContent } from '../../features/consent/HealthDataConsentContent';
import { applyHealthDataConsentResult, postHealthDataConsent } from '../../features/consent/healthDataConsent.service';
import { skipOnboardingBody } from '../../features/onboarding/onboardingBodySkip';
import { OnboardingStepLayout } from '../../features/onboarding/OnboardingStepLayout';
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
  const palette = useColors().surface;
  const { t } = useAppTranslation();
  const isOnline = useNetworkStore((state) => state.isConnected && state.isInternetReachable);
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

  const busy = submitting !== null;

  return (
    <OnboardingStepLayout
      step={onboardingStepOf('OnboardingHealthConsent')}
      testID="onboarding-consent-screen"
      footer={(
        <>
          {!isOnline ? (
            <Text style={[styles.offlineNote, { color: palette.textMuted }]} accessibilityLiveRegion="polite">
              {t('consent.healthData.offlineSaved')}
            </Text>
          ) : null}
          <PrimaryButton
            size="tall"
            testID="consent-accept"
            label={t('consent.healthData.accept')}
            disabled={busy}
            loading={submitting === 'granted'}
            onPress={() => { void answer('granted'); }}
          />
          <View style={styles.centered}>
            <LinkButton
              testID="consent-decline"
              tone="muted"
              label={t('consent.healthData.decline')}
              onPress={() => { void answer('declined'); }}
              disabled={busy}
              busy={submitting === 'declined'}
            />
          </View>
        </>
      )}
    >
      <HealthDataConsentContent />
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  offlineNote: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
  centered: { alignItems: 'center' },
});
