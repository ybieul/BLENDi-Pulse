// CP-N2.3 — Aviso de fila parada (Home e Diário).
//
// • Aparece só com itens da conta na fila: "X registros aguardando envio";
//   quando algum já não conta para streak/XP (queueNotice.utils), o texto
//   muda para "Alguns registros não vão contar…".
// • Onde: na Home, logo abaixo das ações rápidas (onde a água é registrada
//   sem internet); no Diário, logo abaixo do seletor de data. Uma linha
//   compacta (altura fixa, sem empurrar o resto de repente: entra com
//   fade) — some sozinha quando a fila esvazia.
// • Toque: folha com a lista simples (tipo, dia, hora) e "Tentar enviar agora".
// • A regra de "não conta" é refeita a cada minuto enquanto houver fila
//   (meio-dia e as 36 h do blend passam com o app aberto).

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, sizes, spacing, textLines } from '@blendi/shared';

import { usePendingLogs } from '../../features/diary/usePendingBlends';
import {
  hasLateItems,
  resolveAccountTimeZone,
  visibleQueueItems,
  wouldCountNow,
} from '../../features/queue/queueNotice.utils';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { useAuthStore } from '../../store/auth.store';
import { isOfflineNow } from '../../utils/offlineSubmit.utils';
import { assertNever } from '../../utils/assertNever';
import { pendingLogType, type PendingLogType } from '../../utils/pendingBlends.utils';
import { formatQueueDay } from '../../utils/queueDay.utils';
import { requestQueueSync } from '../../utils/queueSyncRequest.utils';

/**
 * CP-N4.5 — Os números do aviso (antes soltos no arquivo), com o MESMO valor:
 * • recheckMs: a regra de "não conta" é refeita a cada minuto;
 * • fadeInMs: a linha entra com fade;
 * • sheetMaxHeight: a folha da lista ocupa até 70% da tela.
 */
export const QUEUE_NOTICE = {
  recheckMs: 60_000,
  fadeInMs: 200,
  sheetMaxHeight: '70%',
} as const;

/** Ícone de cada tipo da fila (CP-N3.3: tipo novo sem ícone é erro de tipo). */
function queueItemIcon(type: PendingLogType): keyof typeof Ionicons.glyphMap {
  switch (type) {
    case 'hydration':
      return 'water-outline';
    case 'blend':
      return 'flash-outline';
    case 'food':
      return 'create-outline';
    case 'diet_meal':
      return 'nutrition-outline';
    case 'user_food_log':
      return 'basket-outline';
    case 'saved_meal_log':
      return 'bookmark-outline';
    case 'supplement_check':
      return 'medkit-outline';
    default:
      return assertNever(type, 'tipo da fila');
  }
}

export interface PendingQueueNoticeProps {
  testID?: string;
}

