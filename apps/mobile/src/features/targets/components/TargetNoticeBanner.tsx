// apps/mobile/src/features/targets/components/TargetNoticeBanner.tsx
// CP-N3.4 (decisão 5) — Aviso ÚNICO na Home: "dieta desativada, voltamos para
// a meta calculada". Vem no perfil (targetNotice) e no GET /users/me/targets
// (notice) até o app confirmar.
//   • Ao aparecer, o app confirma na hora (POST /users/me/targets/notice/ack)
//     e tira o aviso do perfil e do estado das metas no cache — outra tela ou
//     a Home de novo não mostram e não confirmam de novo.
//   • O cartão continua na tela até a pessoa tocar em "Entendi" (o que foi
//     capturado na montagem não some com o refetch do perfil).
//   • Falhou a confirmação (sem rede): o servidor ainda tem o aviso; aparece
//     de novo na próxima abertura (melhor repetir do que nunca mostrar).

import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  type TargetNoticeCode,
  type TargetsStateResponse,
} from '@blendi/shared';

import { QUERY_KEYS } from '../../../config/cache.config';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import type { TranslationKey } from '../../../locales/i18n';
import { ackTargetNotice } from '../api/targets.service';

const NOTICE_TEXTS: Record<TargetNoticeCode, { title: TranslationKey; message: TranslationKey }> = {
  dietDeactivatedFallback: {
    title: 'targets.notice.dietDeactivatedFallback.title',
    message: 'targets.notice.dietDeactivatedFallback.message',
  },
};

/** Avisos já confirmados nesta sessão (a Home remonta; não confirma de novo). */
const acknowledgedThisSession = new Set<string>();

/** Só para os testes: esquece o que foi confirmado na sessão. */
export function resetTargetNoticeSessionForTests(): void {
  acknowledgedThisSession.clear();
}

interface ProfileEnvelope {
  success?: boolean;
  data?: { user?: Record<string, unknown> };
}

/** Tira o aviso do perfil e do estado das metas guardados (não refaz a busca). */
function clearNoticeFromCache(queryClient: ReturnType<typeof useQueryClient>): void {
  queryClient.setQueryData<ProfileEnvelope>(QUERY_KEYS.userProfile, (data) =>
    data?.data?.user ? { ...data, data: { ...data.data, user: { ...data.data.user, targetNotice: null } } } : data,
  );
  queryClient.setQueryData<TargetsStateResponse>(QUERY_KEYS.targets, (data) => (data ? { ...data, notice: null } : data));
}

export interface TargetNoticeBannerProps {
  /** targetNotice do perfil (null/undefined = nada a mostrar). */
  notice: TargetNoticeCode | null | undefined;
  /** Margens de quem usa (a Home). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function TargetNoticeBanner({ notice, style, testID = 'target-notice-banner' }: TargetNoticeBannerProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const [shown, setShown] = useState<TargetNoticeCode | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const ackInFlightRef = useRef(false);

  useEffect(() => {
    if (!notice || acknowledgedThisSession.has(notice) || ackInFlightRef.current) return;
    setShown(notice);
    setDismissed(false);
    ackInFlightRef.current = true;
    ackTargetNotice(notice)
      .then(() => {
        acknowledgedThisSession.add(notice);
        clearNoticeFromCache(queryClient);
      })
      .catch(() => {
        // Fica no servidor: aparece de novo na próxima abertura.
      })
      .finally(() => {
        ackInFlightRef.current = false;
      });
  }, [notice, queryClient]);

  if (!shown || dismissed) return null;

  const styles = StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.info[60],
      backgroundColor: colors.overlay.info[8],
    },
    texts: { flex: 1, gap: spacing.xs },
    title: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    message: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    dismiss: { minHeight: sizes.touchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
    dismissText: { color: colors.brand.pulse, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  });
  const texts = NOTICE_TEXTS[shown];

  return (
    <View accessibilityLiveRegion="polite" style={[styles.card, style]} testID={testID}>
      <Ionicons color={colors.feedback.info} name="information-circle-outline" size={sizes.iconMd} />
      <View style={styles.texts}>
        <Text accessibilityRole="header" style={styles.title}>
          {t(texts.title)}
        </Text>
        <Text style={styles.message}>{t(texts.message)}</Text>
        <Pressable
          accessibilityLabel={t('targets.notice.dietDeactivatedFallback.dismissA11y')}
          accessibilityRole="button"
          onPress={() => setDismissed(true)}
          style={styles.dismiss}
          testID={`${testID}-dismiss`}
        >
          <Text style={styles.dismissText}>{t('targets.notice.dietDeactivatedFallback.dismiss')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
