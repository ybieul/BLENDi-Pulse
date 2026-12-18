// CP-C2 — Contexto do tutorial para as telas (a página Tutoriais do Perfil e a
// prévia do editor). Arquivo leve: não importa o motor nem o cliente HTTP.
import { createContext, useContext } from 'react';
import type { TutorialTopic } from '@blendi/shared';

/** CP-N3.5 — um item da página Tutoriais: tema e quantas etapas valem para a pessoa. */
export interface TutorialTopicItem {
  topic: TutorialTopic;
  steps: number;
}

export interface TutorialContextValue {
  /** Tour completo do início (apaga o progresso). */
  replay: () => void;
  /** CP-N3.5 — tour de um tema; false = tema sem etapa para esta pessoa. */
  startTopic: (topic: TutorialTopic) => boolean;
  /** CP-N3.5 — temas com etapa para esta pessoa, na ordem de TUTORIAL_TOPICS. */
  topics: TutorialTopicItem[];
  /** CP-N3.5 — etapas do tour completo para esta pessoa. */
  fullTourSteps: number;
  isRunning: boolean;
}

export const TutorialContext = createContext<TutorialContextValue>({
  replay: () => undefined,
  startTopic: () => false,
  topics: [],
  fullTourSteps: 0,
  isRunning: false,
});

export function useTutorial(): TutorialContextValue {
  return useContext(TutorialContext);
}
