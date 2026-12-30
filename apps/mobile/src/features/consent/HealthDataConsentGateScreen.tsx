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
//
// CP-R3 — visual do redesign (FlowScreen): o texto do consentimento rola e
// "Aceitar" / "Não aceitar" ficam fixos embaixo. Confirmação e envio: iguais.

import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import type { HealthDataConsentStatus } from '@blendi/shared';
import { FlowScreen, InlineNotice, LinkButton, PrimaryButton } from '../../components/surface';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { HealthDataConsentContent } from './HealthDataConsentContent';
import { submitHealthDataConsent } from './healthDataConsent.service';

export function HealthDataConsentGateScreen() {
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

  return (
    <FlowScreen
      testID="health-data-consent-gate"
      footer={(
        <>
          {error ? (
            <InlineNotice tone="danger" strong accessibilityRole="alert" text={t('consent.healthData.error')} testID="consent-gate-error" />
          ) : null}
          <PrimaryButton
            size="tall"
            testID="consent-gate-accept"
            label={t('consent.healthData.accept')}
            disabled={busy}
            loading={submitting === 'granted'}
            onPress={() => { void answer('granted'); }}
          />
          <View style={styles.centered}>
            <LinkButton
              testID="consent-gate-decline"
              tone="muted"
              label={t('consent.healthData.decline')}
              disabled={busy}
              busy={submitting === 'declined'}
              onPress={confirmDecline}
            />
          </View>
        </>
      )}
    >
      <HealthDataConsentContent lead={t('consent.gate.subtitle')} />
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  centered: { alignItems: 'center' },
});
