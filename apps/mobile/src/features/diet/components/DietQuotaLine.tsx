// apps/mobile/src/features/diet/components/DietQuotaLine.tsx
// CP-N3.2 (Tarefas 5 e 6; risco E2) — Linha de cota de Meus alimentos e
// Refeições salvas no grátis ("N de FREE_*"), com o texto próprio do ex-Pro
// acima do limite e o cadeado no limite (lido pelo leitor de tela).

import { Text, View } from 'react-native';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import type { DietQuotaGate } from '../hooks/useDietQuotaGate';
import { ProLockBadge } from './ProLockBadge';
import { useDietFormStyles } from './useDietFormStyles';

/**
 * "N de max" do grátis (e o texto do ex-Pro acima do limite), com cadeado no
 * limite. Pro: nada. Sem contagem ainda: nada (nunca "0 de 50" falso).
 */
export function DietQuotaLine({ gate, kind }: { gate: DietQuotaGate; kind: 'userFoods' | 'savedMeals' }) {
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  const { formatCount } = useFormatNumbers();
  if (gate.isPro || gate.used === undefined) return null;
  const params = { used: formatCount(gate.used), max: formatCount(gate.max) };
  const text = gate.overLimit ? t(`${kind}.quotaOver`, params) : t(`${kind}.quotaFree`, params);
  return (
    <View style={form.rowHeader} testID={`${kind === 'userFoods' ? 'user-foods' : 'saved-meals'}-quota`}>
      <Text style={[form.note, form.grow]} testID={`${kind === 'userFoods' ? 'user-foods' : 'saved-meals'}-quota-text`}>
        {text}
      </Text>
      {gate.atLimit ? <ProLockBadge label={t(`${kind}.quotaReached`)} /> : null}
    </View>
  );
}
