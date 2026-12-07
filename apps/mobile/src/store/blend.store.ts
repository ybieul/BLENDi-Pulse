import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { PulseAiRecipe } from '@blendi/shared';

import { createAppStorage } from '../config/storage';

// Namespace DEDICADO (não o 'blendi-pulse' compartilhado pelo resto do app):
// o middleware `persist` do Zustand lê este storage de forma SÍNCRONA no
// momento em que o store é criado — em import-time, antes que
// `initMMKVEncryptionKey()` (assíncrono, aguardado em App.tsx) tenha
// qualquer chance de resolver. Mesmo raciocínio de locales/i18n.ts: isolar
// aqui confina esse gap a um dado de baixa sensibilidade (duração do timer,
// última receita) sem abrir sem criptografia o namespace compartilhado —
// onde ficam token de fallback, cache de foto, dados de saúde — que
// continua protegido desde a primeira abertura por só ser tocado dentro de
// efeitos/ações do React, já depois do boot aguardar a chave.
const BLEND_STORAGE_NAMESPACE = 'blendi-pulse-blend';
const BLEND_TIMER_DURATION_KEY = 'blend_timer_duration';
const DEFAULT_TIMER_DURATION_SECONDS = 30;
const MIN_TIMER_DURATION_SECONDS = 15;
const MAX_TIMER_DURATION_SECONDS = 90;

const blendStorage = createAppStorage(BLEND_STORAGE_NAMESPACE);

const blendTimerStorage: StateStorage = {
  getItem: (key) => blendStorage.getString(key) ?? null,
  setItem: (key, value) => {
    blendStorage.set(key, value);
  },
  removeItem: (key) => {
    blendStorage.delete(key);
  },
};

interface BlendState {
  activeRecipe: PulseAiRecipe | null;
  activeFavoriteId: string | null;
  timerDuration: number;
  timerStartedAt: Date | null;
  isTimerRunning: boolean;
  lastBlend: PulseAiRecipe | null;
}

interface BlendActions {
  setActiveRecipe: (recipe: PulseAiRecipe | null) => void;
  setActiveFavoriteId: (favoriteId: string | null) => void;
  setTimerDuration: (durationSeconds: number) => void;
  startTimer: () => void;
  stopTimer: () => void;
  completeBlend: () => void;
  resetToFree: () => void;
  /** CP-N0.3a: logout — esquece receita ativa, último blend e timer da conta (mantém a duração escolhida). */
  resetForSignOut: () => void;
}

const initialState: BlendState = {
  activeRecipe: null,
  activeFavoriteId: null,
  timerDuration: DEFAULT_TIMER_DURATION_SECONDS,
  timerStartedAt: null,
  isTimerRunning: false,
  lastBlend: null,
};

function isValidTimerDuration(durationSeconds: number): boolean {
  return (
    Number.isInteger(durationSeconds)
    && durationSeconds >= MIN_TIMER_DURATION_SECONDS
    && durationSeconds <= MAX_TIMER_DURATION_SECONDS
  );
}

export const useBlendStore = create<BlendState & BlendActions>()(
  persist(
    (set, get) => ({
      ...initialState,

      setActiveRecipe: (activeRecipe) => {
        set({ activeRecipe });
      },

      setActiveFavoriteId: (activeFavoriteId) => {
        set({ activeFavoriteId });
      },

      setTimerDuration: (timerDuration) => {
        if (!isValidTimerDuration(timerDuration)) {
          return;
        }

        set({ timerDuration });
      },

      startTimer: () => {
        set({
          isTimerRunning: true,
          timerStartedAt: new Date(),
        });
      },

      stopTimer: () => {
        set({
          isTimerRunning: false,
          timerStartedAt: null,
        });
      },

      completeBlend: () => {
        const { activeRecipe, lastBlend } = get();

        set({
          isTimerRunning: false,
          timerStartedAt: null,
          lastBlend: activeRecipe ?? lastBlend,
          activeRecipe: null,
          activeFavoriteId: null,
        });
      },

      resetToFree: () => {
        set({ activeRecipe: null, activeFavoriteId: null });
      },

      resetForSignOut: () => {
        set({
          activeRecipe: null,
          activeFavoriteId: null,
          timerStartedAt: null,
          isTimerRunning: false,
          lastBlend: null,
        });
      },
    }),
    {
      name: BLEND_TIMER_DURATION_KEY,
      storage: createJSONStorage(() => blendTimerStorage),
      // isTimerRunning/timerStartedAt persistidos agora — sem isso, uma
      // sessão de blend em andamento era esquecida silenciosamente em
      // qualquer crash/restart do processo (achado de Média do diagnóstico
      // de resiliência, Tarefa 9). O mecanismo de recuperação em
      // BlendScreen.tsx já existia e funcionava para remontagem dentro do
      // mesmo processo — só faltava esses dois campos sobreviverem a um
      // processo novo.
      //
      // ATENÇÃO: timerStartedAt é um Date, mas createJSONStorage usa
      // JSON.stringify/JSON.parse sem reviver customizado — na reidratação
      // ele volta como STRING (ISO), não como instância de Date. Quem lê
      // esse campo (BlendScreen.tsx) precisa envolver em `new Date(...)`
      // antes de chamar `.getTime()`, já que `"...".getTime is not a
      // function` quebraria a recuperação exatamente no cenário que esta
      // correção deveria resolver.
      partialize: (state) => ({
        timerDuration: state.timerDuration,
        isTimerRunning: state.isTimerRunning,
        timerStartedAt: state.timerStartedAt,
      }),
      // skipHydration: a hidratação automática do persist rodaria em
      // import-time — antes do bridge nativo terminar de inicializar no
      // Expo Go, onde react-native-mmkv ainda não está pronto e
      // createAppStorage (storage.ts) cai no fallback em memória, que nunca
      // sobrevive a um restart do processo (bug real encontrado testando a
      // própria Tarefa 9 — timerDuration, que já existia antes dela, também
      // se perdia). App.tsx dispara a hidratação manualmente via
      // useBlendStore.persist.rehydrate() depois do boot (AppShell, já
      // depois do gate isStorageReady), quando o MMKV real já funciona.
      skipHydration: true,
    }
  )
);

// Telas que dependem do estado persistido (ex: BlendScreen recuperando um
// timer em andamento) precisam saber quando é seguro confiar nele — a
// hidratação agora é manual e assíncrona (ver skipHydration acima), não
// mais garantida no primeiro render.
export function useHasBlendStoreHydrated(): boolean {
  const [hasHydrated, setHasHydrated] = useState(() => useBlendStore.persist.hasHydrated());

  useEffect(() => {
    setHasHydrated(useBlendStore.persist.hasHydrated());
    return useBlendStore.persist.onFinishHydration(() => setHasHydrated(true));
  }, []);

  return hasHydrated;
}