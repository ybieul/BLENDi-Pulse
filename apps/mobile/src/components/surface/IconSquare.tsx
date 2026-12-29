// CP-R1 — Quadrado de ícone com fundo colorido (opções do "+", selo de
// origem no Diário, streak). O tom vem de colors.surface.tones.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { sizes, surface, type SurfaceToneKey } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from './icons';

export type IconSquareSize = keyof typeof surface.square;

export interface IconSquareProps {
  icon?: AppIconName;
  tone?: SurfaceToneKey;
  /** Fundo e cor próprios (ex.: sobre o degradê). Tem prioridade sobre o tom. */
  colors?: { bg: string; fg: string };
  size?: IconSquareSize;
  /** Contorno tracejado no lugar do fundo (item "Planejado"). */
  dashed?: boolean;
  /** Conteúdo no lugar do ícone (ex.: "½"). */
  children?: ReactNode;
  testID?: string;
}

export function IconSquare({ icon, tone = 'plum', colors: custom, size = 'lg', dashed, children, testID }: IconSquareProps) {
  const palette = useColors().surface;
  const measure = surface.square[size];
  const scheme = custom ?? palette.tones[tone];
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.square,
        { width: measure.size, height: measure.size, borderRadius: measure.radius },
        dashed
          ? [styles.dashed, { borderColor: palette.dashed }]
          : { backgroundColor: scheme.bg },
      ]}
    >
      {children ?? (icon ? <AppIcon name={icon} size={measure.icon} color={scheme.fg} /> : null)}
    </View>
  );
}

const styles = StyleSheet.create({
  dashed: { borderWidth: surface.stroke.dashed, borderStyle: 'dashed' },
  square: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', minWidth: sizes.iconMd },
});
