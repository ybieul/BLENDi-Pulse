// apps/mobile/src/features/diet/components/DietScreenHeader.tsx
// CP-N3.2 — Cabeçalho das telas da dieta (a pilha do Diário não usa o header
// nativo — headerShown: false): voltar, título e uma ação à direita (ex.: ⋯).
// CP-R1 — redesign: o título grande do kit (ScreenTitle) com o "voltar" em
// cima (seta + nome da tela anterior quando quem usa sabe; senão "Voltar").
// Mesmos testIDs (`${testID}-back`) e o mesmo rótulo falado do voltar.

import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { surface } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { ScreenTitle } from '../../../components/surface/ScreenTitle';

export interface DietScreenHeaderProps {
  title: string;
  onBack: () => void;
  right?: ReactNode;
  /** CP-R1 — nome da tela anterior ao lado da seta (padrão: "Voltar"). */
  backLabel?: string;
  /** CP-R1 — linha de apoio sob o título. */
  subtitle?: string;
  /** CP-R1 — 'editor' = título um pouco menor (repete o nome editado). */
  variant?: 'screen' | 'editor';
  testID?: string;
}

export function DietScreenHeader({
  title,
  onBack,
  right,
  backLabel,
  subtitle,
  variant = 'screen',
  testID = 'diet-screen-header',
}: DietScreenHeaderProps) {
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  return (
    <View style={[styles.header, { paddingTop: insets.top + surface.screen.topGap }]}>
      <ScreenTitle
        testID={testID}
        title={title}
        subtitle={subtitle}
        variant={variant}
        back={{ label: backLabel ?? t('diet.common.back'), accessibilityLabel: t('diet.common.back'), onPress: onBack }}
        accessory={right}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: surface.screen.paddingX, paddingBottom: surface.screen.gap },
});
