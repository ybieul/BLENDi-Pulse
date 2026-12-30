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
// • CP-R9 — visual do kit: linha em cartão interno da paleta (borda âmbar
//   quando algum não conta), ícones pelo mapa (os mesmos desenhos), folha
//   com alça/título/botões do kit. Regras, tempos e textos iguais.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fonts, opacities, sizes, spacing, surface, textLines } from '@blendi/shared';

import { LinkButton } from '../surface/LinkButton';
import { PrimaryButton } from '../surface/Buttons';
import { SheetHandle, SheetTitle, sheetStyles } from '../surface/SheetFrame';
import { AppIcon, type AppIconName } from '../surface/icons';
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
function queueItemIcon(type: PendingLogType): AppIconName {
  switch (type) {
    case 'hydration':
      return 'water';
    case 'blend':
      return 'blend';
    case 'food':
      return 'quickLog';
    case 'diet_meal':
      return 'topicDiet';
    case 'user_food_log':
      return 'queueUserFood';
    case 'saved_meal_log':
      return 'savedMeal';
    case 'supplement_check':
      return 'supplement';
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
    Animated.timing(opacity, {
      toValue: 1,
      duration: QUEUE_NOTICE.fadeInMs,
      useNativeDriver: true,
    }).start();
  }, [hasItems, opacity]);

  const timeZone = resolveAccountTimeZone(accountTimeZone);
  const late = hasItems && hasLateItems(items, timeZone, now);

  const palette = colors.surface;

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
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: palette.inner,
            borderColor: late ? palette.warningBorder : palette.divider,
          },
          pressed && { opacity: opacities.pressed },
        ]}
      >
        <AppIcon
          name={late ? 'alert' : 'queueUpload'}
          size={sizes.iconMd}
          color={late ? palette.warningIcon : palette.accentText}
        />
        <Text
          style={[styles.pillText, { color: colors.text.primary }]}
          numberOfLines={textLines.double}
          testID={`${testID}-text`}
        >
          {label}
        </Text>
        <AppIcon name="forward" size={sizes.iconSm} color={palette.textMuted} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={[sheetStyles.root, { backgroundColor: palette.dim }]}
          onPress={() => setOpen(false)}
          accessibilityRole="none"
        >
          <Pressable
            style={[
              sheetStyles.sheet,
              styles.sheet,
              {
                backgroundColor: palette.sheet,
                borderColor: palette.sheetBorder,
              },
            ]}
            onPress={() => undefined}
            accessibilityViewIsModal
            testID={`${testID}-sheet`}
          >
            <SheetHandle />
            <View style={styles.titleRow}>
              <SheetTitle>{t('queue.sheetTitle')}</SheetTitle>
            </View>
            <ScrollView>
              {sorted.map((item, index) => {
                const type = t(`queue.types.${pendingLogType(item)}`);
                const day = formatQueueDay(item.localDate, locale);
                const time = formatTime(item.loggedAt ?? item.queuedAt);
                const itemLate = !wouldCountNow(item, timeZone, now);
                return (
                  <View
                    key={item.localId}
                    style={[
                      styles.row,
                      index > 0 && {
                        borderTopWidth: sizes.hairline,
                        borderTopColor: palette.divider,
                      },
                    ]}
                    accessible
                    accessibilityLabel={[
                      t('queue.itemA11y', { type, day, time }),
                      itemLate ? t('queue.late') : null,
                    ]
                      .filter(Boolean)
                      .join('. ')}
                    testID={`${testID}-item-${item.clientRequestId}`}
                  >
                    <AppIcon
                      name={queueItemIcon(pendingLogType(item))}
                      size={sizes.iconSm}
                      color={colors.text.secondary}
                    />
                    <View style={styles.rowBody}>
                      <Text style={[styles.rowText, { color: colors.text.primary }]}>
                        {t('queue.itemA11y', { type, day, time })}
                      </Text>
                      {itemLate ? (
                        <Text style={[styles.rowLate, { color: palette.tones.amber.fg }]}>
                          {t('queue.late')}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
            {offlineHint ? (
              <Text
                style={[styles.hint, { color: colors.text.secondary }]}
                accessibilityLiveRegion="polite"
                testID={`${testID}-offline`}
              >
                {t('queue.sendNowOffline')}
              </Text>
            ) : null}
            <PrimaryButton
              testID={`${testID}-send`}
              label={t('queue.sendNow')}
              onPress={handleSendNow}
            />
            <LinkButton tone="muted" label={t('queue.close')} onPress={() => setOpen(false)} />
          </Pressable>
        </Pressable>
      </Modal>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: sizes.touchTarget,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: surface.inner.radius,
    borderWidth: sizes.hairline,
  },
  pillText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  sheet: { maxHeight: QUEUE_NOTICE.sheetMaxHeight, gap: spacing.lg, paddingBottom: spacing['4xl'] },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  rowBody: { flex: 1 },
  rowLate: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  hint: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
