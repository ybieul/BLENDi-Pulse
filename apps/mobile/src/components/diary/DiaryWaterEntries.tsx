// CP-N2.1 — Copos do dia (hora + quantidade), do mais antigo ao mais novo.
// Água não se edita: só apaga (deslizar ou ação do leitor de tela).
// API sem `entries` (anterior ao CP-N2.1): a lista não aparece, só o total.
// CP-R1 — dentro do card da água (redesign): linhas no bloco interno do kit.

import { StyleSheet, Text, View } from 'react-native';
import { fonts, fontWeights, sizes, spacing, surface, type HydrationLogEntry } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useUnits } from '../../hooks/useUnits';
import type { PendingHydrationLog } from '../../utils/pendingBlends.utils';
import { AppIcon } from '../surface/icons';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';

export interface DiaryWaterEntriesProps {
  entries: HydrationLogEntry[];
  /** Ausente = dia só para consulta (CP-N4.1). */
  onDelete?: (entry: HydrationLogEntry) => void;
  /** CP-N2.3 — copos da fila offline ("Aguardando envio"; fora do total). */
  pending?: PendingHydrationLog[];
  onDeletePending?: (clientRequestId: string) => void;
}

export function DiaryWaterEntries({ entries, onDelete, pending = [], onDeletePending }: DiaryWaterEntriesProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatTime } = useDateFormat();
  const { displayHydration } = useUnits();

  const palette = colors.surface;
  const styles = StyleSheet.create({
    list: { gap: spacing.sm },
    title: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: sizes.touchTarget,
      paddingHorizontal: surface.inner.padding,
      borderRadius: surface.inner.radiusSm,
      backgroundColor: palette.inner,
    },
    text: { flex: 1, color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body },
    empty: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    badge: {
      paddingHorizontal: surface.pill.tagPaddingX,
      minHeight: surface.pill.tagHeight,
      justifyContent: 'center',
      borderRadius: surface.pill.tagRadius,
      backgroundColor: palette.track,
    },
    badgeText: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.caption },
  });

  if (entries.length === 0 && pending.length === 0) {
    return <Text style={styles.empty}>{t('diary.water.empty')}</Text>;
  }

  return (
    <View style={styles.list} testID="diary-water-entries">
      <Text style={styles.title} accessibilityRole="header">
        {t('diary.water.entries')}
      </Text>
      {entries.map(entry => {
        const amount = displayHydration(entry.amountMl);
        // CP-N4.5 — a hora que vale (toque aceito pelo servidor; resposta antiga: createdAt).
        const time = formatTime(entry.loggedAt ?? entry.createdAt);
        return (
          <SwipeToDeleteRow
            key={entry.id}
            testID={`diary-water-${entry.id}`}
            accessibilityLabel={t('diary.water.entryA11y', { amount, time })}
            onDelete={onDelete ? () => onDelete(entry) : undefined}
          >
            <View style={styles.row}>
              <AppIcon name="water" size={sizes.iconSm} color={palette.tones.water.fg} />
              <Text style={styles.text}>{t('diary.water.entry', { amount, time })}</Text>
            </View>
          </SwipeToDeleteRow>
        );
      })}
      {pending.map(item => {
        const amount = displayHydration(item.body.amountMl);
        const time = formatTime(item.loggedAt ?? item.queuedAt);
        const pendingText = t('diary.entry.pendingSync');
        return (
          <SwipeToDeleteRow
            key={`queue:${item.clientRequestId}`}
            testID={`diary-water-pending-${item.clientRequestId}`}
            accessibilityLabel={`${t('diary.water.entryA11y', { amount, time })}. ${pendingText}`}
            onDelete={onDeletePending ? () => onDeletePending(item.clientRequestId) : undefined}
          >
            <View style={styles.row}>
              <AppIcon name="water" size={sizes.iconSm} color={palette.textMuted} />
              <Text style={styles.text}>{t('diary.water.entry', { amount, time })}</Text>
              <View style={styles.badge} testID="diary-water-pending-badge">
                <Text style={styles.badgeText}>{pendingText}</Text>
              </View>
            </View>
          </SwipeToDeleteRow>
        );
      })}
    </View>
  );
}
