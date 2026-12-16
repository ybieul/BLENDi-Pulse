// CP-N2.2 — Relê o dia quando o app volta do segundo plano, para pegar o que
// foi registrado em outro aparelho: o hoje da Home e o dia aberto no Diário
// (as queries ['nutritionDay', dia] em uso). Os outros dias guardados ficam
// marcados como velhos e são relidos quando abrirem.
// CP-N2.3a: junto, o stack de suplementos de hoje (['supplementStack', hoje]):
// o check é do dia, e um check feito em outro aparelho aparece na volta.
//
// CP-N2.3a — Missões do dia (['dailyMissions'], SEM data na chave, como era o
// stack): a Home fica montada nas abas, então nada relia as missões depois
// da meia-noite — as de ontem (com "concluída") ficavam na tela até algum
// registro invalidar. Agora são relidas na volta do segundo plano E na virada
// do dia com o app aberto (useToday). O dia e o stack não precisam do
// segundo gatilho: a data na chave já faz a busca nova.
//
// Pelo AppState, e não ligando o focusManager do React Query: ele é global e
// passaria a reler TODAS as queries vencidas a cada volta ao app.
//
// Só conta a volta do segundo plano de verdade. No iOS, a Central de Controle
// e os alertas do sistema passam só por 'inactive'.

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { QueryClient } from '@tanstack/react-query';

import { QUERY_KEYS } from '../config/cache.config';
import { useToday } from './useToday';

export function useNutritionDayForegroundRefresh(queryClient: QueryClient): void {
  useEffect(() => {
    let wasInBackground = AppState.currentState === 'background';
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        wasInBackground = true;
      } else if (state === 'active' && wasInBackground) {
        wasInBackground = false;
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.nutritionDay });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.supplementStack });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailyMissions });
      }
    });
    return () => subscription.remove();
  }, [queryClient]);

  // Virada do dia com o app aberto (ou percebida na volta ao app).
  const today = useToday();
  const previousToday = useRef(today);
  useEffect(() => {
    if (previousToday.current === today) return;
    previousToday.current = today;
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailyMissions });
  }, [queryClient, today]);
}