export function PendingQueueNotice({ testID = 'pending-queue-notice' }: PendingQueueNoticeProps) {
  const colors = useColors();
  const { t, locale } = useAppTranslation();
  const { formatTime } = useDateFormat();
  const userId = useAuthStore(state => state.user?.id ?? null);
  const accountTimeZone = useAuthStore(state => state.user?.timezone ?? null);
  const all = usePendingLogs();
  const items = useMemo(() => visibleQueueItems(all, userId), [all, userId]);
  const [open, setOpen] = useState(false);
  const [offlineHint, setOfflineHint] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const opacity = useRef(new Animated.Value(0)).current;

  const hasItems = items.length > 0;
  // CP-N3.5 — a folha aberta pausa o tour. Sem itens o componente some (e o
  // Modal junto) mesmo com open true: aí não pode segurar o tour.
  useTutorialBlockingSurface(open && hasItems);
  useEffect(() => {
    if (!hasItems) return undefined;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), QUEUE_NOTICE.recheckMs);
    return () => clearInterval(timer);
  }, [hasItems]);

  useEffect(() => {
    if (!hasItems) {
      opacity.setValue(0);
      setOpen(false);
      return;
    }
    Animated.timing(opacity, { toValue: 1, duration: QUEUE_NOTICE.fadeInMs, useNativeDriver: true }).start();
  }, [hasItems, opacity]);

  const timeZone = resolveAccountTimeZone(accountTimeZone);
  const late = hasItems && hasLateItems(items, timeZone, now);

  const styles = StyleSheet.create({
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: sizes.touchTarget,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: late ? colors.feedback.warning : colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[5],
    },
    pillText: { flex: 1, color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay.black[45] },
    sheet: {
      maxHeight: QUEUE_NOTICE.sheetMaxHeight,
      padding: spacing.xl,
      gap: spacing.lg,
      borderTopLeftRadius: borderRadius.lg,
      borderTopRightRadius: borderRadius.lg,
      backgroundColor: colors.background.primary,
    },
    title: { color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    rowText: { flex: 1, color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    rowBody: { flex: 1 },
    rowLate: { color: colors.feedback.warning, fontFamily: fonts.body, fontSize: fontSizes.xs },
    hint: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    button: {
      minHeight: sizes.control,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: borderRadius.full,
      backgroundColor: colors.brand.pulse,
    },
    buttonText: { color: colors.text.inverse, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
    secondary: { minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
    secondaryText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.md },
  });

  if (!hasItems) return null;

  const label = late ? t('queue.noticeLate') : t('queue.notice', { count: items.length });

  const handleSendNow = () => {
    if (isOfflineNow()) {
      setOfflineHint(true);
      return;
    }
    setOfflineHint(false);
    requestQueueSync();
  };

  const sorted = [...items].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));

  return (
    <Animated.View style={{ opacity }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t('queue.noticeHint')}
        onPress={() => {
          setOfflineHint(false);
          setOpen(true);
        }}
        style={styles.pill}
      >
        <Ionicons
          name={late ? 'alert-circle-outline' : 'cloud-upload-outline'}
          size={sizes.iconMd}
          color={late ? colors.feedback.warning : colors.brand.pulse}
        />
        <Text style={styles.pillText} numberOfLines={textLines.double} testID={`${testID}-text`}>
          {label}
        </Text>
        <Ionicons name="chevron-forward" size={sizes.iconSm} color={colors.text.secondary} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityRole="none">
          <Pressable style={styles.sheet} onPress={() => undefined} accessibilityViewIsModal testID={`${testID}-sheet`}>
            <Text style={styles.title} accessibilityRole="header">
              {t('queue.sheetTitle')}
            </Text>
            <ScrollView>
              {sorted.map(item => {
                const type = t(`queue.types.${pendingLogType(item)}`);
                const day = formatQueueDay(item.localDate, locale);
                const time = formatTime(item.loggedAt ?? item.queuedAt);
                const itemLate = !wouldCountNow(item, timeZone, now);
                return (
                  <View
                    key={item.localId}
                    style={styles.row}
                    accessible
                    accessibilityLabel={[t('queue.itemA11y', { type, day, time }), itemLate ? t('queue.late') : null]
                      .filter(Boolean)
                      .join('. ')}
                    testID={`${testID}-item-${item.clientRequestId}`}
                  >
                    <Ionicons
                      name={queueItemIcon(pendingLogType(item))}
                      size={sizes.iconSm}
                      color={colors.text.secondary}
                    />
                    <View style={styles.rowBody}>
                      <Text style={styles.rowText}>{t('queue.itemA11y', { type, day, time })}</Text>
                      {itemLate ? <Text style={styles.rowLate}>{t('queue.late')}</Text> : null}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
            {offlineHint ? (
              <Text style={styles.hint} accessibilityLiveRegion="polite" testID={`${testID}-offline`}>
                {t('queue.sendNowOffline')}
              </Text>
            ) : null}
            <Pressable testID={`${testID}-send`} accessibilityRole="button" onPress={handleSendNow} style={styles.button}>
              <Text style={styles.buttonText}>{t('queue.sendNow')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={styles.secondary}>
              <Text style={styles.secondaryText}>{t('queue.close')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </Animated.View>
  );
}
