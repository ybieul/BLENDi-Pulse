// CP-N2.2 — Relê o dia quando o app volta do segundo plano, para pegar o que
// foi registrado em outro aparelho: o hoje da Home e o dia aberto no Diário
// (as queries ['nutritionDay', dia] em uso). Os outros dias guardados ficam
// marcados como velhos e são relidos quando abrirem.
//
// Pelo AppState, e não ligando o focusManager do React Query: ele é global e
// passaria a reler TODAS as queries vencidas a cada volta ao app.
//
// Só conta a volta do segundo plano de verdade. No iOS, a Central de Controle
// e os alertas do sistema passam só por 'inactive'.

import { useEffect } from 'react';
import { AppState } from 'react-native';
import type { QueryClient } from '@tanstack/react-query';

import { QUERY_KEYS } from '../config/cache.config';

export function useNutritionDayForegroundRefresh(queryClient: QueryClient): void {
  useEffect(() => {
    let wasInBackground = AppState.currentState === 'background';
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        wasInBackground = true;
      } else if (state === 'active' && wasInBackground) {
        wasInBackground = false;
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.nutritionDay });
      }
    });
    return () => subscription.remove();
  }, [queryClient]);
}
