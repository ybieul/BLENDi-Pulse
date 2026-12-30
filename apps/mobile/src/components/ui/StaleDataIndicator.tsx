// "Atualizado há N h" no canto do cartão quando o dado do cache passou de 1 h.
// CP-R9 — cores da paleta (apagado; âmbar do aviso depois de 1 dia) e medidas
// pelos tokens. Quando aparece e o texto, iguais.
// CP-R9 (ajustes) — de 48 h em diante, em dias ("Atualizado há N dias"); abaixo, igual.
import { StyleSheet, Text } from 'react-native';

import { fontSizes, fonts, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_HOURS = 24;

export interface StaleDataIndicatorProps {
  dataUpdatedAt: number;
}

export function StaleDataIndicator({ dataUpdatedAt }: StaleDataIndicatorProps) {
  const { t } = useAppTranslation();
  const colors = useColors();

  if (!Number.isFinite(dataUpdatedAt) || dataUpdatedAt <= 0) {
    return null;
  }

  const hoursSinceUpdate = Math.floor((Date.now() - dataUpdatedAt) / ONE_HOUR_MS);

  if (hoursSinceUpdate < 1) {
    return null;
  }

  return (
    <Text
      pointerEvents="none"
      style={[
        styles.label,
        {
          color:
            hoursSinceUpdate >= ONE_DAY_HOURS
              ? colors.surface.tones.amber.fg
              : colors.surface.textMuted,
        },
      ]}
    >
      {hoursSinceUpdate >= ONE_DAY_HOURS * 2
        ? t('common.lastUpdatedDays', { count: Math.floor(hoursSinceUpdate / ONE_DAY_HOURS) })
        : hoursSinceUpdate >= ONE_DAY_HOURS
          ? t('common.lastUpdatedYesterday')
          : t('common.lastUpdated', { hours: hoursSinceUpdate })}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: surface.type.captionLineHeight,
  },
});
