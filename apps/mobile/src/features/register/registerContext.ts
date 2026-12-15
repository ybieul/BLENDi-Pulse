// CP-N2.2 — Contexto do "+ Registrar" para as telas (o "+" das refeições do
// Diário e o Blend). Arquivo leve: não importa a folha nem os serviços. Fora
// do AppFlow (testes de tela, por exemplo) tudo é inofensivo.

import { createContext, useContext } from 'react';
import type { LocalDate, MealSlot } from '@blendi/shared';

import type { AppTabParamList } from '../../navigation/types';

export interface QuickLogTarget {
  mealSlot: MealSlot;
  localDate: LocalDate;
}

export interface RegisterContextValue {
  /** Botão central: abre o Painel, ou volta ao Blend se ele está em andamento. */
  pressRegister: () => void;
  /** Direto ao registro rápido, com a refeição e o dia de quem chamou. */
  openQuickLog: (target: QuickLogTarget) => void;
  /**
   * A folha está na tela (inclusive fechando). O iOS não apresenta duas
   * janelas ao mesmo tempo: quem for abrir outra sozinho espera.
   */
  isSheetPresented: boolean;
}

export const RegisterContext = createContext<RegisterContextValue>({
  pressRegister: () => undefined,
  openQuickLog: () => undefined,
  isSheetPresented: false,
});

export function useRegister(): RegisterContextValue {
  return useContext(RegisterContext);
}

export type ReturnTab = Exclude<keyof AppTabParamList, 'Blend'>;

/** Aba de onde a pessoa veio para o Blend (o voltar do Blend leva a ela). */
export const BlendReturnTabContext = createContext<() => ReturnTab>(() => 'Home');
