// CP-N4.1 — Toque dos gráficos: UM alvo por gráfico (não um por dia), que
// traduz o ponto tocado no índice do dado. Tocar escolhe; tocar no que já
// está escolhido ativa (abrir o dia). No leitor de tela o gráfico é um
// controle ajustável: deslizar para cima/baixo anda dia a dia, lendo cada um,
// e o toque duplo ativa.
import { Pressable, StyleSheet, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native';

export interface ChartTouchLayerProps {
  count: number;
  selectedIndex: number | null;
  /** Ponto (dentro do gráfico) → índice; null = nada ali. */
  indexAt: (x: number, y: number) => number | null;
  onSelect: (index: number) => void;
  /** Toque onde não há item (dia bloqueado, por ex.). */
  onMiss?: (x: number, y: number) => void;
  /** Sem isto, tocar só escolhe. */
  onActivate?: (index: number) => void;
  accessibilityLabel: string;
  /** O que a pessoa ouve de cada item. */
  describe: (index: number) => string;
  accessibilityHint?: string;
  testID?: string;
}

export function ChartTouchLayer({
  count,
  selectedIndex,
  indexAt,
  onSelect,
  onMiss,
  onActivate,
  accessibilityLabel,
  describe,
  accessibilityHint,
  testID,
}: ChartTouchLayerProps) {
  if (count <= 0) return null;
  const last = count - 1;
  const current = selectedIndex ?? last;

  const pick = (index: number) => {
    if (index === selectedIndex && onActivate) onActivate(index);
    else onSelect(index);
  };
  const handlePress = (event: GestureResponderEvent) => {
    const { locationX, locationY } = event.nativeEvent;
    const index = indexAt(locationX, locationY);
    if (index === null) onMiss?.(locationX, locationY);
    else pick(index);
  };
  const handleAction = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent;
    if (actionName === 'increment') onSelect(Math.min(last, current + 1));
    else if (actionName === 'decrement') onSelect(Math.max(0, current - 1));
    else if (actionName === 'activate') (onActivate ?? onSelect)(current);
  };

  return (
    <Pressable
      testID={testID}
      style={StyleSheet.absoluteFill}
      onPress={handlePress}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityValue={{ text: describe(current) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
      onAccessibilityAction={handleAction}
    />
  );
}
