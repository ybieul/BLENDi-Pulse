// CP-R2 — Grupo de linhas com título (Perfil: NUTRIÇÃO, APP, CONTA): rótulo
// pequeno em caixa alta fora do cartão e as linhas (ListRow, SwitchRow)
// dentro de um cartão só, com a linha fina entre elas (prop divider de cada
// linha). Recebe o título pronto.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { Overline } from './SurfaceHero';
import { SurfaceCard } from './SurfaceCard';

export interface ListGroupProps {
  title?: string;
  children: ReactNode;
  testID?: string;
}

export function ListGroup({ title, children, testID }: ListGroupProps) {
  const palette = useColors().surface;
  return (
    <View style={styles.group} testID={testID}>
      {title ? (
        <View style={styles.title}>
          <Overline color={palette.textMuted}>{title}</Overline>
        </View>
      ) : null}
      <SurfaceCard size="sm" style={styles.card}>
        {children}
      </SurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  title: { paddingHorizontal: spacing.sm, marginTop: spacing.sm },
  card: { paddingVertical: 0 },
});
