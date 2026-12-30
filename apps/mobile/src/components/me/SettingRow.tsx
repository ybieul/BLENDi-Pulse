// Linha de ajuste do Perfil. CP-R2 (R4): desenha pela linha do kit
// (ListRow, 56 pt): quadro de ícone com tom, rótulo, valor atual apagado à
// direita e a seta. As props de antes (label, value, onPress) continuam.
import type { SurfaceToneKey } from '@blendi/shared';

import { IconSquare, ListRow, type AppIconName } from '../surface';

export interface SettingRowProps {
  label: string;
  value: string;
  onPress: () => void;
  /** Texto de apoio embaixo do rótulo (ex.: o e-mail na linha Nome). */
  detail?: string;
  icon?: AppIconName;
  tone?: SurfaceToneKey;
  /** Linha fina em cima (todas menos a primeira do grupo). */
  divider?: boolean;
  testID?: string;
}

export function SettingRow({ label, value, onPress, detail, icon, tone = 'plum', divider, testID }: SettingRowProps) {
  return (
    <ListRow
      title={label}
      detail={detail}
      value={value || undefined}
      leading={icon ? <IconSquare icon={icon} tone={tone} size="sm" /> : undefined}
      chevron
      tall
      divider={divider}
      onPress={onPress}
      accessibilityLabel={[value ? `${label}, ${value}` : label, detail].filter(Boolean).join('. ')}
      testID={testID}
    />
  );
}
