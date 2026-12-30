// CP-R2 — Linha com interruptor (Notificações do Perfil): rótulo, descrição
// opcional e o Switch do sistema nas cores do tema. O Switch anuncia o
// estado sozinho (papel "switch", ligado/desligado) e leva o rótulo da linha.
import { StyleSheet, Switch, Text, View } from 'react-native';
import { fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export interface SwitchRowProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  divider?: boolean;
  disabled?: boolean;
  testID?: string;
}

export function SwitchRow({ label, description, value, onValueChange, divider, disabled, testID }: SwitchRowProps) {
  const colors = useColors();
  const palette = colors.surface;
  return (
    <View style={[styles.row, divider && { borderTopWidth: sizes.hairline, borderTopColor: palette.divider }]}>
      <View style={styles.texts}>
        <Text style={[styles.label, { color: colors.text.primary }]}>{label}</Text>
        {description ? <Text style={[styles.description, { color: colors.text.secondary }]}>{description}</Text> : null}
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={description ? `${label}. ${description}` : label}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: palette.switchOff, true: palette.switchOn }}
        thumbColor={palette.switchThumb}
        ios_backgroundColor={palette.switchOff}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: surface.setting.minHeight,
    paddingVertical: surface.list.rowPaddingY,
  },
  texts: { flex: 1, minWidth: 0, gap: spacing.xs },
  label: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  description: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.captionLineHeight },
});
